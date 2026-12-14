"""Keep first-reading suggestions attached to visible records and their reading paths."""
import json
import re
from pathlib import Path

from publication_policy import is_visible

ROOT = Path(__file__).resolve().parents[1]


def load_starter_picks(records, paths):
    document = json.loads((ROOT / 'data/starter-picks.json').read_text(encoding='utf-8'))
    if set(document) != {'schema_version', 'picks'} or document['schema_version'] != 1:
        raise ValueError('Invalid starter picks document')
    picks = document['picks']
    if not isinstance(picks, list) or not picks:
        raise ValueError('Starter picks must be a nonempty list')
    visible = {record['id'] for record in records if is_visible(record)}
    path_records = {path['id']: {step['record_id'] for step in path['steps']} for path in paths}
    seen = set()
    fields = {'id', 'label', 'description', 'record_id', 'path_id', 'why', 'condition', 'options'}
    for pick in picks:
        if not isinstance(pick, dict) or set(pick) != fields:
            raise ValueError('Invalid starter pick fields')
        if not all(isinstance(pick[field], str) and pick[field].strip() for field in fields - {'options'}):
            raise ValueError('Starter pick fields must be nonempty strings')
        if not re.fullmatch(r'[a-z0-9]+(?:-[a-z0-9]+)*', pick['id']) or pick['id'] in seen:
            raise ValueError('Invalid or duplicate starter pick ID: ' + pick['id'])
        if pick['record_id'] not in visible:
            raise ValueError('Starter pick must name a visible record: ' + pick['id'])
        if pick['record_id'] not in path_records.get(pick['path_id'], set()):
            raise ValueError('Starter pick must belong to its comparison path: ' + pick['id'])
        options = pick['options']
        if not isinstance(options, list) or not 2 <= len(options) <= 3:
            raise ValueError('Starter comparison needs two or three options: ' + pick['id'])
        option_records = set()
        for option in options:
            if not isinstance(option, dict) or set(option) != {'record_id', 'path_id', 'label', 'fit', 'condition'}:
                raise ValueError('Invalid starter comparison fields: ' + pick['id'])
            if not all(isinstance(value, str) and value.strip() for value in option.values()):
                raise ValueError('Empty starter comparison field: ' + pick['id'])
            if option['record_id'] not in visible or option['record_id'] in option_records:
                raise ValueError('Invalid or repeated starter comparison record: ' + pick['id'])
            if option['record_id'] not in path_records.get(option['path_id'], set()):
                raise ValueError('Starter comparison record is outside its path: ' + pick['id'])
            option_records.add(option['record_id'])
        if pick['record_id'] not in option_records:
            raise ValueError('Starter comparison must include the first-reading example: ' + pick['id'])
        seen.add(pick['id'])
    return picks
