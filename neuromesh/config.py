"""Global configuration objects and constants for the Neuromesh prototype."""
from __future__ import annotations

from dataclasses import dataclass
from typing import Tuple


@dataclass(frozen=True)
class SimulationConfig:
    """Container for high-level simulation parameters."""

    drone_count: int = 6
    world_size: Tuple[int, int] = (1000, 1000)  # meters (x, y)
    tick_rate_hz: float = 5.0  # physics + scheduler tick
    beacon_interval_s: float = 1.0
    neighbor_timeout_s: float = 3.5
    qos_scheduler_interval_s: float = 0.2
    q_learning_alpha: float = 0.6
    q_learning_gamma: float = 0.7
    q_learning_epsilon: float = 0.25
    link_range_m: float = 450.0
    link_dropoff_margin_m: float = 150.0
    alert_generation_interval_s: Tuple[float, float] = (5.0, 12.0)
    hazard_generation_interval_s: Tuple[float, float] = (9.0, 14.0)
    socket_base_port: int = 20000
    dashboard_fps: float = 2.0  # how often to push updates to dashboard


DEFAULT_CONFIG = SimulationConfig()
