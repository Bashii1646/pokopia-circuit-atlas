"""Validate source-backed editorial records and generated internal links."""
from pathlib import Path
import json
import re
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
    for u in r['source_urls']+[r['source_url']]+[x['url'] for x in r['relations']]:
        require(urlparse(u).scheme=='https' and bool(urlparse(u).netloc),r['id']+': invalid source URL '+u)
for folder in ['data','guide','timeline','categories','docs']:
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
if errors:
    print('\n'.join(errors)); raise SystemExit(1)
print(f'PASS: {len(rs)} records, chronological order, categories, source URLs, privacy markers and Markdown file links.')
