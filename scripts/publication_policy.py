"""Keep reviewed withdrawals out of published prose, including exported data."""
from pathlib import Path
import json

ROOT = Path(__file__).resolve().parents[1]
REVIEW_PATH = ROOT / 'data/publication-review.json'
HIDDEN = 'temporarily_hidden'


def apply(records):
    if not REVIEW_PATH.exists():
        return
    review = json.loads(REVIEW_PATH.read_text(encoding='utf-8'))
    decisions = {item['id']: item for item in review['records']}
    if len(decisions) != len(review['records']):
        raise ValueError('Duplicate publication review IDs')
    if set(decisions) - {record['id'] for record in records}:
        raise ValueError('Publication review references an unknown record')
    for record in records:
        decision = decisions.get(record['id'])
        if not decision:
            continue
        if decision['decision'] not in {'keep', 'revise', 'hide'}:
            raise ValueError('Invalid publication decision: ' + record['id'])
        record['publication_review'] = {
            'checked_at': review['checked_at'],
            'comparison': decision['comparison'],
            'scope': decision['scope'],
            'decision': decision['decision'],
            'reason': decision['reason'],
        }
        record['source_urls']=list(dict.fromkeys(record['source_urls']+decision.get('supporting_urls',[])))
        record['publication_status'] = HIDDEN if decision['decision'] == 'hide' else 'published'
        if decision['decision'] != 'hide':
            continue
        if not decision.get('unresolved_concern'):
            raise ValueError('A withdrawal needs a specific unresolved concern: ' + record['id'])
        # Rebuilt imports may contain the previous prose. Keep only stable metadata.
        metadata = {key: record[key] for key in (
            'id', 'date_jst', 'date_end', 'author', 'author_name', 'categories',
            'source_url', 'source_urls', 'record_kind', 'source_type', 'date_precision',
            'source_review', 'evidence_label', 'publication_review', 'publication_status',
        ) if key in record}
        metadata.update({
            'title': '説明文を確認中の記録',
            'summary': '説明の裏付けを確認中のため、本文の掲載を一時的に見合わせています。',
            'review_scope': '原典との照合と編集上の懸念が解消するまで、説明文を非表示にしています。',
            'notes': [],
            'relations': [{'type': '関連資料（説明を確認中）', 'url': item['url'], 'note': ''}
                          for item in record.get('relations', [])],
        })
        record.clear()
        record.update(metadata)


def is_visible(record):
    return record.get('publication_status') != HIDDEN
