"""Synthetic perception events for mission awareness."""
from __future__ import annotations

import asyncio
import random
from dataclasses import dataclass
from typing import Awaitable, Callable, Tuple

from .utils import Position


@dataclass
class PerceptionEvent:
    event_id: str
    event_type: str
    location: Position
    severity: int
    payload: dict
    created_at: float


EventCallback = Callable[[PerceptionEvent], Awaitable[None]]


class EventGenerator:
    """Generate synthetic victim and hazard events that drive P0 alerts."""

    def __init__(
        self,
        world_size: Tuple[int, int],
        victim_interval: Tuple[float, float],
        hazard_interval: Tuple[float, float],
        callback: EventCallback,
    ) -> None:
        self.world_size = world_size
        self.victim_interval = victim_interval
        self.hazard_interval = hazard_interval
        self.callback = callback
        self._task: asyncio.Task | None = None
        self._running = asyncio.Event()

    async def start(self) -> None:
        self._running.set()
        self._task = asyncio.create_task(self._run_loop(), name="event-generator")

    async def stop(self) -> None:
        self._running.clear()
        if self._task:
            await asyncio.wait({self._task})

    async def _run_loop(self) -> None:
        while self._running.is_set():
            await self._emit_event("victim", self.victim_interval)
            await self._emit_event("hazard", self.hazard_interval)

    async def _emit_event(self, event_type: str, interval_range: Tuple[float, float]) -> None:
        delay = random.uniform(*interval_range)
        await asyncio.sleep(delay)
        event = self._build_event(event_type)
        await self.callback(event)

    def _build_event(self, event_type: str) -> PerceptionEvent:
        width, height = self.world_size
        x = random.uniform(0, width)
        y = random.uniform(0, height)
        severity = random.randint(1, 3)
        loop = asyncio.get_running_loop()
        return PerceptionEvent(
            event_id=f"{event_type}-{random.randint(1000, 9999)}",
            event_type=event_type,
            location=Position(x=x, y=y),
            severity=severity,
            payload={"confidence": random.uniform(0.7, 0.99)},
            created_at=loop.time(),
        )
