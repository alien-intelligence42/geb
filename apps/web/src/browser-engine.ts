/// <reference types="vite/client" />
interface EngineExports extends WebAssembly.Exports {
 memory: WebAssembly.Memory;
 geb_alloc(length: number): number;
 geb_free(pointer: number, length: number): void;
 geb_call(pointer: number, length: number): number;
 geb_result_len(): number;
}

let loading: Promise<EngineExports> | undefined;
const encoder = new TextEncoder(), decoder = new TextDecoder();

export async function browserEngineReady(): Promise<void> { await engine(); }

function engine(): Promise<EngineExports> {
 return loading ??= (async () => {
  const response = await fetch(`${import.meta.env.BASE_URL}engine/geb-browser.wasm`);
  if (!response.ok) throw new Error('游戏核心加载失败，请刷新后重试。');
  const { instance } = await WebAssembly.instantiate(await response.arrayBuffer(), {});
  return instance.exports as EngineExports;
 })().catch(error => { loading = undefined; throw error; });
}

export async function engineCall<T = any>(operation: string, fields: Record<string, unknown> = {}): Promise<T> {
 const wasm = await engine();
 const input = encoder.encode(JSON.stringify({ op: operation, ...fields }));
 const pointer = wasm.geb_alloc(input.length);
 let output = 0, length = 0;
 try {
  new Uint8Array(wasm.memory.buffer, pointer, input.length).set(input);
  output = wasm.geb_call(pointer, input.length);
  length = wasm.geb_result_len();
  const result = JSON.parse(decoder.decode(new Uint8Array(wasm.memory.buffer, output, length)));
  if (!result.ok) throw Object.assign(new Error(result.error?.message ?? '本地游戏核心拒绝了操作。'), { status: result.error?.code ?? 500 });
  return result.value as T;
 } catch (error) {
  if (error instanceof WebAssembly.RuntimeError) {
   loading = undefined;
   throw Object.assign(new Error('这份存档无法被游戏核心读取，请使用有效的备份恢复。'), { status: 422 });
  }
  throw error;
 } finally {
  if (output) wasm.geb_free(output, length);
  wasm.geb_free(pointer, input.length);
 }
}
