import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const cargoHome = process.env.CARGO_HOME ?? join(homedir(), '.cargo');
const remaps = [`--remap-path-prefix=${root}=/geb`, `--remap-path-prefix=${cargoHome}=/cargo`];
const environment = {...process.env};
const originalFlags=environment.CARGO_ENCODED_RUSTFLAGS?.split('\x1f') ?? (environment.RUSTFLAGS??'').split(/\s+/).filter(Boolean);
environment.CARGO_ENCODED_RUSTFLAGS=[...originalFlags,...remaps].join('\x1f');
const build = spawnSync('cargo', ['build', '--locked', '--release', '--target', 'wasm32-unknown-unknown', '-p', 'geb-browser'], {
  cwd: root, stdio: 'inherit', env: environment,
});
if (build.error) throw build.error;
if (build.status !== 0) {
  console.error('Browser engine build failed. Install the Rust target with: rustup target add wasm32-unknown-unknown');
  process.exit(build.status ?? 1);
}
const configuredTarget = process.env.CARGO_TARGET_DIR;
const target = configuredTarget ? (isAbsolute(configuredTarget) ? configuredTarget : resolve(root, configuredTarget)) : join(root, 'target');
const output = join(root, 'apps/web/public/engine/geb-browser.wasm');
mkdirSync(dirname(output), { recursive: true });
copyFileSync(join(target, 'wasm32-unknown-unknown/release/geb_browser.wasm'), output);
console.log('Browser engine ready: apps/web/public/engine/geb-browser.wasm');
