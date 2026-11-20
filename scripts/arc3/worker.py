"""Private JSON-lines bridge to the official offline SDK. No HTTP or user code."""
import hashlib
import importlib.metadata
import json
import logging
import os
from pathlib import Path
import sys
import time
from collections import OrderedDict

WIRE = sys.stdout
sys.stdout = sys.stderr  # upstream prints cannot corrupt the wire protocol
logging.basicConfig(stream=sys.stderr, level=logging.ERROR)
DATA = Path(sys.argv[1]).resolve()
LOCK = json.loads((DATA / 'manifest.json').read_text())
for package, key in [('arc-agi', 'sdk_version'), ('arcengine', 'engine_version')]:
    if importlib.metadata.version(package) != LOCK[key]:
        raise RuntimeError('SDK version changed; restore the pinned dependencies')
for game in LOCK['games']:
    for file in game['files']:
        path = (DATA / file['path']).resolve()
        if not path.is_relative_to(DATA) or hashlib.sha256(path.read_bytes()).hexdigest() != file['sha256']:
            raise RuntimeError('Environment checksum mismatch')

# The parent clears environment variables and uses an empty working directory.
os.environ['OPERATION_MODE'] = 'offline'
from arc_agi import Arcade, OperationMode
from arcengine import GameAction

arcade = Arcade(operation_mode=OperationMode.OFFLINE,
                environments_dir=str(DATA / 'environments'),
                recordings_dir=str(DATA / 'recordings'), logger=logging.getLogger('geb.arc3'))
cache = OrderedDict()

def observe(env):
    o = env.observation_space
    if o is None or not o.frame:
        raise ValueError('Environment returned no frame')
    frames = [frame.tolist() for frame in o.frame]
    if len(frames) > 256 or any(len(f) != 64 or any(len(row) != 64 or any(type(v) is not int or not 0 <= v < 16 for v in row) for row in f) for f in frames):
        raise ValueError('Invalid ARC frame')
    return {'frame': frames, 'state': o.state.value, 'levels_completed': o.levels_completed,
            'win_levels': o.win_levels, 'available_actions': o.available_actions,
            'full_reset': o.full_reset}

def transition(req):
    game = next(g for g in LOCK['games'] if g['id'] == req['game_id'])
    if game['environment_sha256'] != req['environment_sha256']:
        raise ValueError('Environment version differs from saved run')
    actions = req['actions']
    if not isinstance(actions, list) or len(actions) > 1000:
        raise ValueError('Action history limit exceeded')
    key = (req['run_id'], req['game_id'], req['seed'])
    # SDK scorecards expire after idle time. Reconstruct before that can affect a run.
    for old_key, (old_env, _, touched) in list(cache.items()):
        if time.monotonic() - touched > 600:
            cache.pop(old_key)
            arcade.close_scorecard(old_env.scorecard_id)
    cached = cache.pop(key, None)
    if cached and actions[:len(cached[1])] == cached[1]:
        env, previous, _ = cached
    else:
        if cached:
            arcade.close_scorecard(cached[0].scorecard_id)
        card = arcade.create_scorecard()
        env = arcade.make(req['game_id'], seed=req['seed'], scorecard_id=card)
        if env is None:
            raise ValueError('Unable to load official environment')
        previous = []
    for index, action in enumerate(actions[len(previous):], start=len(previous)):
        if index == len(actions)-1 and req.get('expected_previous') is not None:
            if observe(env) != req['expected_previous']:
                raise ValueError('Replayed state differs from saved observation')
        name = action['name']
        if name == 'RESET':
            result = env.reset()
        else:
            enum = GameAction.from_name(name)
            if enum not in env.action_space or env.observation_space.state.value in ('WIN', 'GAME_OVER'):
                raise ValueError('Action not available')
            data = {}
            if name == 'ACTION6':
                if any(type(action.get(k)) is not int or not 0 <= action[k] < 64 for k in ('x', 'y')):
                    raise ValueError('Invalid click coordinates')
                data = {'x': action['x'], 'y': action['y']}
            result = env.step(enum, data=data)
        if result is None:
            raise ValueError('Official SDK did not return a frame')
    public = observe(env)
    cache[key] = (env, actions, time.monotonic())
    while len(cache) > 16:
        _, (old, _, _) = cache.popitem(last=False)
        arcade.close_scorecard(old.scorecard_id)
    return public

for line in sys.stdin:
    try:
        if len(line) > 256 * 1024:
            raise ValueError('Request too large')
        req = json.loads(line)
        observation = transition(req)
        result = {'request_id': req['request_id'], 'observation': observation}
    except Exception as error:
        # Do not return source paths, code, hidden state or stack traces to a player.
        logging.error('ARC transition failed: %s', type(error).__name__)
        result = {'error': 'ARC 环境执行失败，请重试或重新安装固定版本环境'}
    WIRE.write(json.dumps(result, separators=(',', ':')) + '\n')
    WIRE.flush()
