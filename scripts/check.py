"""Validate source-backed editorial records and generated internal links."""
from pathlib import Path
import json
import re
import hashlib
from collections import Counter
from urllib.parse import urlparse,unquote
from publication_policy import is_visible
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
visible=[r for r in rs if is_visible(r)]
hidden=[r for r in rs if not is_visible(r)]
require(d['meta'].get('published_record_count')==len(visible),'Published count mismatch')
require(d['meta'].get('temporarily_hidden_count')==len(hidden),'Withheld count mismatch')
require(d['meta'].get('published_collection_counts')==dict(Counter(r['record_kind'] for r in visible)),'Published collection counts mismatch')
audit=json.loads((ROOT/'data/source-audit.json').read_text(encoding='utf-8'))
audited={r['id']:r for r in audit['records']}
require(len(audit['records'])==len(rs) and set(audited)=={r['id'] for r in rs},'Source audit must cover every record exactly once')
require(audit['record_count']==len(rs),'Source audit record count mismatch')
require(Counter(r['source_review']['route'] for r in audit['records'])==audit['route_counts'],'Source route totals mismatch')
require(all(x.get('editorial_review',{}).get('text_fields_read') for x in audit['records']),'Some records have not received editorial text review')
require(sum(x['editorial_review']['original_comparison']=='未照合' for x in audit['records'])==audit['editorial_review']['no_original_text_matched_count'],'Unmatched source count mismatch')
ui_review_path=ROOT/'data/original-ui-review.json'
if ui_review_path.exists():
    ui_review=json.loads(ui_review_path.read_text(encoding='utf-8'))
    ui_items=ui_review['records']
    require(len(ui_items)==len({r['id'] for r in ui_items})==ui_review['target_count'],'Browser review coverage mismatch')
    require(Counter(r['outcome'] for r in ui_items)==ui_review['outcome_counts'],'Browser review totals mismatch')
    body_read_count=sum(r['outcome']=='body_read' for r in ui_items)
    require(audit['editorial_review']['browser_ui_body_read_count']==body_read_count,'Browser body review count mismatch')
    require(audit['editorial_review']['browser_ui_comparison_count']==body_read_count,'Legacy browser review count mismatch')
    for item in ui_items:
        require(item['id'] in audited,'Browser review refers to unknown record')
        require(item['outcome'] in ui_review['outcome_labels'],'Unknown browser review result')
        require(bool(item['scope']),'Browser review lacks scope')
        record_audit=audited.get(item['id'],{})
        if item['outcome']=='body_read':
            require(record_audit.get('source_review',{}).get('route')=='browser_ui_review',item['id']+': browser evidence not reflected')
            require(bool(record_audit.get('browser_ui_observation',{}).get('scope')),item['id']+': browser observation missing')
        else:
            require(bool(record_audit.get('browser_ui_attempt',{})),item['id']+': unsuccessful attempt missing')
overrides=json.loads((ROOT/'data/editorial-overrides.json').read_text(encoding='utf-8'))['records']
require(len(overrides)==audit['editorial_review']['editorially_changed_records'],'Editorial correction record count mismatch')
require(sum(len(v) for v in overrides.values())==audit['editorial_review']['changed_fields'],'Editorial correction field count mismatch')
publication_path=ROOT/'data/publication-review.json'
if publication_path.exists():
    publication=json.loads(publication_path.read_text(encoding='utf-8'))
    decisions={r['id']:r for r in publication['records']}
    require(len(decisions)==len(publication['records'])==publication['reviewed_count'],'Publication decisions must be unique and complete')
    require(publication['reviewed_count']==198,'Follow-up must cover the original 198 records')
    require(hashlib.sha256(('\n'.join(sorted(decisions))+'\n').encode()).hexdigest()==publication['baseline_ids_sha256'],'Follow-up target ID set differs from the recorded baseline')
    require(set(decisions)<={r['id'] for r in rs},'Unknown publication record')
    require(Counter(r['decision'] for r in publication['records'])==publication['decision_counts'],'Publication decision totals mismatch')
    for r in rs:
        if r['id'] in decisions:
            decision=decisions[r['id']]
            require(bool(decision['scope'] and decision['reason']),r['id']+': missing individual review reason')
            require(r.get('publication_review',{}).get('decision')==decision['decision'],r['id']+': publication decision drift')
            require(is_visible(r)==(decision['decision']!='hide'),r['id']+': hidden status drift')
    for r in hidden:
        require(bool(decisions.get(r['id'],{}).get('unresolved_concern')),r['id']+': hidden without a specific concern')
        require(r['id'] not in overrides,r['id']+': withdrawn prose remains in public overrides')
        require(r['title']=='説明文を確認中の記録' and r['summary']=='説明の裏付けを確認中のため、本文の掲載を一時的に見合わせています。',r['id']+': withdrawn prose not sanitized')
        require(not r['notes'] and all(not x.get('note') for x in r['relations']),r['id']+': hidden notes remain')
        for folder in ['categories']:
            require(not any(r['id'] in p.read_text(encoding='utf-8') for p in (ROOT/folder).glob('*.md')),r['id']+': hidden record remains in category index')
        require(r['id'] not in (ROOT/'authors.md').read_text(encoding='utf-8'),r['id']+': hidden record remains in author index')
for r in rs:
    narrative=json.dumps({k:r[k] for k in ['title','summary','review_scope','notes','relations']},ensure_ascii=False)
    require('research/' not in narrative,r['id']+': private evidence path offered to public readers')
policy=json.loads((ROOT/'data/water-version-notices.json').read_text(encoding='utf-8'))
for r in rs:
    require(r.get('source_review')==audited.get(r['id'],{}).get('source_review'),r['id']+': source review drift')
    require(r['evidence_label']==r.get('source_review',{}).get('label'),r['id']+': evidence label drift')
    if is_visible(r) and r['id'] in policy['records']:
        require(r['date_jst'][:10]<'2026-08-05',r['id']+': broad water notice outside requested period')
        require(r.get('version_notice')=={**policy['default_notice'],**policy['records'][r['id']]},r['id']+': water notice policy drift')
    else:require('version_notice' not in r,r['id']+': stale water notice')
sources=json.loads((ROOT/'data/sources.json').read_text(encoding='utf-8'))
source_audits={s['url']:s for s in audit['sources']}
require(len(sources)==audit['source_count'] and {s['url'] for s in sources}==set(source_audits),'Source acquisition audit coverage mismatch')
for s in sources:
    require('current_body_retrieval' not in s,'Legacy misleading retrieval flag remains')
    require(s.get('saved_body_evidence')==source_audits.get(s['url'],{}).get('saved_body_evidence'),'Source route evidence drift: '+s['url'])
index=(ROOT/'docs/index.html').read_text(encoding='utf-8')
require('id="contact"' in index and index.count('href="#contact"')>=2,'Contact must be accessible from header and footer')
require('issues/new?template=correction.yml' in index and 'https://x.com/Bashii1646' in index,'Contact channels missing')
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
