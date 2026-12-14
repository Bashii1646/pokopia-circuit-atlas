"""Build Markdown indexes and the offline static reader from public editorial data."""
from pathlib import Path
import collections
import hashlib
import json
import re
from review_policy import apply as apply_reviews
from publication_policy import apply as apply_publication, is_visible
from reader_copy import load_reader_copy
from circuit_paths import load_circuit_paths
from starter_picks import load_starter_picks

ROOT=Path(__file__).resolve().parents[1]
d=json.loads((ROOT/'data/records.json').read_text(encoding='utf-8'))
records=d['records']
apply_reviews(records)
apply_publication(records)
d['meta']['source_count']=len(json.loads((ROOT/'data/sources.json').read_text(encoding='utf-8')))
notice_path=ROOT/'data/water-version-notices.json'
if notice_path.exists():
    policy=json.loads(notice_path.read_text(encoding='utf-8'))
    missing=set(policy['records'])-{r['id'] for r in records}
    if missing: raise ValueError('Unknown water-version record IDs: '+str(sorted(missing)))
    for record in records:
        record.pop('version_notice',None)
        if is_visible(record) and record['id'] in policy['records']:
            record['version_notice']={**policy['default_notice'],**policy['records'][record['id']]}
visible_records=[r for r in records if is_visible(r)]
d['meta']['published_record_count']=len(visible_records)
d['meta']['temporarily_hidden_count']=len(records)-len(visible_records)
d['meta']['published_collection_counts']=dict(collections.Counter(r['record_kind'] for r in visible_records))
(ROOT/'data/records.json').write_text(json.dumps(d,ensure_ascii=False,indent=2)+'\n',encoding='utf-8',newline='\n')
labels={c['id']:c['label'] for c in d['categories']}
def write(name,text):
    p=ROOT/name
    p.parent.mkdir(parents=True,exist_ok=True)
    p.write_text(text.rstrip()+'\n',encoding='utf-8',newline='\n')
def card(r):
    if not is_visible(r):
        return (f'<a id="{r["id"]}"></a>\n\n### 説明文を一時非表示\n\n'
                'この記録は確認中です。本文は索引・検索・公開データから取り下げています。\n\n'
                f'[原資料]({r["source_url"]}) · [訂正・掲載取り下げ](../CONTACT.md)（記録ID：{r["id"]}）')
    date=r['date_jst'][:10]
    if r.get('date_end',date)!=date: date+=' 〜 '+r['date_end']
    kind='過去メモ' if r.get('record_kind')=='notebook' else '公開記事' if r.get('source_type')=='article' else '動画資料' if r.get('source_type')=='youtube' else '公開投稿・返信'
    author=r['author_name']+((' (@'+r['author']+')') if ':' not in r['author'] else '')
    out=[f'<a id="{r["id"]}"></a>',f'### {date} · {r["title"]}',
      f'**{author}** · {kind} · {r["evidence_label"]}',r['summary'],
      '分類：'+ ' / '.join(labels[c] for c in r['categories']),
      '[原投稿・記事]('+r['source_url']+')']
    if r.get('version_notice'):
        notice=r['version_notice']
        version=notice.get('version_status_label') or ('使用Ver：'+notice['used_version'] if notice.get('used_version') else '使用Ver未確認')
        out.append('> **'+notice['label']+'**\n>\n> '+notice['text']+'\n>\n> '+version+' · [バージョンの注意点](../guide/water-versions.md)')
    if r.get('source_review'):
        out.append('確認経路：'+r['source_review']['text']+' [出典・取得方法の扱い](../RIGHTS.md)')
        out.append('掲載文との照合範囲：'+r['source_review']['original_comparison'])
    if r.get('source_browser_review'):
        out.append('参照先の原投稿確認：'+r['source_browser_review']['text'])
    if r.get('source_screenshot_review'):
        out.append('提供画像による補助確認：'+r['source_screenshot_review']['text'])
    if r.get('publication_review'):
        out.append('以前未照合だった項目の点検記録：'+r['publication_review']['scope'])
    extras=[u for u in r['source_urls'] if u!=r['source_url']]
    if extras: out.append('補足・続き：'+' / '.join(f'[出典{i+2}]({u})' for i,u in enumerate(extras)))
    if r['relations']: out.append('関連：\n\n'+'\n'.join(f'- [{x["type"]}]({x["url"]})：{x.get("note","")}' for x in r['relations']))
    if r['notes']: out.append('読み方・条件：\n\n'+'\n'.join('- '+s for s in r['notes']))
    out.append('<details>\n<summary>これまでの確認範囲</summary>\n\n'+r['review_scope']+'\n\n</details>')
    out.append('[この記録の訂正・掲載取り下げ](../CONTACT.md)（記録ID：'+r['id']+'）')
    return '\n\n'.join(out)

months=collections.defaultdict(list)
for r in records: months[r['date_jst'][:7]].append(r)
links=[]
for month,rs in sorted(months.items()):
    count=sum(is_visible(r) for r in rs)
    links.append(f'- [{month}（公開{count}項目）]({month}.md)')
    write(f'timeline/{month}.md',f'# {month} の記録\n\n[年表の入口](README.md) · [ジャンル別](../guide/categories.md)\n\n日時はJST、古い順。複数投稿の要約は最古の参照日を基準にし、後の訂正を含む場合があります。\n\n'+ '\n\n---\n\n'.join(card(r) for r in rs))
write('timeline/README.md','# 発売からの年表\n\n[資料室トップ](../README.md)\n\n発売日は2026年3月5日です。[公式商品情報](https://www.pocoapokemon.jp/ja/lineup/260227_01/)\n\n最初から読みたい場合は3月へ。記録の空白は「発見がなかった期間」ではありません。[調査範囲](../coverage.md)も併読してください。\n\n'+'\n'.join(links))

catintro=['# ジャンルから探す','[資料室トップ](../README.md) · [最初に読む説明](first-steps.md)','使い道から選び、原投稿と条件・訂正をセットで読むための索引です。']
for c in d['categories']:
    rs=[r for r in visible_records if c['id'] in r['categories']]
    catintro.append(f'## [{c["label"]}](../categories/{c["id"]}.md)\n\n{c["description"]} {len(rs)}項目。')
    write('categories/'+c['id']+'.md','# '+c['label']+'\n\n[ジャンル一覧](../guide/categories.md)\n\n'+c['description']+'\n\n'+ '\n\n---\n\n'.join(card(r) for r in rs))
write('guide/categories.md','\n\n'.join(catintro))

by_author=collections.defaultdict(list)
for r in visible_records: by_author[r['author']].append(r)
authorlines=['# 作者別の参照先','[資料室トップ](README.md)','ここに名前があることは、全分野の発祥者という認定ではありません。投稿の著者・公開した工夫をたどる索引です。']
for handle,rs in sorted(by_author.items(),key=lambda x:x[0].lower()):
    authorlines.append('## '+rs[0]['author_name']+(' (@'+handle+')' if ':' not in handle else '')+'\n\n'+'\n'.join(f'- {r["date_jst"][:10]} [{r["title"]}](timeline/{r["date_jst"][:7]}.md#{r["id"]})' for r in rs))
write('authors.md','\n\n'.join(authorlines))
(ROOT/'docs').mkdir(exist_ok=True)
write('docs/data.js','window.ATLAS_DATA = '+json.dumps(d,ensure_ascii=False,separators=(',',':')).replace('</','<\\/')+';')
write('docs/reader-copy.js','window.ATLAS_READER_COPY = '+json.dumps(load_reader_copy(records),ensure_ascii=False,separators=(',',':')).replace('</','<\\/')+';')
write('docs/circuit-paths.js','window.ATLAS_CIRCUIT_PATHS = '+json.dumps(load_circuit_paths(records),ensure_ascii=False,separators=(',',':')).replace('</','<\\/')+';')
write('docs/starter-picks.js','window.ATLAS_STARTER_PICKS = '+json.dumps(load_starter_picks(records,load_circuit_paths(records)),ensure_ascii=False,separators=(',',':')).replace('</','<\\/')+';')
index=(ROOT/'docs/index.html').read_text(encoding='utf-8')
for asset in ['style.css','data.js','reader-copy.js','history-model.js','circuit-paths.js','starter-picks.js','app.js']:
    digest=hashlib.sha256((ROOT/'docs'/asset).read_bytes()).hexdigest()[:12]
    pattern=r'((?:src|href)="'+re.escape(asset)+r')(?:\?v=[^"]*)?(\")'
    index,count=re.subn(pattern,lambda match:match[1]+'?v='+digest+match[2],index)
    if count!=1: raise ValueError('Expected one static asset reference: '+asset)
write('docs/index.html',index)
print(f'Built {len(records)} cards; {len(months)} monthly indexes; {len(labels)} category indexes.')
