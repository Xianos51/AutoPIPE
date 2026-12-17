import { parsePdf, detectLabels } from './parser.js';

const TARGET_SPAN_METERS = 14;
const MAX_FILE_BYTES = 40 * 1024 * 1024;
const DISPLAY_COMMAND_BUDGET = 45000;
const MIN_FEATURE_METERS = 0.015;
const MAX_TEXTS = 3000;
const MAX_SEGMENTS = 6000;
const MIN_SEGMENT_METERS = 0.15;

const yieldToUi = () => new Promise((resolve) => setTimeout(resolve, 0));

function readFileBuffer(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result));
    reader.onerror = () => reject(new Error('Lecture du fichier impossible.'));
    reader.readAsArrayBuffer(file);
  });
}

function prepareDisplayPaths(paths, pointToMeter) {
  const candidates = [];
  for (const path of paths) {
    const commands = [];
    let previousX = null;
    let previousY = null;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const command of path.commands) {
      const x = command.x * pointToMeter;
      const y = -command.y * pointToMeter;
      if (!command.move && previousX !== null && Math.hypot(x - previousX, y - previousY) < MIN_FEATURE_METERS) {
        continue;
      }
      commands.push({ x, y, move: Boolean(command.move) });
      previousX = x;
      previousY = y;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
    if (commands.length < 2) continue;
    candidates.push({ stroke: path.stroke, commands, extent: Math.hypot(maxX - minX, maxY - minY) });
  }
  candidates.sort((a, b) => b.extent - a.extent);
  const kept = [];
  let budget = DISPLAY_COMMAND_BUDGET;
  for (const candidate of candidates) {
    if (kept.length > 0 && candidate.commands.length > budget) continue;
    kept.push({ stroke: candidate.stroke, commands: candidate.commands });
    budget -= candidate.commands.length;
    if (budget <= 0) break;
  }
  return { paths: kept, dropped: candidates.length - kept.length };
}

function boundsOf(paths, texts) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const path of paths) {
    for (const command of path.commands) {
      minX = Math.min(minX, command.x);
      maxX = Math.max(maxX, command.x);
      minY = Math.min(minY, command.y);
      maxY = Math.max(maxY, command.y);
    }
  }
  for (const text of texts) {
    minX = Math.min(minX, text.x);
    maxX = Math.max(maxX, text.x);
    minY = Math.min(minY, text.y);
    maxY = Math.max(maxY, text.y);
  }
  if (!Number.isFinite(minX)) return { minX: 0, minY: 0, maxX: 1, maxY: 1 };
  return { minX, minY, maxX, maxY };
}

function boundsOfPoints(paths, texts) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const path of paths) {
    for (const command of path.commands) {
      minX = Math.min(minX, command.x);
      maxX = Math.max(maxX, command.x);
      minY = Math.min(minY, command.y);
      maxY = Math.max(maxY, command.y);
    }
  }
  for (const text of texts) {
    minX = Math.min(minX, text.x);
    maxX = Math.max(maxX, text.x);
    minY = Math.min(minY, text.y);
    maxY = Math.max(maxY, text.y);
  }
  if (!Number.isFinite(minX)) return { minX: 0, minY: 0, maxX: 1, maxY: 1 };
  return { minX, minY, maxX, maxY };
}

function segmentsOf(paths, minimumLength, limit) {
  const segments = [];
  const seen = new Set();
  for (const path of paths) {
    if (!path.stroke) continue;
    let previous = null;
    for (const command of path.commands) {
      const point = { x: command.x, y: command.y };
      if (command.move || !previous) {
        previous = point;
        continue;
      }
      const length = Math.hypot(point.x - previous.x, point.y - previous.y);
      if (length >= minimumLength) {
        const key = [previous.x, previous.y, point.x, point.y].map((value) => value.toFixed(2)).join(':');
        const reverse = [point.x, point.y, previous.x, previous.y].map((value) => value.toFixed(2)).join(':');
        if (!seen.has(key) && !seen.has(reverse)) {
          seen.add(key);
          segments.push({ start: previous, end: point, length });
          if (segments.length >= limit) return segments;
        }
      }
      previous = point;
    }
  }
  return segments;
}

export async function importPdfFile(file, store, options = {}) {
  const progress = options.onProgress ?? (() => {});
  if (file.size > MAX_FILE_BYTES) {
    throw new Error(
      `fichier trop volumineux (${(file.size / 1024 / 1024).toFixed(1)} Mo, limite ${MAX_FILE_BYTES / 1024 / 1024} Mo). Exportez uniquement la vue du schéma.`,
    );
  }

  progress('Lecture du fichier…');
  const buffer = await readFileBuffer(file);
  await yieldToUi();

  progress('Analyse des tracés du PDF…');
  const parsed = parsePdf(buffer);
  if (parsed.paths.length === 0 && parsed.texts.length === 0) {
    throw new Error('aucun tracé vectoriel détecté (PDF probablement scanné en image).');
  }
  await yieldToUi();

  progress('Préparation du fond de plan…');
  const drawingBounds = boundsOfPoints(parsed.paths, parsed.texts);
  const span = Math.max(drawingBounds.maxX - drawingBounds.minX, drawingBounds.maxY - drawingBounds.minY, 1);
  const pointToMeter = (TARGET_SPAN_METERS / span) * (options.scale ?? 1);
  const display = prepareDisplayPaths(parsed.paths, pointToMeter);
  const texts = parsed.texts.slice(0, MAX_TEXTS).map((text) => ({
    x: text.x * pointToMeter,
    y: -text.y * pointToMeter,
    value: text.value,
    rotation: text.rotation,
  }));
  const bounds = boundsOf(display.paths, texts);
  const offsetX = -bounds.minX;
  const offsetY = -bounds.minY;

  const tracePaths = display.paths.map((path) => ({
    stroke: path.stroke,
    commands: path.commands.map((command) => ({ x: command.x + offsetX, y: command.y + offsetY, move: command.move })),
  }));
  const traceTexts = texts.map((text) => ({
    x: text.x + offsetX,
    y: text.y + offsetY,
    value: text.value,
    rotation: text.rotation,
  }));

  store.pdfTrace = { paths: tracePaths, texts: traceTexts, bounds };
  store.showLabels = true;
  store.emit();
  await yieldToUi();

  progress('Détection des tuyauteries…');
  const rawSegments = segmentsOf(tracePaths, MIN_SEGMENT_METERS, MAX_SEGMENTS);
  const segments = rawSegments.map((segment) => ({
    start: { ...segment.start },
    end: { ...segment.end },
    length: segment.length,
  }));
  const labels = detectLabels(parsed.texts, { pointToMeter }).map((label) => ({
    ...label,
    x: label.x + offsetX,
    y: label.y + offsetY,
  }));

  const totalLength = segments.reduce((sum, segment) => sum + segment.length, 0);
  const summary = {
    pages: Math.max(1, parsed.stats.contentStreams),
    paths: tracePaths.length,
    droppedPaths: display.dropped,
    segments: segments.length,
    labels: labels.length,
    totalLength,
    decoded: parsed.stats.decoded,
    failed: parsed.stats.failed,
    truncated: Boolean(parsed.stats.truncated) || display.dropped > 0,
    bounds,
  };

  return { trace: store.pdfTrace, segments: segments.filter((segment) => segment.length >= 0.4), labels, summary };
}
