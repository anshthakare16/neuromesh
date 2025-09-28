"""Auction-based swarm coordination primitives."""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Dict, List, Optional

from .utils import Position


@dataclass
class Task:
    task_id: str
    task_type: str
    location: Position
    priority: str
    created_at: float
    metadata: Dict[str, object] = field(default_factory=dict)


@dataclass(order=True)
class Bid:
    cost: float
    drone_id: str = field(compare=False)
    task_id: str = field(compare=False)
    eta: float = field(default=0.0, compare=False)
    info: Dict[str, object] = field(default_factory=dict, compare=False)


@dataclass
class TaskAuction:
    task: Task
    bids: List[Bid] = field(default_factory=list)
    winner: Optional[Bid] = None
    round_number: int = 0


class AuctionManager:
    """Manage task auctions and re-auctions if winners fail."""

    def __init__(self) -> None:
        self._auctions: Dict[str, TaskAuction] = {}

    def announce_task(self, task: Task) -> TaskAuction:
        auction = TaskAuction(task=task)
        self._auctions[task.task_id] = auction
        return auction

    def submit_bid(self, bid: Bid) -> None:
        auction = self._auctions.get(bid.task_id)
        if not auction:
            raise KeyError(f"Unknown task {bid.task_id}")
        auction.bids.append(bid)

    def resolve(self, task_id: str) -> Optional[Bid]:
        auction = self._auctions.get(task_id)
        if not auction or not auction.bids:
            return None
        winner = min(auction.bids)
        auction.winner = winner
        return winner

    def mark_failed(self, task_id: str, reason: str) -> Optional[Bid]:
        auction = self._auctions.get(task_id)
        if not auction:
            return None
        if auction.winner:
            auction.bids = [bid for bid in auction.bids if bid.drone_id != auction.winner.drone_id]
        auction.winner = None
        if not auction.bids:
            return None
        winner = min(auction.bids)
        auction.winner = winner
        return winner

    def status_snapshot(self) -> Dict[str, Dict[str, object]]:
        snapshot: Dict[str, Dict[str, object]] = {}
        for task_id, auction in self._auctions.items():
            snapshot[task_id] = {
                "task": {
                    "task_id": auction.task.task_id,
                    "task_type": auction.task.task_type,
                    "location": auction.task.location.to_tuple(),
                    "priority": auction.task.priority,
                },
                "winner": (
                    {
                        "drone_id": auction.winner.drone_id,
                        "cost": round(auction.winner.cost, 3),
                        "eta": round(auction.winner.eta, 1),
                    }
                    if auction.winner
                    else None
                ),
                "bids": [
                    {
                        "drone_id": bid.drone_id,
                        "cost": round(bid.cost, 3),
                        "eta": round(bid.eta, 1),
                    }
                    for bid in auction.bids
                ],
                "round": auction.round_number,
            }
        return snapshot
