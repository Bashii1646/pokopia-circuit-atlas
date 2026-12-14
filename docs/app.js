(() => {
  'use strict';

  const byId = (id) => document.getElementById(id);
  function revealAnchor(hash, scroll = false) {
    let id;
    try { id = decodeURIComponent(hash.slice(1)); } catch (_) { return; }
    const target = byId(id);
    if (!target) return;
    if (target.closest('#timeline-view') && byId('timeline-view').hidden) switchView('timeline');
    if (target.closest('#paths-view') && byId('paths-view').hidden) switchView('paths');
    for (let node = target; node; node = node.parentElement) {
      if (node.tagName === 'DETAILS') node.open = true;
    }
    if (scroll) target.scrollIntoView({behavior: 'instant', block: 'start'});
  }
  document.addEventListener('click', (event) => {
    const anchor = event.target.closest('a[href^="#"]');
    if (anchor && !event.defaultPrevented && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey && event.button === 0) {
      event.preventDefault();
      navigate(() => {
        if (anchor.closest('#record-dialog')) hideRecord();
        if (anchor.hasAttribute('data-history-start')) {
          collection = 'posts'; resetFilters(); byId('find-tools').open = false; switchView('timeline');
        }
        if (anchor.hasAttribute('data-open-find')) { switchView('timeline'); byId('find-tools').open = true; }
        if (anchor.hasAttribute('data-open-paths')) { selectedPath = ''; switchView('paths'); }
        setAnchor(anchor.getAttribute('href'));
        revealAnchor(anchor.getAttribute('href'), true);
      });
    }
  });
  const data = window.ATLAS_DATA;
  const readerCopy = window.ATLAS_READER_COPY;
  const timeline = byId('timeline');
  const pageSize = 24;
  let visibleLimit = pageSize;
  let searchTimer;
  let collection = 'posts';
  let readingView = 'timeline';
  let selectedPath = '';
  let pathVisibleLimit = 12;
  let focusedRecord = '';
  let selectedStarter = '';
  let restoringHistory = true;
  let navigating = false;
  let pendingHash = null;
  const recordTrail = [];
  const fields = {
    q: byId('search-input'), category: byId('category-filter'),
    author: byId('author-filter'), month: byId('month-filter'),
    sort: byId('sort-order'),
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
  function recordDateLabel(record) {
    return record.date_end && record.date_end.slice(0, 10) !== record._date.slice(0, 10)
      ? `${dateLabel(record._date)}〜${dateLabel(record.date_end)}` : dateLabel(record._date);
  }
  function monthLabel(month) {
    const match = text(month).match(/^(\d{4})-(\d{2})$/);
    return match ? `${match[1]}年${Number(match[2])}月` : '日付未確認';
  }
  const niceNumber = (value) => Number(value || 0).toLocaleString('ja-JP');

  if (!data || !Array.isArray(data.records) || !readerCopy || typeof readerCopy !== 'object') {
    byId('results-count').textContent = '資料を読み込めませんでした。ページを開き直してください。';
    byId('filter-form').hidden = true;
    byId('category-chips').hidden = true;
    revealAnchor(window.location.hash, true);
    return;
  }

  const categories = list(data.categories).filter((item) => item && item.id && item.label);
  const categoryMap = new Map(categories.map((item) => [text(item.id), item]));
  const records = data.records.filter((item) => item && typeof item === 'object' && item.publication_status !== 'temporarily_hidden').map((original, index) => {
    const item = {...original, ...readerCopy[original.id]};
    const date = text(item.date_jst);
    const names = list(item.categories).map(text);
    const author = text(item.author || item.author_name || '著者未確認');
    const authorName = text(item.author_name || item.author || '著者未確認');
    const scope = list(item.review_scope).map(text).join(' / ');
    const notes = list(item.notes).map(text).filter(Boolean);
    const relations = list(item.relations).filter((entry) => entry && typeof entry === 'object');
    const combinedText = [item.title, item.summary, author, authorName, ...notes, item.version_notice?.label,
      item.version_notice?.text].join(' ');
    return {
      ...item, _index: index, _date: date, _time: Date.parse(date),
      _month: /^\d{4}-\d{2}/.test(date) ? date.slice(0, 7) : '',
      _categories: names, _author: author, _authorName: authorName,
      _kind: item.record_kind || (text(item.id).startsWith('existing-') ? 'notebook' : 'post'),
      _scope: scope, _notes: notes, _relations: relations,
      _search: normalize(combinedText),
    };
  });
  const urlRecord = new Map(records.map((record) => [record.source_url, record]));
  const recordMap = new Map(records.map((record) => [record.id, record]));
  const paths = list(window.ATLAS_CIRCUIT_PATHS).filter((path) =>
    path && path.id && list(path.steps).length > 1 && path.steps.every((step) => recordMap.has(step.record_id)));
  const pathMap = new Map(paths.map((path) => [path.id, path]));
  const starterPicks = list(window.ATLAS_STARTER_PICKS).filter((pick) => pick && recordMap.has(pick.record_id)
    && pathMap.get(pick.path_id)?.steps.some((step) => step.record_id === pick.record_id));
  const starterMap = new Map(starterPicks.map((pick) => [pick.id, pick]));
  const pathEndDate = (path) => path.steps.map((step) => {
    const record = recordMap.get(step.record_id);
    return text(record.date_end || record._date).slice(0, 10);
  }).sort().at(-1);
  const recordPaths = new Map();
  for (const path of paths) for (const step of path.steps) {
    if (!recordPaths.has(step.record_id)) recordPaths.set(step.record_id, []);
    recordPaths.get(step.record_id).push(path);
  }
  const overlaps = window.ATLAS_HISTORY_MODEL?.buildOverlapIndex(records) || new Map();
  const references = window.ATLAS_HISTORY_MODEL?.buildReferenceIndex(records) || new Map();
  const pathFields = {pathq: byId('path-search'), pathcategory: byId('path-category'), pathchange: byId('path-change'), pathsort: byId('path-sort')};
  for (const category of categories) option(pathFields.pathcategory, category.id, category.label);
  const changeKinds = {
    improvement: /改良|小型|改善|拡張|発展|高速|長時間|省|簡略|追加|更新|見直し|再整理/, alternative: /置換|別|比較|応用|組み合わせ|代用/,
    correction: /訂正|修正|撤回|不成立|失敗|制約|制限|条件|注意|対策|限界|不具合|回避|未解決|留保|届かな/, verification: /計測|測定|検証|観察|観測|仮説|追試|調査|再現|確認/,
  };
  const authors = new Map();
  for (const record of records) authors.set(record._author, record._authorName);
  const categoryCounts = new Map();
  for (const record of records) for (const id of new Set(record._categories)) {
    categoryCounts.set(id, (categoryCounts.get(id) || 0) + 1);
  }

  const postRecords = records.filter((record) => record._kind === 'post');
  byId('record-total').textContent = niceNumber(postRecords.length);
  byId('author-total').textContent = niceNumber(new Set(postRecords.map((record) => record._author)).size);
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
    option(fields.author, author, name === author || author.includes(':') ? name : `${name}（${author.startsWith('@') ? author : `@${author}`}）`);
  }
  for (const month of [...new Set(records.map((item) => item._month).filter(Boolean))].sort()) {
    option(fields.month, month, monthLabel(month));
  }
  const periodButtons = [];
  for (const month of ['', ...new Set(records.map((item) => item._month).filter(Boolean))].sort()) {
    const button = element('button', '', month ? `${Number(month.slice(5))}月` : 'すべての月');
    button.type = 'button';
    button.dataset.month = month;
    button.setAttribute('aria-label', month ? monthLabel(month) : 'すべての月');
    button.addEventListener('click', () => { fields.month.value = month; refresh(true); });
    byId('period-options').append(button);
    periodButtons.push(button);
  }
  const params = new URLSearchParams(window.location.search);
  if (params.get('view') === 'paths' || pathMap.has(params.get('path'))) readingView = 'paths';
  if (pathMap.has(params.get('path'))) selectedPath = params.get('path');
  if (recordMap.has(params.get('record'))) focusedRecord = params.get('record');
  if (starterMap.has(params.get('start'))) selectedStarter = params.get('start');
  for (const [key, field] of Object.entries(pathFields)) {
    const value = params.get(key);
    if (value != null && (key === 'pathq' || [...field.options].some((item) => item.value === value))) field.value = value;
  }
  if (['posts', 'notebook', 'all'].includes(params.get('collection'))) collection = params.get('collection');
  for (const [key, field] of Object.entries(fields)) {
    const value = params.get(key);
    if (value != null && (key === 'q' || [...field.options].some((item) => item.value === value))) field.value = value;
  }
  if ([...Object.entries(fields)].some(([key, field]) => field.value && key !== 'sort')) byId('find-tools').open = true;
  function historySnapshot() {
    return {atlasReader: 1, scroll: [window.scrollX, window.scrollY], visibleLimit, pathVisibleLimit,
      recordTrail: [...recordTrail], recordScroll: byId('record-dialog').scrollTop,
      recordDetails: [...byId('record-dialog-body').querySelectorAll('details')].map((details) => details.open),
      starterOpen: byId('start-here').open,
      comparisonOpen: Boolean(byId('starter-result').querySelector('details')?.open),
      findOpen: byId('find-tools').open, pathFiltersOpen: byId('path-filter-tools').open};
  }
  function readerUrl() {
    const url = new URL(window.location.href);
    if (pendingHash !== null) url.hash = pendingHash;
    url.searchParams.delete('evidence');
    if (readingView === 'paths') url.searchParams.set('view', 'paths');
    else url.searchParams.delete('view');
    if (readingView === 'paths' && selectedPath) url.searchParams.set('path', selectedPath);
    else url.searchParams.delete('path');
    if (focusedRecord) url.searchParams.set('record', focusedRecord);
    else url.searchParams.delete('record');
    if (selectedStarter) url.searchParams.set('start', selectedStarter);
    else url.searchParams.delete('start');
    for (const [key, field] of Object.entries(pathFields)) {
      if (field.value.trim() && !(key === 'pathsort' && field.value === 'oldest')) url.searchParams.set(key, field.value.trim());
      else url.searchParams.delete(key);
    }
    if (collection === 'posts') url.searchParams.delete('collection');
    else url.searchParams.set('collection', collection);
    for (const [key, field] of Object.entries(fields)) {
      if (field.value && !(key === 'sort' && field.value === 'oldest')) url.searchParams.set(key, field.value);
      else url.searchParams.delete(key);
    }
    return url;
  }
  function updateUrl() {
    if (restoringHistory || navigating) return;
    try {
      window.history.replaceState(historySnapshot(), '', readerUrl());
    } catch (_) { /* Filtering also works when file URLs disallow history changes. */ }
  }
  function setAnchor(hash) {
    if (navigating) pendingHash = hash;
    else if (!restoringHistory) {
      const url = new URL(window.location.href); url.hash = hash;
      try { window.history.replaceState(historySnapshot(), '', url); } catch (_) { /* Keep local navigation usable. */ }
    }
  }
  function navigate(action) {
    if (restoringHistory || navigating) { action(); return; }
    // Commit pending typing to the page being left, not to the destination.
    clearTimeout(searchTimer);
    updateUrl();
    const previousUrl = window.location.href;
    navigating = true; pendingHash = null;
    try { action(); } finally {
      navigating = false;
      try {
        const url = readerUrl();
        window.history[url.href === previousUrl ? 'replaceState' : 'pushState'](historySnapshot(), '', url);
      } catch (_) { /* Local file readers may restrict History API writes. */ }
      pendingHash = null;
    }
  }
  function hideRecord() {
    focusedRecord = ''; recordTrail.length = 0;
    if (byId('record-dialog').open) byId('record-dialog').close();
  }
  function restoreLocation() {
    clearTimeout(searchTimer);
    const saved = window.history.state?.atlasReader === 1 ? window.history.state : null;
    const query = new URLSearchParams(window.location.search);
    restoringHistory = true;
    hideRecord();
    selectedPath = pathMap.has(query.get('path')) ? query.get('path') : '';
    readingView = selectedPath || query.get('view') === 'paths' ? 'paths' : 'timeline';
    selectedStarter = starterMap.has(query.get('start')) ? query.get('start') : '';
    collection = ['posts', 'notebook', 'all'].includes(query.get('collection')) ? query.get('collection') : 'posts';
    for (const [key, field] of Object.entries({...fields, ...pathFields})) {
      const value = query.get(key);
      field.value = value !== null && (key === 'q' || key === 'pathq' || [...field.options].some((item) => item.value === value))
        ? value : (key === 'sort' || key === 'pathsort' ? 'oldest' : '');
    }
    visibleLimit = saved?.visibleLimit || pageSize;
    pathVisibleLimit = saved?.pathVisibleLimit || 12;
    if (selectedStarter) showStarter(selectedStarter);
    else {
      byId('starter-result').replaceChildren(); byId('starter-result').hidden = true;
      byId('starter-choices').querySelectorAll('button').forEach((button) => button.setAttribute('aria-pressed', 'false'));
    }
    byId('start-here').open = saved?.starterOpen ?? Boolean(selectedStarter && !selectedPath);
    const comparison = byId('starter-result').querySelector('details');
    if (comparison) comparison.open = Boolean(saved?.comparisonOpen);
    byId('find-tools').open = saved?.findOpen ?? Object.entries(fields).some(([key, field]) => key !== 'sort' && field.value);
    byId('path-filter-tools').open = Boolean(saved?.pathFiltersOpen);
    refresh(false); switchView(readingView);
    revealAnchor(window.location.hash, !saved?.scroll);
    if (recordMap.has(query.get('record'))) {
      showRecord(query.get('record'));
      recordTrail.push(...list(saved?.recordTrail).filter((id) => recordMap.has(id)));
      byId('record-dialog-back').hidden = !recordTrail.length;
      byId('record-dialog-body').querySelectorAll('details').forEach((details, index) => {
        details.open = Boolean(saved?.recordDetails?.[index]);
      });
      byId('record-dialog').scrollTop = saved?.recordScroll || 0;
    }
    restoringHistory = false;
    if (saved?.scroll) window.scrollTo(...saved.scroll);
  }
  window.addEventListener('popstate', restoreLocation);
  function relationLabel(type) {
    const labels = { reply: '返信先', reply_parent: '返信先', reply_to: '返信先', quote: '引用先',
      cited: '参照先', reference: '参照先', linked_in_body: '本文のリンク', inspired_by: '参考にした投稿',
      derived_from: '元になった投稿', improvement: '改良', correction: '訂正', supersedes: '更新前の記録' };
    return labels[type] || text(type) || '関連';
  }
  function renderCard(record, context = 'timeline') {
    const card = element('article', 'record-card');
    const headingId = `record-heading-${context}-${record._index}`;
    card.setAttribute('aria-labelledby', headingId);
    const meta = element('div', 'record-meta');
    const range = record.date_end && text(record.date_end).slice(0, 10) !== record._date.slice(0, 10);
    const date = element('time', 'record-date', dateLabel(record._date) + (range ? ` 〜 ${dateLabel(record.date_end)}` : ''));
    if (Number.isFinite(record._time)) date.dateTime = record._date;
    meta.append(date);
    meta.append(element('span', 'record-author', record._authorName));
    if (record._kind === 'notebook') meta.append(element('span', 'record-kind', '過去メモ'));
    else if (record.source_type === 'article') meta.append(element('span', 'record-kind', '解説記事'));
    else if (record.source_type === 'youtube') meta.append(element('span', 'record-kind', '動画資料'));
    else if (collection === 'all') meta.append(element('span', 'record-kind', '投稿・返信'));
    const heading = element('h3', '', record.title || 'タイトル未設定');
    heading.id = headingId;
    card.append(meta, heading, element('p', 'record-summary', record.summary || '概要を整理しています。'));
    if (record.version_notice) {
      const notice = element('aside', 'record-version');
      notice.append(element('strong', '', record.version_notice.label || '水運搬のバージョンに注意'));
      notice.append(element('p', '', record.version_notice.text));
      const version = record.version_notice.used_version;
      notice.append(element('span', 'version-status', record.version_notice.version_status_label || (version ? `確認した使用Ver：${version}` : '使用Ver未確認')));
      const explanation = element('a', '', 'バージョンの注意点を読む');
      explanation.href = '#water-versions';
      notice.append(explanation);
      card.append(notice);
    }
    const journeys = recordPaths.get(record.id) || [];
    if (journeys.length) {
      const links = element('div', 'record-paths');
      links.append(element('strong', '', '関連する比較・改良'));
      for (const path of journeys) {
        const jump = element('a', '', path.title + ' →');
        jump.href = `?view=paths&path=${encodeURIComponent(path.id)}#path-detail`;
        jump.addEventListener('click', (event) => followPath(event, path.id));
        links.append(jump);
      }
      card.append(links);
    }
    const relatedPosts = [];
    const seenRelated = new Set();
    for (const relation of record._relations) {
      if (relation.url === record.source_url || !safeUrl(relation.url)) continue;
      const match = text(relation.url).match(/^https:\/\/(?:x|twitter)\.com\/([^/?#]+)(?:\/status\/\d+)?\/?$/);
      const key = `${relation.url}:${relation.type}`;
      if (seenRelated.has(key)) continue;
      seenRelated.add(key);
      const target = urlRecord.get(relation.url);
      const handle = match && match[1] !== 'i' ? match[1] : '';
      const who = handle.toLowerCase() === record._author.toLowerCase() ? '本人' : (target?._authorName || (handle ? `@${handle}` : ''));
      relatedPosts.push({...relation, who});
    }
    if (relatedPosts.length) {
      const credits = element('div', 'related-authors');
      credits.append(element('span', '', '前後の投稿・参考元'));
      relatedPosts.sort((a, b) => Number(/訂正|修正|撤回|続報|補足/.test(b.type)) - Number(/訂正|修正|撤回|続報|補足/.test(a.type)));
      for (const relation of relatedPosts.slice(0, 4)) {
        const item = link(`${relationLabel(relation.type)}${relation.who ? ` · ${relation.who}` : ''}`, relation.url);
        if (item) item.title = text(relation.note);
        if (item) credits.append(item);
      }
      if (relatedPosts.length > 4) credits.append(element('span', '', `ほか${relatedPosts.length - 4}件は「条件・補足」へ`));
      card.append(credits);
    }
    const bottom = element('div', 'record-bottom');
    const tags = element('div', 'record-tags');
    for (const id of record._categories) tags.append(element('span', 'record-tag', categoryMap.get(id)?.label || id));
    bottom.append(tags);
    const primaryUrl = safeUrl(record.source_url) || list(record.source_urls).map(safeUrl).find(Boolean);
    const primaryLabel = record.source_type === 'x' ? '元の投稿をXで読む' : record.source_type === 'youtube' ? '元の動画ページを開く' : '元の解説記事を読む';
    const primary = link(primaryLabel, primaryUrl, 'source-link');
    if (primary) bottom.append(primary);
    card.append(bottom);
    const contact = element('a', 'record-contact', 'この記録の訂正・掲載取り下げ');
    contact.href = '#contact';
    contact.addEventListener('click', () => {
      const target = byId('contact-record');
      if (target) {
        target.textContent = `対象：${record.title}（${record.id}）`;
        const source = link('原投稿・資料のURL', primaryUrl);
        if (source) target.append(document.createElement('br'), source);
        target.hidden = false;
      }
    });
    card.append(contact);

    const connections = references.get(record.id);
    if (connections && (connections.outgoing.length || connections.incoming.length)) {
      const related = element('details', 'reference-records');
      const count = new Set([...connections.outgoing, ...connections.incoming].map((entry) => entry.record_id)).size;
      related.append(element('summary', '', `関連する前後の記録（${count}件）`));
      related.append(element('p', '', '投稿・返信・解説のつながりを、資料室の中でたどれます。各リンクの関係を確かめて読んでください。'));
      const grouped = new Map();
      for (const direction of ['outgoing', 'incoming']) {
        for (const entry of connections[direction]) {
          if (!grouped.has(entry.record_id)) grouped.set(entry.record_id, []);
          grouped.get(entry.record_id).push({...entry, direction});
        }
      }
      const entries = element('ul');
      for (const [otherId, links] of [...grouped].sort((a, b) => recordMap.get(a[0])._time - recordMap.get(b[0])._time)) {
        const other = recordMap.get(otherId);
        const row = element('li');
        row.append(element('span', 'shared-meta', `${dateLabel(other._date)} · ${other._authorName}`));
        row.append(recordButton(other));
        const labels = [...new Set(links.map((entry) => `${relationLabel(entry.type)}（${entry.direction === 'incoming' ? '相手から' : 'この記録から'}）`))].join(' / ');
        row.append(element('p', 'connection-label', labels));
        const original = link('原投稿・資料を開く ↗', other.source_url);
        if (original) row.append(original);
        entries.append(row);
      }
      related.append(entries);
      card.append(related);
    }

    const shared = overlaps.get(record.id) || [];
    if (shared.length) {
      const related = element('details', 'overlap-records');
      related.append(element('summary', '', `同じ出典を含む記録（${shared.length}件）`));
      related.append(element('p', '', '出典が一部重なります。各記録の補足や対象範囲は異なることがあります。'));
      const entries = element('ul');
      for (const entry of shared) {
        const other = recordMap.get(entry.record_id);
        if (!other) continue;
        const row = element('li');
        row.append(element('span', 'shared-meta', `${dateLabel(other._date)} · ${other._authorName}${other._kind === 'notebook' ? ' · 過去メモ' : ''}`));
        row.append(recordButton(other));
        const sources = element('div', 'shared-sources');
        entry.urls.forEach((url, i) => sources.append(link(`共通の出典${entry.urls.length > 1 ? ` ${i + 1}` : ''}`, url)));
        row.append(sources);
        entries.append(row);
      }
      related.append(entries);
      card.append(related);
    }

    const secondaryUrls = [...new Set(list(record.source_urls).map(safeUrl).filter((url) => url && url !== primaryUrl))];
    if (record._scope || record._notes.length || record._relations.length || secondaryUrls.length) {
      const details = element('details', 'record-details');
      details.append(element('summary', '', '条件・補足'));
      const content = element('div', 'record-detail-content');
      if (record._scope) {
        content.append(element('span', 'detail-label', '資料の範囲'));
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
          row.append(link(`出典 ${index + 2}`, url));
          sources.append(row);
        });
        content.append(sources);
      }
      details.append(content);
      card.append(details);
    }
    return card;
  }
  function recordButton(record, label = record.title) {
    const button = element('button', 'record-jump', label);
    button.type = 'button';
    button.addEventListener('click', () => navigate(() => showRecord(record.id)));
    return button;
  }
  function showStarter(id, scroll = false) {
    const pick = starterMap.get(id);
    if (!pick) return;
    selectedStarter = id;
    const record = recordMap.get(pick.record_id);
    for (const button of byId('starter-choices').querySelectorAll('button')) {
      button.setAttribute('aria-pressed', String(button.dataset.starter === id));
    }
    const result = byId('starter-result');
    const heading = element('h3', '', record.title);
    heading.id = 'starter-title';
    heading.tabIndex = -1;
    const why = element('p', 'starter-why');
    why.append(element('strong', '', 'ここから読む理由'), element('span', '', pick.why));
    const condition = element('p', 'starter-condition');
    condition.append(element('strong', '', '使う前に確認'), element('span', '', pick.condition));
    const actions = element('div', 'starter-actions');
    actions.append(recordButton(record, 'この作例を読む'));
    const compare = element('a', 'starter-compare', '関連する記録を時系列で読む →');
    compare.href = `?view=paths&path=${encodeURIComponent(pick.path_id)}&start=${encodeURIComponent(id)}#path-detail`;
    compare.addEventListener('click', (event) => followPath(event, pick.path_id));
    actions.append(compare, link('原投稿・資料を開く ↗', record.source_url));
    const reselect = element('a', 'starter-reselect', '目的を選び直す ↑');
    reselect.href = '#starter-choices';
    const dateRange = recordDateLabel(record);
    const kind = record._kind === 'notebook' ? ' · 過去メモ' : '';
    const comparison = element('details', 'starter-comparison');
    comparison.append(element('summary', '', '同じ目的の別案を比べる'));
    comparison.append(element('p', 'starter-comparison-intro', 'やりたいことと、使える条件で選んでみてください。時期や方式が違う作例も並べています。'));
    const options = element('div', 'starter-options');
    for (const option of list(pick.options)) {
      const alternative = recordMap.get(option.record_id);
      if (!alternative || !pathMap.has(option.path_id)) continue;
      const card = element('section', 'starter-option');
      card.append(element('h4', '', option.label), element('p', 'starter-option-title', alternative.title),
        element('p', 'starter-meta', `${alternative._authorName} · ${recordDateLabel(alternative)}${alternative._kind === 'notebook' ? ' · 過去メモ' : ''}`));
      const fit = element('p');
      fit.append(element('strong', '', 'こんなときに'), element('span', '', option.fit));
      const limits = element('p');
      limits.append(element('strong', '', '確認する条件'), element('span', '', option.condition));
      card.append(fit, limits);
      if (alternative.version_notice) card.append(element('p', 'step-warning', alternative.version_notice.label));
      const optionActions = element('div', 'starter-option-actions');
      optionActions.append(recordButton(alternative, 'この案の説明を読む'));
      const history = element('a', '', '比較・改良の流れへ →');
      history.href = `?view=paths&path=${encodeURIComponent(option.path_id)}&start=${encodeURIComponent(id)}#path-detail`;
      history.addEventListener('click', (event) => followPath(event, option.path_id));
      optionActions.append(history);
      card.append(optionActions);
      options.append(card);
    }
    comparison.append(options);
    result.replaceChildren(element('p', 'starter-kicker', `${pick.label}なら、まずこの作例`),
      heading, element('p', 'starter-meta', `${record._authorName} · ${dateRange}${kind}`), why, condition, actions, comparison, reselect);
    result.hidden = false;
    if (scroll) {
      byId('start-here').open = true;
      setAnchor('starter-result');
      result.scrollIntoView({behavior: 'instant', block: 'start'});
      heading.focus({preventScroll: true});
    }
    updateUrl();
  }
  function showRecord(id, goingBack = false) {
    const record = recordMap.get(id);
    if (!record) return;
    if (!byId('record-dialog').open) recordTrail.length = 0;
    else if (!goingBack && focusedRecord && focusedRecord !== id) recordTrail.push(focusedRecord);
    focusedRecord = id;
    byId('record-dialog-body').replaceChildren(renderCard(record, 'dialog'));
    if (!byId('record-dialog').open) byId('record-dialog').showModal();
    byId('record-dialog').scrollTop = 0;
    byId('record-dialog-close').focus();
    byId('record-dialog-back').hidden = !recordTrail.length;
    updateUrl();
  }
  function switchView(view, scroll = false) {
    readingView = view;
    byId('timeline-view').hidden = view !== 'timeline';
    byId('paths-view').hidden = view !== 'paths';
    for (const button of document.querySelectorAll('[data-view]')) button.setAttribute('aria-pressed', String(button.dataset.view === view));
    if (view === 'paths') renderPaths();
    updateUrl();
    let oldTarget;
    try { oldTarget = byId(decodeURIComponent(window.location.hash.slice(1))); } catch (_) { /* Ignore malformed inbound anchors. */ }
    if (scroll || (view === 'paths' && oldTarget?.closest('#timeline-view')) || (view === 'timeline' && oldTarget?.closest('#paths-view'))) {
      setAnchor(view === 'paths' ? (selectedPath ? 'path-detail' : 'paths-view') : 'history-results');
    }
    if (scroll) {
      const target = byId(view === 'paths' ? (selectedPath ? 'path-detail' : 'paths-title') : 'history-results');
      target.scrollIntoView({behavior: 'instant', block: 'start'});
      target.tabIndex = -1;
      target.focus({preventScroll: true});
    }
  }
  function openPath(id) {
    if (!pathMap.has(id)) return;
    navigate(() => {
      hideRecord();
      selectedPath = id;
      byId('start-here').open = false;
      switchView('paths', true);
    });
  }
  function followPath(event, id) {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault(); openPath(id);
  }
  function renderPaths() {
    const directory = byId('path-directory');
    const detail = byId('path-detail');
    const selected = pathMap.get(selectedPath);
    directory.hidden = Boolean(selected);
    byId('paths-intro').hidden = Boolean(selected);
    detail.hidden = !selected;
    byId('path-more').hidden = Boolean(selected);
    if (!selected) {
      detail.replaceChildren();
      const terms = normalize(byId('path-search').value).split(/\s+/).filter(Boolean);
      const matches = paths.filter((path) => {
        if (pathFields.pathcategory.value && !path.steps.some((step) => recordMap.get(step.record_id)._categories.includes(pathFields.pathcategory.value))) return false;
        if (pathFields.pathchange.value && !path.steps.some((step) => changeKinds[pathFields.pathchange.value].test(step.role))) return false;
        const haystack = normalize([path.title, path.intro, path.choose, ...path.steps.flatMap((step) => {
          const record = recordMap.get(step.record_id);
          return [step.role, step.change, record.title, record._authorName, record._author];
        })].join(' '));
        return terms.every((term) => haystack.includes(term));
      }).sort((a, b) => {
        const latest = pathFields.pathsort.value === 'latest';
        const first = latest ? Date.parse(pathEndDate(a)) : recordMap.get(a.steps[0].record_id)._time;
        const second = latest ? Date.parse(pathEndDate(b)) : recordMap.get(b.steps[0].record_id)._time;
        return (latest ? second - first : first - second) || a.id.localeCompare(b.id);
      });
      const filtering = terms.length || pathFields.pathcategory.value || pathFields.pathchange.value;
      byId('path-reset').hidden = !filtering && pathFields.pathsort.value === 'oldest';
      byId('path-filter-tools').querySelector('summary').textContent = pathFields.pathcategory.value || pathFields.pathchange.value || pathFields.pathsort.value !== 'oldest' ? 'ジャンル・違い・並び順を選ぶ（選択中）' : 'ジャンル・違い・並び順を選ぶ';
      byId('paths-count').textContent = `流れ：${matches.length}件${filtering ? ` / 全${paths.length}件` : ''}${matches.length > pathVisibleLimit ? `（${pathVisibleLimit}件表示）` : ''}`;
      byId('path-more').hidden = matches.length <= pathVisibleLimit;
      byId('path-more').textContent = `続きを表示する（残り${Math.max(0, matches.length - pathVisibleLimit)}件）`;
      const fragment = document.createDocumentFragment();
      for (const path of matches.slice(0, pathVisibleLimit)) {
        const card = element('article', 'path-card');
        const heading = element('h3', '', path.title);
        heading.id = `path-heading-${path.id}`;
        card.setAttribute('aria-labelledby', heading.id);
        const first = recordMap.get(path.steps[0].record_id);
        const lastDate = pathEndDate(path);
        card.append(element('p', 'path-meta', first._date.slice(0, 10) === lastDate ? dateLabel(first._date) : `${dateLabel(first._date)}〜${dateLabel(lastDate)}`));
        card.append(heading, element('p', '', path.intro));
        const roles = element('div', 'path-tags');
        for (const role of [...new Set(path.steps.map((step) => step.role))]) roles.append(element('span', 'path-role', role));
        card.append(roles);
        const jump = element('a', 'path-open', `この流れを見る（${path.steps.length}件） →`);
        jump.href = `?view=paths&path=${encodeURIComponent(path.id)}#path-detail`;
        jump.addEventListener('click', (event) => followPath(event, path.id));
        card.append(jump);
        fragment.append(card);
      }
      if (!matches.length) {
        const empty = element('div', 'path-empty');
        empty.append(element('p', '', 'この条件に合う流れはありません。絞り込みを変えるか、投稿の年表も探してみてください。'));
        const search = element('button', 'secondary-button', '投稿の年表で探す');
        search.type = 'button';
        search.addEventListener('click', () => navigate(() => {
          for (const [key, field] of Object.entries(fields)) field.value = key === 'sort' ? 'oldest' : '';
          collection = 'posts';
          fields.q.value = byId('path-search').value;
          fields.category.value = pathFields.pathcategory.value;
          byId('find-tools').open = true;
          refresh(true);
          switchView('timeline', true);
        }));
        empty.append(search);
        fragment.append(empty);
      }
      directory.replaceChildren(fragment);
      return;
    }
    const back = element('button', 'path-back', '← 流れの一覧に戻る');
    back.type = 'button';
    back.addEventListener('click', () => navigate(() => { selectedPath = ''; switchView('paths', true); }));
    const heading = element('h2', '', selected.title);
    const choice = element('aside', 'path-choice');
    choice.append(element('strong', '', '選ぶときのポイント'), element('p', '', selected.choose));
    const steps = element('ol', 'path-steps');
    selected.steps.forEach((step, index) => {
      const record = recordMap.get(step.record_id);
      const row = element('li', 'path-step');
      row.id = `path-step-${index + 1}`;
      const meta = element('div', 'step-meta');
      const dateRange = record.date_end && record.date_end.slice(0, 10) !== record._date.slice(0, 10);
      meta.append(element('span', 'step-number', String(index + 1)), element('span', 'path-role', step.role), element('time', '', dateRange ? `${dateLabel(record._date)}〜${dateLabel(record.date_end)}` : dateLabel(record._date)));
      if (record._kind === 'notebook') meta.append(element('span', 'path-role', '過去メモ'));
      if (/訂正|撤回|失敗/.test(step.role)) row.classList.add('step-correction');
      row.append(meta, element('p', 'step-author', record._authorName), element('h3', '', record.title));
      if (step.from) {
        const parent = selected.steps.findIndex((item) => item.record_id === step.from);
        const origin = element('p', 'step-origin');
        origin.append(document.createTextNode('元になった記録：'));
        const jump = element('a', '', `${parent + 1}. ${recordMap.get(step.from).title}`);
        jump.href = `#path-step-${parent + 1}`;
        origin.append(jump);
        row.append(origin);
      }
      row.append(element('p', 'step-change', step.change));
      if (record.version_notice) row.append(element('p', 'step-warning', record.version_notice.label));
      const actions = element('div', 'step-actions');
      actions.append(recordButton(record, '説明・条件を読む'));
      const original = link('原投稿・資料を開く ↗', record.source_url);
      if (original) actions.append(original);
      row.append(actions);
      steps.append(row);
    });
    detail.replaceChildren(back, heading, element('p', 'path-description', selected.intro), choice,
      element('p', 'path-reading-note', '日付順の記録です。隣り合うだけでは改良・派生を意味しません。「元になった記録」から参考関係をたどれます。'), steps);
    const starter = starterMap.get(selectedStarter);
    if (starter?.path_id === selected.id || list(starter?.options).some((option) => option.path_id === selected.id)) {
      const returnToStarter = element('a', 'starter-return', '← はじめの作例に戻る');
      returnToStarter.href = '#starter-result';
      detail.prepend(returnToStarter);
    }
  }
  function filteredRecords() {
    const terms = normalize(fields.q.value).split(/\s+/).filter(Boolean);
    const filtered = records.filter((record) =>
      inCollection(record) &&
      (!fields.category.value || record._categories.includes(fields.category.value)) &&
      (!fields.author.value || record._author === fields.author.value) &&
      (!fields.month.value || record._month === fields.month.value) &&
      terms.every((term) => record._search.includes(term)));
    const direction = fields.sort.value === 'newest' ? -1 : 1;
    return filtered.sort((a, b) => {
      if (!Number.isFinite(a._time)) return Number.isFinite(b._time) ? 1 : a._index - b._index;
      if (!Number.isFinite(b._time)) return -1;
      return (a._time - b._time) * direction || a._index - b._index;
    });
  }
  function inCollection(record) {
    return collection === 'all' || record._kind === (collection === 'posts' ? 'post' : 'notebook');
  }
  const collectionButtons = [...document.querySelectorAll('#collection-options [data-collection]')];
  for (const button of collectionButtons) {
    const value = button.dataset.collection;
    button.querySelector('span').textContent = niceNumber(value === 'all' ? records.length : records.filter((r) => r._kind === (value === 'posts' ? 'post' : 'notebook')).length);
    button.addEventListener('click', () => { collection = value; refresh(true); });
  }
  function refreshCollection() {
    const selected = records.filter(inCollection);
    for (const button of collectionButtons) button.setAttribute('aria-pressed', String(button.dataset.collection === collection));
    byId('collection-description').textContent = collection === 'posts'
      ? '作者を問わず、公開投稿・返信・本人の解説資料を一つずつ読む年表です。初期表示は古い順。記事や動画資料は種類を明記し、複数投稿をまとめた過去メモは別の一覧で読めます。'
      : collection === 'notebook'
        ? '以前の検証メモを保存した別冊です。ばっしーの記録が中心で、複数投稿や後日の訂正をまとめた項目を含みます。'
        : '投稿単位の記録と、複数投稿をまとめた過去メモの両方を表示します。どちらも公開出典の要約で、整理単位が異なります。確認範囲は各項目に記載しています。';
    for (const button of chipButtons) {
      button.querySelector('small').textContent = niceNumber(selected.filter((r) => !button.dataset.category || r._categories.includes(button.dataset.category)).length);
    }
    const authorCounts = new Map();
    for (const record of selected) authorCounts.set(record._author, (authorCounts.get(record._author) || 0) + 1);
    const directory = document.createDocumentFragment();
    for (const [author, count] of [...authorCounts.entries()].sort((a, b) => authors.get(a[0]).localeCompare(authors.get(b[0]), 'ja'))) {
      const button = element('button', '', `${authors.get(author)}（${niceNumber(count)}）`);
      button.type = 'button';
      button.setAttribute('aria-pressed', String(fields.author.value === author));
      button.addEventListener('click', () => { fields.author.value = fields.author.value === author ? '' : author; refresh(true); });
      directory.append(button);
    }
    byId('author-directory').replaceChildren(directory);
    return selected.length;
  }
  function refresh(resetPage) {
    if (resetPage) visibleLimit = pageSize;
    const collectionCount = refreshCollection();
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
    byId('results-count').textContent = `${niceNumber(results.length)}件の記録${results.length !== collectionCount ? ` / この資料の全${niceNumber(collectionCount)}件` : ''}`;
    byId('shown-count').textContent = results.length ? `${niceNumber(results.length)}件中 ${niceNumber(shown.length)}件を表示` : '';
    byId('load-more').hidden = shown.length >= results.length;
    byId('empty-state').hidden = results.length > 0;
    byId('category-description').textContent = categoryMap.get(fields.category.value)?.description || '';
    const context = [collection === 'notebook' ? '過去メモ' : collection === 'all' ? '投稿と過去メモ' : '投稿ごとの年表'];
    context.push(fields.month.value ? monthLabel(fields.month.value) : 'すべての月');
    if (fields.category.value) context.push(categoryMap.get(fields.category.value)?.label);
    if (fields.q.value.trim()) context.push(`「${fields.q.value.trim()}」`);
    if (fields.author.value) context.push(authors.get(fields.author.value));
    context.push(fields.sort.value === 'newest' ? '新しい順' : '古い順');
    byId('reading-context').textContent = context.filter(Boolean).join(' / ');
    for (const button of periodButtons) button.setAttribute('aria-pressed', String(button.dataset.month === fields.month.value));
    for (const button of document.querySelectorAll('[data-purpose]')) button.setAttribute('aria-pressed', String(button.dataset.purpose === fields.category.value));
    for (const button of chipButtons) button.setAttribute('aria-pressed', String(button.dataset.category === fields.category.value));
    updateUrl();
  }
  function resetFilters() {
    clearTimeout(searchTimer);
    for (const [key, field] of Object.entries(fields)) field.value = key === 'sort' ? 'oldest' : '';
    refresh(true);
  }
  function showResults() {
    byId('history-results').scrollIntoView({behavior: 'auto', block: 'start'});
    byId('history-results').focus({preventScroll: true});
  }
  for (const button of document.querySelectorAll('[data-view]')) button.addEventListener('click', () => navigate(() => switchView(button.dataset.view)));
  for (const [key, field] of Object.entries(pathFields)) field.addEventListener(key === 'pathq' ? 'input' : 'change', () => { pathVisibleLimit = 12; renderPaths(); updateUrl(); });
  byId('path-reset').addEventListener('click', () => {
    for (const [key, field] of Object.entries(pathFields)) field.value = key === 'pathsort' ? 'oldest' : '';
    pathVisibleLimit = 12;
    renderPaths(); updateUrl();
  });
  byId('path-more').addEventListener('click', () => {
    const firstNewIndex = pathVisibleLimit;
    pathVisibleLimit += 12;
    renderPaths();
    const firstNew = byId('path-directory').children[firstNewIndex];
    if (firstNew) {
      firstNew.tabIndex = -1;
      firstNew.scrollIntoView({behavior: 'instant', block: 'start'});
      firstNew.focus({preventScroll: true});
    }
  });
  byId('record-dialog-close').addEventListener('click', () => navigate(hideRecord));
  byId('record-dialog-back').addEventListener('click', () => navigate(() => { if (recordTrail.length) showRecord(recordTrail.pop(), true); }));
  byId('record-dialog').addEventListener('cancel', (event) => { event.preventDefault(); navigate(hideRecord); });
  byId('record-dialog').addEventListener('close', () => {
    if (!byId('record-dialog').open && focusedRecord) { hideRecord(); updateUrl(); }
  });
  for (const button of document.querySelectorAll('[data-purpose]')) button.addEventListener('click', () => {
    clearTimeout(searchTimer);
    for (const [key, field] of Object.entries(fields)) field.value = key === 'sort' ? 'oldest' : '';
    fields.category.value = button.dataset.purpose;
    refresh(true);
    showResults();
  });
  byId('filter-form').addEventListener('submit', (event) => { event.preventDefault(); clearTimeout(searchTimer); refresh(true); showResults(); });
  fields.q.addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => refresh(true), 150); });
  for (const [key, field] of Object.entries(fields)) if (key !== 'q') field.addEventListener('change', () => refresh(true));
  byId('reset-filters').addEventListener('click', resetFilters);
  byId('empty-reset').addEventListener('click', () => { resetFilters(); fields.q.focus(); });
  byId('load-more').addEventListener('click', () => {
    const previousCount = timeline.querySelectorAll('.record-card').length;
    visibleLimit += pageSize; refresh(false);
    const firstNew = timeline.querySelectorAll('.record-card')[previousCount];
    if (firstNew) {
      firstNew.tabIndex = -1;
      firstNew.scrollIntoView({behavior: 'instant', block: 'start'});
      firstNew.focus({preventScroll: true});
    }
  });
  for (const pick of starterPicks) {
    const button = element('button', 'starter-choice');
    button.type = 'button';
    button.dataset.starter = pick.id;
    button.setAttribute('aria-pressed', 'false');
    button.setAttribute('aria-controls', 'starter-result');
    button.append(element('strong', '', pick.label), element('span', '', pick.description));
    button.addEventListener('click', () => navigate(() => showStarter(pick.id, true)));
    byId('starter-choices').append(button);
  }
  if (selectedStarter) {
    showStarter(selectedStarter);
    if (!selectedPath && !focusedRecord) byId('start-here').open = true;
  }
  refresh(false);
  switchView(readingView);
  if (focusedRecord) showRecord(focusedRecord);
  revealAnchor(window.location.hash, true);
  restoringHistory = false;
  updateUrl();
})();
