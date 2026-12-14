(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ATLAS_HISTORY_MODEL = factory();
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  // A shared source is a reading connection, not proof of duplicate content or descent.
  function canonicalSource(value, primary = false) {
    let url;
    try { url = new URL(value); } catch (_) { return null; }
    if (!['http:', 'https:'].includes(url.protocol)) return null;
    const host = url.hostname.toLowerCase().replace(/^(www\.|mobile\.|m\.)/, '');
    if (host === 'x.com' || host === 'twitter.com') {
      const match = url.pathname.match(/^\/(?:[^/]+|i\/web)\/status\/(\d+)(?:\/.*)?$/);
      return match ? `x:${match[1]}` : null;
    }
    if (host === 'youtube.com' || host === 'youtu.be') {
      let video;
      if (host === 'youtu.be') video = url.pathname.split('/')[1];
      else if (url.pathname === '/watch') video = url.searchParams.get('v');
      else video = url.pathname.match(/^\/(?:shorts|embed)\/([^/]+)/)?.[1];
      return /^[A-Za-z0-9_-]{11}$/.test(video || '') ? `youtube:${video}` : null;
    }
    if (!primary) return null;
    const path = url.pathname.replace(/\/+$/, '');
    if (!path || (host !== 'note.com' && /\/(?:search|explore|hashtag|profile|profiles|users?|author|authors|channel)(?:\/|$)/i.test(path))) return null;
    if (/^\/@/.test(path)) return null;
    if (host === 'note.com' && !/^\/[^/]+\/n\/[^/]+$/.test(path)) return null;
    if (host === 'github.com' && path.split('/').filter(Boolean).length < 2) return null;
    url.hash = '';
    for (const key of [...url.searchParams.keys()]) {
      if (/^(utm_.+|fbclid|gclid)$/i.test(key)) url.searchParams.delete(key);
    }
    url.searchParams.sort();
    return `${url.protocol}//${host}${path}${url.search}`;
  }

  function buildOverlapIndex(records) {
    const visible = records.filter((record) => record && record.id && record.publication_status !== 'temporarily_hidden');
    const byId = new Map(visible.map((record) => [record.id, record]));
    const sources = new Map();
    const overlap = new Map(visible.map((record) => [record.id, new Map()]));
    const notebook = (record) => (record._kind || record.record_kind) === 'notebook';
    for (const record of visible) {
      const urls = [record.source_url, ...(Array.isArray(record.source_urls) ? record.source_urls : [])];
      const added = new Set();
      for (const value of urls) {
        if (typeof value !== 'string') continue;
        const key = canonicalSource(value, value === record.source_url);
        if (!key || added.has(key)) continue;
        added.add(key);
        if (!sources.has(key)) sources.set(key, []);
        sources.get(key).push({record, url: value});
      }
    }
    function connect(source, target) {
      const row = overlap.get(source.record.id);
      if (!row.has(target.record.id)) row.set(target.record.id, new Set());
      row.get(target.record.id).add(source.url);
    }
    for (const members of sources.values()) {
      for (let i = 0; i < members.length; i += 1) {
        for (let j = i + 1; j < members.length; j += 1) {
          const first = members[i], second = members[j];
          if (first.record.id === second.record.id || (!notebook(first.record) && !notebook(second.record))) continue;
          connect(first, second);
          connect(second, first);
        }
      }
    }
    const time = (record) => {
      const value = Date.parse(record.date_jst || record._date || '');
      return Number.isFinite(value) ? value : Infinity;
    };
    return new Map([...overlap].map(([id, related]) => [id, [...related].map(([record_id, urls]) => ({record_id, urls: [...urls]}))
      .sort((a, b) => {
        const first = time(byId.get(a.record_id)), second = time(byId.get(b.record_id));
        return (first === second ? 0 : first < second ? -1 : 1) || a.record_id.localeCompare(b.record_id);
      })]));
  }

  // Resolve only explicit links, in both directions. No topic similarity or date inference.
  function buildReferenceIndex(records) {
    const visible = records.filter((record) => record && record.id && record.publication_status !== 'temporarily_hidden');
    const sources = new Map();
    const index = new Map(visible.map((record) => [record.id, {outgoing: [], incoming: []}]));
    const order = new Map(visible.map((record) => [record.id, record.date_jst || record._date || '']));
    for (const record of visible) {
      const key = canonicalSource(record.source_url, true);
      if (!key) continue;
      if (!sources.has(key)) sources.set(key, []);
      sources.get(key).push(record.id);
    }
    for (const record of visible) {
      const seen = new Set();
      const relations = Array.isArray(record._relations) ? record._relations : record.relations;
      for (const relation of Array.isArray(relations) ? relations : []) {
        if (!relation || typeof relation !== 'object') continue;
        const key = canonicalSource(relation.url, true);
        if (!key) continue;
        for (const target of sources.get(key) || []) {
          if (target === record.id || seen.has(`${target}:${relation.type}`)) continue;
          seen.add(`${target}:${relation.type}`);
          const entry = {type: relation.type || '関連', note: relation.note || '', url: relation.url};
          index.get(record.id).outgoing.push({...entry, record_id: target});
          index.get(target).incoming.push({...entry, record_id: record.id});
        }
      }
    }
    const compare = (a, b) => order.get(a.record_id).localeCompare(order.get(b.record_id)) || a.record_id.localeCompare(b.record_id);
    for (const connections of index.values()) {
      connections.outgoing.sort(compare);
      connections.incoming.sort(compare);
    }
    return index;
  }

  return {canonicalSource, buildOverlapIndex, buildReferenceIndex};
});
