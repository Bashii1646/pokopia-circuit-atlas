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
    if (!path || /\/(?:search|explore|hashtag|profile|profiles|users?|author|authors|channel)(?:\/|$)/i.test(path)) return null;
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

  return {canonicalSource, buildOverlapIndex};
});
