"""Offline integration tests against the actual downloaded environments."""
import json
import os
from pathlib import Path
import subprocess
import unittest

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / 'data/arc3'
LOCK = json.loads((DATA / 'manifest.json').read_text())

class Worker:
    def __init__(self):
        cwd = DATA / 'worker-cwd'
        cwd.mkdir(exist_ok=True)
        self.process = subprocess.Popen([str(DATA / 'venv/bin/python'), '-u',
            str(ROOT / 'scripts/arc3/worker.py'), str(DATA)], stdin=subprocess.PIPE,
            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True,
            cwd=cwd, env={'MPLCONFIGDIR':str(DATA/'mpl'),'PYTHONHASHSEED':'0','PYTHONDONTWRITEBYTECODE':'1'})
    def call(self, game, actions, previous=None, run_id='test'):
        req = {'request_id':'test-request','run_id':run_id,'game_id':game['id'],
               'environment_sha256':game['environment_sha256'],'seed':0,'actions':actions,
               'expected_previous':previous}
        self.process.stdin.write(json.dumps(req)+'\n');self.process.stdin.flush()
        return json.loads(self.process.stdout.readline())
    def close(self):
        self.process.stdin.close()
        try:self.process.wait(timeout=5)
        except subprocess.TimeoutExpired:self.process.kill();self.process.wait()
        self.process.stdout.close()

class OfficialEnvironmentTests(unittest.TestCase):
    def setUp(self):self.worker=Worker()
    def tearDown(self):self.worker.close()

    def test_all_locked_environments_return_native_frames_and_accept_actions(self):
        self.assertEqual([game['id'] for game in LOCK['games'][:3]], ['ls20-9607627b', 'ft09-0d8bbf25', 'vc33-5430563c'])
        if LOCK.get('discovery', {}).get('status') == 'complete':
            self.assertTrue(set(LOCK['discovery']['public_ids']).issubset({game['id'] for game in LOCK['games']}))
        for game in LOCK['games']:
            with self.subTest(game=game['id']):
                initial=self.worker.call(game,[])['observation']
                self.assertEqual(initial['frame'][-1],game['preview'])
                self.assertEqual(initial['state'],'NOT_FINISHED')
                number=initial['available_actions'][0]
                action={'name':f'ACTION{number}'}
                if number==6:action.update(x=32,y=32)
                result=self.worker.call(game,[action],initial)
                self.assertIn('observation',result)
                self.assertEqual(len(result['observation']['frame'][-1]),64)

    def test_worker_restart_rebuilds_exact_state_from_persisted_actions(self):
        game=LOCK['games'][0]
        first=self.worker.call(game,[])['observation']
        actions=[{'name':'ACTION4'}]
        after=self.worker.call(game,actions,first)['observation']
        self.worker.close();self.worker=Worker()
        replayed=self.worker.call(game,actions)['observation']
        self.assertEqual(after,replayed)
        reset=self.worker.call(game,actions+[{'name':'RESET'}],after)['observation']
        self.assertEqual(reset['frame'],first['frame'])

    def test_uncommitted_worker_action_is_rolled_back_on_next_authoritative_request(self):
        game=LOCK['games'][0]
        first=self.worker.call(game,[])['observation']
        self.worker.call(game,[{'name':'ACTION4'}],first)
        # Simulate DB rejection/cancellation: the durable history remains empty.
        result=self.worker.call(game,[{'name':'ACTION1'}],first)['observation']
        fresh=self.worker.call(game,[{'name':'ACTION1'}],first,run_id='independent')['observation']
        self.assertEqual(result,fresh)

    def test_changed_version_and_wrong_previous_frame_are_rejected(self):
        game=LOCK['games'][0]
        wrong={**game,'environment_sha256':'0'*64}
        self.assertIn('error',self.worker.call(wrong,[]))
        first=self.worker.call(game,[])['observation'];first['levels_completed']=99
        self.assertIn('error',self.worker.call(game,[{'name':'ACTION4'}],first))

if __name__=='__main__':unittest.main()
