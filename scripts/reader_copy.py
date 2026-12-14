"""Load display-only copy without changing source records or their audit history."""
import json
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def load_reader_copy(records):
    document = json.loads((ROOT / 'data/reader-copy.json').read_text(encoding='utf-8'))
    if document.get('schema_version') != 1 or not isinstance(document.get('records'), dict):
        raise ValueError('Invalid reader copy schema')
    originals = {record['id']: record for record in records}
    copies = document['records']
    for record_id, fields in copies.items():
        if record_id not in originals or not isinstance(fields, dict):
            raise ValueError(f'Unknown reader copy record: {record_id}')
        if not set(fields) <= {'title', 'summary', 'notes', 'review_scope', 'relations'}:
            raise ValueError(f'{record_id}: reader copy changes protected fields')
        for name in ('title', 'summary'):
            if name in fields and (not isinstance(fields[name], str) or not fields[name].strip()):
                raise ValueError(f'{record_id}: invalid {name}')
        for name in ('notes', 'review_scope'):
            if name not in fields:
                continue
            values = fields[name]
            if name == 'review_scope' and isinstance(values, str):
                values = [values]
            if not isinstance(values, list) or not all(isinstance(value, str) for value in values):
                raise ValueError(f'{record_id}: invalid {name}')
        if 'relations' in fields:
            relations = fields['relations']
            if not isinstance(relations, list) or not all(
                isinstance(relation, dict) and set(relation) == {'type', 'url', 'note'}
                and all(isinstance(value, str) for value in relation.values())
                for relation in relations
            ):
                raise ValueError(f'{record_id}: invalid relations')
            if Counter(relation['url'] for relation in relations) != Counter(
                relation['url'] for relation in originals[record_id]['relations']
            ):
                raise ValueError(f'{record_id}: reader copy changes source links')
    return copies
