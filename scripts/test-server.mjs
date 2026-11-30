// Self-contained QA services. All storage and credentials are disposable fixtures.
import { createServer } from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

execFileSync('cargo', ['build', '-p', 'geb-worker'], { stdio: 'inherit' });
const dataDir = mkdtempSync(join(tmpdir(), 'geb-e2e-'));
const taskDir = join(dataDir, 'tasks');
mkdirSync(taskDir);
const provenance = { source_url: 'https://example.org/geb-test-fixture', upstream_version: 'fixture-v1', license: 'synthetic-test-only', license_url: 'https://example.org/license', split: 'training', origin: 'synthetic_fixture' };
const baseTask = { provenance, source_sha256: 'a'.repeat(64) };
writeFileSync(join(taskDir, 'qa-gsm.json'), JSON.stringify({ ...baseTask, id: 'qa-gsm', pack: 'gsm8k', title: 'QA arithmetic fixture', upstream_task_id: 'fixture:0', kind: 'gsm8k', prompt: 'Synthetic fixture: 3 × 4 = ?', public_data: {}, expected: 'PRIVATE_REFERENCE_SOLUTION #### 12' }));
writeFileSync(join(taskDir, 'qa-arc.json'), JSON.stringify({ ...baseTask, id: 'qa-arc', pack: 'arc12', title: 'QA multi-grid fixture', upstream_task_id: 'fixture:arc', kind: 'arc', prompt: 'Synthetic fixture: increase each color by one and duplicate the column.', public_data: { examples: [{ input: [[1]], output: [[2,2]] }], inputs: [[[3]], [[5]]] }, expected: [[[4,4]],[[6,6]]] }));
writeFileSync(join(taskDir, 'qa-catalog.json'), JSON.stringify({ ...baseTask, id: 'qa-catalog', pack: 'swebench', title: 'QA repository issue', upstream_task_id: 'fixture:issue', kind: 'catalog', prompt: 'Synthetic fixture: repair the failing counter.', public_data: { context: 'Repository: fixture/example', requirements: '需要隔离代码环境与原生测试。' }, expected: null }));
for (let i = 0; i < 30; i++) {
  const id = `qa-page-${String(i).padStart(3, '0')}`;
  writeFileSync(join(taskDir, `${id}.json`), JSON.stringify({ ...baseTask, provenance: { ...provenance, split: i < 20 ? 'training' : 'test' }, id, pack: 'gsm8k', title: `QA catalog page ${i}`, upstream_task_id: `fixture:page:${i}`, kind: 'gsm8k', prompt: `Synthetic pagination fixture ${i}: count twelve items.`, public_data: {}, expected: 'PRIVATE_REFERENCE_SOLUTION #### 12' }));
}
let behavior = 'valid';
let calls = 0;
const model = createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  res.setHeader('Content-Type', 'application/json');
  if (req.url === '/control' && req.method === 'POST') {
    behavior = JSON.parse(body).behavior;
    calls = 0;
    res.end(JSON.stringify({ behavior }));
    return;
  }
  if (req.url === '/stats') {
    res.end(JSON.stringify({ calls }));
    return;
  }
  if (req.url !== '/v1/chat/completions') {
    res.writeHead(404).end('{}');
    return;
  }
  calls++;
  if (req.headers.authorization !== 'Bearer geb-test-only') {
    res.writeHead(401).end('{}');
    return;
  }
  if (behavior === 'unavailable') {
    res.writeHead(503).end('{}');
    return;
  }
  const snapshot = behavior;
  if (snapshot === 'slow') await new Promise(r => setTimeout(r, 600));
  let action = { type: 'move', params: { dx: 0, dy: -1 } };
  if (snapshot === 'task-agent') {
    const request = JSON.parse(body), observation = JSON.parse(request.messages.at(-1).content);
    if (observation.challenge) action = { type: 'submit_answer', params: { answer: '12' } };
    else {
      const w = observation.world_view, target = !observation.progress.quest_started ? w.entities.find(e => e.id === 'mentor') : w.entities.find(e => e.challenge_id && !e.completed) ?? w.entities.find(e => e.kind === 'portal');
      const distance = p => Math.abs(p.x - target.position.x) + Math.abs(p.y - target.position.y);
      if (distance(w.player) <= 1) action = { type: 'interact', params: { entity_id: target.id } };
      else {
        const queue = [{ p: w.player, first: null }], seen = new Set();
        while (queue.length) {
          const { p, first } = queue.shift();
          if (distance(p) <= 1) { action = { type: 'move', params: first }; break; }
          for (const [dx,dy] of [[0,-1],[-1,0],[1,0],[0,1]]) {
            const n = { x: p.x + dx, y: p.y + dy }, key = `${n.x},${n.y}`;
            if (n.x<0 || n.y<0 || n.x>=16 || n.y>=12 || [1,2].includes(w.tiles[n.y][n.x]) || w.entities.some(e => e.position.x===n.x && e.position.y===n.y) || seen.has(key)) continue;
            seen.add(key);queue.push({p:n,first:first??{dx,dy}});
          }
        }
      }
    }
  }
  const content = snapshot === 'malformed' ? 'not a JSON action' : JSON.stringify({ action });
  res.end(JSON.stringify({ choices: [{ message: { content } }], usage: { prompt_tokens: 100, completion_tokens: 20 } }));
});
model.listen(3101, '127.0.0.1');
const child = spawn('cargo', ['run', '-p', 'geb-server'], {
  stdio: 'inherit', env: { ...process.env, GEB_DATA_DIR: dataDir, GEB_PORT: '3100',
    GEB_MODEL_BASE_URL: 'http://127.0.0.1:3101/v1', GEB_MODEL_API_KEY: 'geb-test-only',
    GEB_MODEL_ID: 'geb-qa-fixture', GEB_MODEL_INPUT_USD_PER_MILLION: '2', GEB_MODEL_OUTPUT_USD_PER_MILLION: '8' },
});
let closing = false;
function shutdown() {
  if (closing) return;
  closing = true;
  child.kill('SIGINT');
  model.close();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
child.on('exit', code => {
  model.close();
  rmSync(dataDir, { recursive: true, force: true });
  process.exit(closing ? 0 : code ?? 1);
});
