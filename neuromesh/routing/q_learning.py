"""Q-learning next-hop selection for the Neuromesh prototype."""
from __future__ import annotations

import random
from collections import defaultdict
from dataclasses import dataclass
from typing import DefaultDict, Dict, Optional, Tuple

import numpy as np

from .baseline import RoutingMetrics


@dataclass
class Transition:
    destination: str
    neighbor_id: str
    current_metrics: RoutingMetrics
    reward: float
    next_candidates: Dict[str, RoutingMetrics]


class QLearningRouter:
    """Simple tabular Q-learning router with epsilon-greedy exploration."""

    def __init__(self, alpha: float, gamma: float, epsilon: float) -> None:
        self.alpha = alpha
        self.gamma = gamma
        self.epsilon = epsilon
        self._table: DefaultDict[Tuple[str, str, Tuple[int, ...]], float] = defaultdict(float)

    def select(self, destination: str, candidates: Dict[str, RoutingMetrics]) -> Optional[str]:
        if not candidates:
            return None
        if random.random() < self.epsilon:
            return random.choice(list(candidates.keys()))
        q_vals = []
        neighbor_ids = []
        for metrics in candidates.values():
            neighbor_ids.append(metrics.neighbor_id)
            q_vals.append(self._table[(destination, metrics.neighbor_id, self._encode(metrics))])
        q_array = np.array(q_vals, dtype=float)
        best_index = int(np.argmax(q_array))
        return neighbor_ids[best_index]

    def update(self, transition: Transition) -> None:
        state_enc = self._encode(transition.current_metrics)
        key = (transition.destination, transition.neighbor_id, state_enc)
        future_value = 0.0
        if transition.next_candidates:
            future_value = float(
                np.max(
                    np.array(
                        [
                            self._table[(transition.destination, cand.neighbor_id, self._encode(cand))]
                            for cand in transition.next_candidates.values()
                        ],
                        dtype=float,
                    )
                )
            )
        old_value = self._table[key]
        self._table[key] = old_value + self.alpha * (
            transition.reward + self.gamma * future_value - old_value
        )

    def _encode(self, metrics: RoutingMetrics) -> Tuple[int, ...]:
        link_bucket = int(metrics.link_quality * 10)
        queue_bucket = min(metrics.queue_depth // 2, 5)
        hop_bucket = min(metrics.hops_estimate, 10)
        energy_bucket = int(metrics.energy_level * 10)
        delay_bucket = min(int(metrics.delay_ms // 20), 10)
        return (link_bucket, queue_bucket, hop_bucket, energy_bucket, delay_bucket)

    def table_snapshot(self) -> Dict[str, float]:
        return {str(key): value for key, value in self._table.items()}
