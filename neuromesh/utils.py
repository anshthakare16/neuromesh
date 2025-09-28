"""Utility helpers for the Neuromesh prototype."""
from __future__ import annotations

import math
import random
import time
from dataclasses import dataclass
from typing import Iterable, Tuple


@dataclass
class Position:
    x: float
    y: float

    def to_tuple(self) -> Tuple[float, float]:
        return (self.x, self.y)


@dataclass
class Velocity:
    vx: float
    vy: float


def distance(a: Position, b: Position) -> float:
    return math.hypot(a.x - b.x, a.y - b.y)


def jitter(value: float, span: float) -> float:
    return value + random.uniform(-span, span)


def now_ts() -> float:
    return time.time()


def normalize(values: Iterable[float]) -> Tuple[float, ...]:
    vals = tuple(values)
    total = sum(vals) or 1.0
    return tuple(v / total for v in vals)
