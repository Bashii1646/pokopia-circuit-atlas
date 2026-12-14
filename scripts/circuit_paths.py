"""Validate curated reading paths without inferring historical relationships."""
import json
import re
from datetime import datetime
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit

from publication_policy import is_visible

ROOT = Path(__file__).resolve().parents[1]


def source_key(value):
    """Identify a cited post across handle changes and X/Twitter URL aliases."""
    if not isinstance(value, str):
        return None
    try:
        url = urlsplit(value)
    except ValueError:
        return None
    if url.scheme not in {'http', 'https'} or not url.hostname:
        return None
    host = re.sub(r'^(?:www\.|mobile\.|m\.)', '', url.hostname.lower())
    if host in {'x.com', 'twitter.com'}:
        match = re.fullmatch(r'/(?:[^/]+|i/web)/status/(\d+)(?:/.*)?', url.path)
        return ('x', match.group(1)) if match else None
    return ('url', urlunsplit((url.scheme, url.netloc.lower(), url.path, url.query, '')))


def validate_circuit_paths(document, records):
    if not isinstance(document, dict) or set(document) != {'schema_version', 'paths'}:
        raise ValueError('Invalid circuit paths document')
    if document['schema_version'] != 1 or not isinstance(document['paths'], list):
        raise ValueError('Invalid circuit paths schema')
    originals = {record['id']: record for record in records}
    path_ids = set()
    for path in document['paths']:
        if not isinstance(path, dict) or set(path) != {'id', 'title', 'intro', 'choose', 'steps'}:
            raise ValueError('Invalid circuit path fields')
        for field in ('id', 'title', 'intro', 'choose'):
            if not isinstance(path[field], str) or not path[field].strip():
                raise ValueError(f'Invalid circuit path {field}')
        path_id = path['id']
        if not re.fullmatch(r'[a-z0-9]+(?:-[a-z0-9]+)*', path_id) or path_id in path_ids:
            raise ValueError(f'Invalid or duplicate circuit path ID: {path_id}')
        path_ids.add(path_id)
        if not isinstance(path['steps'], list) or len(path['steps']) < 2:
            raise ValueError(f'{path_id}: a path needs at least two steps')
        seen = set()
        previous_time = None
        for step in path['steps']:
            if not isinstance(step, dict) or not {'record_id', 'role', 'change'} <= set(step):
                raise ValueError(f'{path_id}: missing step fields')
            if not set(step) <= {'record_id', 'role', 'change', 'from'}:
                raise ValueError(f'{path_id}: unknown step fields')
            if not all(isinstance(value, str) and value.strip() for value in step.values()):
                raise ValueError(f'{path_id}: step fields must be nonempty strings')
            record_id = step['record_id']
            if record_id not in originals or record_id in seen:
                raise ValueError(f'{path_id}: unknown or duplicate step: {record_id}')
            record = originals[record_id]
            if not is_visible(record):
                raise ValueError(f'{path_id}: hidden record in path: {record_id}')
            try:
                date_value = record['date_jst'].replace('Z', '+00:00')
                date_value = re.sub(r'([+-]\d{2})(\d{2})$', r'\1:\2', date_value)
                moment = datetime.fromisoformat(date_value).timestamp()
            except (KeyError, TypeError, ValueError) as error:
                raise ValueError(f'{path_id}: undated step: {record_id}') from error
            if previous_time is not None and moment < previous_time:
                raise ValueError(f'{path_id}: steps must be chronological: {record_id}')
            previous_time = moment
            if 'from' in step and step['from'] not in seen:
                raise ValueError(f'{path_id}: from must name an earlier step: {record_id}')
            if 'from' in step:
                parent_key = source_key(originals[step['from']].get('source_url'))
                relation_keys = {source_key(relation.get('url')) for relation in record.get('relations', [])
                                 if isinstance(relation, dict)}
                # The citation must exist; its historical meaning is reviewed separately.
                if parent_key is None or parent_key not in relation_keys:
                    raise ValueError(f'{path_id}: from lacks a cited parent source: {record_id}')
            seen.add(record_id)
    return document['paths']


def load_circuit_paths(records):
    document = json.loads((ROOT / 'data/circuit-paths.json').read_text(encoding='utf-8'))
    return validate_circuit_paths(document, records)
