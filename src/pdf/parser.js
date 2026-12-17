import { inflate } from './inflate.js';

const IDENTITY = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
const MAX_PATHS = 400000;
const MAX_COMMANDS = 20000;

function multiply(m1, m2) {
  return {
    a: m1.a * m2.a + m1.b * m2.c,
    b: m1.a * m2.b + m1.b * m2.d,
    c: m1.c * m2.a + m1.d * m2.c,
    d: m1.c * m2.b + m1.d * m2.d,
    e: m1.e * m2.a + m1.f * m2.c + m2.e,
    f: m1.e * m2.b + m1.f * m2.d + m2.f,
  };
}

function apply(matrix, x, y) {
  return { x: matrix.a * x + matrix.c * y + matrix.e, y: matrix.b * x + matrix.d * y + matrix.f };
}

function decodeTextString(raw) {
  let result = '';
  for (let i = 0; i < raw.length; i += 1) {
    const char = raw[i];
    if (char === '\\') {
      const next = raw[i + 1];
      if (next === undefined) break;
      if (next === 'n') { result += '\n'; i += 1; }
      else if (next === 'r') { result += '\r'; i += 1; }
      else if (next === 't') { result += '\t'; i += 1; }
      else if (next === 'b') { result += '\b'; i += 1; }
      else if (next === 'f') { result += '\f'; i += 1; }
      else if (next === '(') { result += '('; i += 1; }
      else if (next === ')') { result += ')'; i += 1; }
      else if (next === '\\') { result += '\\'; i += 1; }
      else if (next >= '0' && next <= '7') {
        let octal = '';
        let j = i + 1;
        while (j < raw.length && octal.length < 3 && raw[j] >= '0' && raw[j] <= '7') {
          octal += raw[j];
          j += 1;
        }
        result += String.fromCharCode(parseInt(octal, 8));
        i = j - 1;
      } else {
        result += next;
        i += 1;
      }
    } else {
      result += char;
    }
  }
  return result;
}

function tokenize(content) {
  const tokens = [];
  let index = 0;
  const length = content.length;
  while (index < length) {
    const char = content[index];
    if (char === '%' ) {
      while (index < length && content[index] !== '\n') index += 1;
      continue;
    }
    if (/\s/.test(char)) {
      index += 1;
      continue;
    }
    if (char === '(') {
      let depth = 1;
      let value = '';
      index += 1;
      while (index < length && depth > 0) {
        const current = content[index];
        if (current === '\\') {
          value += current + (content[index + 1] ?? '');
          index += 2;
          continue;
        }
        if (current === '(') depth += 1;
        if (current === ')') {
          depth -= 1;
          if (depth === 0) {
            index += 1;
            break;
          }
        }
        value += current;
        index += 1;
      }
      tokens.push({ type: 'string', value: decodeTextString(value) });
      continue;
    }
    if (char === '<' && content[index + 1] !== '<') {
      let value = '';
      index += 1;
      while (index < length && content[index] !== '>') {
        value += content[index];
        index += 1;
      }
      index += 1;
      const hex = value.replace(/[^0-9a-fA-F]/g, '');
      let decoded = '';
      for (let i = 0; i + 1 < hex.length; i += 2) decoded += String.fromCharCode(parseInt(hex.substr(i, 2), 16));
      tokens.push({ type: 'string', value: decoded });
      continue;
    }
    if (char === '[' || char === ']') {
      tokens.push({ type: char });
      index += 1;
      continue;
    }
    if (char === '/') {
      let name = '';
      index += 1;
      while (index < length && !/[\s\/\[\]()<>]/.test(content[index])) {
        name += content[index];
        index += 1;
      }
      tokens.push({ type: 'name', value: name });
      continue;
    }
    if (/[0-9+\-.]/.test(char)) {
      let number = '';
      while (index < length && /[0-9+\-.eE]/.test(content[index])) {
        number += content[index];
        index += 1;
      }
      const value = Number(number);
      tokens.push({ type: 'number', value: Number.isFinite(value) ? value : 0 });
      continue;
    }
    let operator = '';
    while (index < length && !/[\s\/\[\]()<>%]/.test(content[index])) {
      operator += content[index];
      index += 1;
    }
    if (operator) tokens.push({ type: 'operator', value: operator });
  }
  return tokens;
}

export function parseContentStream(content) {
  const paths = [];
  const texts = [];
  const tokens = tokenize(content);
  let ctm = IDENTITY;
  const stack = [];
  let path = null;
  let current = { x: 0, y: 0 };
  let currentUser = { x: 0, y: 0 };
  let startUser = { x: 0, y: 0 };
  const CURVE_STEPS = 10;
  let textMatrix = IDENTITY;
  let lineMatrix = IDENTITY;
  let fontSize = 12;
  let leading = 0;
  const operands = [];

  const startPath = () => {
    path = { commands: [], stroke: false };
  };
  const pushPath = (stroke) => {
    if (!path) return;
    path.stroke = stroke;
    if (path.commands.length > 0) paths.push(path);
    path = null;
  };

  for (const token of tokens) {
    if (path && path.commands.length > MAX_COMMANDS) pushPath(path.stroke);
    if (token.type === 'number' || token.type === 'string' || token.type === 'name' || token.type === '[') {
      operands.push(token);
      continue;
    }
    if (token.type === ']') continue;
    const operator = token.value;
    const numbers = operands.filter((entry) => entry.type === 'number').map((entry) => entry.value);

    switch (operator) {
      case 'q':
        stack.push({ ctm, fontSize, leading });
        break;
      case 'Q': {
        const state = stack.pop();
        if (state) {
          ctm = state.ctm;
          fontSize = state.fontSize;
          leading = state.leading;
        }
        break;
      }
      case 'cm':
        if (numbers.length >= 6) {
          ctm = multiply({ a: numbers[0], b: numbers[1], c: numbers[2], d: numbers[3], e: numbers[4], f: numbers[5] }, ctm);
        }
        break;
      case 'm':
        if (numbers.length >= 2) {
          if (!path) startPath();
          currentUser = { x: numbers[0], y: numbers[1] };
          startUser = { x: currentUser.x, y: currentUser.y };
          current = apply(ctm, currentUser.x, currentUser.y);
          path.commands.push({ x: current.x, y: current.y, move: true });
        }
        break;
      case 'l':
        if (numbers.length >= 2) {
          if (!path) startPath();
          currentUser = { x: numbers[0], y: numbers[1] };
          current = apply(ctm, currentUser.x, currentUser.y);
          path.commands.push({ x: current.x, y: current.y });
        }
        break;
      case 'c':
      case 'v':
      case 'y': {
        if (!path) startPath();
        let control1;
        let control2;
        let end;
        if (operator === 'c' && numbers.length >= 6) {
          control1 = { x: numbers[0], y: numbers[1] };
          control2 = { x: numbers[2], y: numbers[3] };
          end = { x: numbers[4], y: numbers[5] };
        } else if (operator === 'v' && numbers.length >= 4) {
          control1 = { x: currentUser.x, y: currentUser.y };
          control2 = { x: numbers[0], y: numbers[1] };
          end = { x: numbers[2], y: numbers[3] };
        } else if (operator === 'y' && numbers.length >= 4) {
          control1 = { x: numbers[0], y: numbers[1] };
          control2 = { x: numbers[2], y: numbers[3] };
          end = { x: numbers[2], y: numbers[3] };
        } else {
          break;
        }
        const from = { x: currentUser.x, y: currentUser.y };
        for (let step = 1; step <= CURVE_STEPS; step += 1) {
          const t = step / CURVE_STEPS;
          const mt = 1 - t;
          const weight0 = mt * mt * mt;
          const weight1 = 3 * mt * mt * t;
          const weight2 = 3 * mt * t * t;
          const weight3 = t * t * t;
          const x = weight0 * from.x + weight1 * control1.x + weight2 * control2.x + weight3 * end.x;
          const y = weight0 * from.y + weight1 * control1.y + weight2 * control2.y + weight3 * end.y;
          const point = apply(ctm, x, y);
          path.commands.push({ x: point.x, y: point.y });
        }
        currentUser = { x: end.x, y: end.y };
        current = apply(ctm, end.x, end.y);
        break;
      }
      case 're':
        if (numbers.length >= 4) {
          startPath();
          const [x, y, w, h] = numbers;
          currentUser = { x, y };
          startUser = { x, y };
          const corners = [apply(ctm, x, y), apply(ctm, x + w, y), apply(ctm, x + w, y + h), apply(ctm, x, y + h)];
          corners.forEach((corner, index) => path.commands.push({ x: corner.x, y: corner.y, move: index === 0 }));
          path.commands.push({ x: corners[0].x, y: corners[0].y });
          pushPath(true);
        }
        break;
      case 'h':
        if (path && path.commands.length > 0) {
          currentUser = { x: startUser.x, y: startUser.y };
          const first = path.commands[0];
          path.commands.push({ x: first.x, y: first.y });
        }
        break;
      case 'S':
      case 's':
      case 'B':
      case 'b':
      case 'B*':
      case 'b*':
        pushPath(true);
        break;
      case 'f':
      case 'F':
      case 'f*':
      case 'n':
        pushPath(false);
        break;
      case 'BT':
        textMatrix = IDENTITY;
        lineMatrix = IDENTITY;
        break;
      case 'ET':
        break;
      case 'Tf':
        if (operands.length >= 2 && operands[1].type === 'number') fontSize = operands[1].value;
        break;
      case 'TL':
        if (numbers.length >= 1) leading = numbers[0];
        break;
      case 'Tm':
        if (numbers.length >= 6) {
          textMatrix = { a: numbers[0], b: numbers[1], c: numbers[2], d: numbers[3], e: numbers[4], f: numbers[5] };
          lineMatrix = { ...textMatrix };
        }
        break;
      case 'Td':
      case 'TD':
        if (numbers.length >= 2) {
          lineMatrix = multiply({ a: 1, b: 0, c: 0, d: 1, e: numbers[0], f: numbers[1] }, lineMatrix);
          textMatrix = { ...lineMatrix };
          if (operator === 'TD') leading = -numbers[1];
        }
        break;
      case 'T*':
        lineMatrix = multiply({ a: 1, b: 0, c: 0, d: 1, e: 0, f: -leading }, lineMatrix);
        textMatrix = { ...lineMatrix };
        break;
      case 'Tj':
      case "'":
      case '"': {
        if (operator !== 'Tj') {
          lineMatrix = multiply({ a: 1, b: 0, c: 0, d: 1, e: 0, f: -leading }, lineMatrix);
          textMatrix = { ...lineMatrix };
        }
        const stringOperand = [...operands].reverse().find((entry) => entry.type === 'string');
        const value = stringOperand?.value?.trim();
        if (value) {
          const position = apply(ctm, textMatrix.e, textMatrix.f);
          const rotation = Math.atan2(ctm.b, ctm.a);
          texts.push({ x: position.x, y: position.y, value, rotation, size: fontSize });
        }
        break;
      }
      case 'TJ': {
        const strings = operands.filter((entry) => entry.type === 'string').map((entry) => entry.value);
        const value = strings.join('').trim();
        if (value) {
          const position = apply(ctm, textMatrix.e, textMatrix.f);
          const rotation = Math.atan2(ctm.b, ctm.a);
          texts.push({ x: position.x, y: position.y, value, rotation, size: fontSize });
        }
        break;
      }
      default:
        break;
    }
    operands.length = 0;
  }
  return { paths, texts };
}

function binaryToString(bytes) {
  let result = '';
  const chunk = 8192;
  for (let i = 0; i < bytes.length; i += chunk) {
    result += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return result;
}

export function parsePdf(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const text = binaryToString(bytes);
  const stats = { streams: 0, decoded: 0, failed: 0, contentStreams: 0 };
  const paths = [];
  const texts = [];
  const streamPattern = /stream\r?\n/g;
  let match;
  while ((match = streamPattern.exec(text)) !== null) {
    const start = match.index + match[0].length;
    const end = text.indexOf('endstream', start);
    if (end === -1) break;
    stats.streams += 1;
    const dictionaryStart = Math.max(0, text.lastIndexOf('<<', match.index));
    const dictionary = text.slice(dictionaryStart, match.index);
    const raw = bytes.subarray(start, end);
    let decodedText = null;
    if (/\/FlateDecode/.test(dictionary)) {
      try {
        decodedText = binaryToString(inflate(raw));
        stats.decoded += 1;
      } catch (error) {
        stats.failed += 1;
      }
    } else if (!/\/Filter/.test(dictionary)) {
      decodedText = binaryToString(raw);
    }
    if (decodedText && looksLikeContent(decodedText)) {
      stats.contentStreams += 1;
      try {
        const parsed = parseContentStream(decodedText);
        for (const path of parsed.paths) paths.push(path);
        for (const text of parsed.texts) texts.push(text);
      } catch (error) {
        stats.failed += 1;
      }
    }
    if (paths.length > MAX_PATHS) {
      stats.truncated = true;
      break;
    }
  }
  return { paths, texts, stats };
}

function looksLikeContent(value) {
  const sample = value.slice(0, 4000);
  const printable = (sample.match(/[\x09\x0A\x0D\x20-\x7E]/g) ?? []).length / Math.max(sample.length, 1);
  if (printable < 0.85) return false;
  return /\s(m|l|re|S|BT|Tj|TJ)\s/.test(value) || /(m|l|re|S|BT|Tj|TJ)\n/.test(value);
}

const LABEL_RULES = [
  { pattern: /(pompe|pump|circulateur)/i, kind: 'pompe' },
  { pattern: /(chaudi[èe]re|boiler|pac\b)/i, kind: 'chaudiere' },
  { pattern: /(radiateur|radiator|ventilo)/i, kind: 'terminal' },
  { pattern: /(vanne|valve)/i, kind: 'vanne' },
  { pattern: /(clapet|check)/i, kind: 'clapet' },
  { pattern: /(b[âa]che|ballon|r[ée]servoir|tank)/i, kind: 'reservoir' },
  { pattern: /(filtre|strainer)/i, kind: 'filtre' },
  { pattern: /(compteur|d[ée]bitm[èe]tre|manom[èe]tre)/i, kind: 'instrument' },
  { pattern: /\b(DN\s?\d{2,3})\b/i, kind: 'dn' },
];

export function extractSegments(paths, options = {}) {
  const pointToMeter = options.pointToMeter ?? 0.0254 / 72;
  const scale = options.scale ?? 1;
  const minimumLength = options.minimumLength ?? 0.3;
  const segments = [];
  const seen = new Set();

  for (const path of paths) {
    if (!path.stroke) continue;
    let previous = null;
    for (const command of path.commands) {
      const point = { x: command.x * pointToMeter * scale, y: -command.y * pointToMeter * scale };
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
        }
      }
      previous = point;
    }
  }
  return segments;
}

export function detectLabels(texts, options = {}) {
  const pointToMeter = options.pointToMeter ?? 0.0254 / 72;
  const scale = options.scale ?? 1;
  const labels = [];
  for (const text of texts) {
    const value = text.value.replace(/\s+/g, ' ').trim();
    if (value.length < 2) continue;
    for (const rule of LABEL_RULES) {
      if (rule.pattern.test(value)) {
        labels.push({
          value,
          kind: rule.kind,
          x: text.x * pointToMeter * scale,
          y: -text.y * pointToMeter * scale,
        });
        break;
      }
    }
  }
  return labels;
}
