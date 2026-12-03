// This worker owns only a fresh in-memory Python filesystem. It never receives
// game objects, credentials or database handles. It is not a remote code sandbox.
const worker = globalThis as unknown as {
  postMessage(value: unknown): void;
  onmessage: ((event: MessageEvent) => void) | null;
};
for (const name of ['indexedDB', 'caches']) {
  Object.defineProperty(globalThis, name, {value: undefined, configurable: false});
}

let python: any;
let used = false;
let initializing = false;
async function initialize(base: string) {
  try {
    if (new URL(base).origin !== self.location.origin) throw new Error('Python 资源必须与游戏同源。');
    const loader = base + 'pyodide.mjs';
    const [module, harness] = await Promise.all([
      import(/* @vite-ignore */ loader),
      fetch(new URL('./browser-harness.py', import.meta.url)).then(async response => {
        if (!response.ok) throw new Error('Python 执行脚本加载失败。');
        return response.text();
      }),
    ]);
    python = await module.loadPyodide({indexURL: base, stdout: () => {}, stderr: () => {}});
    python.runPython(harness);
    worker.postMessage({type: 'ready'});
  } catch (error) {
    worker.postMessage({type: 'error', message: `Python 运行环境加载失败：${error instanceof Error ? error.message : String(error)}`});
  }
}

worker.onmessage = event => {
  if (event.data?.type === 'initialize' && !initializing) {
    initializing = true;
    void initialize(event.data.base);
    return;
  }
  if (used || event.data?.type !== 'run' || !python) return;
  used = true;
  try {
    python.globals.set('_geb_request', JSON.stringify(event.data.request));
    python.globals.set('_geb_notify', (message: string) => worker.postMessage(JSON.parse(message)));
    const encoded = python.runPython('json.dumps(run(json.loads(_geb_request), _geb_notify), ensure_ascii=False)');
    worker.postMessage({type: 'result', report: JSON.parse(encoded)});
  } catch (error) {
    worker.postMessage({type: 'error', message: `Python 执行器故障：${error instanceof Error ? error.message : String(error)}`});
  }
};
export {};
