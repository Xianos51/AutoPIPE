import test from 'node:test';
import assert from 'node:assert/strict';
import { toSI, fromSI, convert, formatValue, parseNumber, unitLabel } from '../src/core/units.js';
import { pipeDimensions, schedulesForSeries } from '../src/core/pipes.js';
import { allowableStress, getMaterial } from '../src/core/materials.js';
import { fluidProperties, getFluid } from '../src/core/fluids.js';
import { createRequire } from 'node:module';
import { inflate } from '../src/pdf/inflate.js';
import { parsePdf, extractSegments, detectLabels, parseContentStream } from '../src/pdf/parser.js';

const require = createRequire(import.meta.url);

test('conversions d’unités aller-retour', () => {
  const cases = [
    ['pressure', 6e5, 'US'],
    ['temperature', 353.15, 'US'],
    ['flowVolume', 2.5 / 3600, 'US'],
    ['velocity', 1.5, 'US'],
    ['length', 12.5, 'US'],
    ['stress', 1.379e8, 'US'],
  ];
  for (const [quantity, value, system] of cases) {
    const roundTrip = toSI(quantity, fromSI(quantity, value, system), system);
    assert.ok(Math.abs(roundTrip - value) / Math.max(Math.abs(value), 1) < 1e-9, `${quantity}`);
  }
});

test('les longueurs SI sont identiques et les conversions US sont correctes', () => {
  assert.equal(toSI('length', 12.5, 'SI'), 12.5);
  assert.equal(fromSI('length', 12.5, 'SI'), 12.5);
  assert.ok(Math.abs(toSI('length', 1, 'US') - 0.3048) < 1e-12, '1 ft = 0.3048 m');
  assert.ok(Math.abs(fromSI('length', 1, 'US') - 3.280839895) < 1e-6, '1 m = 3.2808 ft');
  assert.equal(toSI('elevation', 100, 'SI'), 100);
  assert.ok(Math.abs(toSI('elevation', 1, 'US') - 0.3048) < 1e-12);
});

test('la conversion Kv/Cv utilise le facteur 1.156', () => {
  assert.ok(Math.abs(toSI('kv', 1.156, 'US') - 1) < 1e-9, '1.156 Cv = 1 Kv');
  assert.ok(Math.abs(fromSI('kv', 1, 'US') - 1.156) < 1e-9, '1 Kv = 1.156 Cv');
});

test('les températures utilisent un décalage et non un facteur', () => {
  assert.equal(toSI('temperature', 0, 'SI'), 273.15);
  assert.equal(toSI('temperature', 100, 'SI'), 373.15);
  assert.ok(Math.abs(toSI('temperature', 212, 'US') - 373.15) < 1e-9);
  assert.ok(Math.abs(fromSI('temperature', 373.15, 'US') - 212) < 1e-9);
  assert.ok(Math.abs(convert('deltaTemperature', 10, 'SI', 'US') - 18) < 1e-9);
});

test('formatage et analyse des nombres', () => {
  assert.equal(parseNumber('1 234,5'), 1234.5);
  assert.equal(parseNumber(''), Number.NaN);
  assert.equal(unitLabel('pressure', 'SI'), 'bar');
  assert.ok(formatValue('pressure', 1e5, 'SI', 2).includes('1'));
});

test('table des tubes cohérente', () => {
  const dn50 = pipeDimensions(50, 'Sch40');
  assert.ok(Math.abs(dn50.od - 0.0603) < 1e-9);
  assert.ok(Math.abs(dn50.wall - 0.00391) < 1e-9);
  assert.equal(pipeDimensions(50, 'inconnu') !== null, true);
  assert.deepEqual(schedulesForSeries('ASME-B36.10').includes('Sch40'), true);
});

test('contraintes admissibles décroissantes avec la température', () => {
  const cold = allowableStress('A106-B', 20);
  const hot = allowableStress('A106-B', 400);
  assert.ok(cold > hot);
  assert.ok(Math.abs(cold - 137.9e6) < 1e6);
  assert.equal(getMaterial('inconnu').id, 'A106-B');
});

test('propriétés du fluide variables avec la température', () => {
  const water = getFluid('eau');
  const cold = fluidProperties({ id: water.id }, 283.15);
  const hot = fluidProperties({ id: water.id }, 353.15);
  assert.ok(cold.density > hot.density);
  assert.ok(cold.viscosity > hot.viscosity);
  assert.ok(fluidProperties({ id: 'personnalise', custom: { density: 1100, viscosity: 2e-3, cp: 3500, conductivity: 0.4 } }, 293.15).density === 1100);
});

test('décompression DEFLATE d’un flux connu', () => {
  const compressed = new Uint8Array([120, 156, 203, 72, 205, 201, 201, 7, 0, 6, 44, 2, 21]);
  const result = inflate(compressed);
  assert.equal(String.fromCharCode(...result), 'hello');
});

const SAMPLE_PDF = `%PDF-1.4
1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj
2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj
3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 1190 842] /Contents 4 0 R >> endobj
4 0 obj << /Length 320 >>
stream
0 0 m 3000 0 l S
0 0 m 0 2000 l S
100 3000 m 4000 3000 l S
BT /F1 14 Tf 200 3400 Td (Vanne V1 DN50) Tj ET
BT /F1 14 Tf 200 2500 Td (Pompe P2) Tj ET
endstream
endobj
xref
0 5
trailer << /Size 5 >>
%%EOF
`;

test('analyse d’un contenu PDF : tracés et textes', () => {
  const parsed = parsePdf(new TextEncoder().encode(SAMPLE_PDF));
  assert.ok(parsed.paths.length >= 3, `tracés détectés : ${parsed.paths.length}`);
  assert.ok(parsed.texts.length >= 2, `textes détectés : ${parsed.texts.length}`);
  const segments = extractSegments(parsed.paths, { minimumLength: 0.2 });
  assert.ok(segments.length >= 3, `segments : ${segments.length}`);
  const longest = segments.reduce((max, entry) => (entry.length > max.length ? entry : max), segments[0]);
  assert.ok(Math.abs(longest.length - (4000 * 0.0254) / 72) / longest.length < 0.2);
  const labels = detectLabels(parsed.texts);
  const kinds = labels.map((entry) => entry.kind);
  assert.ok(kinds.includes('vanne'), 'libellé « vanne » détecté');
  assert.ok(kinds.includes('pompe'), 'libellé « pompe » détecté');
});

test('le parseur de contenu gère les matrices de texte', () => {
  const result = parseContentStream('BT /F1 10 Tf 1 0 0 1 150 750 Tm (Départ chaufferie) Tj ET');
  assert.equal(result.texts.length, 1);
  assert.equal(result.texts[0].value, 'Départ chaufferie');
  assert.ok(Math.abs(result.texts[0].x - 150) < 1e-6);
  assert.ok(Math.abs(result.texts[0].y - 750) < 1e-6);
});

function buildFlatePdf(content) {
  const zlib = require('node:zlib');
  const compressed = zlib.deflateSync(Buffer.from(content, 'latin1'));
  const head = Buffer.from(
    `%PDF-1.4\n4 0 obj << /Length ${compressed.length} /Filter /FlateDecode >>\nstream\n`,
    'latin1',
  );
  const tail = Buffer.from('\nendstream\nendobj\n%%EOF\n', 'latin1');
  return Buffer.concat([head, compressed, tail]);
}

test('un flux PDF volumineux ne dépasse pas la pile du parseur', () => {
  const lines = ['1 0 0 1 0 0 cm'];
  for (let index = 0; index < 60000; index += 1) {
    const x = 40 + (index % 400) * 5;
    const y = 40 + Math.floor(index / 400) * 4;
    lines.push(`${x} ${y} m ${x + 40} ${y} l S`);
  }
  const parsed = parsePdf(new Uint8Array(buildFlatePdf(lines.join('\n'))));
  assert.ok(parsed.paths.length > 1000, `tracés lus : ${parsed.paths.length}`);
  assert.equal(parsed.stats.failed, 0);
});

test('les courbes sont aplaties en polylignes', () => {
  const parsed = parseContentStream('10 10 m 20 30 40 30 50 10 c S');
  assert.equal(parsed.paths.length, 1);
  assert.ok(parsed.paths[0].commands.length > 4, 'la courbe produit plusieurs points');
  const first = parsed.paths[0].commands[0];
  const last = parsed.paths[0].commands.at(-1);
  assert.equal(first.x, 10);
  assert.equal(last.x, 50);
});
