'use strict';
const assert = require('node:assert/strict');
const {canonicalSource, buildOverlapIndex} = require('../docs/history-model.js');

assert.equal(canonicalSource('https://twitter.com/OldHandle/status/12345?s=46'), 'x:12345');
assert.equal(canonicalSource('https://x.com/NewHandle/status/12345/video/1'), 'x:12345');
assert.equal(canonicalSource('https://x.com/i/web/status/12345'), 'x:12345');
assert.equal(canonicalSource('https://m.youtube.com/watch?v=abcDE12_-34&t=5'), 'youtube:abcDE12_-34');
assert.equal(canonicalSource('https://youtu.be/abcDE12_-34?si=123'), 'youtube:abcDE12_-34');
assert.equal(canonicalSource('https://youtube.com/shorts/abcDE12_-34'), 'youtube:abcDE12_-34');
for (const value of ['https://x.com/author', 'https://x.com/search?q=test', 'https://youtube.com/@author', 'https://youtube.com/results?search_query=test', 'https://note.com/author', 'https://example.com/', 'https://example.com/search?q=test']) {
  assert.equal(canonicalSource(value, true), null, value);
}
assert.equal(canonicalSource('https://example.com/article'), null);
assert.equal(canonicalSource('https://example.com/article/?utm_source=x#section', true), 'https://example.com/article');
assert.equal(canonicalSource('javascript:alert(1)', true), null);

const records = [
  {id: 'post', record_kind: 'post', date_jst: '2026-03-02', source_url: 'https://x.com/a/status/100'},
  {id: 'reply', record_kind: 'post', date_jst: '2026-03-03', source_url: 'https://x.com/b/status/101', source_urls: ['https://x.com/a/status/100']},
  {id: 'memo', record_kind: 'notebook', date_jst: '2026-03-01', source_url: 'https://twitter.com/a/status/100?s=20', source_urls: ['https://x.com/a/status/100', 'https://x.com/a']},
  {id: 'profile', record_kind: 'notebook', date_jst: '2026-03-04', source_url: 'https://x.com/a'},
  {id: 'hidden', record_kind: 'notebook', publication_status: 'temporarily_hidden', source_url: 'https://x.com/a/status/100'},
  {id: 'empty', record_kind: 'notebook'},
];
const before = JSON.stringify(records);
const index = buildOverlapIndex(records);
assert.deepEqual(index.get('post'), [{record_id: 'memo', urls: ['https://x.com/a/status/100']}]);
assert.deepEqual(index.get('reply'), [{record_id: 'memo', urls: ['https://x.com/a/status/100']}]);
assert.deepEqual(index.get('memo'), [
  {record_id: 'post', urls: ['https://twitter.com/a/status/100?s=20']},
  {record_id: 'reply', urls: ['https://twitter.com/a/status/100?s=20']},
]);
assert.deepEqual(index.get('profile'), []);
assert.deepEqual(index.get('empty'), []);
assert.equal(index.has('hidden'), false);
assert.equal(JSON.stringify(records), before, 'reading connections must not mutate or merge source records');

const relatedOnly = buildOverlapIndex([
  {id: 'a', _kind: 'notebook', source_url: 'https://example.com/first', source_urls: ['https://example.com/reference']},
  {id: 'b', _kind: 'notebook', source_url: 'https://example.com/second', source_urls: ['https://example.com/reference']},
]);
assert.deepEqual(relatedOnly.get('a'), [], 'a common secondary web reference is not a duplicate clue');
console.log('PASS: source identity, profile exclusions, notebook overlap, visibility, ordering and immutability');
