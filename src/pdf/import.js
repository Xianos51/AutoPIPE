import { parsePdf, extractSegments, detectLabels } from './parser.js';

function readFileBuffer(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result));
    reader.onerror = () => reject(new Error('Lecture du fichier impossible.'));
    reader.readAsArrayBuffer(file);
  });
}

function boundsOf(paths, texts, pointToMeter, scale) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const consume = (x, y) => {
    const px = x * pointToMeter * scale;
    const py = -y * pointToMeter * scale;
    minX = Math.min(minX, px);
    maxX = Math.max(maxX, px);
    minY = Math.min(minY, py);
    maxY = Math.max(maxY, py);
  };
  for (const path of paths) for (const command of path.commands) consume(command.x, command.y);
  for (const text of texts) consume(text.x, text.y);
  if (!Number.isFinite(minX)) return { minX: 0, minY: 0, maxX: 1, maxY: 1 };
  return { minX, minY, maxX, maxY };
}

export async function importPdfFile(file, store, options = {}) {
  const buffer = await readFileBuffer(file);
  const parsed = parsePdf(buffer);
  if (parsed.paths.length === 0 && parsed.texts.length === 0) {
    throw new Error('aucun tracé vectoriel détecté (PDF probablement scanné en image).');
  }
  const pointToMeter = 0.0254 / 72;
  const scale = options.scale ?? 1;
  const bounds = boundsOf(parsed.paths, parsed.texts, pointToMeter, scale);
  const offsetX = -bounds.minX;
  const offsetY = -bounds.minY;

  const tracePaths = parsed.paths.map((path) => ({
    stroke: path.stroke,
    commands: path.commands.map((command) => ({
      x: command.x * pointToMeter * scale + offsetX,
      y: -command.y * pointToMeter * scale + offsetY,
      move: command.move,
    })),
  }));
  const traceTexts = parsed.texts.map((text) => ({
    x: text.x * pointToMeter * scale + offsetX,
    y: -text.y * pointToMeter * scale + offsetY,
    value: text.value,
    rotation: text.rotation,
  }));

  const rawSegments = extractSegments(parsed.paths, { pointToMeter, scale, minimumLength: 0.15 });
  const segments = rawSegments.map((segment) => ({
    start: { x: segment.start.x + offsetX, y: segment.start.y + offsetY },
    end: { x: segment.end.x + offsetX, y: segment.end.y + offsetY },
    length: segment.length,
  }));
  const labels = detectLabels(parsed.texts, { pointToMeter, scale }).map((label) => ({
    ...label,
    x: label.x + offsetX,
    y: label.y + offsetY,
  }));

  store.pdfTrace = { paths: tracePaths, texts: traceTexts, bounds };
  store.showLabels = true;
  store.emit();

  const totalLength = segments.reduce((sum, segment) => sum + segment.length, 0);
  const summary = {
    pages: Math.max(1, parsed.stats.contentStreams),
    paths: tracePaths.length,
    segments: segments.length,
    labels: labels.length,
    totalLength,
    decoded: parsed.stats.decoded,
    failed: parsed.stats.failed,
    bounds,
  };

  return { trace: store.pdfTrace, segments: segments.filter((segment) => segment.length >= 0.4), labels, summary };
}
