const GRID_MINOR = 0.5;
const NODE_RADIUS = 6;
const HIT_RADIUS = 11;

const KIND_COLORS = {
  tuyau: '#2563eb',
  pompe: '#0f766e',
  vanne: '#b45309',
  clapet: '#7c3aed',
  echangeur: '#be123c',
  chaudiere: '#b91c1c',
  terminal: '#c2410c',
  filtre: '#475569',
  reduction: '#64748b',
  compensateur: '#0891b2',
  instrument: '#334155',
};

const CIRCUIT_COLORS = { depart: '#dc2626', retour: '#1d4ed8' };
const CIRCUIT_LABELS = { depart: 'Départ (chaud)', retour: 'Retour (froid)' };
const PIPE_COLOR_DEFAULT = '#475569';
const SYMBOL_COLOR = '#1e293b';
const JUNCTION_DOT = '#334155';

export function createCanvasView(container, store, actions) {
  const canvas = document.createElement('canvas');
  canvas.className = 'schematic-canvas';
  canvas.tabIndex = 0;
  container.appendChild(canvas);
  const context = canvas.getContext('2d');
  let width = 0;
  let height = 0;
  let dragging = null;
  let panning = null;
  let ghost = null;
  let hoverNode = null;
  let spaceDown = false;

  let pixelRatio = 1;
  let underlayCache = null;

  const resize = () => {
    const rect = container.getBoundingClientRect();
    pixelRatio = window.devicePixelRatio || 1;
    width = rect.width;
    height = rect.height;
    canvas.width = Math.max(1, Math.floor(width * pixelRatio));
    canvas.height = Math.max(1, Math.floor(height * pixelRatio));
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    underlayCache = null;
    draw();
  };

  let initialFitPending = true;
  const observer = new ResizeObserver(() => {
    resize();
    if (initialFitPending && width > 0 && height > 0) {
      initialFitPending = false;
      fitView();
    }
  });
  observer.observe(container);

  const toScreen = (x, y) => ({
    x: x * store.view.scale + store.view.offsetX,
    y: y * store.view.scale + store.view.offsetY,
  });

  const toWorld = (screenX, screenY) => ({
    x: (screenX - store.view.offsetX) / store.view.scale,
    y: (screenY - store.view.offsetY) / store.view.scale,
  });

  const pointerPosition = (event) => {
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  const hitNode = (screen) => {
    let best = null;
    let bestDistance = HIT_RADIUS;
    for (const node of store.project.nodes) {
      const point = toScreen(node.x, node.y);
      const distance = Math.hypot(point.x - screen.x, point.y - screen.y);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = node;
      }
    }
    return best;
  };

  const hitLink = (screen) => {
    let best = null;
    let bestDistance = 9;
    const nodes = new Map(store.project.nodes.map((node) => [node.id, node]));
    for (const link of store.project.links) {
      const from = nodes.get(link.from);
      const to = nodes.get(link.to);
      if (!from || !to) continue;
      const a = toScreen(from.x, from.y);
      const b = toScreen(to.x, to.y);
      const distance = distanceToSegment(screen, a, b);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = link;
      }
    }
    return best;
  };

  const snap = (value) => Math.round(value / GRID_MINOR) * GRID_MINOR;

  const nearestPort = (link, screen) => {
    const nodes = new Map(store.project.nodes.map((node) => [node.id, node]));
    const from = nodes.get(link.from);
    const to = nodes.get(link.to);
    if (!from || !to) return link.from;
    const a = toScreen(from.x, from.y);
    const b = toScreen(to.x, to.y);
    const distanceToFrom = Math.hypot(a.x - screen.x, a.y - screen.y);
    const distanceToTo = Math.hypot(b.x - screen.x, b.y - screen.y);
    return distanceToFrom <= distanceToTo ? link.from : link.to;
  };

  const ratioAlong = (link, world) => {
    const nodes = new Map(store.project.nodes.map((node) => [node.id, node]));
    const from = nodes.get(link.from);
    const to = nodes.get(link.to);
    if (!from || !to) return 0.5;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const lengthSquared = dx * dx + dy * dy;
    if (lengthSquared < 1e-6) return 0.5;
    return ((world.x - from.x) * dx + (world.y - from.y) * dy) / lengthSquared;
  };

  const selectAt = (event) => {
    const screen = pointerPosition(event);
    const node = hitNode(screen);
    if (node) {
      store.select({ type: 'node', id: node.id });
      return { node };
    }
    const link = hitLink(screen);
    if (link) {
      store.select({ type: 'link', id: link.id });
      return { link };
    }
    store.select(null);
    return {};
  };

  const onPointerDown = (event) => {
    canvas.focus();
    const screen = pointerPosition(event);
    const world = toWorld(screen.x, screen.y);

    if (event.button === 1 || spaceDown) {
      panning = { start: screen, offset: { ...store.view } };
      canvas.setPointerCapture(event.pointerId);
      return;
    }

    if (store.mode === 'support') {
      const link = hitLink(screen);
      if (link) {
        actions.addSupport(link.id, world, store.activeTool ?? 'patin');
      }
      return;
    }

    if (store.mode === 'node') {
      const hovered = hitNode(screen);
      if (!hovered && (store.activeTool ?? 'jonction') === 'jonction') {
        const pipe = hitLink(screen);
        if (pipe && pipe.kind === 'tuyau') {
          const inserted = actions.insertOnLink(pipe.id, ratioAlong(pipe, world), 'jonction');
          if (inserted?.node) store.select({ type: 'node', id: inserted.node.id });
          return;
        }
      }
      const node = actions.addNode(snap(world.x), snap(world.y), store.activeTool ?? 'jonction');
      store.select({ type: 'node', id: node.id });
      return;
    }

    if (store.mode === 'select') {
      const node = hitNode(screen);
      if (node) {
        store.select({ type: 'node', id: node.id });
        actions.beginNodeMove?.();
        dragging = { node, start: world, original: { x: node.x, y: node.y }, moved: false };
        canvas.setPointerCapture(event.pointerId);
        return;
      }
      const link = hitLink(screen);
      if (link) {
        store.select({ type: 'link', id: link.id });
        return;
      }
      store.select(null);
      return;
    }

    if (store.mode === 'annotation') {
      actions.placeAnnotation(world.x, world.y);
      return;
    }

    if (store.mode !== 'pipe') {
      const node = hitNode(screen);
      if (node) {
        store.select({ type: 'node', id: node.id });
        return;
      }
      const pipe = hitLink(screen);
      if (pipe && pipe.kind === 'tuyau') {
        actions.insertOnLink(pipe.id, ratioAlong(pipe, world), store.activeTool);
        return;
      }
      if (pipe) {
        store.select({ type: 'link', id: pipe.id });
        return;
      }
      actions.placeComponent(world.x, world.y, store.activeTool);
      return;
    }

    const node = hitNode(screen);
    if (!node) {
      const pipe = hitLink(screen);
      if (pipe && pipe.kind === 'tuyau') {
        const inserted = actions.insertOnLink(pipe.id, ratioAlong(pipe, world), 'jonction');
        if (!inserted?.node) return;
        ghost = { fromId: inserted.node.id, x: world.x, y: world.y, kind: 'tuyau', tool: null };
        canvas.setPointerCapture(event.pointerId);
        store.notify();
        return;
      }
      if (pipe) {
        ghost = { fromId: nearestPort(pipe, screen), x: world.x, y: world.y, kind: 'tuyau', tool: null };
        canvas.setPointerCapture(event.pointerId);
        store.notify();
        return;
      }
    }
    const startNode = node ?? actions.addNode(snap(world.x), snap(world.y));
    ghost = {
      fromId: startNode.id,
      x: world.x,
      y: world.y,
      kind: 'tuyau',
      tool: null,
    };
    canvas.setPointerCapture(event.pointerId);
    store.notify();
  };

  const onPointerMove = (event) => {
    const screen = pointerPosition(event);
    const world = toWorld(screen.x, screen.y);

    if (panning) {
      store.view.offsetX = panning.offset.offsetX + (screen.x - panning.start.x);
      store.view.offsetY = panning.offset.offsetY + (screen.y - panning.start.y);
      draw();
      return;
    }
    if (dragging) {
      const dx = world.x - dragging.start.x;
      const dy = world.y - dragging.start.y;
      if (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01) dragging.moved = true;
      dragging.node.x = snap(dragging.original.x + dx);
      dragging.node.y = snap(dragging.original.y + dy);
      draw();
      return;
    }
    if (ghost) {
      let gx = world.x;
      let gy = world.y;
      ghost.snapX = false;
      ghost.snapY = false;
      if (ghost.kind === 'tuyau') {
        const from = store.project.nodes.find((node) => node.id === ghost.fromId);
        if (from) {
          const tolerance = 26 / store.view.scale;
          const dx = world.x - from.x;
          const dy = world.y - from.y;
          if (Math.abs(dy) <= tolerance) {
            gy = from.y;
            ghost.snapY = true;
          } else if (Math.abs(dx) <= tolerance) {
            gx = from.x;
            ghost.snapX = true;
          }
        }
      }
      ghost.x = gx;
      ghost.y = gy;
      hoverNode = hitNode(screen);
      draw();
      return;
    }
    const previous = hoverNode;
    hoverNode = hitNode(screen);
    if (previous !== hoverNode) draw();
  };

  const finishLink = (event) => {
    if (!ghost) return;
    const screen = pointerPosition(event);
    const target = hitNode(screen);
    let targetId = target?.id ?? null;
    if (!targetId) {
      const component = hitLink(screen);
      if (component && component.kind !== 'tuyau') {
        targetId = nearestPort(component, screen);
      }
    }
    if (!targetId) {
      const nx = ghost.snapX ? ghost.x : snap(ghost.x);
      const ny = ghost.snapY ? ghost.y : snap(ghost.y);
      const created = actions.addNode(nx, ny);
      targetId = created.id;
    }
    const fromId = ghost.fromId;
    const kind = ghost.kind ?? 'tuyau';
    const tool = ghost.tool;
    ghost = null;
    hoverNode = null;
    if (fromId !== targetId) {
      actions.addLink(fromId, targetId, kind, tool);
    } else {
      store.notify();
    }
  };

  const onPointerUp = (event) => {
    if (panning) {
      panning = null;
      return;
    }
    if (dragging) {
      if (dragging.moved) {
        actions.commitNodeMove();
      }
      dragging = null;
      draw();
      return;
    }
    if (ghost) {
      finishLink(event);
    }
  };

  const onWheel = (event) => {
    event.preventDefault();
    const screen = pointerPosition(event);
    const world = toWorld(screen.x, screen.y);
    const factor = event.deltaY < 0 ? 1.12 : 1 / 1.12;
    const nextScale = Math.min(400, Math.max(4, store.view.scale * factor));
    store.view.scale = nextScale;
    store.view.offsetX = screen.x - world.x * nextScale;
    store.view.offsetY = screen.y - world.y * nextScale;
    draw();
  };

  const onKeyDown = (event) => {
    if (event.code === 'Space') spaceDown = true;
    if (event.key === 'Escape') {
      ghost = null;
      store.setMode('select');
    }
    if (event.key === 'Delete' || event.key === 'Backspace') {
      if (store.selection) {
        event.preventDefault();
        actions.deleteSelection();
      }
    }
  };

  const onKeyUp = (event) => {
    if (event.code === 'Space') spaceDown = false;
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', () => {
    panning = null;
    dragging = null;
    ghost = null;
    draw();
  });
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('keydown', onKeyDown);
  canvas.addEventListener('keyup', onKeyUp);
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());

  function distanceToSegment(point, a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lengthSquared = dx * dx + dy * dy;
    if (lengthSquared < 1e-6) return Math.hypot(point.x - a.x, point.y - a.y);
    let t = ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
  }

  function resolvedColor(link) {
    const results = store.results;
    const mode = store.colorMode ?? 'aucun';
    if (!results || mode === 'aucun') {
      if (link.kind === 'tuyau') return CIRCUIT_COLORS[link.circuit] ?? PIPE_COLOR_DEFAULT;
      return SYMBOL_COLOR;
    }
    if (mode === 'status') {
      if (link.kind !== 'tuyau') return KIND_COLORS[link.kind] ?? SYMBOL_COLOR;
      const pipe = results.stress?.pipes?.find((entry) => entry.linkId === link.id);
      if (!pipe) return '#94a3b8';
      return pipe.status === 'fail' ? '#dc2626' : pipe.status === 'warn' ? '#f59e0b' : '#16a34a';
    }
    const result = results.hydraulic?.links?.get(link.id);
    if (!result) return '#cbd5e1';
    if (mode === 'vitesse') return scaleColor(result.velocity, 0, 3, ['#38bdf8', '#22c55e', '#eab308', '#dc2626']);
    if (mode === 'pression') {
      const node = results.hydraulic.nodes.get(link.from);
      return node ? scaleColor(node.pressureGauge, 0, 4e5, ['#38bdf8', '#22c55e', '#eab308', '#dc2626']) : '#cbd5e1';
    }
    if (mode === 'temperature') {
      const thermal = results.thermal?.links?.get(link.id);
      const value = thermal?.upstreamTemperature ?? 293;
      return scaleColor(value - 273.15, 10, 90, ['#2563eb', '#22d3ee', '#f59e0b', '#dc2626']);
    }
    if (mode === 'perte') return scaleColor(Math.abs(result.pressureDrop), 0, 30000, ['#a3e635', '#facc15', '#f97316', '#dc2626']);
    return KIND_COLORS[link.kind] ?? SYMBOL_COLOR;
  }

  function scaleColor(value, min, max, palette) {
    const ratio = Math.max(0, Math.min(1, (value - min) / (max - min || 1)));
    const index = Math.min(palette.length - 1, Math.floor(ratio * palette.length));
    return palette[index];
  }

  function drawGrid() {
    const { scale, offsetX, offsetY } = store.view;
    const step = scale < 14 ? 2 : scale < 30 ? 1 : GRID_MINOR;
    const pixels = step * scale;
    context.save();
    context.fillStyle = '#f8fafc';
    context.fillRect(0, 0, width, height);

    if (pixels > 6) {
      context.strokeStyle = '#e2e8f0';
      context.lineWidth = 1;
      context.beginPath();
      const startX = offsetX % pixels;
      for (let x = startX; x < width; x += pixels) {
        context.moveTo(Math.round(x) + 0.5, 0);
        context.lineTo(Math.round(x) + 0.5, height);
      }
      const startY = offsetY % pixels;
      for (let y = startY; y < height; y += pixels) {
        context.moveTo(0, Math.round(y) + 0.5);
        context.lineTo(width, Math.round(y) + 0.5);
      }
      context.stroke();
    }

    const majorPixels = 5 * scale;
    if (majorPixels > 24) {
      context.strokeStyle = '#cbd5e1';
      context.beginPath();
      const startX = offsetX % majorPixels;
      for (let x = startX; x < width; x += majorPixels) {
        context.moveTo(Math.round(x) + 0.5, 0);
        context.lineTo(Math.round(x) + 0.5, height);
      }
      const startY = offsetY % majorPixels;
      for (let y = startY; y < height; y += majorPixels) {
        context.moveTo(0, Math.round(y) + 0.5);
        context.lineTo(width, Math.round(y) + 0.5);
      }
      context.stroke();
    }
    context.restore();
  }

  function drawUnderlay() {
    const trace = store.pdfTrace;
    if (!trace || !trace.paths || trace.paths.length === 0) return;
    if (width <= 0 || height <= 0) return;
    const key = [
      Math.floor(width),
      Math.floor(height),
      pixelRatio,
      store.view.scale.toFixed(3),
      store.view.offsetX.toFixed(1),
      store.view.offsetY.toFixed(1),
      trace.paths.length,
      trace.texts?.length ?? 0,
    ].join('|');
    if (!underlayCache || underlayCache.key !== key) {
      underlayCache = { key, canvas: renderUnderlay(trace) };
    }
    context.save();
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.drawImage(underlayCache.canvas, 0, 0);
    context.restore();
  }

  function renderUnderlay(trace) {
    const layer = document.createElement('canvas');
    layer.width = Math.max(1, Math.floor(width * pixelRatio));
    layer.height = Math.max(1, Math.floor(height * pixelRatio));
    const layerContext = layer.getContext('2d');
    layerContext.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    layerContext.lineWidth = Math.max(0.9, store.view.scale / 180);
    layerContext.strokeStyle = 'rgba(51,65,85,0.78)';
    layerContext.beginPath();
    for (const path of trace.paths) {
      if (!path.stroke) continue;
      path.commands.forEach((command, index) => {
        const point = toScreen(command.x, command.y);
        if (index === 0 || command.move) layerContext.moveTo(point.x, point.y);
        else layerContext.lineTo(point.x, point.y);
      });
    }
    layerContext.stroke();
    layerContext.strokeStyle = 'rgba(148,163,184,0.6)';
    layerContext.beginPath();
    for (const path of trace.paths) {
      if (path.stroke) continue;
      path.commands.forEach((command, index) => {
        const point = toScreen(command.x, command.y);
        if (index === 0 || command.move) layerContext.moveTo(point.x, point.y);
        else layerContext.lineTo(point.x, point.y);
      });
    }
    layerContext.stroke();
    if (trace.texts && trace.texts.length > 0) {
      layerContext.fillStyle = 'rgba(30,41,59,0.8)';
      const size = Math.max(7, Math.min(18, store.view.scale * 0.28));
      layerContext.font = `${size}px "Inter", system-ui, sans-serif`;
      for (const text of trace.texts) {
        const point = toScreen(text.x, text.y);
        if (point.x < -200 || point.y < -200 || point.x > width + 200 || point.y > height + 200) continue;
        layerContext.save();
        layerContext.translate(point.x, point.y);
        if (text.rotation) layerContext.rotate(-text.rotation);
        layerContext.fillText(text.value, 0, 0);
        layerContext.restore();
      }
    }
    return layer;
  }

  function drawAnnotations() {
    const annotations = store.project.annotations ?? [];
    if (annotations.length === 0) return;
    context.save();
    context.textAlign = 'left';
    context.textBaseline = 'middle';
    for (const annotation of annotations) {
      const point = toScreen(annotation.x, annotation.y);
      if (point.x < -300 || point.y < -100 || point.x > width + 300 || point.y > height + 100) continue;
      const size = Math.max(9, Math.min(16, (annotation.size ?? 12) * Math.max(0.9, Math.min(1.4, store.view.scale / 40))));
      context.font = `600 ${size}px \"Inter\", system-ui, sans-serif`;
      const textWidth = context.measureText(annotation.text).width;
      context.fillStyle = 'rgba(255,255,255,0.85)';
      context.fillRect(point.x - 3, point.y - size * 0.8, textWidth + 6, size * 1.6);
      context.fillStyle = '#0f172a';
      context.fillText(annotation.text, point.x, point.y);
    }
    context.restore();
  }

  function pipeLineWidth(dn) {
    return Math.max(3.5, Math.min(10, 2.5 + dn / 28));
  }

  function drawLinks() {
    const nodes = new Map(store.project.nodes.map((node) => [node.id, node]));
    const results = store.results;
    for (const link of store.project.links) {
      const from = nodes.get(link.from);
      const to = nodes.get(link.to);
      if (!from || !to) continue;
      const a = toScreen(from.x, from.y);
      const b = toScreen(to.x, to.y);
      const distancePx = Math.hypot(b.x - a.x, b.y - a.y);
      if (distancePx < 0.5) continue;
      const selected = store.selection?.type === 'link' && store.selection.id === link.id;
      const color = resolvedColor(link);
      const result = results?.hydraulic?.links?.get(link.id);
      const isPipe = link.kind === 'tuyau';
      const lineWidth = isPipe ? pipeLineWidth(link.dn) : 2.6;

      context.save();
      context.lineCap = 'round';
      context.lineJoin = 'round';
      if (selected) {
        context.strokeStyle = 'rgba(37,99,235,0.22)';
        context.lineWidth = lineWidth + 8;
        context.beginPath();
        context.moveTo(a.x, a.y);
        context.lineTo(b.x, b.y);
        context.stroke();
      }
      context.strokeStyle = color;
      context.lineWidth = lineWidth;
      context.beginPath();
      context.moveTo(a.x, a.y);
      context.lineTo(b.x, b.y);
      context.stroke();

      if (!isPipe) {
        const symbolSize = Math.max(6, Math.min(13, distancePx * 0.34));
        drawSymbol(link.kind, a, b, color, symbolSize, lineWidth);
      }
      if (result && Math.abs(result.massFlow) > 1e-6 && (isPipe || distancePx > 44)) {
        drawFlowArrow(a, b, result.massFlow > 0 ? 1 : -1, color, lineWidth);
      }
      if (store.showLabels !== false) {
        drawLinkLabel(a, b, link, result, isPipe, lineWidth);
      }
      context.restore();
    }
  }

  const SYMBOL_BODY = {
    pompe: { hw: 1.0, hh: 1.0, rotate: true },
    vanne: { hw: 1.0, hh: 0.72, rotate: true },
    clapet: { hw: 0.95, hh: 0.85, rotate: true },
    chaudiere: { hw: 1.15, hh: 0.95, rotate: false },
    echangeur: { hw: 1.2, hh: 0.85, rotate: false },
    terminal: { hw: 1.25, hh: 0.9, rotate: false },
    filtre: { hw: 1.0, hh: 0.85, rotate: true },
    reduction: { hw: 1.0, hh: 0.75, rotate: true },
    compensateur: { hw: 1.0, hh: 0.7, rotate: true },
    instrument: { hw: 0.85, hh: 0.85, rotate: true },
  };

  function drawSymbol(kind, a, b, color, size = 9, lineWidth = 2.6) {
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    const s = size;
    const body = SYMBOL_BODY[kind] ?? SYMBOL_BODY.instrument;
    context.save();
    context.translate(mid.x, mid.y);
    if (body.rotate) context.rotate(angle);
    context.lineWidth = 1.8;
    context.strokeStyle = color;
    context.lineJoin = 'round';
    context.lineCap = 'round';

    const strip = lineWidth + 4;
    context.fillStyle = '#ffffff';
    if (body.rotate || Math.abs(Math.cos(angle)) >= Math.abs(Math.sin(angle))) {
      context.fillRect(-body.hw * s - 1, -strip / 2, 2 * body.hw * s + 2, strip);
    } else {
      context.fillRect(-strip / 2, -body.hh * s - 1, strip, 2 * body.hh * s + 2);
    }

    const fillStroke = () => {
      context.fillStyle = '#ffffff';
      context.fill();
      context.stroke();
    };

    if (kind === 'pompe') {
      context.beginPath();
      context.arc(0, 0, s, 0, Math.PI * 2);
      fillStroke();
      context.beginPath();
      context.moveTo(-s * 0.38, -s * 0.58);
      context.lineTo(-s * 0.38, s * 0.58);
      context.lineTo(s * 0.52, 0);
      context.closePath();
      context.fillStyle = color;
      context.fill();
    } else if (kind === 'vanne') {
      context.beginPath();
      context.moveTo(-s, -s * 0.72);
      context.lineTo(-s, s * 0.72);
      context.lineTo(0, 0);
      context.closePath();
      context.moveTo(s, -s * 0.72);
      context.lineTo(s, s * 0.72);
      context.lineTo(0, 0);
      context.closePath();
      fillStroke();
      context.beginPath();
      context.moveTo(0, 0);
      context.lineTo(0, -s * 1.35);
      context.moveTo(-s * 0.45, -s * 1.35);
      context.lineTo(s * 0.45, -s * 1.35);
      context.stroke();
    } else if (kind === 'clapet') {
      context.beginPath();
      context.moveTo(-s * 0.9, -s * 0.7);
      context.lineTo(-s * 0.9, s * 0.7);
      context.lineTo(s * 0.35, 0);
      context.closePath();
      fillStroke();
      context.beginPath();
      context.moveTo(s * 0.5, -s * 0.85);
      context.lineTo(s * 0.5, s * 0.85);
      context.stroke();
    } else if (kind === 'chaudiere') {
      context.beginPath();
      context.rect(-s * 1.15, -s * 0.95, s * 2.3, s * 1.9);
      fillStroke();
      context.beginPath();
      context.moveTo(0, -s * 0.62);
      context.bezierCurveTo(s * 0.55, -s * 0.05, s * 0.35, s * 0.55, 0, s * 0.62);
      context.bezierCurveTo(-s * 0.35, s * 0.55, -s * 0.55, -s * 0.05, 0, -s * 0.62);
      context.fillStyle = color;
      context.fill();
    } else if (kind === 'echangeur') {
      context.beginPath();
      context.rect(-s * 1.2, -s * 0.85, s * 2.4, s * 1.7);
      fillStroke();
      context.beginPath();
      context.moveTo(-s * 0.85, s * 0.45);
      context.lineTo(-s * 0.45, -s * 0.45);
      context.lineTo(0, s * 0.45);
      context.lineTo(s * 0.45, -s * 0.45);
      context.lineTo(s * 0.85, s * 0.45);
      context.stroke();
    } else if (kind === 'terminal') {
      context.beginPath();
      context.rect(-s * 1.25, -s * 0.9, s * 2.5, s * 1.8);
      fillStroke();
      context.beginPath();
      for (let i = -1; i <= 1; i += 1) {
        context.moveTo(i * s * 0.62, -s * 0.62);
        context.lineTo(i * s * 0.62, s * 0.62);
      }
      context.stroke();
    } else if (kind === 'filtre') {
      context.beginPath();
      context.moveTo(-s, 0);
      context.lineTo(0, -s * 0.85);
      context.lineTo(s, 0);
      context.lineTo(0, s * 0.85);
      context.closePath();
      fillStroke();
      context.save();
      context.setLineDash([2.5, 2.5]);
      context.beginPath();
      context.moveTo(0, -s * 0.85);
      context.lineTo(0, s * 0.85);
      context.stroke();
      context.restore();
    } else if (kind === 'reduction') {
      context.beginPath();
      context.moveTo(-s, -s * 0.75);
      context.lineTo(s, -s * 0.38);
      context.lineTo(s, s * 0.38);
      context.lineTo(-s, s * 0.75);
      context.closePath();
      fillStroke();
    } else if (kind === 'compensateur') {
      context.beginPath();
      context.moveTo(-s, -s * 0.7);
      context.lineTo(-s, s * 0.7);
      context.moveTo(s, -s * 0.7);
      context.lineTo(s, s * 0.7);
      context.stroke();
      context.beginPath();
      context.moveTo(-s, 0);
      const teeth = 6;
      for (let i = 0; i < teeth; i += 1) {
        const x1 = -s + ((i + 0.5) * 2 * s) / teeth;
        const x2 = -s + ((i + 1) * 2 * s) / teeth;
        context.lineTo(x1, (i % 2 === 0 ? -1 : 1) * s * 0.55);
        context.lineTo(x2, 0);
      }
      context.stroke();
    } else {
      context.beginPath();
      context.arc(0, 0, s * 0.85, 0, Math.PI * 2);
      fillStroke();
      context.fillStyle = color;
      context.font = `600 ${Math.round(s * 0.95)}px "Inter", system-ui, sans-serif`;
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.fillText('I', 0, 0.5);
    }
    context.restore();
  }

  function drawFlowArrow(a, b, direction, color, lineWidth = 0) {
    const mid = { x: a.x + (b.x - a.x) * 0.3, y: a.y + (b.y - a.y) * 0.3 };
    const angle = Math.atan2(b.y - a.y, b.x - a.x) + (direction > 0 ? 0 : Math.PI);
    const size = Math.max(5.5, Math.min(11, lineWidth * 0.75 + 4.5));
    context.save();
    context.translate(mid.x, mid.y);
    context.rotate(angle);
    context.beginPath();
    context.moveTo(size, 0);
    context.lineTo(-size * 0.8, size * 0.72);
    context.lineTo(-size * 0.8, -size * 0.72);
    context.closePath();
    context.fillStyle = '#ffffff';
    context.fill();
    context.strokeStyle = color;
    context.lineWidth = 1.6;
    context.stroke();
    context.restore();
  }

  function drawLinkLabel(a, b, link, result, isPipe, lineWidth) {
    if (store.view.scale < 12) return;
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const parts = [];
    if (isPipe) {
      parts.push(`DN${link.dn}`);
      if (result?.massFlow && store.showValues) parts.push(`${Math.abs(result.volumeFlow).toFixed(2)} m³/h`);
    } else {
      parts.push(link.name);
    }
    const label = parts.join(' · ');
    if (!label) return;
    const offset = (isPipe ? lineWidth / 2 : 10) + 13;
    context.save();
    context.font = '600 10px "Inter", system-ui, sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'bottom';
    const textWidth = context.measureText(label).width;
    context.fillStyle = 'rgba(255,255,255,0.85)';
    context.fillRect(mid.x - textWidth / 2 - 3, mid.y - offset - 2, textWidth + 6, 14);
    context.fillStyle = result ? '#0f172a' : '#64748b';
    context.fillText(label, mid.x, mid.y - offset + 9);
    context.restore();
  }

  function drawSupports() {
    const nodes = new Map(store.project.nodes.map((node) => [node.id, node]));
    const results = store.results;
    const frame = results?.stress?.frame?.frame;
    if (!frame) return;
    context.save();
    for (const frameNode of frame.nodes) {
      if (!frameNode.supports || frameNode.supports.length === 0) continue;
      const schematic = frameNode.schematicId ? nodes.get(frameNode.schematicId) : null;
      for (const support of frameNode.supports) {
        const link = store.project.links.find((entry) => entry.id === (support.linkId ?? frameNode.linkId));
        let point;
        if (schematic) {
          point = toScreen(schematic.x, schematic.y);
        } else if (link && frameNode.station !== null && frameNode.station !== undefined) {
          const from = nodes.get(link.from);
          const to = nodes.get(link.to);
          if (!from || !to) continue;
          point = toScreen(from.x + (to.x - from.x) * frameNode.station, from.y + (to.y - from.y) * frameNode.station);
        } else {
          continue;
        }
        drawSupportSymbol(point, support.type, support.auto);
      }
    }
    context.restore();
  }

  function drawSupportSymbol(point, type, automatic) {
    context.save();
    context.translate(point.x, point.y);
    context.strokeStyle = automatic ? '#94a3b8' : '#0f172a';
    context.fillStyle = automatic ? 'rgba(148,163,184,0.25)' : 'rgba(15,23,42,0.12)';
    context.lineWidth = 1.6;
    if (type === 'ancre') {
      context.beginPath();
      context.moveTo(-6, 8);
      context.lineTo(6, 8);
      context.lineTo(0, -2);
      context.closePath();
      context.fill();
      context.stroke();
    } else if (type === 'guide') {
      context.beginPath();
      context.moveTo(-7, 2);
      context.lineTo(-7, 9);
      context.moveTo(7, 2);
      context.lineTo(7, 9);
      context.moveTo(-7, 6);
      context.lineTo(7, 6);
      context.stroke();
    } else if (type === 'butee') {
      context.beginPath();
      context.moveTo(0, 2);
      context.lineTo(0, 9);
      context.moveTo(-6, 4);
      context.lineTo(6, 4);
      context.stroke();
    } else {
      context.beginPath();
      context.moveTo(0, 1);
      context.lineTo(0, 7);
      context.moveTo(-7, 7);
      context.lineTo(7, 7);
      context.stroke();
    }
    context.restore();
  }

  function drawNodes() {
    const results = store.results;
    const degree = new Map();
    for (const link of store.project.links) {
      degree.set(link.from, (degree.get(link.from) ?? 0) + 1);
      degree.set(link.to, (degree.get(link.to) ?? 0) + 1);
    }
    for (const node of store.project.nodes) {
      const point = toScreen(node.x, node.y);
      const selected = store.selection?.type === 'node' && store.selection.id === node.id;
      const isHover = hoverNode?.id === node.id;
      const nodeResult = results?.hydraulic?.nodes?.get(node.id);
      const connections = degree.get(node.id) ?? 0;
      const isJunction = node.type === 'jonction';
      context.save();
      if (selected || isHover) {
        context.beginPath();
        context.arc(point.x, point.y, NODE_RADIUS + 7, 0, Math.PI * 2);
        context.fillStyle = selected ? 'rgba(37,99,235,0.18)' : 'rgba(15,23,42,0.08)';
        context.fill();
      }
      context.strokeStyle = '#0f172a';
      context.lineWidth = 2;
      context.fillStyle = '#ffffff';
      if (isJunction) {
        if (selected || isHover || connections <= 1) {
          context.beginPath();
          context.arc(point.x, point.y, 4, 0, Math.PI * 2);
          context.fill();
          context.stroke();
        } else if (connections >= 3) {
          context.beginPath();
          context.arc(point.x, point.y, 2.6, 0, Math.PI * 2);
          context.fillStyle = JUNCTION_DOT;
          context.fill();
        }
      } else if (node.type === 'reservoir') {
        const w = 12;
        const h = 10;
        context.beginPath();
        context.moveTo(point.x - w, point.y - h);
        context.lineTo(point.x - w, point.y + h);
        context.lineTo(point.x + w, point.y + h);
        context.lineTo(point.x + w, point.y - h);
        context.stroke();
        const levelY = point.y - h * 0.1;
        context.beginPath();
        context.moveTo(point.x - w + 2, levelY);
        const waves = 4;
        const step = (2 * w - 4) / waves;
        for (let i = 0; i < waves; i += 1) {
          const x0 = point.x - w + 2 + i * step;
          context.quadraticCurveTo(x0 + step / 2, levelY - 3.5, x0 + step, levelY);
        }
        context.stroke();
      } else if (node.type === 'rejet') {
        context.beginPath();
        context.moveTo(point.x - 7, point.y);
        context.lineTo(point.x + 8, point.y);
        context.lineTo(point.x + 2, point.y - 6);
        context.moveTo(point.x + 8, point.y);
        context.lineTo(point.x + 2, point.y + 6);
        context.stroke();
      } else if (node.type === 'source') {
        context.beginPath();
        context.arc(point.x, point.y, NODE_RADIUS + 2, 0, Math.PI * 2);
        context.fill();
        context.stroke();
        context.beginPath();
        context.arc(point.x, point.y, 2.5, 0, Math.PI * 2);
        context.fillStyle = '#0f172a';
        context.fill();
      } else if (node.type === 'terminal') {
        context.beginPath();
        context.rect(point.x - 7, point.y - 7, 14, 14);
        context.fill();
        context.stroke();
      }

      if (!isJunction && store.showLabels !== false && store.view.scale > 16) {
        context.font = '500 10px "Inter", system-ui, sans-serif';
        context.fillStyle = '#334155';
        context.textAlign = 'left';
        context.textBaseline = 'middle';
        context.fillText(node.name, point.x + 15, point.y - 9);
        if (nodeResult && store.showValues) {
          context.fillStyle = '#64748b';
          context.font = '500 9px "Inter", system-ui, sans-serif';
          context.fillText(`${(nodeResult.pressureGauge / 1e5).toFixed(2)} bar`, point.x + 15, point.y + 3);
        }
      }
      context.restore();
    }
  }

  function drawGhost() {
    if (!ghost) return;
    const nodes = new Map(store.project.nodes.map((node) => [node.id, node]));
    const from = nodes.get(ghost.fromId);
    if (!from) return;
    const a = toScreen(from.x, from.y);
    const b = toScreen(ghost.x, ghost.y);
    context.save();
    context.strokeStyle = 'rgba(37,99,235,0.65)';
    context.setLineDash([6, 5]);
    context.lineWidth = 2.5;
    context.lineCap = 'round';
    context.beginPath();
    context.moveTo(a.x, a.y);
    context.lineTo(b.x, b.y);
    context.stroke();
    context.setLineDash([]);
    context.beginPath();
    context.arc(b.x, b.y, 4, 0, Math.PI * 2);
    context.fillStyle = '#ffffff';
    context.fill();
    context.stroke();
    context.restore();
  }

  function drawCircuitLegend() {
    if ((store.colorMode ?? 'aucun') !== 'aucun') return;
    const used = new Set(store.project.links.map((link) => link.circuit).filter(Boolean));
    if (used.size === 0) return;
    context.save();
    context.font = '600 10px "Inter", system-ui, sans-serif';
    context.textBaseline = 'middle';
    context.textAlign = 'left';
    let y = 22;
    for (const key of ['depart', 'retour']) {
      if (!used.has(key)) continue;
      context.strokeStyle = CIRCUIT_COLORS[key];
      context.lineWidth = 4;
      context.lineCap = 'round';
      context.beginPath();
      context.moveTo(18, y);
      context.lineTo(40, y);
      context.stroke();
      context.fillStyle = '#334155';
      context.fillText(CIRCUIT_LABELS[key], 48, y);
      y += 18;
    }
    context.restore();
  }

  function drawScaleBar() {
    const meters = store.view.scale > 60 ? 1 : store.view.scale > 25 ? 2 : 5;
    const pixels = meters * store.view.scale;
    context.save();
    context.strokeStyle = '#94a3b8';
    context.fillStyle = '#64748b';
    context.lineWidth = 1.5;
    context.beginPath();
    context.moveTo(18, height - 22);
    context.lineTo(18 + pixels, height - 22);
    context.moveTo(18, height - 26);
    context.lineTo(18, height - 18);
    context.moveTo(18 + pixels, height - 26);
    context.lineTo(18 + pixels, height - 18);
    context.stroke();
    context.font = '500 10px "Inter", system-ui, sans-serif';
    context.fillText(`${meters} m`, 18 + pixels + 8, height - 18);
    context.restore();
  }

  function draw() {
    context.clearRect(0, 0, width, height);
    drawGrid();
    drawUnderlay();
    drawAnnotations();
    drawLinks();
    drawSupports();
    drawNodes();
    drawGhost();
    drawScaleBar();
    drawCircuitLegend();
  }

  const fitView = () => {
    const nodes = store.project.nodes;
    const rect = container.getBoundingClientRect();
    const viewWidth = width || rect.width;
    const viewHeight = height || rect.height;
    if (nodes.length === 0 || viewWidth <= 0 || viewHeight <= 0) return;
    const xs = nodes.map((node) => node.x);
    const ys = nodes.map((node) => node.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const padding = 70;
    const scaleX = (viewWidth - padding * 2) / Math.max(maxX - minX, 1);
    const scaleY = (viewHeight - padding * 2) / Math.max(maxY - minY, 1);
    store.view.scale = Math.max(8, Math.min(90, Math.min(scaleX, scaleY)));
    store.view.offsetX = padding + (viewWidth - padding * 2 - (maxX - minX) * store.view.scale) / 2 - minX * store.view.scale;
    store.view.offsetY = padding + (viewHeight - padding * 2 - (maxY - minY) * store.view.scale) / 2 - minY * store.view.scale;
    draw();
  };

  resize();

  const unsubscribe = store.subscribe(() => draw());

  return {
    render: draw,
    invalidateUnderlay: () => {
      underlayCache = null;
    },
    destroy: () => {
      unsubscribe();
      observer.disconnect();
      canvas.remove();
    },
    fitToTrace: () => {
      const trace = store.pdfTrace;
      if (!trace || !trace.paths || trace.paths.length === 0) return false;
      const rect = container.getBoundingClientRect();
      const viewWidth = width || rect.width;
      const viewHeight = height || rect.height;
      if (viewWidth <= 0 || viewHeight <= 0) return false;
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const path of trace.paths) {
        for (const command of path.commands) {
          minX = Math.min(minX, command.x);
          maxX = Math.max(maxX, command.x);
          minY = Math.min(minY, command.y);
          maxY = Math.max(maxY, command.y);
        }
      }
      if (!Number.isFinite(minX)) return false;
      const padding = 40;
      const scaleX = (viewWidth - padding * 2) / Math.max(maxX - minX, 0.5);
      const scaleY = (viewHeight - padding * 2) / Math.max(maxY - minY, 0.5);
      store.view.scale = Math.max(4, Math.min(400, Math.min(scaleX, scaleY)));
      store.view.offsetX = padding + (viewWidth - padding * 2 - (maxX - minX) * store.view.scale) / 2 - minX * store.view.scale;
      store.view.offsetY = padding + (viewHeight - padding * 2 - (maxY - minY) * store.view.scale) / 2 - minY * store.view.scale;
      draw();
      return true;
    },
    fitToProject: () => {
      initialFitPending = false;
      fitView();
    },
    zoom: (factor) => {
      const center = { x: width / 2, y: height / 2 };
      const world = toWorld(center.x, center.y);
      store.view.scale = Math.min(400, Math.max(4, store.view.scale * factor));
      store.view.offsetX = center.x - world.x * store.view.scale;
      store.view.offsetY = center.y - world.y * store.view.scale;
      draw();
    },
  };
}
