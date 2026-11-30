"""Incrementally lock all anonymous public ARC-AGI-3 environments.

Existing versions and hashes are immutable. New games enter the manifest only
when they load offline with the pinned SDK/engine. Discovery failures are explicit.
"""
import argparse
import hashlib
import importlib.metadata
import json
import logging
import os
from pathlib import Path
import re
import sys
import tempfile
import urllib.request

ROOT = Path(__file__).resolve().parents[2]
DATA = Path(os.environ.get('GEB_ARC3_DIR', ROOT / 'data/arc3')).resolve()
API = 'https://three.arcprize.org'
# Preserve these exact versions for existing journeys and saved runs.
GAMES = ['ls20-9607627b', 'ft09-0d8bbf25', 'vc33-5430563c']
GAME_ID = re.compile(r'^[a-z0-9]{4}-[a-f0-9]{8,64}$')
MAX_DOWNLOAD = 8 * 1024 * 1024


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def verify_lock(lock, data, versions):
    for key, version in versions.items():
        if lock[key] != version:
            raise RuntimeError('ARC runtime version changed; restore pinned dependencies: ' + key)
    seen = set()
    for game in lock['games']:
        if game['id'] in seen or not GAME_ID.fullmatch(game['id']):
            raise RuntimeError('Invalid or duplicate locked ARC game ID')
        seen.add(game['id'])
        for file in game['files']:
            path = (data / file['path']).resolve()
            if not path.is_relative_to(data.resolve()) or digest(path) != file['sha256']:
                raise RuntimeError('ARC environment differs from the recorded version: ' + file['path'])


def fetch_bytes(path, key=None):
    headers = {'User-Agent': 'GEB-public-environments/1', 'Accept': 'application/json'}
    if key:
        headers['X-API-Key'] = key
    request = urllib.request.Request(API + path, headers=headers)
    with urllib.request.urlopen(request, timeout=30) as response:
        body = response.read(MAX_DOWNLOAD + 1)
    if len(body) > MAX_DOWNLOAD:
        raise RuntimeError('Public environment download exceeds size limit')
    return body


def discover_public_games():
    # Anonymous authentication restricts this to the public catalog. Never print
    # or save the temporary key, or use user/competition credentials here.
    key = json.loads(fetch_bytes('/api/games/anonkey')).get('api_key')
    if not isinstance(key, str) or not key:
        raise RuntimeError('Official anonymous API key unavailable')
    games = json.loads(fetch_bytes('/api/games', key))
    if not isinstance(games, list) or not games:
        raise RuntimeError('Official public environment catalog is empty or invalid')
    seen = set()
    for game in games:
        game_id = game.get('game_id', '') if isinstance(game, dict) else ''
        if not GAME_ID.fullmatch(game_id) or game_id in seen:
            raise RuntimeError('Official catalog contains an invalid or duplicate versioned ID')
        seen.add(game_id)
    return games, key


def download_game(game, key, data):
    game_id = game['game_id']
    base, version = game_id.split('-', 1)
    folder = data / 'environments' / base / version
    if folder.exists():
        metadata = json.loads((folder / 'metadata.json').read_text())
        if metadata.get('game_id') != game_id:
            raise RuntimeError('Cached environment metadata has a different version: ' + game_id)
        return
    class_name = game.get('class_name') or base[0].upper() + base[1:]
    if not re.fullmatch(r'[A-Za-z][A-Za-z0-9_]*', class_name):
        raise RuntimeError('Invalid environment class name')
    source = fetch_bytes(f'/api/games/{game_id}/source', key)
    if not source.strip():
        raise RuntimeError('Official environment source is empty')
    metadata = {field: game[field] for field in ('game_id', 'title', 'tags', 'baseline_actions') if field in game}
    metadata['class_name'] = class_name
    folder.parent.mkdir(parents=True, exist_ok=True)
    # Stage outside environments so the SDK never sees partial downloads.
    with tempfile.TemporaryDirectory(prefix='arc3-download-', dir=data) as temporary:
        stage = Path(temporary) / 'game'
        stage.mkdir()
        (stage / (class_name.lower() + '.py')).write_bytes(source)
        (stage / 'metadata.json').write_text(json.dumps(metadata, ensure_ascii=False) + '\n')
        stage.rename(folder)


def frame_of(env, game_id):
    if env is None or env.observation_space is None or not env.observation_space.frame:
        raise RuntimeError('Environment cannot load with the pinned SDK/engine: ' + game_id)
    frame = env.observation_space
    preview = frame.frame[-1].tolist()
    if len(preview) != 64 or any(len(row) != 64 or any(type(v) is not int or not 0 <= v < 16 for v in row) for row in preview):
        raise RuntimeError('Environment does not supply a valid native frame: ' + game_id)
    return frame, preview


def entry_for(game_id, env, data):
    frame, preview = frame_of(env, game_id)
    base, version = game_id.split('-', 1)
    folder = data / 'environments' / base / version
    files = [{'path': str(path.relative_to(data)), 'sha256': digest(path)}
             for path in sorted(folder.iterdir()) if path.suffix in ('.py', '.json')]
    if not any(file['path'].endswith('.py') for file in files):
        raise RuntimeError('Environment source file missing: ' + game_id)
    fingerprint = hashlib.sha256(json.dumps(files, sort_keys=True).encode()).hexdigest()
    return {'id': game_id, 'title': env.info.title,
            'source_url': f'{API}/api/games/{game_id}/source',
            'environment_sha256': fingerprint, 'files': files,
            'preview': preview, 'available_actions': frame.available_actions}


def verify_offline(lock, arcade):
    for game in lock['games']:
        _, preview = frame_of(arcade.make(game['id'], seed=0), game['id'])
        if preview != game['preview']:
            raise RuntimeError('Locked environment initial frame changed: ' + game['id'])


def save_lock(lock, manifest):
    temporary = manifest.with_suffix('.tmp')
    temporary.write_text(json.dumps(lock, ensure_ascii=False) + '\n')
    temporary.replace(manifest)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--verify-only', action='store_true', help='verify locked versions, files and offline loading without network access')
    options = parser.parse_args()
    DATA.mkdir(parents=True, exist_ok=True)
    os.environ['MPLCONFIGDIR'] = str(DATA / 'mpl')
    os.environ['OPERATION_MODE'] = 'offline'
    from arc_agi import Arcade, OperationMode
    logging.basicConfig(stream=sys.stderr, level=logging.ERROR)
    logger = logging.getLogger('geb.arc3')
    versions = {'sdk_version': importlib.metadata.version('arc-agi'),
                'engine_version': importlib.metadata.version('arcengine')}
    manifest = DATA / 'manifest.json'
    lock = json.loads(manifest.read_text()) if manifest.exists() else {
        'protocol_version': 1, **versions, 'source': 'https://github.com/arcprize/ARC-AGI', 'games': []}
    verify_lock(lock, DATA, versions)

    def offline():
        return Arcade(operation_mode=OperationMode.OFFLINE,
                      environments_dir=str(DATA / 'environments'),
                      recordings_dir=str(DATA / 'recordings'), logger=logger)

    verify_offline(lock, offline())
    if options.verify_only:
        if not lock['games']:
            raise RuntimeError('No locked public environments have been installed')
        print('Verified checksums and offline loading of', len(lock['games']), 'locked environments.')
        return 0
    errors = []
    try:
        games, key = discover_public_games()
    except Exception as error:
        reason = f'Public catalog discovery failed ({type(error).__name__}: {error}); full coverage could not be verified.'
        lock['discovery'] = {'status': 'partial', 'catalog_url': API + '/api/games', 'reason': reason,
                             'public_count': None, 'failed': []}
        save_lock(lock, manifest)
        print(reason, file=sys.stderr)
        return 1
    locked = {game['id'] for game in lock['games']}
    available = {game['game_id']: game for game in games}
    for game_id in GAMES:
        available.setdefault(game_id, {'game_id': game_id, 'title': game_id.split('-')[0].upper()})
    candidates = [game_id for game_id in GAMES if game_id not in locked]
    candidates += sorted(set(available) - locked - set(candidates))
    downloaded = []
    for game_id in candidates:
        try:
            download_game(available[game_id], key, DATA)
            downloaded.append(game_id)
        except Exception as error:
            errors.append({'id': game_id, 'reason': f'{type(error).__name__}: {error}'})
            print('Unavailable', game_id, errors[-1]['reason'], file=sys.stderr, flush=True)
    arcade = offline()
    for game_id in downloaded:
        try:
            lock['games'].append(entry_for(game_id, arcade.make(game_id, seed=0), DATA))
            print('Verified public environment', game_id, flush=True)
        except Exception as error:
            errors.append({'id': game_id, 'reason': f'{type(error).__name__}: {error}'})
            print('Unavailable', game_id, errors[-1]['reason'], file=sys.stderr, flush=True)
    verify_lock(lock, DATA, versions)
    verify_offline(lock, offline())
    lock['discovery'] = {'status': 'partial' if errors else 'complete',
                         'catalog_url': API + '/api/games', 'public_count': len(games),
                         'public_ids': sorted(game['game_id'] for game in games), 'failed': errors}
    save_lock(lock, manifest)
    print('Locked', len(lock['games']), 'offline environments;', len(games),
          'in the current anonymous public catalog;', len(errors), 'unavailable.')
    return 1 if errors else 0


if __name__ == '__main__':
    sys.exit(main())
