// Hosted-mode helpers that need no browser: reading page results and rescuing cut answers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { excerpt, parseScrape, salvageItems } from '../../src/app/hosted.ts';

const long = 'Release notes. '.repeat(6);

test('salvageItems keeps whole stories from an answer cut short', () => {
  const text = '{"scans":[],"items":[{"title":"A {tricky} \\"one\\"","n":1},{"title":"B","sources":[{"url":"x"}]},{"title":"C","whatCh';
  assert.deepEqual(salvageItems(text).map((x) => x.title), ['A {tricky} "one"', 'B']);
  assert.deepEqual(salvageItems('no json here'), []);
});

test('parseScrape finds the page whichever block it is in', () => {
  const doc = { markdown: long, metadata: { statusCode: 200, publishedTime: '2026-12-19T09:30:00Z' } };
  for (const r of [
    { payload: doc, content: [] },
    { payload: { success: true, data: doc }, content: [] },
    { payload: 'Scraped 1 page.', content: [{ type: 'text', text: 'Scraped 1 page.' }, { type: 'text', text: JSON.stringify(doc) }] },
  ]) {
    const p = parseScrape(r);
    assert.equal(p.ok, true); assert.equal(p.text, long); assert.equal(p.published, '2026-12-19T09:30:00.000Z');
  }
  assert.equal(parseScrape({ payload: { summary: long, metadata: { statusCode: 200 } }, content: [] }).ok, true);
});

test('parseScrape says why a page is not readable', () => {
  assert.match(parseScrape({ payload: { markdown: long, metadata: { statusCode: 404 } }, content: [] }).error, /404/);
  assert.match(parseScrape({ payload: { metadata: { statusCode: 200 } }, content: [] }).error, /no readable text/);
});

test('excerpt keeps the part of a long page that mentions the story', () => {
  const page = `${'Older entry about something else. '.repeat(900)}ComfyUI 0.49.0 adds subgraph publishing. ${'More old entries. '.repeat(900)}`;
  const e = excerpt(page, 'ComfyUI 0.49.0 released');
  assert.ok(e.length < 8000 && e.includes('subgraph publishing'), String(e.length));
  assert.equal(excerpt('short', 'x'), 'short');
});
