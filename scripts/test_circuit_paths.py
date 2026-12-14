"""Guard against presenting an uncited reading sequence as a derivation."""
import copy
import unittest

from circuit_paths import validate_circuit_paths


class CitedParentTests(unittest.TestCase):
    def setUp(self):
        self.records = [
            {'id': 'earlier', 'date_jst': '2026-03-01T09:00:00+09:00',
             'source_url': 'https://x.com/NewHandle/status/12345', 'relations': []},
            {'id': 'later', 'date_jst': '2026-03-02T09:00:00+09:00',
             'source_url': 'https://x.com/later/status/67890',
             'relations': [{'url': 'https://twitter.com/OldHandle/status/12345?s=46',
                            'type': '明記された参考元', 'note': 'この投稿を参考にしたと明記。'}]},
        ]
        self.document = {'schema_version': 1, 'paths': [
            {'id': 'example', 'title': '例', 'intro': '改良の流れ', 'choose': '条件で選ぶ',
             'steps': [
                 {'record_id': 'earlier', 'role': '公開例', 'change': '初期構成'},
                 {'record_id': 'later', 'role': '改良', 'change': '操作を追加', 'from': 'earlier'},
             ]},
        ]}

    def test_handle_and_domain_aliases_preserve_same_post(self):
        self.assertEqual(validate_circuit_paths(self.document, self.records), self.document['paths'])

    def test_compact_timezone_offset_preserves_chronology(self):
        self.records[1]['date_jst'] = '2026-03-02T09:00:00+0900'
        self.assertEqual(validate_circuit_paths(self.document, self.records), self.document['paths'])
        self.records[1]['date_jst'] = '2026-02-28T09:00:00+0900'
        with self.assertRaisesRegex(ValueError, 'must be chronological'):
            validate_circuit_paths(self.document, self.records)

    def test_wrong_post_in_relations_does_not_support_parent(self):
        self.records[1]['relations'][0]['url'] = 'https://x.com/NewHandle/status/99999'
        with self.assertRaisesRegex(ValueError, 'lacks a cited parent source'):
            validate_circuit_paths(self.document, self.records)

    def test_shared_secondary_source_does_not_support_parent(self):
        self.records[1]['source_urls'] = [self.records[0]['source_url']]
        self.records[1]['relations'] = []
        with self.assertRaisesRegex(ValueError, 'lacks a cited parent source'):
            validate_circuit_paths(self.document, self.records)

    def test_profile_does_not_support_specific_post(self):
        self.records[1]['relations'][0]['url'] = 'https://x.com/NewHandle'
        with self.assertRaisesRegex(ValueError, 'lacks a cited parent source'):
            validate_circuit_paths(self.document, self.records)

    def test_time_order_alone_is_allowed_without_derivation(self):
        document = copy.deepcopy(self.document)
        del document['paths'][0]['steps'][1]['from']
        self.records[1]['relations'] = []
        self.assertEqual(validate_circuit_paths(document, self.records), document['paths'])


if __name__ == '__main__':
    unittest.main()
