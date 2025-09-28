"""Core simulation environment for the Neuromesh prototype."""
from __future__ import annotations

import asyncio
import math
import queue
import random
import time
import uuid
from dataclasses import dataclass, field
from typing import Dict, List, Optional, Tuple

import networkx as nx

from .config import DEFAULT_CONFIG, SimulationConfig
from .coordination import AuctionManager, Bid, Task
from .discovery import NeighborEntry, NeighborTable, SimulatedDiscoveryService, SimulatedMedium
from .events import EventGenerator, PerceptionEvent
from .qos import Packet, PriorityQueueScheduler
from .routing.baseline import BASELINES, RoutingMetrics
from .routing.q_learning import QLearningRouter, Transition
from .utils import Position, Velocity, distance, jitter


@dataclass
class DroneMediumState:
    position: Position
    status: str
    battery: float
    queue_depths: Dict[str, int]
    altitude: float
    lost_contact: bool


@dataclass
class DroneMetrics:
    drone_id: str
    deliveries: int = 0
    drops: int = 0
    latency_sum: float = 0.0
    alerts_sent: int = 0
    bulk_sent: int = 0


class DroneAgent:
    """Stateful representation of a drone participating in the mesh."""

    def __init__(
        self,
        drone_id: str,
        config: SimulationConfig,
        medium: "SimulationMedium",
        initial_position: Position | None = None,
        initial_velocity: Velocity | None = None,
        anchor_motion: bool = False,
    ) -> None:
        self.drone_id = drone_id
        self.config = config
        self.medium = medium
        if initial_position is not None:
            self.position = Position(x=initial_position.x, y=initial_position.y)
        else:
            self.position = Position(
                x=random.uniform(0, config.world_size[0]),
                y=random.uniform(0, config.world_size[1]),
            )
        if initial_velocity is not None:
            self.velocity = Velocity(vx=initial_velocity.vx, vy=initial_velocity.vy)
        else:
            angle = random.uniform(0, math.tau)
            speed = random.uniform(5.0, 12.0)
            self.velocity = Velocity(vx=math.cos(angle) * speed, vy=math.sin(angle) * speed)
        self.home_position = Position(x=self.position.x, y=self.position.y)
        self.anchor_motion = anchor_motion
        self.motion_phase = random.uniform(0.0, math.tau)
        self.motion_speed = random.uniform(0.24, 0.34)
        self.motion_radius = random.uniform(36.0, 54.0)
        self.motion_wobble = random.uniform(0.015, 0.03)
        self.battery = random.uniform(0.5, 1.0)
        self.status = "IDLE"
        self.altitude = random.uniform(45.0, 90.0)
        self.lost_contact = False
        self.scheduler = PriorityQueueScheduler(bulk_rate_per_sec=3.0)
        self.neighbor_table = NeighborTable(timeout_s=config.neighbor_timeout_s)
        self.discovery = SimulatedDiscoveryService(drone_id, self.neighbor_table, config.beacon_interval_s, medium)
        self.router = QLearningRouter(
            alpha=config.q_learning_alpha,
            gamma=config.q_learning_gamma,
            epsilon=config.q_learning_epsilon,
        )
        _, baseline_router = BASELINES["greedy"]
        self.baseline_router = baseline_router
        self.metrics = DroneMetrics(drone_id=drone_id)
        self.active_task: Optional[Task] = None
        self.is_ground_station = False

    async def start(self) -> None:
        await self.discovery.start()

    async def stop(self) -> None:
        await self.discovery.stop()

    def medium_state(self) -> DroneMediumState:
        return DroneMediumState(
            position=self.position,
            status=self.status,
            battery=self.battery,
            queue_depths=self.scheduler.queue_depths(),
            altitude=self.altitude,
            lost_contact=self.lost_contact,
        )

    async def neighbors(self) -> Dict[str, NeighborEntry]:
        return await self.neighbor_table.snapshot()

    async def prune_neighbors(self) -> None:
        await self.neighbor_table.prune()

    def update_motion(self, dt: float, world_size: Position) -> None:
        if self.is_ground_station:
            self.velocity = Velocity(vx=0.0, vy=0.0)
            self.altitude = 0.0
            return
        if (
            self.anchor_motion
            and self.active_task is None
            and not self.lost_contact
            and self.status == "IDLE"
        ):
            self.motion_phase += dt * self.motion_speed
            const_radius = self.motion_radius * (1.0 + self.motion_wobble * math.sin(self.motion_phase * 0.5))
            offset_x = math.cos(self.motion_phase) * const_radius
            offset_y = math.sin(self.motion_phase) * const_radius
            self.position.x = self.home_position.x + offset_x
            self.position.y = self.home_position.y + offset_y
            orbital_speed = const_radius * self.motion_speed
            self.velocity = Velocity(
                vx=-math.sin(self.motion_phase) * orbital_speed,
                vy=math.cos(self.motion_phase) * orbital_speed,
            )
            self.position.x = max(0.0, min(world_size.x, self.position.x))
            self.position.y = max(0.0, min(world_size.y, self.position.y))
            self.battery = max(0.1, self.battery - dt * 0.00035)
            self.altitude = max(35.0, min(110.0, self.altitude + random.uniform(-0.25, 0.25)))
            return
        self.position.x += self.velocity.vx * dt
        self.position.y += self.velocity.vy * dt
        bounced = False
        if self.position.x < 0 or self.position.x > world_size.x:
            self.velocity.vx *= -1
            self.position.x = max(0, min(world_size.x, self.position.x))
            bounced = True
        if self.position.y < 0 or self.position.y > world_size.y:
            self.velocity.vy *= -1
            self.position.y = max(0, min(world_size.y, self.position.y))
            bounced = True
        if bounced:
            self.velocity.vx = jitter(self.velocity.vx, 1.5)
            self.velocity.vy = jitter(self.velocity.vy, 1.5)
        self.battery = max(0.1, self.battery - dt * 0.0005)
        self.altitude = max(35.0, min(110.0, self.altitude + random.uniform(-0.4, 0.4)))

    def configure_ground_station(self, world_size: Tuple[int, int]) -> None:
        """Pin this drone to act as the ground control station."""
        self.is_ground_station = True
        self.anchor_motion = False
        self.velocity = Velocity(vx=0.0, vy=0.0)
        margin = max(30.0, world_size[1] * 0.05)
        self.position = Position(x=world_size[0] * 0.5, y=world_size[1] - margin)
        self.home_position = Position(x=self.position.x, y=self.position.y)
        self.altitude = 0.0
        self.battery = 1.0
        self.status = "ONLINE"

    def assign_task(self, task: Task) -> None:
        if self.is_ground_station:
            self.active_task = None
            self.status = "ONLINE"
            return
        self.active_task = task
        self.status = f"TASK:{task.task_type}"

    def clear_task(self) -> None:
        if self.is_ground_station:
            self.active_task = None
            self.status = "ONLINE"
            return
        self.active_task = None
        self.status = "IDLE"

    def set_return_course(self, target: Position, speed: float = 14.0) -> None:
        dx = target.x - self.position.x
        dy = target.y - self.position.y
        dist = math.hypot(dx, dy) or 1.0
        self.velocity = Velocity(vx=dx / dist * speed, vy=dy / dist * speed)
        self.status = "SLAM-RETURN"


class SimulationMedium(SimulatedMedium):
    """Bridge between discovery services and the simulator state."""

    def __init__(self, simulator: "Simulator") -> None:
        self.simulator = simulator

    async def broadcast_beacon(self, beacon) -> None:  # type: ignore[override]
        for drone_id, drone in self.simulator.drones.items():
            if drone_id == beacon.drone_id:
                continue
            link_quality = self.simulator.compute_link_quality(beacon.drone_id, drone_id)
            if link_quality <= 0:
                continue
            await drone.discovery.handle_beacon(beacon, link_quality)

    def fetch_state(self, drone_id: str) -> DroneMediumState:  # type: ignore[override]
        return self.simulator.drones[drone_id].medium_state()


@dataclass
class MessageRecord:
    packet_id: str
    source: str
    destination: str
    priority: str
    hop_count: int
    path: List[str]
    delivered: bool
    latency_ms: float
    timestamp: float


class Simulator:
    """Neuromesh simulator orchestrating drones, networking, and dashboard updates."""

    def __init__(self, config: SimulationConfig | None = None) -> None:
        self.config = config or DEFAULT_CONFIG
        self.medium = SimulationMedium(self)
        self.base_station_id = "drone_0"
        self.drones: Dict[str, DroneAgent] = {}
        layout = self._initial_layout()
        for idx in range(self.config.drone_count):
            drone_id = f"drone_{idx}"
            initial_position, initial_velocity, anchor_motion = layout.get(
                drone_id, (None, None, False)
            )
            drone = DroneAgent(
                drone_id,
                self.config,
                self.medium,
                initial_position=initial_position,
                initial_velocity=initial_velocity,
                anchor_motion=anchor_motion,
            )
            if drone_id == self.base_station_id:
                drone.configure_ground_station(self.config.world_size)
            self.drones[drone_id] = drone
        self.auction_manager = AuctionManager()
        self._running = asyncio.Event()
        self._tasks: List[asyncio.Task] = []
        self.dashboard_queue: "queue.Queue[dict]" = queue.Queue(maxsize=128)
        self.message_log: List[MessageRecord] = []
        self.storyline: Dict[str, object] = {}
        self.reconnect_tracker: Dict[str, Dict[str, object]] = {}
        self.event_generator = EventGenerator(
            world_size=self.config.world_size,
            victim_interval=self.config.alert_generation_interval_s,
            hazard_interval=self.config.hazard_generation_interval_s,
            callback=self.handle_perception_event,
        )

    def _initial_layout(self) -> Dict[str, Tuple[Position | None, Velocity | None, bool]]:
        layout: Dict[str, Tuple[Position | None, Velocity | None, bool]] = {}
        world_x, world_y = self.config.world_size
        relay_count = max(0, self.config.drone_count - 1)
        if relay_count == 0:
            return layout

        center_x = world_x * 0.58
        center_y = world_y * 0.6
        radius = min(world_x, world_y) * 0.28

        for offset in range(1, self.config.drone_count):
            drone_id = f"drone_{offset}"
            angle = (2 * math.pi * (offset - 1) / relay_count) - math.pi / 2
            x = center_x + radius * math.cos(angle)
            y = center_y + radius * math.sin(angle)
            clamped_x = max(80.0, min(world_x - 80.0, x))
            clamped_y = max(160.0, min(world_y - 80.0, y))
            layout[drone_id] = (
                Position(x=clamped_x, y=clamped_y),
                None,
                True,
            )

        return layout

    async def start(self) -> None:
        self._running.set()
        for drone in self.drones.values():
            await drone.start()
        await self.event_generator.start()
        self._tasks = [
            asyncio.create_task(self._physics_loop(), name="physics-loop"),
            asyncio.create_task(self._scheduler_loop(), name="scheduler-loop"),
            asyncio.create_task(self._neighbor_prune_loop(), name="neighbor-prune"),
            asyncio.create_task(self._telemetry_loop(), name="telemetry-loop"),
            asyncio.create_task(self._dashboard_loop(), name="dashboard-loop"),
        ]

    async def stop(self) -> None:
        self._running.clear()
        await self.event_generator.stop()
        for task in self._tasks:
            task.cancel()
        await asyncio.gather(*self._tasks, return_exceptions=True)
        for drone in self.drones.values():
            await drone.stop()

    async def _physics_loop(self) -> None:
        dt = 1.0 / self.config.tick_rate_hz
        world = Position(*self.config.world_size)
        try:
            while self._running.is_set():
                for drone in self.drones.values():
                    drone.update_motion(dt, world)
                await asyncio.sleep(dt)
        except asyncio.CancelledError:
            raise

    async def _neighbor_prune_loop(self) -> None:
        try:
            while self._running.is_set():
                await asyncio.gather(*(drone.prune_neighbors() for drone in self.drones.values()))
                neighbor_snapshots = await asyncio.gather(*(drone.neighbors() for drone in self.drones.values()))
                for (drone_id, drone), neighbors in zip(self.drones.items(), neighbor_snapshots):
                    if drone_id == self.base_station_id:
                        continue
                    if not neighbors:
                        self._mark_isolated(drone)
                    else:
                        self._clear_isolated(drone)
                await asyncio.sleep(self.config.beacon_interval_s)
        except asyncio.CancelledError:
            raise

    async def _telemetry_loop(self) -> None:
        try:
            while self._running.is_set():
                for drone in self.drones.values():
                    await self._generate_periodic_packets(drone)
                await asyncio.sleep(2.0)
        except asyncio.CancelledError:
            raise

    async def _scheduler_loop(self) -> None:
        interval = self.config.qos_scheduler_interval_s
        try:
            while self._running.is_set():
                for drone in self.drones.values():
                    packet = drone.scheduler.dequeue()
                    if packet:
                        await self._forward_packet(drone, packet)
                await asyncio.sleep(interval)
        except asyncio.CancelledError:
            raise

    async def _dashboard_loop(self) -> None:
        period = 1.0 / self.config.dashboard_fps
        try:
            while self._running.is_set():
                snapshot = await self._build_dashboard_snapshot()
                try:
                    self.dashboard_queue.put_nowait(snapshot)
                except queue.Full:
                    _ = self.dashboard_queue.get_nowait()
                    self.dashboard_queue.put_nowait(snapshot)
                await asyncio.sleep(period)
        except asyncio.CancelledError:
            raise

    async def _generate_periodic_packets(self, drone: DroneAgent) -> None:
        now = time.time()
        telemetry_packet = Packet(
            packet_id=f"telemetry-{drone.drone_id}-{uuid.uuid4().hex[:6]}",
            source=drone.drone_id,
            destination=self.base_station_id,
            priority="P1",
            payload={"battery": drone.battery, "position": (drone.position.x, drone.position.y)},
            created_at=now,
        )
        telemetry_packet.path.append(drone.drone_id)
        drone.scheduler.enqueue(telemetry_packet)

        bulk_packet = Packet(
            packet_id=f"bulk-{drone.drone_id}-{uuid.uuid4().hex[:6]}",
            source=drone.drone_id,
            destination=random.choice(list(self.drones.keys())),
            priority="P2",
            payload={"imagery": random.randint(50, 200)},
            created_at=now,
        )
        bulk_packet.path.append(drone.drone_id)
        drone.scheduler.enqueue(bulk_packet)
        drone.metrics.bulk_sent += 1

    async def handle_perception_event(self, event: PerceptionEvent) -> None:
        task = Task(
            task_id=f"task-{event.event_id}",
            task_type=event.event_type,
            location=event.location,
            priority="high" if event.severity >= 2 else "medium",
            created_at=time.time(),
            metadata={"severity": event.severity},
        )
        auction = self.auction_manager.announce_task(task)
        bids = []
        for drone in self.drones.values():
            dist = distance(drone.position, event.location)
            cost = dist / 50.0 + (1 - drone.battery) * 2
            eta = dist / (math.hypot(drone.velocity.vx, drone.velocity.vy) + 1e-3)
            bid = Bid(cost=cost, drone_id=drone.drone_id, task_id=task.task_id, eta=eta)
            self.auction_manager.submit_bid(bid)
            bids.append(bid)
        winner = self.auction_manager.resolve(task.task_id)
        if winner:
            winning_drone = self.drones[winner.drone_id]
            winning_drone.assign_task(task)
            self._enqueue_alert(winning_drone, event)

    def _enqueue_alert(self, drone: DroneAgent, event: PerceptionEvent) -> None:
        packet = Packet(
            packet_id=f"alert-{event.event_id}",
            source=drone.drone_id,
            destination=self.base_station_id,
            priority="P0",
            payload={
                "event_id": event.event_id,
                "event": event.event_type,
                "severity": event.severity,
                "location": (event.location.x, event.location.y),
            },
            created_at=time.time(),
        )
        packet.path.append(drone.drone_id)
        drone.scheduler.enqueue(packet)
        drone.metrics.alerts_sent += 1
        self.storyline = {
            "survivor": {
                "id": event.event_id,
                "type": event.event_type,
                "severity": event.severity,
                "location": (event.location.x, event.location.y),
                "origin": drone.drone_id,
                "detected_at": time.time(),
                "delivered": False,
                "status": "detected",
                "path": [drone.drone_id],
            },
            "reconnects": {k: dict(v) for k, v in self.reconnect_tracker.items()},
        }

    async def _forward_packet(self, drone: DroneAgent, packet: Packet) -> None:
        if drone.drone_id == packet.destination:
            await self._deliver_packet(drone, packet)
            return
        candidates = await drone.neighbors()
        metrics = self._build_metrics_map(drone.drone_id, packet.destination, candidates)
        if not metrics:
            self._mark_isolated(drone)
            self._register_drop(drone, packet, reason="no-neighbors")
            return
        next_hop_id = drone.router.select(packet.destination, metrics)
        if not next_hop_id:
            next_hop_id = drone.baseline_router.select(packet.destination, metrics)
        if not next_hop_id or next_hop_id in packet.path:
            self._register_drop(drone, packet, reason="routing-loop")
            return
        selected_metrics = metrics[next_hop_id]
        success = self._transmit(drone.drone_id, next_hop_id, packet)
        next_metrics_map: Dict[str, RoutingMetrics] = {}
        if success:
            next_drone = self.drones[next_hop_id]
            next_neighbors = await next_drone.neighbors()
            next_metrics_map = self._build_metrics_map(next_hop_id, packet.destination, next_neighbors)
        reward = 1.0 if success else -1.0
        transition = Transition(
            destination=packet.destination,
            neighbor_id=next_hop_id,
            current_metrics=selected_metrics,
            reward=reward,
            next_candidates=next_metrics_map,
        )
        drone.router.update(transition)
        if success:
            if packet.priority == "P0" and self.storyline.get("survivor"):
                survivor_story = self.storyline["survivor"]  # type: ignore[index]
                if isinstance(survivor_story, dict):
                    survivor_story["path"] = list(packet.path)
                    survivor_story["status"] = "relaying"
                    self.storyline["survivor"] = survivor_story
            await self._forward_packet(self.drones[next_hop_id], packet)
        else:
            self._register_drop(drone, packet, reason="link-drop")

    def _transmit(self, src_id: str, dst_id: str, packet: Packet) -> bool:
        link_quality = self.compute_link_quality(src_id, dst_id)
        if link_quality <= 0:
            return False
        drop_chance = max(0.0, 1.0 - link_quality)
        self.drones[src_id].battery = max(0.05, self.drones[src_id].battery - 0.001)
        if random.random() < drop_chance:
            return False
        packet.hop_count += 1
        packet.path.append(dst_id)
        return True

    async def _deliver_packet(self, drone: DroneAgent, packet: Packet) -> None:
        latency = (time.time() - packet.created_at) * 1000.0
        drone.metrics.deliveries += 1
        drone.metrics.latency_sum += latency
        record = MessageRecord(
            packet_id=packet.packet_id,
            source=packet.source,
            destination=packet.destination,
            priority=packet.priority,
            hop_count=packet.hop_count,
            path=list(packet.path),
            delivered=True,
            latency_ms=latency,
            timestamp=time.time(),
        )
        self._log_message(record)
        if packet.priority == "P0":
            story = self.storyline.get("survivor")
            if isinstance(story, dict):
                payload_event = packet.payload.get("event_id") if isinstance(packet.payload, dict) else None
                if payload_event == story.get("id"):
                    story.update(
                        {
                            "delivered": True,
                            "arrival": time.time(),
                            "status": "delivered",
                            "path": list(packet.path),
                        }
                    )
                    self.storyline["survivor"] = story
            drone.clear_task()

    def _register_drop(self, drone: DroneAgent, packet: Packet, reason: str) -> None:
        drone.metrics.drops += 1
        record = MessageRecord(
            packet_id=packet.packet_id,
            source=packet.source,
            destination=packet.destination,
            priority=packet.priority,
            hop_count=packet.hop_count,
            path=list(packet.path),
            delivered=False,
            latency_ms=(time.time() - packet.created_at) * 1000.0,
            timestamp=time.time(),
        )
        self._log_message(record)
        if packet.priority == "P0":
            story = self.storyline.get("survivor")
            if isinstance(story, dict):
                story.update(
                    {
                        "status": f"drop:{reason}",
                        "path": list(packet.path),
                    }
                )
                self.storyline["survivor"] = story

    def _log_message(self, record: MessageRecord) -> None:
        self.message_log.append(record)
        if len(self.message_log) > 200:
            self.message_log = self.message_log[-200:]

    def _mark_isolated(self, drone: DroneAgent) -> None:
        if drone.lost_contact:
            return
        drone.lost_contact = True
        drone.status = "LINK LOST"
        base_position = self.drones[self.base_station_id].position
        drone.set_return_course(base_position)
        self.reconnect_tracker[drone.drone_id] = {
            "status": "returning",
            "started_at": time.time(),
        }
        self.storyline.setdefault("reconnects", {})
        if isinstance(self.storyline.get("reconnects"), dict):
            reconnects = self.storyline.get("reconnects")  # type: ignore[assignment]
            reconnects[drone.drone_id] = dict(self.reconnect_tracker[drone.drone_id])
            self.storyline["reconnects"] = reconnects
        survivor = self.storyline.get("survivor")
        if isinstance(survivor, dict) and survivor.get("status") != "delivered":
            survivor["status"] = "reconnecting"
            self.storyline["survivor"] = survivor

    def _clear_isolated(self, drone: DroneAgent) -> None:
        if not drone.lost_contact:
            return
        drone.lost_contact = False
        if drone.active_task:
            drone.status = f"TASK:{drone.active_task.task_type}"
        else:
            drone.status = "IDLE"
        entry = self.reconnect_tracker.get(drone.drone_id)
        if entry:
            entry.update({"status": "locked", "completed_at": time.time()})
        self.storyline.setdefault("reconnects", {})
        if isinstance(self.storyline.get("reconnects"), dict):
            reconnects = self.storyline.get("reconnects")  # type: ignore[assignment]
            reconnects[drone.drone_id] = dict(self.reconnect_tracker.get(drone.drone_id, entry or {}))
            self.storyline["reconnects"] = reconnects

    def compute_link_quality(self, src_id: str, dst_id: str) -> float:
        src = self.drones[src_id]
        dst = self.drones[dst_id]
        dist = distance(src.position, dst.position)
        if dist > self.config.link_range_m + self.config.link_dropoff_margin_m:
            return 0.0
        if dist <= self.config.link_range_m:
            return 0.9
        over = dist - self.config.link_range_m
        quality = max(0.0, 0.9 * (1 - over / self.config.link_dropoff_margin_m))
        return round(quality, 3)

    def _build_metrics_map(
        self,
        origin_id: str,
        destination_id: str,
        neighbors: Dict[str, NeighborEntry],
    ) -> Dict[str, RoutingMetrics]:
        result: Dict[str, RoutingMetrics] = {}
        for neighbor_id, entry in neighbors.items():
            if neighbor_id not in self.drones:
                continue
            link_quality = entry.link_quality
            queue_depth = sum(entry.beacon.queue_depths.values())
            hops_estimate = max(1, int(distance(self.drones[neighbor_id].position, self.drones[destination_id].position) / self.config.link_range_m))
            energy = self.drones[neighbor_id].battery
            delay_ms = (1.0 / max(link_quality, 0.1)) * 50
            result[neighbor_id] = RoutingMetrics(
                neighbor_id=neighbor_id,
                link_quality=link_quality,
                queue_depth=queue_depth,
                hops_estimate=hops_estimate,
                energy_level=energy,
                delay_ms=delay_ms,
            )
        if result:
            self._clear_isolated(self.drones[origin_id])
        return result

    async def _build_dashboard_snapshot(self) -> Dict[str, object]:
        drones_payload = []
        for drone in self.drones.values():
            neighbors = await drone.neighbors()
            drones_payload.append(
                {
                    "id": drone.drone_id,
                    "position": (drone.position.x, drone.position.y),
                    "battery": round(drone.battery, 2),
                    "status": drone.status,
                    "role": "gcs" if drone.drone_id == self.base_station_id else "drone",
                    "altitude": round(drone.altitude, 1),
                    "lost_contact": drone.lost_contact,
                    "queues": drone.scheduler.queue_depths(),
                    "neighbors": {
                        nid: {
                            "link": entry.link_quality,
                            "last_seen": entry.last_seen,
                        }
                        for nid, entry in neighbors.items()
                    },
                }
            )
        edges = []
        graph = nx.Graph()
        graph.add_nodes_from([drone.drone_id for drone in self.drones.values()])
        for source_id, drone in self.drones.items():
            neighbors = await drone.neighbors()
            for neighbor_id, entry in neighbors.items():
                if source_id < neighbor_id:
                    edges.append(
                        {
                            "source": source_id,
                            "target": neighbor_id,
                            "link_quality": entry.link_quality,
                        }
                    )
                graph.add_edge(source_id, neighbor_id, weight=entry.link_quality)
        total_deliveries = sum(d.metrics.deliveries for d in self.drones.values())
        total_drops = sum(d.metrics.drops for d in self.drones.values())
        avg_latency = 0.0
        if total_deliveries:
            avg_latency = sum(d.metrics.latency_sum for d in self.drones.values()) / total_deliveries
        avg_lqe = sum(edge["link_quality"] for edge in edges) / len(edges) if edges else 0.0
        traffic_rate = sum(msg.delivered for msg in self.message_log[-40:]) / max(1.0, self.config.dashboard_fps)
        diameter = 0
        for node in graph.nodes:
            lengths = nx.single_source_shortest_path_length(graph, node)
            if lengths:
                diameter = max(diameter, max(lengths.values()))
        kpis = {
            "delivered": total_deliveries,
            "drops": total_drops,
            "delivery_ratio": round(total_deliveries / (total_deliveries + total_drops + 1e-6), 3),
            "avg_latency_ms": round(avg_latency, 2),
            "alerts_sent": sum(d.metrics.alerts_sent for d in self.drones.values()),
            "components": nx.number_connected_components(graph) if graph.number_of_nodes() else 0,
            "avg_degree": round(sum(dict(graph.degree()).values()) / max(1, graph.number_of_nodes()), 2),
            "avg_lqe": round(avg_lqe * 100, 1),
            "traffic_per_s": round(traffic_rate, 2),
            "diameter": int(diameter),
        }
        return {
            "drones": drones_payload,
            "edges": edges,
            "messages": [record.__dict__ for record in self.message_log[-40:]],
            "kpis": kpis,
            "auctions": self.auction_manager.status_snapshot(),
            "range_m": self.config.link_range_m,
            "storyline": {
                **self.storyline,
                "reconnects": {k: dict(v) for k, v in self.reconnect_tracker.items()},
            },
        }

    async def run(self) -> None:
        await self.start()
        try:
            while self._running.is_set():
                await asyncio.sleep(1.0)
        finally:
            await self.stop()
