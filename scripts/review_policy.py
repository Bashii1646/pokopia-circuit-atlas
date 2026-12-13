"""Reapply approved editorial corrections and provenance, without fetching sources."""
from pathlib import Path
import json
ROOT=Path(__file__).resolve().parents[1]
def apply(records):
    overrides=json.loads((ROOT/'data/editorial-overrides.json').read_text(encoding='utf-8'))['records']
    audit=json.loads((ROOT/'data/source-audit.json').read_text(encoding='utf-8'))
    audited={r['id']:r for r in audit['records']}
    ids={r['id'] for r in records}
    if ids != set(audited):
        raise ValueError('Record set differs from source audit. Review new/removed records before publishing.')
    if set(overrides)-ids:raise ValueError('Editorial override refers to missing record')
    for r in records:
        r.update(overrides.get(r['id'],{}))
        r['source_review']=audited[r['id']]['source_review']
        r['evidence_label']=r['source_review']['label']
    sourcefile=ROOT/'data/sources.json'
    sources=json.loads(sourcefile.read_text(encoding='utf-8'))
    source_audits={s['url']:s for s in audit['sources']}
    # A private import may predate supporting sources added during publication review.
    publication_path=ROOT/'data/publication-review.json'
    if publication_path.exists():
        publication=json.loads(publication_path.read_text(encoding='utf-8'))
        sources_by_url={s['url']:s for s in sources}
        for decision in publication['records']:
            for url in decision.get('supporting_urls',[]):
                if url not in source_audits:
                    raise ValueError('Supporting source lacks an acquisition audit: '+url)
                if url not in sources_by_url:
                    sources_by_url[url]={'url':url,'date_jst':'','author':'','record_ids':[]}
                if decision['id'] not in sources_by_url[url]['record_ids']:
                    sources_by_url[url]['record_ids'].append(decision['id'])
        sources=sorted(sources_by_url.values(),key=lambda s:s['url'])
    if {s['url'] for s in sources}!=set(source_audits):
        raise ValueError('Source URL set differs from acquisition audit; review it before publishing.')
    for s in sources:
        s.pop('current_body_retrieval',None)
        s.update(source_audits[s['url']])
    sourcefile.write_text(json.dumps(sources,ensure_ascii=False,indent=2)+'\n',encoding='utf-8',newline='\n')
