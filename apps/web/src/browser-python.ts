/** Python runs in a disposable worker; no game state or storage is passed in. */
const ISOLATION = 'browser-worker';
const INITIALIZE_MS = 120_000;
let queue: Promise<unknown> = Promise.resolve();
let initialized = false;

export function runBrowserPython(request: any): Promise<any> {
  const run = queue.then(() => execute(request));
  queue = run.catch(() => undefined);
  return run;
}

function execute(request: any): Promise<any> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./browser-python.worker.ts', import.meta.url), {type: 'module'});
    const limit = Math.min(10_000, Math.max(200, Number(request.time_limit_ms) || 2000));
    let plan: string[] = [];
    const results: any[] = [];
    let active = -1, settled = false;
    let timer: ReturnType<typeof setTimeout>;
    const status = (detail: string) => window.dispatchEvent(new CustomEvent('geb:python-status', {detail}));
    const finish = (value?: any, error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      worker.terminate();
      status(error ? '代码运行未完成，请重试。' : '代码运行完成。');
      if (error) reject(error); else resolve(value);
    };
    const timeout = () => {
      if (request.mode === 'script') {
        finish({ok: true, isolation: ISOLATION, exit: -9, status: 'timeout', stdout: '', stderr: '执行超时，已停止当前 Python 程序。'});
      } else if (active >= 0) {
        const tests = plan.map((name, index) => results[index] ?? {
          name, status: index === active ? 'timeout' : 'error',
          message: index === active ? '执行超时，已停止当前 Python 程序。' : '前一个用例超时，本次未执行。',
          input: '', expected: '', actual: '', stdout: '',
        });
        finish({ok: true, isolation: ISOLATION, tests});
      } else {
        finish(undefined, new Error('浏览器 Python 执行器没有响应，请重试。'));
      }
    };
    const arm = (ms: number, callback = timeout) => {
      clearTimeout(timer);
      timer = setTimeout(callback, ms);
    };
    status(initialized ? '正在准备代码工作台…' : '正在准备代码工作台，首次加载约 13 MB…');
    arm(INITIALIZE_MS, () => finish(undefined, new Error('Python 首次加载超时，请检查网络后重试。')));
    worker.onmessage = ({data}) => {
      if (data.type === 'ready') {
        initialized = true;
        status('正在运行 Python…');
        arm(10_000);
        worker.postMessage({type: 'run', request});
      } else if (data.type === 'plan') {
        plan = data.names;
      } else if (data.type === 'start') {
        active = data.index;
        // Download/initialization has its own budget. This clock measures code only.
        arm(limit + 100);
      } else if (data.type === 'case') {
        results[data.index] = data.result;
        active = -1;
        arm(10_000);
      } else if (data.type === 'result') {
        finish(data.report);
      } else if (data.type === 'error') {
        finish(undefined, new Error(data.message || '浏览器 Python 初始化失败。'));
      }
    };
    worker.onerror = event => {
      event.preventDefault();
      finish(undefined, new Error('浏览器 Python 加载失败，请刷新后重试。'));
    };
    worker.postMessage({type: 'initialize', base: new URL('python/v314.0.8/', document.baseURI).href});
  });
}
