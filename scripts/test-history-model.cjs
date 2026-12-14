'use strict';
const assert = require('node:assert/strict');
const {canonicalSource, buildOverlapIndex, buildReferenceIndex} = require('../docs/history-model.js');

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

const references = [
  {id:'original', source_url:'https://x.com/old/status/123', date_jst:'2026-03-01', relations:[]},
  {id:'revision', source_url:'https://x.com/new/status/456', date_jst:'2026-04-01', relations:[
    {type:'quote',url:'https://twitter.com/renamed/status/123?s=20',note:'Referenced in the revision'},
    {type:'quote',url:'https://x.com/old/status/123'},
    {type:'self',url:'https://x.com/new/status/456'},
    {type:'profile',url:'https://x.com/old'}
  ]},
  {id:'nearby', source_url:'https://x.com/other/status/789', date_jst:'2026-03-02', source_urls:['https://x.com/old/status/123']},
  {id:'hidden-ref', publication_status:'temporarily_hidden', source_url:'https://x.com/hidden/status/999', relations:[{url:'https://x.com/old/status/123'}]},
  {id:'article', source_url:'https://note.com/author/n/abcd', date_jst:'2026-05-01'},
  {id:'mention', source_url:'https://x.com/other/status/888', date_jst:'2026-06-01', relations:[{url:'https://note.com/author/n/abcd#intro',type:'cited'}]},
];
const referenceSnapshot = JSON.stringify(references);
const referenceIndex = buildReferenceIndex(references);
assert.equal(referenceIndex.get('original').incoming.length,1,'canonical aliases must deduplicate');
assert.equal(referenceIndex.get('original').incoming[0].record_id,'revision');
assert.equal(referenceIndex.get('original').incoming[0].type,'quote','preserve relation semantics, do not turn quote into improvement');
assert.equal(referenceIndex.get('revision').outgoing.length,1,'no self/profile connection');
assert.deepEqual(referenceIndex.get('nearby'),{incoming:[],outgoing:[]},'shared source and nearby date do not imply explicit reference');
assert.equal(referenceIndex.get('article').incoming[0].record_id,'mention');
assert.equal(referenceIndex.has('hidden-ref'),false);
assert.equal(JSON.stringify(references),referenceSnapshot);
assert.equal(buildReferenceIndex([{...references[1], _relations:[]}]).get('revision').outgoing.length,0,'approved reader relations take precedence');
console.log('PASS: bidirectional explicit references, aliases, exclusions and relation semantics');
