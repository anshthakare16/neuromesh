"""Flask + Socket.IO dashboard exposing the Neuromesh simulation."""
from __future__ import annotations

import asyncio
import threading
from pathlib import Path
from typing import Optional

from flask import Flask, render_template, request
from flask_socketio import SocketIO

from ..config import DEFAULT_CONFIG, SimulationConfig
from ..simulation import Simulator


class DashboardServer:
    """Launch the simulator and stream live telemetry to the web dashboard."""

    def __init__(self, config: SimulationConfig | None = None) -> None:
        self.config = config or DEFAULT_CONFIG
        self.simulator = Simulator(self.config)
        base_path = Path(__file__).resolve().parent
        self.app = Flask(
            __name__,
            template_folder=str(base_path / "templates"),
            static_folder=str(base_path / "static"),
        )
        self.socketio = SocketIO(self.app, async_mode="threading", cors_allowed_origins="*")
        self._sim_thread: Optional[threading.Thread] = None
        self._latest_snapshot: Optional[dict] = None
        self._control_state = {
            "status": "stopped",
            "speed": 1,
            "scenario": "qos",
            "routing": "q-learning",
        }
        self._register_routes()
        self.socketio.start_background_task(self._emit_loop)

    def _register_routes(self) -> None:
        @self.app.route("/")
        def index():
            return render_template("index.html")

        @self.socketio.on("connect")
        def _connect():
            if self._latest_snapshot is not None:
                self.socketio.emit("snapshot", self._latest_snapshot, to=request.sid)
            self.socketio.emit("control_ack", self._control_state, to=request.sid)

        @self.socketio.on("control")
        def _control(payload: dict | None = None) -> None:
            payload = payload or {}
            action = payload.get("action")
            ack: dict[str, object] = {
                "status": self._control_state.get("status", "stopped"),
                "message": "",
            }
            if action == "start":
                self._control_state["status"] = "running"
                ack.update(status="running", message="Simulation resumed")
            elif action == "pause":
                self._control_state["status"] = "paused"
                ack.update(status="paused", message="Simulation paused")
            elif action == "reset":
                self._control_state["status"] = "resetting"
                ack.update(status="resetting", message="Reset requested")
            elif action == "speed":
                speed = int(payload.get("speed", 1))
                self._control_state["speed"] = speed
                ack.update(message=f"Speed set to {speed}x")
            elif action == "scenario":
                scenario = str(payload.get("scenario", "qos"))
                self._control_state["scenario"] = scenario
                ack.update(message=f"Scenario → {scenario}")
            elif action == "routing":
                routing = str(payload.get("mode", "baseline"))
                self._control_state["routing"] = routing
                ack.update(message=f"Routing mode → {routing}")
            else:
                ack.update(message="Unknown control action")

            self.socketio.emit("control_ack", {**self._control_state, **ack})

    def start(self) -> None:
        if not self._sim_thread:
            self._sim_thread = threading.Thread(target=self._run_simulation, daemon=True)
            self._sim_thread.start()

    def _run_simulation(self) -> None:
        asyncio.run(self.simulator.run())

    def _emit_loop(self) -> None:
        while True:
            snapshot = self.simulator.dashboard_queue.get()
            self._latest_snapshot = snapshot
            self.socketio.emit("snapshot", snapshot)
            self.socketio.sleep(0)

    def run(self, host: str = "0.0.0.0", port: int = 8080) -> None:
        self.start()
        self.socketio.run(self.app, host=host, port=port, allow_unsafe_werkzeug=True)


def launch_dashboard(config: SimulationConfig | None = None) -> None:
    server = DashboardServer(config)
    server.run()
