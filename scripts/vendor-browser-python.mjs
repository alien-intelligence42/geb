// Only the core runtime is needed: no pip, NumPy or remote package installation.
import {mkdir, readFile, rename, writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';

const version = '314.0.8';
const checksums = {
  'pyodide.mjs': '1bb8cc14f9405aaa7cd4e00c12edd0a8539de9cc026618d6ee5a9663f367dc70',
  'pyodide.asm.mjs': '22514b8be6980e28a02c8b1d6387ce8dfe666fc4edf8d547cff5dce29ff4d972',
  'pyodide.asm.wasm': 'e14d49ceca9b4a0e274ea918f3a898de2d3880b6e5573a6cfe1a2267ecc70329',
  'python_stdlib.zip': '2bd3394a145bfbbe5bbc9d9d6ab9136abbb986c6fef6c142b3a2962227aa5c28',
  'pyodide-lock.json': '5dc2fc119108bc148c7457dc86e7675b5c87e1cafd420b9c34c1eaef7b36c010',
};
const base = `https://cdn.jsdelivr.net/pyodide/v${version}/full/`;
const directory = new URL(`../apps/web/public/python/v${version}/`, import.meta.url);
const files = Object.fromEntries(['pyodide.mjs', 'pyodide.asm.mjs', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json'].map(name => [name, base + name]));
files['LICENSE-pyodide.txt'] = `https://raw.githubusercontent.com/pyodide/pyodide/${version}/LICENSE`;
files['LICENSE-python.txt'] = 'https://raw.githubusercontent.com/python/cpython/v3.14.2/LICENSE';
await mkdir(directory, {recursive: true});
let previous = {};
try { previous = JSON.parse(await readFile(new URL('manifest.json', directory), 'utf8')); } catch {}
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const manifest = {version, source: base, files: {}};
for (const [name, source] of Object.entries(files)) {
  const destination = new URL(name, directory);
  let bytes;
  try {
    bytes = await readFile(destination);
    if (hash(bytes) !== (checksums[name] ?? previous.files?.[name]?.sha256)) bytes = undefined;
  } catch {}
  if (!bytes) {
    const response = await fetch(source, {signal: AbortSignal.timeout(120_000)});
    if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
    bytes = Buffer.from(await response.arrayBuffer());
    if (!bytes.length || bytes.length > 25 * 1024 * 1024) throw new Error(`${name}: unexpected download size`);
    if (checksums[name] && hash(bytes) !== checksums[name]) throw new Error(`${name}: SHA-256 mismatch`);
    const temporary = new URL(`${name}.download`, directory);
    await writeFile(temporary, bytes);
    await rename(temporary, destination);
  }
  manifest.files[name] = {bytes: bytes.length, sha256: hash(bytes), source};
  console.log(`${name}: ${bytes.length.toLocaleString('en-US')} bytes`);
}
await writeFile(new URL('manifest.json', directory), JSON.stringify(manifest, null, 2) + '\n');
await writeFile(new URL('NOTICE.txt', directory), `Unmodified Pyodide ${version} core distribution (Mozilla Public License 2.0).\nSource: https://github.com/pyodide/pyodide/tree/${version}\nIncludes CPython 3.14.2 (Python Software Foundation License Version 2).\nSource: https://github.com/python/cpython/tree/v3.14.2\nCopyright (c) 2001 Python Software Foundation; All Rights Reserved.\nSee LICENSE-pyodide.txt, LICENSE-python.txt and manifest.json.\n`);
console.log(`Python ${version} core ready: ${fileURLToPath(directory)}`);
