"""Download/version-lock public environments; never fetch hidden competition data."""
import hashlib
import importlib.metadata
import json
import logging
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / 'data/arc3'
# Versioned IDs are deliberate: an upstream replacement must be reviewed explicitly.
GAMES = ['ls20-9607627b', 'ft09-0d8bbf25', 'vc33-5430563c']

def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def main():
    from arc_agi import Arcade, OperationMode
    logging.basicConfig(stream=sys.stderr, level=logging.ERROR)
    logger = logging.getLogger('geb.arc3')
    # Re-running setup uses the existing lock and does not silently update artifacts.
    manifest = DATA / 'manifest.json'
    if manifest.exists():
        lock = json.loads(manifest.read_text())
        for game in lock['games']:
            for file in game['files']:
                if digest(DATA / file['path']) != file['sha256']:
                    raise RuntimeError('ARC environment differs from the recorded version: ' + file['path'])
        print('Existing ARC environment checksums verified.')
        return
    arcade = Arcade(environments_dir=str(DATA / 'environments'),
                    recordings_dir=str(DATA / 'recordings'), logger=logger)
    entries = []
    for game_id in GAMES:
        env = arcade.make(game_id, seed=0)
        if env is None or env.observation_space is None:
            raise RuntimeError('Public environment unavailable: ' + game_id)
        folder = DATA / 'environments' / game_id.split('-')[0] / game_id.split('-')[1]
        files = [{'path': str(p.relative_to(DATA)), 'sha256': digest(p)}
                 for p in sorted(folder.iterdir()) if p.suffix in ('.py', '.json')]
        fingerprint = hashlib.sha256(json.dumps(files, sort_keys=True).encode()).hexdigest()
        frame = env.observation_space
        entries.append({'id': game_id, 'title': env.info.title,
                        'source_url': f'https://arcprize.org/api/games/{game_id}/source',
                        'environment_sha256': fingerprint, 'files': files,
                        'preview': frame.frame[-1].tolist(),
                        'available_actions': frame.available_actions})
        print('Downloaded', game_id, 'frame', frame.frame[-1].shape, flush=True)
    # Confirm all selected games can load without the API before declaring setup ready.
    offline = Arcade(operation_mode=OperationMode.OFFLINE,
                     environments_dir=str(DATA / 'environments'),
                     recordings_dir=str(DATA / 'recordings'), logger=logger)
    for entry in entries:
        env = offline.make(entry['id'], seed=0)
        assert env and env.observation_space and env.observation_space.frame
    lock = {'protocol_version': 1, 'sdk_version': importlib.metadata.version('arc-agi'),
            'engine_version': importlib.metadata.version('arcengine'),
            'source': 'https://github.com/arcprize/ARC-AGI', 'games': entries}
    tmp = manifest.with_suffix('.tmp')
    tmp.write_text(json.dumps(lock, ensure_ascii=False) + '\n')
    tmp.replace(manifest)
    print('Verified offline loading of', len(entries), 'official public environments.')

if __name__ == '__main__':
    main()
