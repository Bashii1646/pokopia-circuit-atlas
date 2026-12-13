(() => {
  'use strict';

  const byId = (id) => document.getElementById(id);
  const data = window.ATLAS_DATA;
  const timeline = byId('timeline');
  const pageSize = 24;
  let visibleLimit = pageSize;
  let searchTimer;
  const fields = {
    q: byId('search-input'), category: byId('category-filter'),
    author: byId('author-filter'), month: byId('month-filter'),
    evidence: byId('evidence-filter'), sort: byId('sort-order'),
  };

  const text = (value) => typeof value === 'string' ? value : value == null ? '' : String(value);
  const list = (value) => Array.isArray(value) ? value : value ? [value] : [];
  const normalize = (value) => text(value).normalize('NFKC').toLocaleLowerCase('ja');
  function element(tag, className, content) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (content != null) node.textContent = text(content);
    return node;
  }
  function safeUrl(value) {
    try {
      const url = new URL(text(value));
      return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
    } catch (_) { return null; }
  }
  function link(label, url, className) {
    const href = safeUrl(url);
    if (!href) return null;
    const node = element('a', className, label);
    node.href = href;
    node.target = '_blank';
    node.rel = 'noopener noreferrer';
    return node;
  }
  function option(select, value, label) {
    const node = element('option', '', label);
    node.value = value;
    select.append(node);
  }
  function dateLabel(date) {
    const match = text(date).match(/^(\d{4})-(\d{2})-(\d{2})/);
    return match ? `${match[1]}年${Number(match[2])}月${Number(match[3])}日` : '日付未確認';
  }
  function monthLabel(month) {
    const match = text(month).match(/^(\d{4})-(\d{2})$/);
    return match ? `${match[1]}年${Number(match[2])}月` : '日付未確認';
  }
  const niceNumber = (value) => Number(value || 0).toLocaleString('ja-JP');

  if (!data || !Array.isArray(data.records)) {
    byId('results-count').textContent = '資料を読み込めませんでした。ページを開き直してください。';
    byId('filter-form').hidden = true;
    byId('category-chips').hidden = true;
    return;
  }

  const categories = list(data.categories).filter((item) => item && item.id && item.label);
  const categoryMap = new Map(categories.map((item) => [text(item.id), item]));
  const records = data.records.filter((item) => item && typeof item === 'object').map((item, index) => {
    const date = text(item.date_jst);
    const names = list(item.categories).map(text);
    const author = text(item.author || item.author_name || '著者未確認');
    const authorName = text(item.author_name || item.author || '著者未確認');
    const scope = list(item.review_scope).map(text).join(' / ');
    const notes = list(item.notes).map(text).filter(Boolean);
    const relations = list(item.relations).filter((entry) => entry && typeof entry === 'object');
    const evidence = text(item.evidence_label || '補足確認待ち');
    const combinedText = [item.title, item.summary, author, authorName, ...names,
      ...names.map((id) => categoryMap.get(id)?.label || ''), ...notes, scope,
      ...relations.map((entry) => entry.note || '')].join(' ');
    return {
      ...item, _index: index, _date: date, _time: Date.parse(date),
      _month: /^\d{4}-\d{2}/.test(date) ? date.slice(0, 7) : '',
      _categories: names, _author: author, _authorName: authorName,
      _scope: scope, _notes: notes, _relations: relations, _evidence: evidence,
      _search: normalize(combinedText),
    };
  });
  const authors = new Map();
  for (const record of records) authors.set(record._author, record._authorName);
  const categoryCounts = new Map();
  for (const record of records) for (const id of new Set(record._categories)) {
    categoryCounts.set(id, (categoryCounts.get(id) || 0) + 1);
  }

  byId('record-total').textContent = niceNumber(records.length);
  byId('author-total').textContent = niceNumber(authors.size);
  if (data.meta?.checked_at) byId('archive-date').textContent = `${dateLabel(data.meta.checked_at)} 更新`;
  if (data.meta?.coverage_note) byId('coverage-note').textContent = text(data.meta.coverage_note);

  const chips = byId('category-chips');
  const chipButtons = [];
  function addChip(value, label, count) {
    const button = element('button', 'category-chip', label);
    button.type = 'button';
    button.dataset.category = value;
    button.setAttribute('aria-pressed', String(value === ''));
    button.append(element('small', '', niceNumber(count)));
    button.addEventListener('click', () => {
      fields.category.value = value;
      refresh(true);
    });
    chips.append(button);
    chipButtons.push(button);
  }
  addChip('', 'すべて', records.length);
  for (const category of categories) {
    option(fields.category, text(category.id), text(category.label));
    addChip(text(category.id), text(category.label), categoryCounts.get(text(category.id)) || 0);
  }
  for (const [author, name] of [...authors.entries()].sort((a, b) => a[1].localeCompare(b[1], 'ja'))) {
    option(fields.author, author, name === author ? name : `${name}（${author.startsWith('@') ? author : `@${author}`}）`);
  }
  for (const month of [...new Set(records.map((item) => item._month).filter(Boolean))].sort()) {
    option(fields.month, month, monthLabel(month));
  }
  for (const evidence of [...new Set(records.map((item) => item._evidence))].sort((a, b) => a.localeCompare(b, 'ja'))) {
    option(fields.evidence, evidence, evidence);
  }

  const params = new URLSearchParams(window.location.search);
  for (const [key, field] of Object.entries(fields)) {
    const value = params.get(key);
    if (value != null && (key === 'q' || [...field.options].some((item) => item.value === value))) field.value = value;
  }
  function updateUrl() {
    try {
      const url = new URL(window.location.href);
      for (const [key, field] of Object.entries(fields)) {
        if (field.value && !(key === 'sort' && field.value === 'oldest')) url.searchParams.set(key, field.value);
        else url.searchParams.delete(key);
      }
      window.history.replaceState(null, '', url);
    } catch (_) { /* Filtering also works when file URLs disallow history changes. */ }
  }
  function evidenceKind(label) {
    if (/引き継|既存|旧記録|過去/.test(label)) return 'archive';
    if (/待ち|未確認|候補/.test(label)) return 'pending';
    return 'checked';
  }
  function relationLabel(type) {
    const labels = { reply: '返信先', reply_parent: '返信先', reply_to: '返信先', quote: '引用先',
      cited: '参照先', reference: '参照先', linked_in_body: '本文のリンク', inspired_by: '参考にした投稿',
      derived_from: '元になった投稿', improvement: '改良', correction: '訂正', supersedes: '更新前の記録' };
    return labels[type] || text(type) || '関連';
  }
  function renderCard(record) {
    const card = element('article', 'record-card');
    const headingId = `record-heading-${record._index}`;
    card.setAttribute('aria-labelledby', headingId);
    const meta = element('div', 'record-meta');
    const date = element('time', 'record-date', dateLabel(record._date));
    if (Number.isFinite(record._time)) date.dateTime = record._date;
    meta.append(date);
    meta.append(element('span', 'record-author', record._authorName));
    const badge = element('span', 'evidence-badge', record._evidence);
    badge.dataset.kind = evidenceKind(record._evidence);
    meta.append(badge);
    const heading = element('h3', '', record.title || 'タイトル未設定');
    heading.id = headingId;
    card.append(meta, heading, element('p', 'record-summary', record.summary || '概要を整理しています。'));
    const bottom = element('div', 'record-bottom');
    const tags = element('div', 'record-tags');
    for (const id of record._categories) tags.append(element('span', 'record-tag', categoryMap.get(id)?.label || id));
    bottom.append(tags);
    const primaryUrl = safeUrl(record.source_url) || list(record.source_urls).map(safeUrl).find(Boolean);
    const primary = link('原典を見る ↗', primaryUrl, 'source-link');
    if (primary) bottom.append(primary);
    card.append(bottom);

    const secondaryUrls = [...new Set(list(record.source_urls).map(safeUrl).filter((url) => url && url !== primaryUrl))];
    if (record._scope || record._notes.length || record._relations.length || secondaryUrls.length) {
      const details = element('details', 'record-details');
      details.append(element('summary', '', '補足・出典の関係を見る'));
      const content = element('div', 'record-detail-content');
      if (record._scope) {
        content.append(element('span', 'detail-label', '確認した範囲'));
        content.append(element('p', '', record._scope));
      }
      if (record._notes.length) {
        content.append(element('span', 'detail-label', '条件・注意点'));
        const notes = element('ul');
        for (const note of record._notes) notes.append(element('li', '', note));
        content.append(notes);
      }
      if (record._relations.length) {
        content.append(element('span', 'detail-label', '投稿どうしの関係'));
        const relations = element('ul');
        for (const relation of record._relations) {
          const row = element('li');
          row.append(element('span', 'relation-type', relationLabel(relation.type)));
          const source = link(relation.note || '関連する原典', relation.url);
          if (source) row.append(source);
          else row.append(document.createTextNode(text(relation.note)));
          relations.append(row);
        }
        content.append(relations);
      }
      if (secondaryUrls.length) {
        content.append(element('span', 'detail-label', 'この項目のほかの出典'));
        const sources = element('ul');
        secondaryUrls.forEach((url, index) => {
          const row = element('li');
          row.append(link(`出典 ${index + 2} ↗`, url));
          sources.append(row);
        });
        content.append(sources);
      }
      details.append(content);
      card.append(details);
    }
    return card;
  }
  function filteredRecords() {
    const terms = normalize(fields.q.value).split(/\s+/).filter(Boolean);
    const filtered = records.filter((record) =>
      (!fields.category.value || record._categories.includes(fields.category.value)) &&
      (!fields.author.value || record._author === fields.author.value) &&
      (!fields.month.value || record._month === fields.month.value) &&
      (!fields.evidence.value || record._evidence === fields.evidence.value) &&
      terms.every((term) => record._search.includes(term)));
    const direction = fields.sort.value === 'newest' ? -1 : 1;
    return filtered.sort((a, b) => {
      if (!Number.isFinite(a._time)) return Number.isFinite(b._time) ? 1 : a._index - b._index;
      if (!Number.isFinite(b._time)) return -1;
      return (a._time - b._time) * direction || a._index - b._index;
    });
  }
  function refresh(resetPage) {
    if (resetPage) visibleLimit = pageSize;
    const results = filteredRecords();
    const shown = results.slice(0, visibleLimit);
    const fragment = document.createDocumentFragment();
    let lastMonth = null;
    for (const record of shown) {
      if (record._month !== lastMonth) {
        fragment.append(element('div', 'month-marker', monthLabel(record._month)));
        lastMonth = record._month;
      }
      fragment.append(renderCard(record));
    }
    timeline.replaceChildren(fragment);
    byId('results-count').textContent = `${niceNumber(results.length)}件の記録${results.length !== records.length ? ` / 全${niceNumber(records.length)}件` : ''}`;
    byId('shown-count').textContent = results.length ? `${niceNumber(results.length)}件中 ${niceNumber(shown.length)}件を表示` : '';
    byId('load-more').hidden = shown.length >= results.length;
    byId('empty-state').hidden = results.length > 0;
    byId('category-description').textContent = categoryMap.get(fields.category.value)?.description || '';
    for (const button of chipButtons) button.setAttribute('aria-pressed', String(button.dataset.category === fields.category.value));
    updateUrl();
  }
  function resetFilters() {
    clearTimeout(searchTimer);
    for (const [key, field] of Object.entries(fields)) field.value = key === 'sort' ? 'oldest' : '';
    refresh(true);
  }
  byId('filter-form').addEventListener('submit', (event) => { event.preventDefault(); clearTimeout(searchTimer); refresh(true); });
  fields.q.addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => refresh(true), 150); });
  for (const [key, field] of Object.entries(fields)) if (key !== 'q') field.addEventListener('change', () => refresh(true));
  byId('reset-filters').addEventListener('click', resetFilters);
  byId('empty-reset').addEventListener('click', () => { resetFilters(); fields.q.focus(); });
  byId('load-more').addEventListener('click', () => { visibleLimit += pageSize; refresh(false); });
  refresh(false);
})();
