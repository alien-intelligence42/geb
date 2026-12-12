import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { build } from 'vite';

const dist = 'apps/web/dist-pages';
const engine = 'engine/geb-browser.wasm';
const hash = value => createHash('sha256').update(value).digest('hex').slice(0,16);

execFileSync('cargo', ['build', '--locked', '--release', '-p', 'geb-browser', '--target', 'wasm32-unknown-unknown'], {stdio:'inherit'});
const wasm = await readFile(join(process.env.CARGO_TARGET_DIR || 'target', 'wasm32-unknown-unknown/release/geb_browser.wasm'));
const engineVersion = hash(wasm);
await build({mode:'pages', define:{ 'import.meta.env.VITE_ENGINE_HASH':JSON.stringify(engineVersion) }});
await mkdir(join(dist, 'engine'), {recursive:true});
await writeFile(join(dist, engine), wasm);
await writeFile(join(dist, '.nojekyll'), '');
const assets = (await readdir(join(dist, 'assets'))).sort().map(file => 'assets/'+file);
const files = ['index.html', engine+'?v='+engineVersion, ...assets];
const worker = await readFile('scripts/pages-worker.js','utf8');
const revision = hash(worker + JSON.stringify(files) + await readFile(join(dist,'index.html'),'utf8'));
await writeFile(join(dist, 'sw.js'), 'const CACHE="geb-guild-'+revision+'";\nconst FILES='+JSON.stringify(files)+';\n'+worker);
console.log('Guild Pages release', revision);
