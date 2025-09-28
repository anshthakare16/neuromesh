// Color constants
const COLORS = {
  // Node role colors
  GCS_RING: '#6366f1',     // indigo
  DRONE_RING: '#0ea5e9',   // cyan
  NODE_BODY: '#ffffff',    // white
  NODE_SHADOW: 'rgba(0,0,0,0.1)',
  
  // Link quality colors
  LINK_HIGH: '#16a34a',    // green
  LINK_MED: '#f97316',     // orange  
  LINK_LOW: '#dc2626',     // red
  
  // Range colors
  RANGE_NORMAL: '#3b82f6', // blue
  RANGE_LOST: '#dc2626',   // red
  
  // Environment colors (reduced opacity)
  FLOOD_POOL: 'rgba(59, 130, 246, 0.08)', // subtle blue wash
  SAFE_ZONE: 'rgba(34, 197, 94, 0.1)',    // subtle green wash
  STRUCTURE: 'rgba(156, 163, 175, 0.35)', // softer grid highlights
  
  // Storyline colors
  SURVIVOR_STAR: '#fbbf24', // amber
  SURVIVOR_HALO: 'rgba(251, 191, 36, 0.3)',
  RELAY_PATH: '#f97316',   // orange
  RELAY_RING: 'rgba(249, 115, 22, 0.4)',
  
  // Status colors
  STATUS_NORMAL: '#374151', // gray-700
  STATUS_LOST: '#dc2626',   // red
  
  // Packet priorities
  PACKET_P0: '#dc2626',    // red (critical)
  PACKET_P1: '#0ea5e9',    // blue (medium)
  PACKET_P2: '#94a3b8',    // gray (low)
};

const WORLD_SIZE = 1000; // World coordinate system size
const MARGIN = 40;       // Margin around the SVG viewbox
const GCS_ANCHOR_DIMENSIONS = {
  padWidth: 64,
  padHeight: 6,
  padOffsetY: 18,
  baseWidth: 46,
  baseHeight: 24,
  mastHeight: 28,
};

export class TopologyScene {
  constructor(container) {
    this.container = container;
    this.topology = null;
    this.storyline = null;
    this.showRanges = false;
    this.showPaths = true;
    this.activePackets = new Map();
    this.animationFrameId = null;
    this.gcsAnchorWorld = { x: 90, y: 110 };
    
    // Create main SVG element
    this.svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.svg.style.width = '100%';
    this.svg.style.height = '100%';
    this.svg.style.background = "transparent";


    
    // Create layers (back to front)
    this.environmentLayer = this.createLayer('environment');
    this.storylineLayer = this.createLayer('storyline');  
    this.rangesLayer = this.createLayer('ranges');
    this.linksLayer = this.createLayer('links');
    this.packetsLayer = this.createLayer('packets');
    this.nodesLayer = this.createLayer('nodes');
    this.labelsLayer = this.createLayer('labels');
    
    // Append layers to SVG
    this.svg.appendChild(this.environmentLayer);
    this.svg.appendChild(this.storylineLayer);
    this.svg.appendChild(this.rangesLayer);
    this.svg.appendChild(this.linksLayer);
    this.svg.appendChild(this.packetsLayer);
    this.svg.appendChild(this.nodesLayer);
    this.svg.appendChild(this.labelsLayer);
    
    // Clear container and add SVG
    this.container.innerHTML = '';
    this.container.appendChild(this.svg);
    
    // Set up initial dimensions
    this.resize();
  }
  
  createLayer(className) {
    const layer = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    layer.setAttribute('class', className);
    return layer;
  }
  
  resize() {
    const rect = this.container.getBoundingClientRect();
    this.width = rect.width;
    this.height = rect.height;
    
    // Calculate scale to fit world with margins
    const availableWidth = this.width - 2 * MARGIN;
    const availableHeight = this.height - 2 * MARGIN;
    this.scale = Math.min(availableWidth / WORLD_SIZE, availableHeight / WORLD_SIZE);
    
    // Calculate offsets to center the world
    this.offsetX = MARGIN + (availableWidth - WORLD_SIZE * this.scale) / 2;
    this.offsetY = MARGIN + (availableHeight - WORLD_SIZE * this.scale) / 2;
    
    // Set SVG viewBox
    this.svg.setAttribute('viewBox', `0 0 ${this.width} ${this.height}`);
    
    // Rebuild environmental context to respect new scale
    this.initializeEnvironment();

    // Re-render current data if available
    if (this.topology) {
      this.updateGraph(this.topology);
    }
  }
  
  worldToScreen(worldX, worldY) {
    return {
      x: this.offsetX + worldX * this.scale,
      y: this.offsetY + worldY * this.scale
    };
  }

  isGroundStation(node) {
    return (node?.role || '').toLowerCase() === 'gcs';
  }
  
  initializeEnvironment() {
    // Clear environment layer
    this.environmentLayer.innerHTML = '';
    
    // Add flood pools - 2 large ellipses
    const pool1 = document.createElementNS('http://www.w3.org/2000/svg', 'ellipse');
    const pool1Pos = this.worldToScreen(250, 300);
    pool1.setAttribute('cx', pool1Pos.x);
    pool1.setAttribute('cy', pool1Pos.y);
    pool1.setAttribute('rx', 120 * this.scale);
    pool1.setAttribute('ry', 80 * this.scale);
    pool1.setAttribute('fill', COLORS.FLOOD_POOL);
    pool1.setAttribute('stroke', 'none');
    this.environmentLayer.appendChild(pool1);
    
    const pool2 = document.createElementNS('http://www.w3.org/2000/svg', 'ellipse');
    const pool2Pos = this.worldToScreen(750, 650);
    pool2.setAttribute('cx', pool2Pos.x);
    pool2.setAttribute('cy', pool2Pos.y);
    pool2.setAttribute('rx', 150 * this.scale);
    pool2.setAttribute('ry', 100 * this.scale);
    pool2.setAttribute('fill', COLORS.FLOOD_POOL);
    pool2.setAttribute('stroke', 'none');
    this.environmentLayer.appendChild(pool2);
    
    // Add safe zones - 3-4 green rounded rectangles
    const safeZones = [
      [160, 140, 120, 80],
      [780, 780, 130, 90]
    ];
    
    safeZones.forEach(([x, y, w, h]) => {
      const safeZone = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      const pos = this.worldToScreen(x, y);
      safeZone.setAttribute('x', pos.x);
      safeZone.setAttribute('y', pos.y);
      safeZone.setAttribute('width', w * this.scale);
      safeZone.setAttribute('height', h * this.scale);
      safeZone.setAttribute('rx', 8 * this.scale);
      safeZone.setAttribute('ry', 8 * this.scale);
      safeZone.setAttribute('fill', COLORS.SAFE_ZONE);
      safeZone.setAttribute('stroke', 'none');
      this.environmentLayer.appendChild(safeZone);
    });
    
    // Add structures - ~12 small gray blocks
    const structures = [
      [420, 260, 32],
      [660, 420, 40],
      [520, 680, 36],
      [320, 560, 28]
    ];
    
    structures.forEach(([x, y, size]) => {
      const structure = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      const pos = this.worldToScreen(x, y);
      structure.setAttribute('x', pos.x);
      structure.setAttribute('y', pos.y);
      structure.setAttribute('width', size * this.scale);
      structure.setAttribute('height', size * this.scale);
      structure.setAttribute('rx', 2 * this.scale);
      structure.setAttribute('ry', 2 * this.scale);
      structure.setAttribute('fill', COLORS.STRUCTURE);
      structure.setAttribute('stroke', 'none');
      this.environmentLayer.appendChild(structure);
    });

    // Static ground station icon
    this.drawGroundStationAnchor();
  }

  drawGroundStationAnchor() {
    if (!this.gcsAnchorWorld) return;

    const anchorGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    anchorGroup.setAttribute('class', 'ground-station-anchor');

    const anchorPos = this.worldToScreen(this.gcsAnchorWorld.x, this.gcsAnchorWorld.y);

    const padWidth = GCS_ANCHOR_DIMENSIONS.padWidth * this.scale;
    const padHeight = GCS_ANCHOR_DIMENSIONS.padHeight * this.scale;
    const pad = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    pad.setAttribute('x', anchorPos.x - padWidth / 2);
    pad.setAttribute('y', anchorPos.y + GCS_ANCHOR_DIMENSIONS.padOffsetY * this.scale);
    pad.setAttribute('width', padWidth);
    pad.setAttribute('height', padHeight);
    pad.setAttribute('rx', 3 * this.scale);
    pad.setAttribute('ry', 3 * this.scale);
    pad.setAttribute('fill', COLORS.STATUS_NORMAL);
    pad.setAttribute('opacity', '0.25');
    anchorGroup.appendChild(pad);

    const baseWidth = GCS_ANCHOR_DIMENSIONS.baseWidth * this.scale;
    const baseHeight = GCS_ANCHOR_DIMENSIONS.baseHeight * this.scale;
    const base = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    base.setAttribute('x', anchorPos.x - baseWidth / 2);
    base.setAttribute('y', anchorPos.y - baseHeight);
    base.setAttribute('width', baseWidth);
    base.setAttribute('height', baseHeight);
    base.setAttribute('rx', 6 * this.scale);
    base.setAttribute('ry', 6 * this.scale);
    base.setAttribute('fill', COLORS.NODE_BODY);
    base.setAttribute('stroke', COLORS.GCS_RING);
    base.setAttribute('stroke-width', 2);
    anchorGroup.appendChild(base);

    const insetWidth = baseWidth - 10 * this.scale;
    const insetHeight = baseHeight / 2;
    const inset = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    inset.setAttribute('x', anchorPos.x - insetWidth / 2);
    inset.setAttribute('y', anchorPos.y - baseHeight + 6 * this.scale);
    inset.setAttribute('width', insetWidth);
    inset.setAttribute('height', insetHeight);
    inset.setAttribute('rx', 3 * this.scale);
    inset.setAttribute('ry', 3 * this.scale);
    inset.setAttribute('fill', COLORS.GCS_RING);
    inset.setAttribute('opacity', '0.25');
    anchorGroup.appendChild(inset);

    const mastHeight = GCS_ANCHOR_DIMENSIONS.mastHeight * this.scale;
    const mastX = anchorPos.x + baseWidth * 0.22;
    const mast = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    mast.setAttribute('x1', mastX);
    mast.setAttribute('y1', anchorPos.y - baseHeight);
    mast.setAttribute('x2', mastX);
    mast.setAttribute('y2', anchorPos.y - baseHeight - mastHeight);
    mast.setAttribute('stroke', COLORS.GCS_RING);
    mast.setAttribute('stroke-width', 2);
    mast.setAttribute('stroke-linecap', 'round');
    anchorGroup.appendChild(mast);

    const dish = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    dish.setAttribute('cx', mastX);
    dish.setAttribute('cy', anchorPos.y - baseHeight - mastHeight);
    dish.setAttribute('r', 5 * this.scale);
    dish.setAttribute('fill', COLORS.GCS_RING);
    dish.setAttribute('opacity', '0.9');
    anchorGroup.appendChild(dish);

    const labelBg = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    labelBg.setAttribute('x', anchorPos.x - baseWidth / 2);
    labelBg.setAttribute('y', anchorPos.y - baseHeight - mastHeight - 10 * this.scale);
    labelBg.setAttribute('text-anchor', 'start');
    labelBg.setAttribute('font-family', 'Inter, sans-serif');
    labelBg.setAttribute('font-size', Math.max(9, 10 * this.scale) + 'px');
    labelBg.setAttribute('font-weight', '600');
    labelBg.setAttribute('fill', 'white');
    labelBg.setAttribute('stroke', 'white');
    labelBg.setAttribute('stroke-width', '3');
    labelBg.textContent = 'Ground Station';
    anchorGroup.appendChild(labelBg);

    const label = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    label.setAttribute('x', anchorPos.x - baseWidth / 2);
    label.setAttribute('y', anchorPos.y - baseHeight - mastHeight - 10 * this.scale);
    label.setAttribute('text-anchor', 'start');
    label.setAttribute('font-family', 'Inter, sans-serif');
    label.setAttribute('font-size', Math.max(9, 10 * this.scale) + 'px');
    label.setAttribute('font-weight', '600');
    label.setAttribute('fill', COLORS.GCS_RING);
    label.textContent = 'Ground Station';
    anchorGroup.appendChild(label);

    this.environmentLayer.appendChild(anchorGroup);
  }
  
  updateGraph(topology) {
    this.topology = topology;
    this.renderLinks();
    this.renderRanges();
    this.renderNodes();
    this.renderLabels();
  }
  
  renderLinks() {
    this.linksLayer.innerHTML = '';
    
    if (this.topology?.edges) {
      this.topology.edges.forEach(edge => {
        this.renderLink(edge);
      });
    }

    this.renderGroundStationConnection();
  }
  
  renderLink(edge) {
    const sourceNode = this.topology.nodes?.find(n => n.id === edge.src || n.id === edge.source);
    const targetNode = this.topology.nodes?.find(n => n.id === edge.dst || n.id === edge.target);
    
    if (!sourceNode || !targetNode) return;
    
    const sourcePos = this.worldToScreen(sourceNode.position.x || sourceNode.position[0], 
                                        sourceNode.position.y || sourceNode.position[1]);
    const targetPos = this.worldToScreen(targetNode.position.x || targetNode.position[0], 
                                        targetNode.position.y || targetNode.position[1]);
    
    // Link quality determines color
    const quality = edge.lqe || edge.link_quality || 0;
    let linkColor;
    if (quality > 0.7) linkColor = COLORS.LINK_HIGH;
    else if (quality > 0.4) linkColor = COLORS.LINK_MED;
    else linkColor = COLORS.LINK_LOW;
    
    // Throughput determines thickness (keep modest and scaled)
    const thickness = Math.max(1.5 * this.scale, Math.min(3 * this.scale, (1.5 + (edge.tput || 0) * 1) * this.scale));
    
    // Create link line
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line.setAttribute('x1', sourcePos.x);
    line.setAttribute('y1', sourcePos.y);
    line.setAttribute('x2', targetPos.x);
    line.setAttribute('y2', targetPos.y);
    line.setAttribute('stroke', linkColor);
    line.setAttribute('stroke-width', thickness);
    line.setAttribute('stroke-linecap', 'round');
    line.setAttribute('opacity', '0.7');
    this.linksLayer.appendChild(line);
    
    // Create arrowhead at target
    this.createArrowhead(sourcePos, targetPos, linkColor);
  }
  
  createArrowhead(sourcePos, targetPos, color) {
    const dx = targetPos.x - sourcePos.x;
    const dy = targetPos.y - sourcePos.y;
    const length = Math.sqrt(dx * dx + dy * dy);
    if (length === 0) return;
    
    const unitX = dx / length;
    const unitY = dy / length;
    
    // Position arrowhead near target node (offset by node radius + margin)
    const nodeRadius = 14 * this.scale;  // Slightly larger offset
    const arrowX = targetPos.x - unitX * nodeRadius;
    const arrowY = targetPos.y - unitY * nodeRadius;
    
    // Create arrowhead triangle (slightly larger)
    const arrowSize = 8 * this.scale;
    const perpX = -unitY * arrowSize;
    const perpY = unitX * arrowSize;
    
    const arrowPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    const pathData = `M ${arrowX} ${arrowY} L ${arrowX - unitX * arrowSize + perpX} ${arrowY - unitY * arrowSize + perpY} L ${arrowX - unitX * arrowSize - perpX} ${arrowY - unitY * arrowSize - perpY} Z`;
    arrowPath.setAttribute('d', pathData);
    arrowPath.setAttribute('fill', color);
    arrowPath.setAttribute('opacity', '0.8');
    this.linksLayer.appendChild(arrowPath);
  }

  renderGroundStationConnection() {
    if (!this.topology?.nodes || !this.gcsAnchorWorld) return;

    const groundNode = this.topology.nodes.find(node => this.isGroundStation(node));
    if (!groundNode) return;

    const nodePos = this.worldToScreen(
      groundNode.position.x || groundNode.position[0],
      groundNode.position.y || groundNode.position[1]
    );

    const anchorPos = this.worldToScreen(this.gcsAnchorWorld.x, this.gcsAnchorWorld.y);
    const baseWidth = GCS_ANCHOR_DIMENSIONS.baseWidth * this.scale;
    const mastHeight = GCS_ANCHOR_DIMENSIONS.mastHeight * this.scale;
    const baseHeight = GCS_ANCHOR_DIMENSIONS.baseHeight * this.scale;
    const contactPoint = {
      x: anchorPos.x + baseWidth * 0.22,
      y: anchorPos.y - baseHeight - mastHeight
    };

    const link = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    link.setAttribute('x1', nodePos.x);
    link.setAttribute('y1', nodePos.y);
    link.setAttribute('x2', contactPoint.x);
    link.setAttribute('y2', contactPoint.y);
    link.setAttribute('stroke', COLORS.GCS_RING);
    link.setAttribute('stroke-width', 2 * this.scale);
    link.setAttribute('stroke-dasharray', '10,6');
    link.setAttribute('opacity', '0.75');
    link.setAttribute('stroke-linecap', 'round');
    this.linksLayer.appendChild(link);

    const endpoint = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    endpoint.setAttribute('cx', contactPoint.x);
    endpoint.setAttribute('cy', contactPoint.y);
    endpoint.setAttribute('r', 3 * this.scale);
    endpoint.setAttribute('fill', COLORS.GCS_RING);
    endpoint.setAttribute('opacity', '0.85');
    this.linksLayer.appendChild(endpoint);
  }
  
  renderRanges() {
    this.rangesLayer.innerHTML = '';
    
    if (!this.showRanges || !this.topology?.nodes) return;
    
    const rangeRadius = (this.topology.range_m || this.topology.range || 200) * this.scale;
    
    this.topology.nodes.forEach(node => {
      if (this.isGroundStation(node)) return; // Skip GCS nodes
      
      const pos = this.worldToScreen(node.position.x || node.position[0], 
                                    node.position.y || node.position[1]);
      
      const range = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      range.setAttribute('cx', pos.x);
      range.setAttribute('cy', pos.y);
      range.setAttribute('r', rangeRadius);
      range.setAttribute('fill', 'none');
      range.setAttribute('stroke', node.lost_contact ? COLORS.RANGE_LOST : COLORS.RANGE_NORMAL);
      range.setAttribute('stroke-width', 1.5);
      range.setAttribute('stroke-dasharray', '6,3');
      range.setAttribute('opacity', '0.5');
      this.rangesLayer.appendChild(range);
    });
  }
  
  renderNodes() {
    this.nodesLayer.innerHTML = '';
    
    if (!this.topology?.nodes) return;
    
    this.topology.nodes.forEach(node => {
      this.renderNode(node);
    });
  }
  
  renderNode(node) {
    const pos = this.worldToScreen(node.position.x || node.position[0], 
                                  node.position.y || node.position[1]);
    if (this.isGroundStation(node)) {
      this.renderGroundStation(node, pos);
      return;
    }

    const nodeGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    nodeGroup.setAttribute('class', 'node');
    nodeGroup.setAttribute('data-id', node.id);
    
    // Shadow ellipse
    const shadow = document.createElementNS('http://www.w3.org/2000/svg', 'ellipse');
    shadow.setAttribute('cx', pos.x);
    shadow.setAttribute('cy', pos.y + 18 * this.scale);
    shadow.setAttribute('rx', 15 * this.scale);
    shadow.setAttribute('ry', 4 * this.scale);
    shadow.setAttribute('fill', COLORS.NODE_SHADOW);
    nodeGroup.appendChild(shadow);
    
    // Body circle  
    const body = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    body.setAttribute('cx', pos.x);
    body.setAttribute('cy', pos.y);
    body.setAttribute('r', 12 * this.scale);
    body.setAttribute('fill', COLORS.NODE_BODY);
    body.setAttribute('stroke', 'rgba(0,0,0,0.1)');
    body.setAttribute('stroke-width', 1);
    nodeGroup.appendChild(body);
    
    // Role-colored ring
    const ringColor = this.isGroundStation(node) ? COLORS.GCS_RING : COLORS.DRONE_RING;
    const lostColor = node.lost_contact ? COLORS.RANGE_LOST : ringColor;
    
    const ring = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    ring.setAttribute('cx', pos.x);
    ring.setAttribute('cy', pos.y);
    ring.setAttribute('r', 12 * this.scale);
    ring.setAttribute('fill', 'none');
    ring.setAttribute('stroke', lostColor);
    ring.setAttribute('stroke-width', 2);
    nodeGroup.appendChild(ring);
    
    // Heading triangle (pointing up by default)
    const headingSize = 4 * this.scale;
    const triangle = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    const trianglePath = `M ${pos.x} ${pos.y - headingSize} L ${pos.x - headingSize/2} ${pos.y + headingSize/2} L ${pos.x + headingSize/2} ${pos.y + headingSize/2} Z`;
    triangle.setAttribute('d', trianglePath);
    triangle.setAttribute('fill', lostColor);
    nodeGroup.appendChild(triangle);
    
    // Node ID text at center (with outline for better readability)
    const outlineText = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    outlineText.setAttribute('x', pos.x);
    outlineText.setAttribute('y', pos.y + 3 * this.scale);
    outlineText.setAttribute('text-anchor', 'middle');
    outlineText.setAttribute('font-family', 'Inter, sans-serif');
    outlineText.setAttribute('font-size', Math.max(9, 11 * this.scale) + 'px');
    outlineText.setAttribute('font-weight', '600');
    outlineText.setAttribute('fill', 'white');
    outlineText.setAttribute('stroke', 'white');
    outlineText.setAttribute('stroke-width', '2');
    outlineText.setAttribute('stroke-linejoin', 'round');
    outlineText.textContent = node.id.replace('drone_', '');
    nodeGroup.appendChild(outlineText);
    
    const idText = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    idText.setAttribute('x', pos.x);
    idText.setAttribute('y', pos.y + 3 * this.scale);
    idText.setAttribute('text-anchor', 'middle');
    idText.setAttribute('font-family', 'Inter, sans-serif');
    idText.setAttribute('font-size', Math.max(9, 11 * this.scale) + 'px');
    idText.setAttribute('font-weight', '600');
    idText.setAttribute('fill', 'rgba(0,0,0,0.8)');
    idText.textContent = node.id.replace('drone_', '');
    nodeGroup.appendChild(idText);
    
    this.nodesLayer.appendChild(nodeGroup);
  }

  renderGroundStation(node, pos) {
    const nodeGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    nodeGroup.setAttribute('class', 'node ground-station');
    nodeGroup.setAttribute('data-id', node.id);

    const shadow = document.createElementNS('http://www.w3.org/2000/svg', 'ellipse');
    shadow.setAttribute('cx', pos.x);
    shadow.setAttribute('cy', pos.y + 6 * this.scale);
    shadow.setAttribute('rx', 24 * this.scale);
    shadow.setAttribute('ry', 6 * this.scale);
    shadow.setAttribute('fill', COLORS.NODE_SHADOW);
    shadow.setAttribute('opacity', '0.5');
    nodeGroup.appendChild(shadow);

    const platformWidth = 44 * this.scale;
    const platformHeight = 6 * this.scale;
    const platform = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    platform.setAttribute('x', pos.x - platformWidth / 2);
    platform.setAttribute('y', pos.y - platformHeight);
    platform.setAttribute('width', platformWidth);
    platform.setAttribute('height', platformHeight);
    platform.setAttribute('rx', 3 * this.scale);
    platform.setAttribute('ry', 3 * this.scale);
    platform.setAttribute('fill', COLORS.STATUS_NORMAL);
    platform.setAttribute('opacity', '0.9');
    nodeGroup.appendChild(platform);

    const baseWidth = 32 * this.scale;
    const baseHeight = 20 * this.scale;
    const base = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    base.setAttribute('x', pos.x - baseWidth / 2);
    base.setAttribute('y', pos.y - platformHeight - baseHeight);
    base.setAttribute('width', baseWidth);
    base.setAttribute('height', baseHeight);
    base.setAttribute('rx', 4 * this.scale);
    base.setAttribute('ry', 4 * this.scale);
    base.setAttribute('fill', COLORS.NODE_BODY);
    base.setAttribute('stroke', COLORS.GCS_RING);
    base.setAttribute('stroke-width', 2);
    nodeGroup.appendChild(base);

    const stripe = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    stripe.setAttribute('x', pos.x - baseWidth / 2 + 3 * this.scale);
    stripe.setAttribute('y', pos.y - platformHeight - baseHeight + 6 * this.scale);
    stripe.setAttribute('width', baseWidth - 6 * this.scale);
    stripe.setAttribute('height', 4 * this.scale);
    stripe.setAttribute('fill', COLORS.GCS_RING);
    stripe.setAttribute('opacity', 0.85);
    nodeGroup.appendChild(stripe);

    const mastHeight = 18 * this.scale;
    const mast = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    mast.setAttribute('x1', pos.x);
    mast.setAttribute('y1', pos.y - platformHeight - baseHeight);
    mast.setAttribute('x2', pos.x);
    mast.setAttribute('y2', pos.y - platformHeight - baseHeight - mastHeight);
    mast.setAttribute('stroke', COLORS.GCS_RING);
    mast.setAttribute('stroke-width', 2);
    mast.setAttribute('stroke-linecap', 'round');
    nodeGroup.appendChild(mast);

    const beacon = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    beacon.setAttribute('cx', pos.x);
    beacon.setAttribute('cy', pos.y - platformHeight - baseHeight - mastHeight);
    beacon.setAttribute('r', 4 * this.scale);
    beacon.setAttribute('fill', COLORS.GCS_RING);
    nodeGroup.appendChild(beacon);

    const idText = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    idText.setAttribute('x', pos.x);
    idText.setAttribute('y', pos.y - platformHeight - baseHeight / 2 - 2 * this.scale);
    idText.setAttribute('text-anchor', 'middle');
    idText.setAttribute('font-family', 'Inter, sans-serif');
    idText.setAttribute('font-size', Math.max(7, 9 * this.scale) + 'px');
    idText.setAttribute('font-weight', '600');
    idText.setAttribute('fill', COLORS.STATUS_NORMAL);

    const topLine = document.createElementNS('http://www.w3.org/2000/svg', 'tspan');
    topLine.setAttribute('x', pos.x);
    topLine.setAttribute('dy', '0');
    topLine.textContent = 'GCS';
    idText.appendChild(topLine);

    const bottomLine = document.createElementNS('http://www.w3.org/2000/svg', 'tspan');
    bottomLine.setAttribute('x', pos.x);
    bottomLine.setAttribute('dy', `${9 * this.scale}`);
    bottomLine.textContent = 'Link';
    idText.appendChild(bottomLine);

    nodeGroup.appendChild(idText);

    this.nodesLayer.appendChild(nodeGroup);
  }
  
  renderLabels() {
    this.labelsLayer.innerHTML = '';
    
    if (!this.topology?.nodes) return;
    
    this.topology.nodes.forEach(node => {
      this.renderNodeLabels(node);
    });
  }
  
  renderNodeLabels(node) {
    const pos = this.worldToScreen(node.position.x || node.position[0], 
                                  node.position.y || node.position[1]);
    
    const labelGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    labelGroup.setAttribute('class', 'node-labels');
    
    const fontSize = Math.max(10, 11 * this.scale);
    
    // Helper function to create text with outline for better readability
    const createTextWithOutline = (x, y, anchor, content, color = COLORS.STATUS_NORMAL) => {
      // Background/outline text
      const outlineText = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      outlineText.setAttribute('x', x);
      outlineText.setAttribute('y', y);
      outlineText.setAttribute('text-anchor', anchor);
      outlineText.setAttribute('font-family', 'Inter, sans-serif');
      outlineText.setAttribute('font-size', fontSize + 'px');
      outlineText.setAttribute('font-weight', '500');
      outlineText.setAttribute('fill', 'white');
      outlineText.setAttribute('stroke', 'white');
      outlineText.setAttribute('stroke-width', '2.5');
      outlineText.setAttribute('stroke-linejoin', 'round');
      outlineText.textContent = content;
      labelGroup.appendChild(outlineText);
      
      // Foreground text
      const foregroundText = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      foregroundText.setAttribute('x', x);
      foregroundText.setAttribute('y', y);
      foregroundText.setAttribute('text-anchor', anchor);
      foregroundText.setAttribute('font-family', 'Inter, sans-serif');
      foregroundText.setAttribute('font-size', fontSize + 'px');
      foregroundText.setAttribute('font-weight', '500');
      foregroundText.setAttribute('fill', color);
      foregroundText.textContent = content;
      labelGroup.appendChild(foregroundText);
    };

    if (this.isGroundStation(node)) {
      const statusColor = node.lost_contact ? COLORS.STATUS_LOST : COLORS.STATUS_NORMAL;
      createTextWithOutline(pos.x, pos.y - 32 * this.scale, 'middle', 'GCS Link', COLORS.GCS_RING);
      const statusText = node.lost_contact ? 'Link lost' : (node.status || 'Connected');
      createTextWithOutline(pos.x, pos.y + 26 * this.scale, 'middle', statusText, statusColor);
      this.labelsLayer.appendChild(labelGroup);
      return;
    }

    const nodeRadius = 12 * this.scale;
    
    const batteryPct = Math.round((node.battery || 0) * 100);
    const metricsLabel = `${Math.round(node.altitude || 60)} m • ${batteryPct}%`;
    createTextWithOutline(pos.x, pos.y - nodeRadius - 10 * this.scale, 'middle', metricsLabel);

    // Status below node with softer offset
    const statusColor = node.lost_contact ? COLORS.STATUS_LOST : COLORS.STATUS_NORMAL;
    createTextWithOutline(pos.x, pos.y + nodeRadius + 14 * this.scale, 'middle', 
                         node.status || 'IDLE', statusColor);
    
    this.labelsLayer.appendChild(labelGroup);
  }
  
  setShowRanges(show) {
    this.showRanges = show;
    this.renderRanges();
  }
  
  setShowPaths(show) {
    this.showPaths = show;
    // Packet animations respect this flag in animatePacket
  }
  
  animatePacket(packet) {
    if (!this.showPaths || !packet?.path?.length) return;
    
    const packetId = packet.id || packet.packet_id || Date.now().toString();
    if (this.activePackets.has(packetId)) return;
    if (this.activePackets.size >= 20) return;
    
    // Determine packet color by priority
    let packetColor;
    const priority = (packet.priority || packet.class || 'P1').toUpperCase();
    if (priority === 'P0' || priority === 'HIGH' || priority === 'CRIT') {
      packetColor = COLORS.PACKET_P0;
    } else if (priority === 'P2' || priority === 'LOW') {
      packetColor = COLORS.PACKET_P2;
    } else {
      packetColor = COLORS.PACKET_P1;
    }
    
    // Speed by priority (P0 fastest, P1 medium, P2 slowest)
    let speed;
    if (priority === 'P0' || priority === 'HIGH' || priority === 'CRIT') {
      speed = 300; // pixels per second
    } else if (priority === 'P2' || priority === 'LOW') {
      speed = 100;
    } else {
      speed = 200;
    }
    
    // Create packet element (slightly larger and more visible)
    const packetElement = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    packetElement.setAttribute('r', 3 * this.scale);
    packetElement.setAttribute('fill', packetColor);
    packetElement.setAttribute('opacity', '0.8');
    
    // Add glow effect with filter
    const glowFilter = document.createElementNS('http://www.w3.org/2000/svg', 'filter');
    const filterId = 'glow-' + Date.now() + '-' + Math.random().toString(36).substr(2, 9);
    glowFilter.setAttribute('id', filterId);
    const feGaussianBlur = document.createElementNS('http://www.w3.org/2000/svg', 'feGaussianBlur');
    feGaussianBlur.setAttribute('stdDeviation', '2');
    feGaussianBlur.setAttribute('result', 'coloredBlur');
    const feMerge = document.createElementNS('http://www.w3.org/2000/svg', 'feMerge');
    const feMergeNode1 = document.createElementNS('http://www.w3.org/2000/svg', 'feMergeNode');
    feMergeNode1.setAttribute('in', 'coloredBlur');
    const feMergeNode2 = document.createElementNS('http://www.w3.org/2000/svg', 'feMergeNode');
    feMergeNode2.setAttribute('in', 'SourceGraphic');
    feMerge.appendChild(feMergeNode1);
    feMerge.appendChild(feMergeNode2);
    glowFilter.appendChild(feGaussianBlur);
    glowFilter.appendChild(feMerge);
    
    // Add filter to defs (create defs if it doesn't exist)
    let defs = this.svg.querySelector('defs');
    if (!defs) {
      defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
      this.svg.appendChild(defs);
    }
    defs.appendChild(glowFilter);
    
    packetElement.setAttribute('filter', `url(#${filterId})`);
    this.packetsLayer.appendChild(packetElement);
    
    // Build path coordinates
    const pathCoords = [];
    for (const nodeId of packet.path) {
      const node = this.topology?.nodes?.find(n => n.id === nodeId);
      if (node) {
        pathCoords.push(this.worldToScreen(
          node.position.x || node.position[0],
          node.position.y || node.position[1]
        ));
      }
    }
    
    if (pathCoords.length < 2) {
      this.packetsLayer.removeChild(packetElement);
      return;
    }
    
    // Start animation
    const animation = {
      element: packetElement,
      path: pathCoords,
      startTime: performance.now(),
      speed: speed
    };
    
    this.activePackets.set(packetId, animation);
    
    // Start animation loop if not running
    if (!this.animationFrameId) {
      this.animatePackets();
    }
  }
  
  animatePackets() {
    const now = performance.now();
    
    this.activePackets.forEach((animation, packetId) => {
      const elapsed = now - animation.startTime;
      const path = animation.path;
      
      // Calculate total path distance
      let totalDistance = 0;
      for (let i = 0; i < path.length - 1; i++) {
        const dx = path[i + 1].x - path[i].x;
        const dy = path[i + 1].y - path[i].y;
        totalDistance += Math.sqrt(dx * dx + dy * dy);
      }
      
      const totalTime = totalDistance / animation.speed * 1000; // Convert to ms
      const progress = Math.min(elapsed / totalTime, 1);
      
      if (progress >= 1) {
        // Animation complete, remove packet
        this.packetsLayer.removeChild(animation.element);
        this.activePackets.delete(packetId);
        return;
      }
      
      // Find current position along path
      const targetDistance = progress * totalDistance;
      let currentDistance = 0;
      let currentPos = path[0];
      
      for (let i = 0; i < path.length - 1; i++) {
        const segmentStart = path[i];
        const segmentEnd = path[i + 1];
        const dx = segmentEnd.x - segmentStart.x;
        const dy = segmentEnd.y - segmentStart.y;
        const segmentLength = Math.sqrt(dx * dx + dy * dy);
        
        if (currentDistance + segmentLength >= targetDistance) {
          // Position is within this segment
          const segmentProgress = (targetDistance - currentDistance) / segmentLength;
          currentPos = {
            x: segmentStart.x + dx * segmentProgress,
            y: segmentStart.y + dy * segmentProgress
          };
          break;
        }
        
        currentDistance += segmentLength;
      }
      
      // Update packet position
      animation.element.setAttribute('cx', currentPos.x);
      animation.element.setAttribute('cy', currentPos.y);
    });
    
    // Continue animation if there are active packets
    if (this.activePackets.size > 0) {
      this.animationFrameId = requestAnimationFrame(() => this.animatePackets());
    } else {
      this.animationFrameId = null;
    }
  }
  
  applyStoryline(storyline) {
    this.storyline = storyline;
    this.renderStoryline();
  }
  
  renderStoryline() {
    this.storylineLayer.innerHTML = '';
    
    if (!this.storyline?.survivor) return;
    
    const survivor = this.storyline.survivor;
    
    // Survivor star and halo
    if (survivor.location) {
      const survivorPos = this.worldToScreen(survivor.location[0], survivor.location[1]);
      
      // Halo (much more subtle)
      const halo = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      halo.setAttribute('cx', survivorPos.x);
      halo.setAttribute('cy', survivorPos.y);
      halo.setAttribute('r', 18 * this.scale);
      halo.setAttribute('fill', 'none');
      halo.setAttribute('stroke', COLORS.SURVIVOR_STAR);
      halo.setAttribute('stroke-width', '2');
      halo.setAttribute('stroke-dasharray', '3,2');
      halo.setAttribute('opacity', '0.4');
      this.storylineLayer.appendChild(halo);
      
      // Star shape
      const starSize = 8 * this.scale;
      const star = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      const starPath = this.createStarPath(survivorPos.x, survivorPos.y, starSize);
      star.setAttribute('d', starPath);
      star.setAttribute('fill', COLORS.SURVIVOR_STAR);
      star.setAttribute('stroke', 'rgba(0,0,0,0.3)');
      star.setAttribute('stroke-width', 1);
      this.storylineLayer.appendChild(star);
    }
    
    // Relay path
    if (survivor.path && survivor.path.length > 1) {
      const pathCoords = [];
      for (const nodeId of survivor.path) {
        const node = this.topology?.nodes?.find(n => n.id === nodeId);
        if (node) {
          pathCoords.push(this.worldToScreen(
            node.position.x || node.position[0],
            node.position.y || node.position[1]
          ));
        }
      }
      
      // Draw dashed path
      if (pathCoords.length > 1) {
        for (let i = 0; i < pathCoords.length - 1; i++) {
          const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
          line.setAttribute('x1', pathCoords[i].x);
          line.setAttribute('y1', pathCoords[i].y);
          line.setAttribute('x2', pathCoords[i + 1].x);
          line.setAttribute('y2', pathCoords[i + 1].y);
          line.setAttribute('stroke', COLORS.RELAY_PATH);
          line.setAttribute('stroke-width', 2);
          line.setAttribute('stroke-dasharray', '8,4');
          line.setAttribute('opacity', '0.6');
          this.storylineLayer.appendChild(line);
        }
      }
      
      // Draw relay node rings and labels
      survivor.path.forEach((nodeId, index) => {
        if (index === 0) return; // Skip origin node
        
        const node = this.topology?.nodes?.find(n => n.id === nodeId);
        if (!node) return;
        
        const pos = this.worldToScreen(
          node.position.x || node.position[0],
          node.position.y || node.position[1]
        );
        
        // Relay ring (more subtle)
        const ring = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        ring.setAttribute('cx', pos.x);
        ring.setAttribute('cy', pos.y);
        ring.setAttribute('r', 18 * this.scale);
        ring.setAttribute('fill', 'none');
        ring.setAttribute('stroke', COLORS.RELAY_PATH);
        ring.setAttribute('stroke-width', 1);
        ring.setAttribute('stroke-dasharray', '4,3');
        ring.setAttribute('opacity', '0.5');
        this.storylineLayer.appendChild(ring);
        
        // "Relay node" label (smaller and better positioned)
        const labelBg = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        labelBg.setAttribute('x', pos.x);
        labelBg.setAttribute('y', pos.y - 26 * this.scale);
        labelBg.setAttribute('text-anchor', 'middle');
        labelBg.setAttribute('font-family', 'Inter, sans-serif');
        labelBg.setAttribute('font-size', Math.max(7, 8 * this.scale) + 'px');
        labelBg.setAttribute('fill', 'white');
        labelBg.setAttribute('stroke', 'white');
        labelBg.setAttribute('stroke-width', '2');
        labelBg.setAttribute('stroke-linejoin', 'round');
        labelBg.setAttribute('font-weight', '500');
        labelBg.textContent = 'Relay';
        this.storylineLayer.appendChild(labelBg);
        
        const label = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        label.setAttribute('x', pos.x);
        label.setAttribute('y', pos.y - 26 * this.scale);
        label.setAttribute('text-anchor', 'middle');
        label.setAttribute('font-family', 'Inter, sans-serif');
        label.setAttribute('font-size', Math.max(7, 8 * this.scale) + 'px');
        label.setAttribute('fill', COLORS.RELAY_PATH);
        label.setAttribute('font-weight', '500');
        label.textContent = 'Relay';
        this.storylineLayer.appendChild(label);
      });
    }
  }
  
  createStarPath(cx, cy, size) {
    const points = [];
    for (let i = 0; i < 10; i++) {
      const angle = (i * Math.PI) / 5;
      const radius = i % 2 === 0 ? size : size * 0.4;
      const x = cx + Math.cos(angle - Math.PI / 2) * radius;
      const y = cy + Math.sin(angle - Math.PI / 2) * radius;
      points.push(`${i === 0 ? 'M' : 'L'} ${x} ${y}`);
    }
    return points.join(' ') + ' Z';
  }
}
