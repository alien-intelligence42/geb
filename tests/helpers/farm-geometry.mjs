import { readFile } from 'node:fs/promises';
import ts from 'typescript';

// Load the browser-independent geometry as ES modules without a browser or bundler.
const modules = new Map();
async function moduleURL(file) {
  const key = file.href;
  if (modules.has(key)) return modules.get(key);
  let source = ts.transpileModule(await readFile(file, 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
  for (const match of [...source.matchAll(/from\s+(['"])(\.\.?\/[^'"]+)\1/g)]) {
    const dependency = new URL(`${match[2]}.ts`, file);
    source = source.replace(match[0], `from '${await moduleURL(dependency)}'`);
  }
  const url = `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
  modules.set(key, url);
  return url;
}

export const farmArt = await import(await moduleURL(new URL('../../apps/web/src/farm-art.ts', import.meta.url)));
export const navigation = await import(await moduleURL(new URL('../../apps/web/src/farm-navigation.ts', import.meta.url)));
