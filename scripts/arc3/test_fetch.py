"""Public discovery and immutable environment lock regression tests, no network."""
import copy
import importlib.util
import json
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('arc3_fetch', Path(__file__).with_name('fetch.py'))
fetch = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fetch)


class FetchTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.data = Path(self.temporary.name)
        self.game = {'game_id': 'ls20-9607627b', 'title': 'LS20'}
        self.versions = {'sdk_version': '0.9.10', 'engine_version': '0.9.3'}

    def downloaded(self):
        with patch.object(fetch, 'fetch_bytes', return_value=b'class Ls20: pass\n'):
            fetch.download_game(self.game, 'temporary-fixture-key', self.data)
        return self.data / 'environments/ls20/9607627b'

    def lock(self):
        folder = self.downloaded()
        return {**self.versions, 'protocol_version': 1, 'games': [{
            'id': self.game['game_id'], 'preview': [[0] * 64 for _ in range(64)],
            'files': [{'path': str(path.relative_to(self.data)), 'sha256': fetch.digest(path)}
                      for path in sorted(folder.iterdir())]}]}

    def test_incremental_download_does_not_rewrite_cached_files(self):
        folder = self.downloaded()
        before = {path.name: path.read_bytes() for path in folder.iterdir()}
        with patch.object(fetch, 'fetch_bytes', side_effect=AssertionError('cached files must not be downloaded again')):
            fetch.download_game(self.game, 'temporary-fixture-key', self.data)
        self.assertEqual(before, {path.name: path.read_bytes() for path in folder.iterdir()})

    def test_lock_rejects_changed_source_runtime_and_escaping_paths(self):
        lock = self.lock()
        fetch.verify_lock(lock, self.data, self.versions)
        with self.assertRaisesRegex(RuntimeError, 'runtime version changed'):
            fetch.verify_lock(lock, self.data, {**self.versions, 'engine_version': 'different'})
        escaped = copy.deepcopy(lock)
        escaped['games'][0]['files'][0]['path'] = '../outside.py'
        with self.assertRaisesRegex(RuntimeError, 'differs from the recorded version'):
            fetch.verify_lock(escaped, self.data, self.versions)
        source = self.data / 'environments/ls20/9607627b/ls20.py'
        source.write_text('modified source')
        with self.assertRaisesRegex(RuntimeError, 'differs from the recorded version'):
            fetch.verify_lock(lock, self.data, self.versions)

    def test_discovery_requires_complete_versioned_unique_ids(self):
        for games in ([], [{'game_id': '../escape'}], [self.game, self.game]):
            with self.subTest(games=games), patch.object(fetch, 'fetch_bytes', side_effect=[
                    json.dumps({'api_key': 'temporary-fixture-key'}).encode(), json.dumps(games).encode()]):
                with self.assertRaises(RuntimeError):
                    fetch.discover_public_games()

    def test_failed_discovery_keeps_existing_lock_and_reports_incomplete(self):
        lock = self.lock()
        manifest = self.data / 'manifest.json'
        manifest.write_text(json.dumps(lock))
        env = SimpleNamespace(observation_space=SimpleNamespace(frame=[SimpleNamespace(tolist=lambda: lock['games'][0]['preview'])]))
        sdk = SimpleNamespace(Arcade=lambda **kwargs: SimpleNamespace(make=lambda *args, **kwargs: env),
                              OperationMode=SimpleNamespace(OFFLINE='offline'))
        with patch.object(fetch, 'DATA', self.data), patch.dict('sys.modules', {'arc_agi': sdk}), \
                patch.object(fetch.importlib.metadata, 'version', side_effect=lambda package: '0.9.10' if package == 'arc-agi' else '0.9.3'), \
                patch.object(fetch, 'discover_public_games', side_effect=RuntimeError('HTTP 401')), \
                patch('sys.argv', ['fetch.py']), patch.dict('os.environ', {}):
            self.assertEqual(fetch.main(), 1)
        result = json.loads(manifest.read_text())
        self.assertEqual(result['games'], lock['games'])
        self.assertEqual(result['discovery']['status'], 'partial')
        self.assertIsNone(result['discovery']['public_count'])
        self.assertIn('HTTP 401', result['discovery']['reason'])
        self.assertNotIn('temporary-fixture-key', manifest.read_text())


if __name__ == '__main__':
    unittest.main()
