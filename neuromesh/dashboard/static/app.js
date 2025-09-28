/* eslint-disable no-undef */
import { TopologyScene } from './topology_scene.js';

const clamp = (val, min, max) => Math.max(min, Math.min(max, val));
const priorityOrder = { P0: 0, HIGH: 0, CRIT: 0, P1: 1, MED: 1, P2: 2, LOW: 2 };
const priorityBadge = (p) => {
  const key = (p || 'P1').toUpperCase();
  if (key === 'P0' || key === 'HIGH' || key === 'CRIT') return 'p0';
  if (key === 'P2' || key === 'LOW') return 'p2';
  return 'p1';
};
const fmtTime = (ts) => new Date(ts).toLocaleTimeString();

class EventLog {
  constructor(container) {
    this.container = container;
  }

  addEntry(message, tone = 'info') {
    if (!this.container) return;
    const entry = document.createElement('div');
    entry.className = 'event-entry';
    const palette = {
      info: 'rgba(59,130,246,0.55)',
      success: 'rgba(22,163,74,0.65)',
      warn: 'rgba(234,179,8,0.7)',
      danger: 'rgba(220,38,38,0.75)',
    };
    entry.style.borderLeftColor = palette[tone] || palette.info;
    entry.innerHTML = `<time>${fmtTime(Date.now())}</time>${message}`;
    this.container.prepend(entry);
    const entries = this.container.querySelectorAll('.event-entry');
    if (entries.length > 60) entries[entries.length - 1].remove();
  }
}

class TopologyGraph {
  constructor(container, metaEl, bannerEl, bannerCountEl, storyPanel, eventLog) {
    this.scene = new TopologyScene(container);
    this.metaEl = metaEl;
    this.bannerEl = bannerEl;
    this.bannerCountEl = bannerCountEl;
    this.storyPanel = storyPanel;
    this.eventLog = eventLog;
    this.showPaths = true;
    this.currentStoryId = null;
    this.currentStoryStatus = null;
    this.reconnectStates = new Map();
  }

  update(topology) {
    this.scene.updateGraph(topology);
    const nodes = topology?.nodes?.length || 0;
    const edges = topology?.edges?.length || 0;
    const metrics = topology?.metrics || {};
    const avgLqe = metrics.avgLqe || 0;
    const traffic = metrics.avgTput || 0;
    if (this.metaEl) {
      this.metaEl.textContent = `Nodes ${nodes} • Links ${edges} • Avg LQE ${avgLqe.toFixed(0)}% • Traffic ${traffic.toFixed(1)}/s`;
    }
    if (this.bannerEl && this.bannerCountEl) {
      const components = metrics.components || 1;
      if (components > 1) {
        this.bannerEl.dataset.visible = 'true';
        this.bannerCountEl.textContent = components;
      } else {
        this.bannerEl.dataset.visible = 'false';
      }
    }
  }

  setShowRanges(show) {
    this.scene.setShowRanges(show);
  }

  setShowPaths(show) {
    this.showPaths = show;
    this.scene.setShowPaths(show);
  }

  animatePacket(packet) {
    if (!this.showPaths) return;
    this.scene.animatePacket(packet);
  }

  applyStoryline(storyline) {
    this.scene.applyStoryline(storyline);
    this.#updateStory(storyline);
  }

  #updateStory(storyline) {
    if (!this.storyPanel) return;
    if (!storyline || typeof storyline !== 'object' || !storyline.survivor) {
      this.storyPanel.innerHTML = '<strong>Patrolling disaster zone…</strong><div class="story-meta"><span>Last survivor detection: —</span><span>Relay path: —</span></div>';
      this.currentStoryId = null;
      this.currentStoryStatus = null;
      this.reconnectStates.clear();
      return;
    }

    const survivor = storyline.survivor;
    const reconnects = storyline.reconnects || {};
    const locationLabel = survivor.location ? survivor.location.map((v) => Math.round(v)).join(', ') : '—';
    const detectedAt = survivor.detected_at ? new Date(survivor.detected_at * 1000).toLocaleTimeString() : '—';
    const pathLabel = survivor.path && survivor.path.length ? survivor.path.join(' → ') : 'awaiting relay';
    const severity = survivor.severity ? `Severity ${survivor.severity}` : '';
    const status = survivor.status || 'pending';
    const reconnectText = Object.entries(reconnects)
      .map(([id, info]) => `${id}: ${info.status || 'returning'}`)
      .join(', ') || 'Links stable';

    this.storyPanel.innerHTML = `
      <strong>🚨 Survivor located near sector ${locationLabel}</strong>
      <div class="story-meta">
        <span>Detected by ${survivor.origin || '—'} at ${detectedAt}</span>
        <span>${severity}</span>
      </div>
      <div class="story-meta">
        <span>Relay path: ${pathLabel}</span>
        <span>Status: ${status}</span>
      </div>
      <div class="story-meta">
        <span>SLAM recovery: ${reconnectText}</span>
      </div>
    `;

    if (this.eventLog) {
      if (survivor.id && this.currentStoryId !== survivor.id) {
        this.eventLog.addEntry(`Survivor ${survivor.id} detected by ${survivor.origin}`, 'warn');
      } else if (survivor.id && status && this.currentStoryStatus !== status) {
        const tone = status === 'delivered' ? 'success' : status.startsWith('drop') ? 'danger' : status.includes('reconnect') ? 'warn' : 'info';
        this.eventLog.addEntry(`Survivor ${survivor.id} status → ${status}`, tone);
      }
      Object.entries(reconnects).forEach(([id, info]) => {
        const state = info.status || 'returning';
        if (this.reconnectStates.get(id) !== state) {
          const tone = state === 'locked' ? 'success' : 'warn';
          this.eventLog.addEntry(`SLAM update: ${id} ${state}`, tone);
          this.reconnectStates.set(id, state);
        }
      });
      const known = new Set(Object.keys(reconnects));
      this.reconnectStates.forEach((_, id) => {
        if (!known.has(id)) this.reconnectStates.delete(id);
      });
    }

    this.currentStoryId = survivor.id || this.currentStoryId;
    this.currentStoryStatus = status;
  }
}

class KPICharts {
  constructor() {
    this.historyLimit = 30;
    this.pdrChart = this.#buildPdrChart(document.getElementById('chart-pdr'));
    this.latencyP50Chart = this.#buildLatencyChart(document.getElementById('chart-latency-p50'), 'p50');
    this.latencyP95Chart = this.#buildLatencyChart(document.getElementById('chart-latency-p95'), 'p95');
    this.repairChart = this.#buildTrendChart(document.getElementById('chart-repair'), 'ms');
    this.diameterChart = this.#buildTrendChart(document.getElementById('chart-diameter'), 'hops');
  }

  update(snapshot) {
    if (!snapshot) return;
    const { timestamp, pdr, latency, repairTime, diameter } = snapshot;
    if (this.pdrChart && pdr) {
      this.pdrChart.data.datasets[0].data = [pdr.p0 ?? 0, pdr.p1 ?? 0, pdr.p2 ?? 0];
      this.pdrChart.update('none');
    }
    if (this.latencyP50Chart && latency?.p50) {
      this.#pushLatency(this.latencyP50Chart, latency.p50);
    }
    if (this.latencyP95Chart && latency?.p95) {
      this.#pushLatency(this.latencyP95Chart, latency.p95);
    }
    if (this.repairChart) {
      this.#pushTrend(this.repairChart, repairTime / 1000);
    }
    if (this.diameterChart) {
      this.#pushTrend(this.diameterChart, diameter);
    }
  }

  #buildPdrChart(ctx) {
    if (!ctx) return null;
    return new Chart(ctx, {
      type: 'bar',
      data: {
        labels: ['P0', 'P1', 'P2'],
        datasets: [
          {
            data: [0, 0, 0],
            backgroundColor: ['rgba(220,38,38,0.75)', 'rgba(14,165,233,0.7)', 'rgba(148,163,184,0.7)'],
            borderRadius: 6,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          y: {
            min: 0,
            max: 1,
            ticks: { callback: (v) => `${Math.round(v * 100)}%`, color: '#1f2937' },
            grid: { color: 'rgba(148,163,184,0.2)' },
          },
          x: { ticks: { color: '#1f2937' }, grid: { display: false } },
        },
      },
    });
  }

  #buildLatencyChart(ctx, label) {
    if (!ctx) return null;
    return new Chart(ctx, {
      type: 'line',
      data: {
        labels: [],
        datasets: [
          { label: 'P0', data: [], borderColor: '#dc2626', backgroundColor: 'rgba(220,38,38,0.18)', tension: 0.35, pointRadius: 0 },
          { label: 'P1', data: [], borderColor: '#0ea5e9', backgroundColor: 'rgba(14,165,233,0.18)', tension: 0.35, pointRadius: 0 },
          { label: 'P2', data: [], borderColor: '#94a3b8', backgroundColor: 'rgba(148,163,184,0.2)', tension: 0.35, pointRadius: 0 },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        plugins: {
          legend: { labels: { color: '#1f2937', boxWidth: 10 } },
          title: { display: false },
        },
        scales: {
          y: { grid: { color: 'rgba(148,163,184,0.2)' }, ticks: { color: '#1f2937' } },
          x: { display: false },
        },
      },
    });
  }

  #buildTrendChart(ctx, unit) {
    if (!ctx) return null;
    return new Chart(ctx, {
      type: 'line',
      data: {
        labels: [],
        datasets: [
          {
            data: [],
            borderColor: unit === 'hops' ? '#16a34a' : '#0ea5e9',
            backgroundColor: unit === 'hops' ? 'rgba(22,163,74,0.18)' : 'rgba(14,165,233,0.18)',
            tension: 0.32,
            pointRadius: 0,
            fill: true,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        plugins: { legend: { display: false } },
        scales: {
          y: { grid: { color: 'rgba(148,163,184,0.18)' }, ticks: { color: '#1f2937' } },
          x: { display: false },
        },
      },
    });
  }

  #pushLatency(chart, values) {
    chart.data.labels.push('');
    chart.data.datasets[0].data.push(values.p0 ?? 0);
    chart.data.datasets[1].data.push(values.p1 ?? 0);
    chart.data.datasets[2].data.push(values.p2 ?? 0);
    if (chart.data.labels.length > this.historyLimit) {
      chart.data.labels.shift();
      chart.data.datasets.forEach((ds) => ds.data.shift());
    }
    chart.update('none');
  }

  #pushTrend(chart, value) {
    chart.data.labels.push('');
    chart.data.datasets[0].data.push(Number.isFinite(value) ? value : 0);
    if (chart.data.labels.length > this.historyLimit) {
      chart.data.labels.shift();
      chart.data.datasets[0].data.shift();
    }
    chart.update('none');
  }
}

class TaskBoard {
  constructor(columns) {
    this.columns = columns;
    this.maxCardsPerColumn = 5; // cap number of visible cards
  }

  update(tasks) {
    // Clear existing columns
    Object.values(this.columns).forEach(({ list, empty }) => {
      if (list) list.innerHTML = '';
      if (empty) empty.style.display = 'block';
    });
    if (!Array.isArray(tasks) || tasks.length === 0) return;
    // Sort tasks globally
    const sorted = tasks.slice().sort((a, b) =>
      (priorityOrder[a.priority] ?? 1) - (priorityOrder[b.priority] ?? 1) ||
      (a.updatedAt || 0) - (b.updatedAt || 0)
    );
    // Group tasks by state
    const grouped = {};
    sorted.forEach(task => {
      const state = task.state || 'new';
      if (!grouped[state]) grouped[state] = [];
      grouped[state].push(task);
    });
    // Render each column with cap and summary
    Object.entries(this.columns).forEach(([state, { list, empty }]) => {
      const colTasks = grouped[state] || [];
      const visible = colTasks.slice(0, this.maxCardsPerColumn);
      visible.forEach(task => {
        // render card
        const card = document.createElement('div');
        card.className = 'task-card';
        const badgeClass = priorityBadge(task.priority);
        card.innerHTML = `
          <header>
            <span>${task.type}</span>
            <span class="badge ${badgeClass}">${task.priority}</span>
          </header>
          <footer>
            <span>${task.winner ? `→ ${task.winner}` : 'Unassigned'}</span>
            <span>${task.deadline || '—'}</span>
          </footer>
        `;
        list.appendChild(card);
      });
      if (visible.length > 0 && empty) empty.style.display = 'none';
      const extra = colTasks.length - this.maxCardsPerColumn;
      if (extra > 0) {
        const moreCard = document.createElement('div');
        moreCard.className = 'task-card summary';
        moreCard.textContent = `+${extra} more`;
        list.appendChild(moreCard);
        if (empty) empty.style.display = 'none';
      }
    });
  }
}

class DroneTable {
  constructor(bodyEl, emptyEl) {
    this.bodyEl = bodyEl;
    this.emptyEl = emptyEl;
  }

  update(drones) {
    if (!this.bodyEl) return;
    if (!drones || drones.length === 0) {
      this.bodyEl.innerHTML = '';
      if (this.emptyEl) this.emptyEl.style.display = 'block';
      return;
    }
    const rows = drones.map((drone) => {
      const batteryPct = Math.round((drone.battery ?? 0) * 100);
      let level = 'high';
      if (batteryPct < 35) level = 'low';
      else if (batteryPct < 65) level = 'medium';
      const queues = drone.queues || {};
      const queueStr = ['P0', 'P1', 'P2'].map((key) => queues[key] ?? 0).join(' | ');
      const statusChip = drone.status ? `<span class="status-chip" data-state="${drone.status}">${drone.status}</span>` : '';
      return `
        <tr>
          <td>${drone.id}</td>
          <td>${drone.role || 'Scout'} ${statusChip}</td>
          <td><span class="battery-pill" data-level="${level}">${batteryPct}%</span></td>
          <td>${drone.neighborCount ?? 0}</td>
          <td>${queueStr}</td>
        </tr>`;
    });
    this.bodyEl.innerHTML = rows.join('');
    if (this.emptyEl) this.emptyEl.style.display = 'none';
  }
}

class RecentMessages {
  constructor(listEl, emptyEl) {
    this.listEl = listEl;
    this.emptyEl = emptyEl;
  }

  update(messages) {
    if (!this.listEl) return;
    if (!messages || messages.length === 0) {
      this.listEl.innerHTML = '';
      if (this.emptyEl) this.emptyEl.style.display = 'block';
      return;
    }
    const items = messages
      .slice(-10)
      .reverse()
      .map((msg) => {
        const badgeClass = priorityBadge(msg.priority || msg.class);
        const delivered = msg.delivered ?? msg.status === 'delivered';
        const statusIcon = delivered ? '✔' : '✖';
        const statusColor = delivered ? 'var(--success)' : 'var(--danger)';
        const route = (msg.path || []).join(' → ') || `${msg.source} → ${msg.destination}`;
        return `
          <li class="message-item">
            <div style="display:flex;align-items:center;gap:0.6rem;">
              <span class="badge ${badgeClass}">${(msg.priority || msg.class || 'P1').toUpperCase()}</span>
              <strong>${msg.packet_id || msg.id}</strong>
            </div>
            <div style="display:flex;align-items:center;gap:0.65rem;">
              <span class="message-route" title="${route}">${route}</span>
              <span class="status-icon" style="color:${statusColor}">${statusIcon}</span>
            </div>
          </li>`;
      });
    this.listEl.innerHTML = items.join('');
    if (this.emptyEl) this.emptyEl.style.display = 'none';
  }
}

class Controls {
  constructor({ onAction, onSpeedChange, onScenarioChange, onRoutingChange, onTogglePaths, onToggleRanges, statusEl, log }) {
    this.onAction = onAction;
    this.onSpeedChange = onSpeedChange;
    this.onScenarioChange = onScenarioChange;
    this.onRoutingChange = onRoutingChange;
    this.onTogglePaths = onTogglePaths;
    this.onToggleRanges = onToggleRanges;
    this.statusEl = statusEl;
    this.log = log;
    this.speedLabel = document.getElementById('speed-label');
    this.#wire();
  }

  setStatus(text, tone = 'info') {
    if (!this.statusEl) return;
    const palette = {
      info: 'var(--muted-strong)',
      success: 'var(--success)',
      warn: 'var(--warning)',
      danger: 'var(--danger)',
    };
    this.statusEl.textContent = text;
    this.statusEl.style.color = palette[tone] || palette.info;
  }

  #wire() {
    document.querySelectorAll('[data-action]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const action = btn.dataset.action;
        this.onAction?.(action);
        this.log?.addEntry(`Control → ${action}`, action === 'reset' ? 'warn' : 'info');
      });
    });

    const speedSlider = document.getElementById('speed-slider');
    speedSlider?.addEventListener('input', (evt) => {
      const value = Number(evt.target.value);
      if (this.speedLabel) this.speedLabel.textContent = `${value}x`;
      this.onSpeedChange?.(value);
    });

    const scenario = document.getElementById('scenario-select');
    scenario?.addEventListener('change', (evt) => {
      this.onScenarioChange?.(evt.target.value);
    });

    document.querySelectorAll('input[name="routing-mode"]').forEach((radio) => {
      radio.addEventListener('change', (evt) => {
        if (evt.target.checked) this.onRoutingChange?.(evt.target.value);
      });
    });

    document.getElementById('toggle-paths')?.addEventListener('change', (evt) => this.onTogglePaths?.(evt.target.checked));
    document.getElementById('toggle-ranges')?.addEventListener('change', (evt) => this.onToggleRanges?.(evt.target.checked));
  }
}

class DashboardController {
  constructor() {
    this.eventLog = new EventLog(document.getElementById('event-log'));
    this.topology = new TopologyGraph(
      document.getElementById('topology-canvas'),
      document.getElementById('topology-meta'),
      document.getElementById('partition-banner'),
      document.getElementById('partition-count'),
      document.getElementById('topology-story'),
      this.eventLog
    );
    this.kpis = new KPICharts();
    this.taskBoard = new TaskBoard({
      new: { list: document.getElementById('tasks-new'), empty: document.querySelector('[data-target="tasks-new"]') },
      bidding: { list: document.getElementById('tasks-bidding'), empty: document.querySelector('[data-target="tasks-bidding"]') },
      assigned: { list: document.getElementById('tasks-assigned'), empty: document.querySelector('[data-target="tasks-assigned"]') },
      done: { list: document.getElementById('tasks-done'), empty: document.querySelector('[data-target="tasks-done"]') },
    });
    this.droneTable = new DroneTable(document.getElementById('drone-table'), document.getElementById('drones-empty'));
    this.recentMessages = new RecentMessages(document.getElementById('recent-messages'), document.getElementById('messages-empty'));

    this.controls = new Controls({
      onAction: (action) => this.emitControl(action),
      onSpeedChange: (speed) => this.emitControl('speed', { speed }),
      onScenarioChange: (scenario) => this.emitControl('scenario', { scenario }),
      onRoutingChange: (mode) => this.emitControl('routing', { mode }),
      onTogglePaths: (show) => this.topology.setShowPaths(show),
      onToggleRanges: (show) => this.topology.setShowRanges(show),
      statusEl: document.getElementById('sim-status'),
      log: this.eventLog,
    });

    this.socket = io();
    this.messageHistory = new Map();
    this.taskState = new Map();
    this.packetSeen = new Set();
    this.historyWindowMs = 90 * 1000;

    this.#wireSocket();
  }

  emitControl(action, payload = {}) {
    try {
      this.socket.emit('control', { action, ...payload });
    } catch (err) {
      console.warn('Failed to emit control', err);
    }
  }

  #wireSocket() {
    this.socket.on('connect', () => {
      this.controls.setStatus('Connected', 'success');
      this.eventLog.addEntry('Connected to simulator runtime', 'success');
    });

    this.socket.on('disconnect', () => {
      this.controls.setStatus('Disconnected', 'warn');
      this.eventLog.addEntry('Lost connection to simulator runtime', 'warn');
    });

    this.socket.on('control_ack', (ack) => {
      if (ack?.status) {
        const tone = ack.status === 'running' ? 'success' : ack.status === 'paused' ? 'warn' : 'info';
        this.controls.setStatus(ack.status.replace(/\b\w/g, (c) => c.toUpperCase()), tone);
      }
      if (ack?.message) {
        this.eventLog.addEntry(ack.message, 'info');
      }
    });

    this.socket.on('snapshot', (snapshot) => this.#handleSnapshot(snapshot));
    this.socket.on('topology', (topology) => this.topology.update(topology));
    this.socket.on('packet', (packet) => this.#handlePacket(packet));
    this.socket.on('kpis', (kpis) => this.kpis.update(kpis));
    this.socket.on('task_update', (task) => this.#handleTaskUpdate(task));
  }

  #handleSnapshot(snapshot) {
    if (!snapshot) return;
    const topology = this.#formatTopology(snapshot);
    this.topology.update(topology);
    this.topology.applyStoryline(snapshot.storyline || null);

    const drones = (snapshot.drones || []).map((drone) => ({
      id: drone.id,
      role: drone.role === 'gcs' ? 'GCS Link' : drone.role || 'Scout',
      status: drone.status,
      battery: drone.battery ?? 0,
      neighborCount: Object.keys(drone.neighbors || {}).length,
      queues: drone.queues || drone.scheduler || {},
    }));
    this.droneTable.update(drones);

    const newMessages = this.#ingestMessages(snapshot.messages || []);
    this.recentMessages.update(newMessages);
    newMessages.forEach((msg) => this.#handlePacket(msg));

    const tasks = this.#formatTasks(snapshot.auctions || {});
    this.taskState.clear();
    tasks.forEach((task) => this.taskState.set(task.task_id, task));
    this.taskBoard.update(Array.from(this.taskState.values()));

    const kpiSnapshot = this.#computeKpis(snapshot, topology);
    this.kpis.update(kpiSnapshot);
  }

  #handlePacket(packet) {
    if (!packet) return;
    const packetId = packet.packet_id || packet.id;
    if (!packetId || this.packetSeen.has(packetId)) return;
    this.packetSeen.add(packetId);
    if (this.packetSeen.size > 300) {
      const ids = Array.from(this.packetSeen).slice(-200);
      this.packetSeen = new Set(ids);
    }
    this.topology.animatePacket({
      id: packetId,
      class: packet.priority || packet.class || 'P1',
      path: packet.path || [],
      status: packet.delivered ? 'delivered' : packet.status || 'unknown',
    });
  }

  #handleTaskUpdate(task) {
    if (!task || !task.task_id) return;
    const existing = this.taskState.get(task.task_id) || {};
    const merged = {
      task_id: task.task_id,
      type: task.task_type || existing.type || 'Task',
      priority: (task.priority || existing.priority || 'MED').toUpperCase(),
      winner: task.winner || existing.winner,
      deadline: task.deadline || existing.deadline || '—',
      state: task.state || existing.state || 'assigned',
      updatedAt: Date.now(),
    };
    this.taskState.set(task.task_id, merged);
    if (merged.state === 'done') setTimeout(() => this.taskState.delete(task.task_id), 6000);
    this.taskBoard.update(Array.from(this.taskState.values()));
    this.eventLog.addEntry(`Task ${task.task_id} → ${merged.state}`, merged.state === 'done' ? 'success' : 'info');
  }

  #formatTopology(snapshot) {
    const throughput = this.#estimateThroughput(snapshot.messages || []);
    const nodes = (snapshot.drones || []).map((drone) => ({
      id: drone.id,
      label: drone.id,
      role: drone.role || (drone.id === 'drone_0' ? 'gcs' : 'drone'),
      battery: drone.battery ?? 0,
      altitude: drone.altitude ?? 60,
      status: drone.status,
      lost_contact: Boolean(drone.lost_contact),
      position: { x: drone.position?.[0], y: drone.position?.[1] },
      neighborCount: Object.keys(drone.neighbors || {}).length,
    }));
    const edges = (snapshot.edges || []).map((edge) => {
      const key = `${edge.source}::${edge.target}`;
      return {
        src: edge.source,
        dst: edge.target,
        lqe: edge.link_quality ?? edge.lqe ?? 0.4,
        tput: throughput.get(key) || throughput.get(`${edge.target}::${edge.source}`) || 0.1,
      };
    });
    const metrics = snapshot.kpis
      ? {
          avgLqe: snapshot.kpis.avg_lqe || 0,
          avgTput: snapshot.kpis.traffic_per_s || 0,
          components: snapshot.kpis.components || 1,
        }
      : { avgLqe: 0, avgTput: 0, components: 1 };
    return { nodes, edges, metrics, range: snapshot.range_m };
  }

  #ingestMessages(messages) {
    const now = Date.now();
    messages.forEach((msg) => {
      const id = msg.packet_id || msg.id;
      if (!id) return;
      const timestamp = (msg.timestamp || now / 1000) * 1000;
      this.messageHistory.set(id, { ...msg, timestamp });
    });
    const cutoff = now - this.historyWindowMs;
    [...this.messageHistory.entries()].forEach(([id, msg]) => {
      if ((msg.timestamp || now) < cutoff) this.messageHistory.delete(id);
    });
    return Array.from(this.messageHistory.values()).sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
  }

  #estimateThroughput(messages) {
    const counts = new Map();
    messages.forEach((msg) => {
      const path = msg.path || [];
      for (let i = 0; i < path.length - 1; i += 1) {
        const key = `${path[i]}::${path[i + 1]}`;
        counts.set(key, (counts.get(key) || 0) + 1);
      }
    });
    return counts;
  }

  #formatTasks(auctions) {
    return Object.values(auctions).map((auction) => {
      const bids = auction.bids || [];
      let state = 'new';
      if ((bids || []).length) state = 'bidding';
      if (auction.winner) state = 'assigned';
      if (auction.task?.metadata?.completed) state = 'done';
      return {
        task_id: auction.task.task_id,
        type: auction.task.task_type,
        priority: (auction.task.priority || 'MED').toUpperCase(),
        winner: auction.winner?.drone_id || null,
        deadline: auction.task.metadata?.deadline || '—',
        state,
        updatedAt: Date.now(),
      };
    });
  }

  #computeKpis(snapshot, topology) {
    const now = Date.now();
    const messages = Array.from(this.messageHistory.values()).filter((msg) => (msg.timestamp || now) >= now - this.historyWindowMs);
    const priorities = ['P0', 'P1', 'P2'];
    const totals = priorities.reduce((acc, p) => {
      acc[p] = { delivered: 0, total: 0, latencies: [] };
      return acc;
    }, {});
    messages.forEach((msg) => {
      const key = (msg.priority || msg.class || 'P2').toUpperCase();
      if (!totals[key]) return;
      totals[key].total += 1;
      if (msg.delivered) {
        totals[key].delivered += 1;
        if (Number.isFinite(msg.latency_ms)) totals[key].latencies.push(msg.latency_ms);
      }
    });
    const pdr = {
      p0: totals.P0.total ? totals.P0.delivered / totals.P0.total : 0,
      p1: totals.P1.total ? totals.P1.delivered / totals.P1.total : 0,
      p2: totals.P2.total ? totals.P2.delivered / totals.P2.total : 0,
    };
    const latency = {
      p50: {
        p0: this.#percentile(totals.P0.latencies, 0.5),
        p1: this.#percentile(totals.P1.latencies, 0.5),
        p2: this.#percentile(totals.P2.latencies, 0.5),
      },
      p95: {
        p0: this.#percentile(totals.P0.latencies, 0.95),
        p1: this.#percentile(totals.P1.latencies, 0.95),
        p2: this.#percentile(totals.P2.latencies, 0.95),
      },
    };
    const repairTime = snapshot.kpis?.route_repair_ms || this.#percentile([...totals.P0.latencies, ...totals.P1.latencies], 0.8);
    const diameter = topology.metrics?.diameter || 0;
    return {
      timestamp: now,
      pdr,
      latency,
      repairTime,
      diameter,
    };
  }

  #percentile(values, percentile) {
    if (!values || values.length === 0) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    const index = clamp(Math.floor((sorted.length - 1) * percentile), 0, sorted.length - 1);
    return sorted[index];
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new DashboardController();
});
