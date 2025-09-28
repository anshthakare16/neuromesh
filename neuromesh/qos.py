"""QoS primitives: priority queues and schedulers for Neuromesh."""
from __future__ import annotations

import time
from collections import deque
from dataclasses import dataclass, field
from typing import Deque, Dict, List, Optional


PRIORITY_LEVELS = ("P0", "P1", "P2")


@dataclass
class Packet:
    packet_id: str
    source: str
    destination: str
    priority: str
    payload: Dict[str, object]
    created_at: float
    hop_count: int = 0
    path: List[str] = field(default_factory=list)


class PriorityQueueScheduler:
    """Strict priority scheduler with a leaky-bucket limiter for bulk data."""

    def __init__(self, bulk_rate_per_sec: float = 2.0) -> None:
        self.queues: Dict[str, Deque[Packet]] = {level: deque() for level in PRIORITY_LEVELS}
        self.bulk_rate_per_sec = bulk_rate_per_sec
        self._bulk_tokens = bulk_rate_per_sec
        self._last_refill = time.time()

    def enqueue(self, packet: Packet) -> None:
        if packet.priority not in self.queues:
            raise ValueError(f"Unknown priority {packet.priority}")
        self.queues[packet.priority].append(packet)

    def queue_depths(self) -> Dict[str, int]:
        return {level: len(queue) for level, queue in self.queues.items()}

    def dequeue(self) -> Optional[Packet]:
        self._refill_tokens()
        for level in ("P0", "P1"):
            if self.queues[level]:
                return self.queues[level].popleft()
        if not self.queues["P2"]:
            return None
        if self._bulk_tokens >= 1.0:
            self._bulk_tokens -= 1.0
            return self.queues["P2"].popleft()
        return None

    def _refill_tokens(self) -> None:
        now = time.time()
        elapsed = now - self._last_refill
        if elapsed <= 0:
            return
        self._last_refill = now
        self._bulk_tokens = min(
            self.bulk_rate_per_sec, self._bulk_tokens + elapsed * self.bulk_rate_per_sec
        )
