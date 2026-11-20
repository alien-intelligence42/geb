#!/usr/bin/env python3
"""Install a project-local runtime and fetch public ARC-AGI-3 environments."""
import os
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / 'data' / 'arc3'

def run(args, **kwargs):
    subprocess.run([str(a) for a in args], cwd=ROOT, check=True, **kwargs)

def main():
    DATA.mkdir(parents=True, exist_ok=True)
    bootstrap = DATA / 'bootstrap'
    if not (bootstrap / 'bin/uv').exists():
        run([sys.executable, '-m', 'venv', bootstrap])
        run([bootstrap / 'bin/pip', 'install', 'uv==0.9.18'])
    env = {**os.environ, 'UV_PYTHON_INSTALL_DIR': str(DATA / 'python'),
           'UV_CACHE_DIR': str(DATA / 'cache'), 'MPLCONFIGDIR': str(DATA / 'mpl')}
    uv = bootstrap / 'bin/uv'
    python = DATA / 'venv/bin/python'
    if not python.exists():
        run([uv, 'venv', '--python', '3.12', DATA / 'venv'], env=env)
    run([uv, 'pip', 'sync', '--quiet', '--python', python,
         ROOT / 'scripts/arc3/requirements.txt'], env=env)
    run([python, ROOT / 'scripts/arc3/fetch.py'], env=env)
    print('ARC-AGI-3 ready. Restart npm run dev, then open the ARC arcade.')

if __name__ == '__main__':
    main()
