"""Validate source-backed editorial records and generated internal links."""
from pathlib import Path
import json
import re
from collections import Counter
from urllib.parse import urlparse,unquote
ROOT=Path(__file__).resolve().parents[1]
d=json.loads((ROOT/'data/records.json').read_text(encoding='utf-8'))
rs=d['records']; errors=[]
def require(ok,message):
    if not ok: errors.append(message)
require(len({r['id'] for r in rs})==len(rs),'Duplicate record IDs')
require(rs==sorted(rs,key=lambda r:(r['date_jst'],r['id'])),'Chronology is not sorted')
valid={c['id'] for c in d['categories']}
for r in rs:
    require(bool(r['summary'] and r['title'] and r['author']),r['id']+': missing editorial fields')
    require(bool(re.match(r'2026-\d\d-\d\d',r['date_jst'])),r['id']+': invalid date')
    require(bool(r['categories']) and set(r['categories'])<=valid,r['id']+': invalid category')
    require(bool(r['review_scope']),r['id']+': missing review scope')
    require(r.get('record_kind') in ['post','notebook'],r['id']+': invalid collection')
    require(r.get('source_type') in ['x','article','youtube'],r['id']+': invalid source type')
    require(r.get('date_end',r['date_jst'][:10])>=r['date_jst'][:10],r['id']+': reversed date range')
    for u in r['source_urls']+[r['source_url']]+[x['url'] for x in r['relations']]:
        require(urlparse(u).scheme=='https' and bool(urlparse(u).netloc),r['id']+': invalid source URL '+u)
        require(not (urlparse(u).netloc.endswith('youtube.com') and urlparse(u).path=='/watch' and not urlparse(u).query),r['id']+': YouTube video ID missing')
for folder in ['data','guide','timeline','categories','docs','updates']:
    for p in (ROOT/folder).glob('**/*'):
        if p.is_file():
            s=p.read_text(encoding='utf-8')
            require(not re.search(r'C:[/\\]Users|codex-remote-attachments|api\.fxtwitter\.com|video\.twimg\.com|pbs\.twimg\.com|ghp_[A-Za-z0-9]+',s),str(p)+': private path/raw media/credential marker')
for p in ROOT.glob('**/*.md'):
    if any(x in p.parts for x in ['research','.git']): continue
    for target in re.findall(r'\]\(([^)]+)\)',p.read_text(encoding='utf-8')):
        if re.match(r'\w+://',target) or target.startswith('#'): continue
        name=unquote(target.split('#')[0])
        require((p.parent/name).exists(),str(p.relative_to(ROOT))+': missing link '+target)
        if '#' in target and (p.parent/name).is_file():
            fragment=target.split('#',1)[1]
            if fragment.startswith(('existing-','post-','x-')):
                destination=(p.parent/name).read_text(encoding='utf-8')
                require('id="'+fragment+'"' in destination,str(p.relative_to(ROOT))+': missing anchor '+target)
require(d['meta']['record_count']==len(rs),'record_count mismatch')
require(d['meta']['collection_counts']==dict(Counter(r['record_kind'] for r in rs)),'collection_counts mismatch')
queue_path=ROOT/'data/research-queue.json'
if queue_path.exists():
    queue=json.loads(queue_path.read_text(encoding='utf-8'))
    items=queue['items']
    require(len({r['id'] for r in items})==len(items),'Duplicate follow-up IDs')
    require(items==sorted(items,key=lambda r:(r['date_jst'] is None,r['date_jst'] or '',r['id'])),'Follow-up queue is not chronological, with unknown dates last')
    for r in items:
        require(r['date_jst'] is None or bool(re.match(r'2026-\d\d-\d\d',r['date_jst'])),r['id']+': invalid follow-up date')
        if re.match(r'https://(?:www\.)?(?:x\.com|twitter\.com)/[^/]+/?$',r['source_url']):
            require(r['date_jst'] is None,r['id']+': profile assigned a post date')
        require(r['status'] in queue['status_labels'],r['id']+': unknown follow-up status')
        require(bool(r['what_checked'] or r['remaining']),r['id']+': follow-up has no scope')
        require(r['status'] not in ['partly_checked','still_unavailable'] or bool(r['remaining']),r['id']+': unresolved follow-up has no remaining question')
        require(urlparse(r['source_url']).scheme=='https',r['id']+': invalid follow-up URL')
static=(ROOT/'docs/data.js').read_text(encoding='utf-8')
require(static.startswith('window.ATLAS_DATA = '),'Missing static reader data assignment')
if static.startswith('window.ATLAS_DATA = '):
    require(json.loads(static.removeprefix('window.ATLAS_DATA = ').strip().removesuffix(';'))==d,'Static reader data differs from records.json')
if errors:
    print('\n'.join(errors)); raise SystemExit(1)
print(f'PASS: {len(rs)} records, chronological order, categories, source URLs, privacy markers, Markdown links, follow-up queue and static reader data.')
