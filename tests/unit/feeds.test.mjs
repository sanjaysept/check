import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canonicalUrl, parseFeed, similarTitles, fetchFeed, istDate, plainText } from '../../shared/feeds.ts';
import { EditionSubmission } from '../../shared/schema.ts';
import { CATEGORIES } from '../../shared/categories.ts';
import { readFileSync } from 'node:fs';

test('canonicalUrl strips tracking, www, fragments and normalises hosts', () => {
  assert.equal(canonicalUrl('http://www.Example.com/a/?utm_source=x&b=2&a=1#top'), 'https://example.com/a?a=1&b=2');
  assert.equal(canonicalUrl('https://twitter.com/foo/status/1?s=20'), 'https://x.com/foo/status/1');
  assert.equal(canonicalUrl('https://youtu.be/abc123'), canonicalUrl('https://www.youtube.com/watch?v=abc123'));
  assert.equal(canonicalUrl('javascript:alert(1)'), null);
});

test('parseFeed reads RSS and Atom, rejects entity declarations', () => {
  const rss = `<?xml version="1.0"?><rss version="2.0"><channel><title>T</title>
    <item><title>Release 1.2.0 &amp; notes</title><link>https://example.com/r/1.2.0?utm_medium=rss</link><guid>g1</guid><pubDate>Thu, 17 Dec 2026 10:00:00 GMT</pubDate><description>&lt;p&gt;Hello &lt;b&gt;world&lt;/b&gt;&lt;/p&gt;</description></item>
  </channel></rss>`;
  const r = parseFeed(rss, 's');
  assert.equal(r.length, 1);
  assert.equal(r[0].title, 'Release 1.2.0 & notes');
  assert.equal(r[0].summary, 'Hello world');
  assert.equal(r[0].publishedAt, '2026-12-17T10:00:00.000Z');
  const atom = `<feed xmlns="http://www.w3.org/2005/Atom"><entry><id>tag:1</id><title>v2</title><link rel="alternate" href="https://github.com/o/r/releases/tag/v2"/><updated>2026-12-18T00:00:00Z</updated></entry></feed>`;
  assert.equal(parseFeed(atom, 's')[0].url, 'https://github.com/o/r/releases/tag/v2');
  assert.throws(() => parseFeed('<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a "b">]><rss></rss>', 's'));
});

test('similarTitles catches the same story with different wording', () => {
  assert.ok(similarTitles('Godot 4.8 released with texture streaming', 'Godot 4.8 released with texture streaming support'));
  assert.ok(!similarTitles('Godot 4.8 released', 'Blender 5.3 released'));
});

test('plainText removes markup and caps length', () => {
  assert.equal(plainText('<script>x</script><p>a&nbsp;b</p>'), 'a b');
  assert.ok(plainText('x'.repeat(1000), 50).length <= 50);
});

test('fetchFeed retries 5xx once, never retries 404, and reports errors', async () => {
  let calls = 0;
  const src = { id: 's', name: 'S', homepage: 'https://e.com', feedUrl: 'https://e.com/f', fetch: 'rss', categories: ['radar'], kind: 'official', reliability: 'primary' };
  const r500 = await fetchFeed(src, { etag: null, lastModified: null }, { retries: 1, fetchImpl: async () => { calls++; return new Response('no', { status: 500 }); } });
  assert.equal(r500.status, 'error'); assert.equal(calls, 2);
  calls = 0;
  const r404 = await fetchFeed(src, { etag: null, lastModified: null }, { retries: 2, fetchImpl: async () => { calls++; return new Response('no', { status: 404 }); } });
  assert.equal(r404.status, 'error'); assert.equal(calls, 1);
  const r304 = await fetchFeed(src, { etag: '"a"', lastModified: null }, { fetchImpl: async (_u, init) => { assert.equal(new Headers(init.headers).get('if-none-match'), '"a"'); return new Response(null, { status: 304 }); } });
  assert.equal(r304.status, 'not-modified');
});

test('istDate uses Asia/Kolkata', () => {
  assert.equal(istDate(Date.parse('2026-12-19T19:00:00Z')), '2026-12-20');
  assert.equal(istDate(Date.parse('2026-12-19T18:00:00Z')), '2026-12-19');
});

test('seed edition validates and covers all fourteen volumes', () => {
  const seed = EditionSubmission.parse(JSON.parse(readFileSync('research/seed/2026-12-20.json', 'utf8')));
  assert.equal(seed.kind, 'seed');
  assert.equal(new Set(seed.scans.map((s) => s.category)).size, CATEGORIES.length);
  for (const it of seed.items) if (it.status === 'unverified') assert.equal(it.dateVerified, false);
});
