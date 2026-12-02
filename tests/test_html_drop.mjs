import assert from 'node:assert/strict';
import test from 'node:test';
import { importDropFiles } from '../web/src/fileDrop.ts';

const deck = new File(['slides'], 'Training Brief.HTM');
const pdf = new File(['pages'], 'Guide.pdf');
const page = new File(['report'], 'Report.html');
const files = [deck, pdf, page];

test('a desktop drop sends the original HTML File objects and imports the remaining PDF', () => {
  const sent = [];
  const result = importDropFiles(files, html => sent.push(...html));
  assert.deepEqual(sent, [deck, page]);
  assert.deepEqual(result.accepted, [pdf]);
});

test('ordinary browser drops keep static HTML and preserve selection order', () => {
  assert.deepEqual(importDropFiles(files).accepted, files);
});
