"""Baseline routing policies for comparison against learning-based approaches."""
from __future__ import annotations

from dataclasses import dataclass
from typing import Dict, Optional, Tuple


@dataclass
class RoutingMetrics:
    neighbor_id: str
    link_quality: float
    queue_depth: int
    hops_estimate: int
    energy_level: float
    delay_ms: float


class GreedyLinkRouter:
    """Baseline router that prefers highest link quality followed by battery."""

    def select(self, destination: str, candidates: Dict[str, RoutingMetrics]) -> Optional[str]:
        if not candidates:
            return None
        scored = sorted(
            candidates.values(),
            key=lambda m: (
                -m.link_quality,
                m.queue_depth,
                m.delay_ms,
                -m.hops_estimate,
                -m.energy_level,
            ),
        )
        return scored[0].neighbor_id


class MinHopRouter:
    """Pick neighbor with the smallest hop estimate (fall back to greedy)."""

    def select(self, destination: str, candidates: Dict[str, RoutingMetrics]) -> Optional[str]:
        if not candidates:
            return None
        scored = sorted(
            candidates.values(), key=lambda m: (m.hops_estimate, -m.link_quality, m.delay_ms, m.queue_depth)
        )
        return scored[0].neighbor_id


BASELINES: Dict[str, Tuple[str, object]] = {
    "greedy": ("Greedy Link Quality", GreedyLinkRouter()),
    "minhop": ("Minimum Hop Count", MinHopRouter()),
}
