# Neuromesh Prototype

Software-only prototype for demonstrating resilient networking between disaster response drones. The simulation models neighbor discovery, multi-hop routing, QoS scheduling, swarm task auctions, and a live dashboard.

## Features

- **Neighbor discovery** via asyncio-based beaconing (UDP implementation plus simulated medium).
- **Routing** using baseline greedy selection and a tabular Q-learning agent implemented with NumPy.
- **QoS enforcement** with strict priorities and a leaky-bucket limiter for bulk data.
- **Swarm coordination** through an auction manager with automatic re-auctioning when winners fail.
- **Synthetic perception events** that trigger high-priority alerts and mission auctions.
- **Visualization** powered by Flask, Socket.IO, NetworkX metrics, and a Plotly topology view.

## Project Layout

```
neuromesh/
  config.py              # Global simulation defaults
  discovery.py           # Beacon formats, neighbor tables, asyncio UDP + simulated services
  routing/               # Baseline and Q-learning routers
  qos.py                 # Priority packet queues and scheduler
  coordination.py        # Auction data structures and manager
  events.py              # Random victim/hazard event generator
  simulation.py          # Drone agents, network medium, KPIs, dashboard snapshots
  dashboard/
    server.py            # Flask + Socket.IO integration and simulator bootstrap
    templates/index.html # Dashboard layout (Plotly + Bulma)
    static/app.js        # Client side rendering logic
run_dashboard.py         # Entry point to launch simulator + dashboard
requirements.txt         # Python dependencies
```

## Getting Started

1. Create and activate a Python 3.10+ environment.
2. Install dependencies:
   ```bash
   pip install -r requirements.txt
   ```
3. Launch the simulator and dashboard:
   ```bash
   python run_dashboard.py
   ```
4. Open a browser at `http://localhost:8080` to see the live mesh.

The interface shows the mesh topology, node status, QoS queues, recent messages, and task auctions. Hover over nodes to inspect battery levels and watch Q-learning adapt the forwarding paths as conditions change.

## Extending

- Adjust parameters in `neuromesh/config.py` to scale the number of drones or tweak radio characteristics.
- The `UDPDiscoveryService` in `neuromesh/discovery.py` can be used to broadcast beacons across real network interfaces if you want to split agents across processes or machines.
- Add additional packet types or learning features in `neuromesh/routing/q_learning.py` to experiment with reinforcement learning policies.

## License

Prototype code for internal demos. Customize before production use.
