"""Neighbor discovery service implemented with asyncio and UDP sockets."""
from __future__ import annotations

import asyncio
import json
import socket
from dataclasses import dataclass, field
from typing import Dict, Iterable, Optional, Tuple

from .utils import now_ts, Position


@dataclass
class Beacon:
    drone_id: str
    position: Tuple[float, float]
    status: str
    battery: float
    queue_depths: Dict[str, int]
    timestamp: float

    def to_payload(self) -> bytes:
        return json.dumps(
            {
                "drone_id": self.drone_id,
                "position": self.position,
                "status": self.status,
                "battery": self.battery,
                "queue_depths": self.queue_depths,
                "timestamp": self.timestamp,
            }
        ).encode()

    @staticmethod
    def from_payload(payload: bytes) -> "Beacon":
        data = json.loads(payload.decode())
        return Beacon(
            drone_id=data["drone_id"],
            position=tuple(data["position"]),
            status=data["status"],
            battery=float(data["battery"]),
            queue_depths=dict(data["queue_depths"]),
            timestamp=float(data["timestamp"]),
        )


@dataclass
class NeighborEntry:
    beacon: Beacon
    link_quality: float
    last_seen: float = field(default_factory=now_ts)


class NeighborTable:
    """Thread-safe neighbor table updated by discovery responses."""

    def __init__(self, timeout_s: float) -> None:
        self._entries: Dict[str, NeighborEntry] = {}
        self._lock = asyncio.Lock()
        self.timeout_s = timeout_s

    async def update(self, beacon: Beacon, link_quality: float) -> None:
        async with self._lock:
            self._entries[beacon.drone_id] = NeighborEntry(
                beacon=beacon,
                link_quality=link_quality,
                last_seen=now_ts(),
            )

    async def prune(self) -> None:
        now = now_ts()
        async with self._lock:
            stale = [k for k, v in self._entries.items() if now - v.last_seen > self.timeout_s]
            for key in stale:
                self._entries.pop(key, None)

    async def snapshot(self) -> Dict[str, NeighborEntry]:
        async with self._lock:
            return dict(self._entries)


class BaseDiscoveryService:
    """Base class for discovery services handling beacon scheduling."""

    def __init__(
        self,
        drone_id: str,
        table: NeighborTable,
        beacon_interval_s: float,
    ) -> None:
        self.drone_id = drone_id
        self.table = table
        self.beacon_interval_s = beacon_interval_s
        self._beacon_task: Optional[asyncio.Task] = None
        self._running = asyncio.Event()

    async def start(self) -> None:
        self._running.set()
        self._beacon_task = asyncio.create_task(self._beacon_loop(), name=f"{self.drone_id}-beacon-loop")

    async def stop(self) -> None:
        self._running.clear()
        if self._beacon_task:
            await asyncio.wait({self._beacon_task})

    async def _beacon_loop(self) -> None:
        try:
            while self._running.is_set():
                await self.send_beacon()
                await asyncio.sleep(self.beacon_interval_s)
        except asyncio.CancelledError:
            raise

    async def send_beacon(self) -> None:
        raise NotImplementedError

    async def handle_beacon(self, beacon: Beacon, link_quality: float) -> None:
        await self.table.update(beacon, link_quality)


class UDPDiscoveryProtocol(asyncio.DatagramProtocol):
    """asyncio protocol to receive UDP beacons and feed them to the service."""

    def __init__(self, service: "UDPDiscoveryService") -> None:
        self.service = service

    def datagram_received(self, data: bytes, addr: Tuple[str, int]) -> None:
        if not data:
            return
        try:
            beacon = Beacon.from_payload(data)
        except (json.JSONDecodeError, KeyError, ValueError):
            return
        if beacon.drone_id == self.service.drone_id:
            return
        asyncio.create_task(self.service.handle_beacon(beacon, self.service.estimate_link_quality(addr)))


class UDPDiscoveryService(BaseDiscoveryService):
    """Discovery service that communicates over UDP sockets on localhost.

    The class binds to a UDP port per drone and periodically sends its beacon to a
    shared multicast/broadcast endpoint. For the prototype we default to localhost
    fan-out, but the endpoints can be configured to run on a LAN.
    """

    def __init__(
        self,
        drone_id: str,
        table: NeighborTable,
        beacon_interval_s: float,
        listen_port: int,
        broadcast_endpoints: Iterable[Tuple[str, int]],
        loop: Optional[asyncio.AbstractEventLoop] = None,
    ) -> None:
        super().__init__(drone_id, table, beacon_interval_s)
        self.loop = loop or asyncio.get_event_loop()
        self.listen_port = listen_port
        self.broadcast_endpoints = tuple(broadcast_endpoints)
        self.transport: Optional[asyncio.DatagramTransport] = None

    async def start(self) -> None:
        await super().start()
        listen = ("0.0.0.0", self.listen_port)
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        sock.bind(listen)
        transport, _ = await self.loop.create_datagram_endpoint(
            lambda: UDPDiscoveryProtocol(self), sock=sock
        )
        self.transport = transport

    async def stop(self) -> None:
        await super().stop()
        if self.transport:
            self.transport.close()

    async def send_beacon(self) -> None:
        if not self.transport:
            return
        beacon = self.build_beacon()
        payload = beacon.to_payload()
        for endpoint in self.broadcast_endpoints:
            self.transport.sendto(payload, endpoint)

    def build_beacon(self) -> Beacon:
        state = self.service_state_provider()
        return Beacon(
            drone_id=self.drone_id,
            position=state["position"],
            status=state.get("status", "OK"),
            battery=state.get("battery", 1.0),
            queue_depths=state.get("queue_depths", {}),
            timestamp=now_ts(),
        )

    def estimate_link_quality(self, _addr: Tuple[str, int]) -> float:
        return 1.0

    def service_state_provider(self) -> Dict[str, object]:
        raise NotImplementedError


class SimulatedDiscoveryService(BaseDiscoveryService):
    """Discovery service that interacts with the in-process simulator."""

    def __init__(
        self,
        drone_id: str,
        table: NeighborTable,
        beacon_interval_s: float,
        medium: "SimulatedMedium",
    ) -> None:
        super().__init__(drone_id, table, beacon_interval_s)
        self.medium = medium

    async def send_beacon(self) -> None:
        beacon = self.build_beacon()
        await self.medium.broadcast_beacon(beacon)

    def build_beacon(self) -> Beacon:
        state = self.medium.fetch_state(self.drone_id)
        return Beacon(
            drone_id=self.drone_id,
            position=state.position.to_tuple(),
            status=state.status,
            battery=state.battery,
            queue_depths=state.queue_depths,
            timestamp=now_ts(),
        )


class SimulatedMedium:
    """Interface a simulator must implement to feed discovery services."""

    async def broadcast_beacon(self, beacon: Beacon) -> None:
        raise NotImplementedError

    def fetch_state(self, drone_id: str):
        raise NotImplementedError
