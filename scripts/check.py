"""Validate source-backed editorial records and generated internal links."""
from pathlib import Path
import json
import re
import hashlib
from collections import Counter
from urllib.parse import urlparse,unquote
from publication_policy import is_visible
from reader_copy import load_reader_copy
from circuit_paths import load_circuit_paths
from starter_picks import load_starter_picks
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
    for key in ['acquisition_terms_clearance','third_party_republication_permission']:
        require(s.get(key)==source_audits.get(s['url'],{}).get(key),'Source permission evidence drift: '+s['url']+' / '+key)

def source_key(url):
    match=re.search(r'(?:x|twitter)\.com/(?:[^/?#]+/)?status/(\d+)',url or '')
    return 'x:'+match[1] if match else 'url:'+(url or '')

def check_source_browser_review(ledger,source_rows,source_audit_rows,record_rows,record_audit_rows,audit_counts,check):
    """Check the additive URL-level ledger without upgrading saved provenance."""
    statuses={'body_read','body_partial','unavailable_after_5_attempts','retry_pending','not_attempted'}
    labels=ledger.get('status_labels',{})
    check(set(labels)==statuses,'Source browser status labels mismatch')
    items=ledger.get('sources',[])
    by_id={item.get('source_id'):item for item in items}
    source_map={source_key(s['url']):s for s in source_rows}
    source_audit_map={source_key(s['url']):s for s in source_audit_rows}
    check(len(source_map)==len(source_rows),'Duplicate canonical source URLs')
    check(len(by_id)==len(items)==ledger.get('source_count')==len(source_rows),'Source browser ledger coverage/count mismatch')
    check(set(by_id)==set(source_map)==set(source_audit_map),'Source browser ledger source set mismatch')
    status_by_id={}
    previously_confirmed=set()
    followup_recorded=set()
    for key,item in by_id.items():
        prefix='Source browser '+str(key)+': '
        check(key==source_key(item.get('url')),prefix+'canonical source ID mismatch')
        source=source_map.get(key,{})
        source_audit=source_audit_map.get(key,{})
        check(item.get('url')==source.get('url'),prefix+'source URL drift')
        check(item.get('record_ids')==source.get('record_ids',[]),prefix+'source associations drift')
        info=item.get('browser_ui',{})
        check(info==source.get('browser_ui')==source_audit.get('browser_ui'),prefix+'source/audit/ledger observation drift')
        status=info.get('status')
        status_by_id[key]=status
        check(status in statuses,prefix+'unknown status')
        check(info.get('label')==labels.get(status),prefix+'status label drift')
        observations=info.get('observations',[])
        ids=[o.get('observation_id') for o in observations]
        check(all(ids) and len(ids)==len(set(ids)),prefix+'missing or duplicate observation IDs')
        for observation in observations:
            outcome=observation.get('outcome')
            origin=observation.get('origin','')
            check(outcome in statuses-{'not_attempted'},prefix+'unknown observation outcome')
            check(observation.get('browser')=='Microsoft Edge',prefix+'non-Edge evidence in browser ledger')
            check(observation.get('method') in {'direct_source_page','displayed_reply_in_thread'},prefix+'image or unsupported observation method')
            check(origin.startswith(('previous_primary_review:','previous_source_observation:','followup:')),prefix+'unknown observation origin')
            check(not re.search(r'screenshot|user[_-]provided|provided[_-]image|image[_-]review',origin,re.I),prefix+'screenshot evidence must use its separate ledger')
            check(source_key(observation.get('source_url'))==key,prefix+'observation belongs to another source')
            check(bool(observation.get('scope')),prefix+'missing observation scope')
            check(observation.get('media_full_reviewed_this_pass') is False,prefix+'body review claims full media review')
            check(observation.get('frame_measurement_performed') is False,prefix+'body review claims frame measurement')
            via=observation.get('via_thread_url')
            if observation.get('method')=='displayed_reply_in_thread':
                check(bool(via) and source_key(via)!=key,prefix+'thread observation lacks a distinct containing page')
            else:
                check(via is None,prefix+'direct observation has a thread URL')
            count=observation.get('attempt_count')
            check(count is None or (type(count) is int and count>=0),prefix+'invalid attempt count')
            if outcome=='unavailable_after_5_attempts':
                check(type(count) is int and count>=5,prefix+'unavailable result has fewer than five attempts')
            if origin.startswith('followup:'):
                followup_recorded.add(key)
            if outcome=='body_read' and origin.startswith(('previous_primary_review:','previous_source_observation:')):
                previously_confirmed.add(key)
        ordered=sorted(observations,key=lambda o:(o.get('checked_at_utc') or '',o.get('observation_id') or ''))
        check(observations==ordered,prefix+'observation history is not ordered')
        readable=[o for o in ordered if o.get('outcome')=='body_read' and o.get('browser')=='Microsoft Edge']
        latest=ordered[-1] if ordered else None
        expected_status='body_read' if readable else latest.get('outcome') if latest else 'not_attempted'
        check(status==expected_status,prefix+'status is not backed by Edge observations')
        check(info.get('body_confirmed') is bool(readable),prefix+'body confirmation drift')
        check(info.get('last_body_read_at')==(readable[-1].get('checked_at') if readable else None),prefix+'last body-read date drift')
        check(info.get('latest_attempt_outcome')==(latest.get('outcome') if latest else None),prefix+'latest attempt outcome drift')
        check(info.get('latest_attempt_at')==(latest.get('checked_at') if latest else None),prefix+'latest attempt date drift')
        check(info.get('latest_attempt_at_utc')==((latest.get('checked_at_utc') or '') if latest else None),prefix+'latest attempt UTC drift')
    totals=Counter(status_by_id.values())
    check(totals==ledger.get('source_status_counts'),'Source browser status totals mismatch')
    check(totals==audit_counts,'Source audit browser status totals mismatch')
    check(ledger.get('previously_confirmed_unique_sources')==len(previously_confirmed),'Previous source browser confirmation count mismatch')
    check(ledger.get('followup_recorded_unique_sources')==len(followup_recorded),'Follow-up source browser observation count mismatch')
    targets=ledger.get('followup_targets',{})
    target_ids=targets.get('source_ids',[])
    check(len(target_ids)==len(set(target_ids))==targets.get('target_count'),'Follow-up source browser target coverage mismatch')
    check(set(target_ids)<=set(by_id),'Follow-up browser targets include an unknown source')
    check(set(targets.get('status_counts',{}))==statuses,'Follow-up source browser status keys mismatch')
    check(Counter(status_by_id.get(key) for key in target_ids)==Counter(targets.get('status_counts',{})),'Follow-up source browser target totals mismatch')
    fields={'source_count':None,'body_read_count':'body_read','partial_count':'body_partial',
            'unavailable_count':'unavailable_after_5_attempts','pending_retry_count':'retry_pending',
            'not_reviewed_count':'not_attempted'}
    record_audit_map={r['id']:r for r in record_audit_rows}
    for record in record_rows:
        prefix=record['id']+': '
        keys={source_key(url) for url in record.get('source_urls',[])}
        check(keys<=set(by_id),prefix+'record has an untracked source')
        counts=Counter(status_by_id.get(key) for key in keys)
        info=record.get('source_browser_review',{})
        check(info==record_audit_map.get(record['id'],{}).get('source_browser_review'),prefix+'record/audit browser summary drift')
        for field,status in fields.items():
            expected=len(keys) if status is None else counts[status]
            check(type(info.get(field)) is int and info.get(field)==expected,prefix+field+' mismatch')
        latest=max((by_id.get(key,{}).get('browser_ui',{}).get('latest_attempt_at_utc') or '' for key in keys),default='')
        check(info.get('checked_at')==(latest or None),prefix+'browser summary date drift')
        check(f'参照先{len(keys)}件のうち、本文確認{counts["body_read"]}件' in info.get('text',''),prefix+'displayed browser counts drift')

source_ui_review_path=ROOT/'data/source-ui-review.json'
if source_ui_review_path.exists():
    source_ui_review=json.loads(source_ui_review_path.read_text(encoding='utf-8'))
    check_source_browser_review(source_ui_review,sources,audit['sources'],rs,audit['records'],audit.get('browser_ui_source_counts'),require)

def check_remaining_browser_review(ledger,browser_ledger,check):
    """Verify the fixed chronological 423-source pass against actual observations."""
    ids=ledger.get('source_ids',[])
    statuses=set(browser_ledger.get('status_labels',{}))
    check(len(ids)==len(set(ids))==ledger.get('target_count')==423,'Remaining Edge target coverage mismatch')
    check(hashlib.sha256(('\n'.join(ids)+'\n').encode()).hexdigest()=='0da595fbe925823901639a85f63aeb19b11d12c32b51081e34c82e5a148b4a7f','Remaining Edge fixed target order changed')
    check(set(ids)<=set(browser_ledger.get('followup_targets',{}).get('source_ids',[])),'Remaining Edge targets are outside the original follow-up')
    check(ledger.get('status_labels')==browser_ledger.get('status_labels'),'Remaining Edge status labels drift')
    check(bool(ledger.get('scope') and ledger.get('scope_note')),'Remaining Edge review lacks scope')
    baseline=ledger.get('baseline',{})
    check(baseline.get('git_commit')==ledger.get('baseline_git_commit')=='d568252f2ee28d9eacd7241106a8a7c12ef904ca','Remaining Edge baseline commit changed')
    check(baseline.get('source_ui_sha256')=='2aebd1334291a02870e81db86a1360f56ccd23fafcdf345572b6a9ba9a208e0b','Remaining Edge baseline source ledger changed')
    check(baseline.get('target_manifest_sha256')==ledger.get('target_manifest_sha256')=='416cc004ad32c7d80348b92a1cced3b6d6ad88007895575e04b08bb8a374dfec','Remaining Edge baseline manifest changed')
    check(baseline.get('target_count')==423 and baseline.get('global_body_read')==306 and baseline.get('previous_followup_563_body_read')==140 and baseline.get('previous_primary_and_supplement_confirmed')==166,'Remaining Edge baseline counts changed')
    check(Counter(baseline.get('global_status_counts',{}))==Counter(body_read=306,not_attempted=885,unavailable_after_5_attempts=2),'Remaining Edge baseline global status changed')
    check(Counter(baseline.get('prior_563_status_counts',{}))==Counter(body_read=140,not_attempted=423),'Remaining Edge baseline follow-up status changed')
    scope=browser_ledger.get('remaining_targets',{})
    for field in ['target_count','source_ids','baseline_git_commit','target_manifest_sha256','status_counts','scope']:
        check(ledger.get(field)==scope.get(field),'Remaining Edge global ledger '+field+' drift')
    rows=ledger.get('sources',[])
    check([row.get('source_id') for row in rows]==ids,'Remaining Edge row order/coverage drift')
    source_map={row.get('source_id'):row for row in browser_ledger.get('sources',[])}
    counts=Counter()
    for row in rows:
        key=row.get('source_id'); prefix='Remaining Edge '+str(key)+': '
        source=source_map.get(key,{})
        info=source.get('browser_ui',{})
        observations=[o for o in info.get('observations',[]) if o.get('origin','').startswith('followup:remaining_423:')]
        check(row.get('url')==source.get('url') and source_key(row.get('url'))==key,prefix+'source identity drift')
        check(row.get('status')==info.get('status') and row.get('status') in statuses,prefix+'status drift')
        check(row.get('observation_ids')==[o.get('observation_id') for o in observations],prefix+'observation references drift')
        check(row.get('checked_at')==(observations[-1].get('checked_at') if observations else None),prefix+'last observation date drift')
        check(bool(observations)==(row.get('status')!='not_attempted'),prefix+'attempt status lacks this-pass evidence')
        for observation in observations:
            check(bool(observation.get('checked_at') and observation.get('checked_at_utc')),prefix+'observation date missing')
            if observation.get('outcome') in {'body_read','body_partial'}:
                parts=observation.get('observed_parts',[])
                check(any('本文' in part for part in parts),prefix+'body not included in observed parts')
                check(any(any(token in part for token in ['投稿ID','ポストID','原投稿URL','投稿URL']) or part=='同IDの編集履歴リンク' for part in parts),prefix+'post identity not observed')
        if row.get('status')=='body_read':
            check(any(o.get('outcome')=='body_read' for o in observations),prefix+'confirmation lacks this-pass body reading')
        counts[row.get('status')]+=1
    check(set(ledger.get('status_counts',{}))==statuses,'Remaining Edge status keys mismatch')
    check(counts==Counter(ledger.get('status_counts',{})),'Remaining Edge status totals mismatch')

remaining_ui_review_path=ROOT/'data/remaining-ui-review.json'
if remaining_ui_review_path.exists():
    remaining_ui_review=json.loads(remaining_ui_review_path.read_text(encoding='utf-8'))
    require(source_ui_review_path.exists(),'Remaining Edge review requires the global browser ledger')
    check_remaining_browser_review(remaining_ui_review,source_ui_review if source_ui_review_path.exists() else {},require)

def check_user_supplied_review(ledger,browser_ledger,record_rows,record_audit_rows,check):
    """Keep screenshot context evidence separate from verified source URLs."""
    observations=ledger.get('observations',[])
    evidence_ids=[o.get('evidence_id') for o in observations]
    check(all(evidence_ids) and len(evidence_ids)==len(set(evidence_ids)),'Screenshot review has missing or duplicate evidence IDs')
    for field in ['browser_body_read_count_effect','verified_source_url_count']:
        check(type(ledger.get(field)) is int and ledger[field]==0,'Screenshot ledger must not increment '+field)
    serialized=json.dumps(ledger,ensure_ascii=False)
    check(not re.search(r'(?i)((?<![a-z])[a-z]:[\\/]|file://|data:image/|codex-remote-attachments|private_image_numbers|\.(?:png|jpe?g|webp)(?:[\s"?]|$))',serialized),'Private path or raw image in screenshot ledger')
    records={r['id']:r for r in record_rows}
    record_audits={r['id']:r for r in record_audit_rows}
    browser_sources={s.get('source_id'):s for s in browser_ledger.get('sources',[])}
    by_record={}
    valid_outcomes={'screenshot_body_context_matched','screenshot_reply_body_support_id_pending'}
    for item in observations:
        prefix=str(item.get('evidence_id'))+': '
        check(item.get('method')=='user_supplied_screenshot',prefix+'not a screenshot observation')
        check(item.get('outcome') in valid_outcomes,prefix+'unknown screenshot outcome')
        # The provided batch had neither a visible post ID nor a complete URL.
        # A later browser match must not rewrite what the image itself showed.
        for field in ['post_id_visible','full_post_url_visible','media_full_reviewed',
                      'counts_as_browser_body_read','counts_as_verified_source_url']:
            check(item.get(field) is False,prefix+field+' must remain false')
        check(bool(item.get('short_body_paraphrase') and item.get('verified_scope')),prefix+'missing bounded summary or scope')
        record_ids=item.get('record_ids',[])
        check(bool(record_ids) and len(record_ids)==len(set(record_ids)),prefix+'missing or duplicate record associations')
        check(set(record_ids)<=set(records),prefix+'unknown associated record')
        associated=item.get('associated_source_url')
        main=item.get('source_association')=='target_context_body_and_datetime_match'
        check(main==(item.get('outcome')=='screenshot_body_context_matched'),prefix+'context association/outcome drift')
        if main:
            check(bool(associated) and source_key(associated) in browser_sources,prefix+'main context URL is not registered')
            for rid in record_ids:
                check(source_key(associated) in {source_key(u) for u in records.get(rid,{}).get('source_urls',[])},prefix+'context URL not associated with record')
        else:
            check(associated is None,prefix+'image-only reply has been promoted to a verified URL')
        later=item.get('later_browser_confirmation')
        if later is not None:
            check(type(later.get('source_registered')) is bool,prefix+'later source registration flag missing')
            check(bool(later.get('scope')),prefix+'later confirmation lacks scope')
            if later.get('source_registered') is True:
                key=source_key(later.get('source_url'))
                check(key in browser_sources,prefix+'later confirmation refers to an unknown source')
                source=browser_sources.get(key,{})
                matches=[o for o in source.get('browser_ui',{}).get('observations',[])
                         if o.get('observation_id')==later.get('browser_observation_id')]
                check(bool(later.get('browser_observation_id')) and len(matches)==1,prefix+'later Edge observation ID is missing or ambiguous')
                if len(matches)==1:
                    observation=matches[0]
                    check(observation.get('outcome')=='body_read' and observation.get('browser')=='Microsoft Edge',prefix+'later match is not an Edge body-read observation')
                    check(source_key(observation.get('source_url'))==key,prefix+'later observation source mismatch')
                    for field in ['checked_at','method','via_thread_url']:
                        check(later.get(field)==observation.get(field),prefix+'later confirmation '+field+' drift')
            else:
                check(later.get('source_url') is None,prefix+'unregistered supplement exposes a source URL')
                check(not later.get('browser_observation_id'),prefix+'unregistered supplement claims a registered browser observation')
                check(associated is None,prefix+'unregistered supplement counted through an image URL')
                check(later.get('method')=='displayed_reply_in_thread',prefix+'unregistered supplement must stay thread context')
                check(bool(later.get('via_thread_url')) and source_key(later.get('via_thread_url')) in browser_sources,prefix+'unregistered supplement lacks a registered containing thread')
        for rid in record_ids:
            by_record.setdefault(rid,[]).append(item)
    check(ledger.get('record_count')==len(by_record),'Screenshot affected-record count mismatch')
    check({r['id'] for r in record_rows if 'source_screenshot_review' in r}==set(by_record),'Screenshot record coverage mismatch')
    check({r['id'] for r in record_audit_rows if 'source_screenshot_review' in r}==set(by_record),'Screenshot audit record coverage mismatch')
    for rid,evidence in by_record.items():
        prefix=rid+': '
        info=records.get(rid,{}).get('source_screenshot_review',{})
        check(info==record_audits.get(rid,{}).get('source_screenshot_review'),prefix+'record/audit screenshot summary drift')
        check(info.get('method')=='user_supplied_screenshot',prefix+'screenshot summary method drift')
        check(info.get('checked_at')==ledger.get('checked_at'),prefix+'screenshot summary date drift')
        check(info.get('post_id_visible') is False,prefix+'screenshot summary rewrites invisible post IDs')
        for field in ['verified_source_url_count','browser_body_read_count_effect']:
            check(type(info.get(field)) is int and info[field]==0,prefix+'screenshot summary must not increment '+field)
        expected_ids=[o['evidence_id'] for o in evidence]
        check(info.get('evidence_ids')==expected_ids,prefix+'screenshot evidence associations drift')
        main=any(o.get('source_association')=='target_context_body_and_datetime_match' for o in evidence)
        replies=[o for o in evidence if o.get('outcome')=='screenshot_reply_body_support_id_pending']
        check(info.get('main_post_context_matched') is main,prefix+'main image context flag drift')
        check(info.get('reply_id_pending_in_images') is bool(replies),prefix+'image-only reply ID limit lost')
        check(info.get('reply_id_pending') is any('later_browser_confirmation' not in o for o in replies),prefix+'later reply confirmation coverage drift')
        check(bool(info.get('text')),prefix+'screenshot summary text missing')

user_supplied_review_path=ROOT/'data/user-supplied-review.json'
if user_supplied_review_path.exists():
    user_supplied_review=json.loads(user_supplied_review_path.read_text(encoding='utf-8'))
    require(source_ui_review_path.exists(),'Screenshot confirmations require the separate browser ledger')
    check_user_supplied_review(user_supplied_review,source_ui_review if source_ui_review_path.exists() else {},rs,audit['records'],require)
index=(ROOT/'docs/index.html').read_text(encoding='utf-8')
asset_versions=re.findall(r'(?:src|href)="([^"?]+\.(?:js|css))\?v=([a-f0-9]{12})"',index)
require(len(asset_versions)==7,'Static reader asset versions missing')
for asset,digest in asset_versions:
    require(hashlib.sha256((ROOT/'docs'/asset).read_bytes()).hexdigest()[:12]==digest,'Stale asset version: '+asset)
require('id="contact"' in index and index.count('href="#contact"')>=2,'Contact must be accessible from header and footer')
require('https://x.com/Bashii1646' in index,'X contact channel missing')
require('issues/new' not in index,'Unmonitored GitHub contact route remains')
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
reader_static=(ROOT/'docs/reader-copy.js').read_text(encoding='utf-8')
require(reader_static.startswith('window.ATLAS_READER_COPY = '),'Missing reader copy assignment')
if reader_static.startswith('window.ATLAS_READER_COPY = '):
    require(json.loads(reader_static.removeprefix('window.ATLAS_READER_COPY = ').strip().removesuffix(';'))==load_reader_copy(rs),'Generated reader copy differs from approved copy')
paths_static=(ROOT/'docs/circuit-paths.js').read_text(encoding='utf-8')
require(paths_static.startswith('window.ATLAS_CIRCUIT_PATHS = '),'Missing circuit paths assignment')
if paths_static.startswith('window.ATLAS_CIRCUIT_PATHS = '):
    require(json.loads(paths_static.removeprefix('window.ATLAS_CIRCUIT_PATHS = ').strip().removesuffix(';'))==load_circuit_paths(rs),'Generated circuit paths differ from curated paths')
starter_static=(ROOT/'docs/starter-picks.js').read_text(encoding='utf-8')
require(starter_static.startswith('window.ATLAS_STARTER_PICKS = '),'Missing starter picks assignment')
if starter_static.startswith('window.ATLAS_STARTER_PICKS = '):
    require(json.loads(starter_static.removeprefix('window.ATLAS_STARTER_PICKS = ').strip().removesuffix(';'))==load_starter_picks(rs,load_circuit_paths(rs)),'Generated starter picks differ from curated picks')
if errors:
    print('\n'.join(errors)); raise SystemExit(1)
print(f'PASS: {len(rs)} records, chronological order, categories, source URLs, privacy markers, Markdown links, follow-up queue and static reader data.')
