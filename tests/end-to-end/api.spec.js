import { test, expect } from '@playwright/test';

async function create(request, config={}) {
 const response=await request.post('/api/v1/sessions',{data:{actor:'human',...config}});
 expect(response.status()).toBe(200);return response.json();
}
const auth=s=>({Authorization:`Bearer ${s.token}`});
const path=(s,route)=>`/api/v1/sessions/${s.run_id}/${route}`;
async function postAction(request,s,action,seq,key=crypto.randomUUID()) {
 return request.post(path(s,'actions'),{headers:{...auth(s),'Idempotency-Key':key},data:{observation_seq:seq,action}});
}
const move={type:'move',params:{dx:0,dy:-1}};
async function cancel(request,s){await request.post(path(s,'cancel'),{headers:auth(s),data:{}});}
async function configureMock(request,behavior){await request.post('http://127.0.0.1:3101/control',{data:{behavior}});}

test('Session authorization, action validation and idempotency protect state',async({request})=>{
 const s=await create(request);
 expect((await request.get(path(s,'observation'))).status()).toBe(403);
 expect((await request.get(path(s,'replay'),{headers:{Authorization:'Bearer wrong'}})).status()).toBe(403);
 const key=crypto.randomUUID();const first=await postAction(request,s,move,0,key);expect(first.status()).toBe(200);
 const duplicate=await postAction(request,s,move,0,key);expect(await duplicate.json()).toEqual(await first.json());
 expect((await postAction(request,s,move,0)).status()).toBe(409);
 expect((await postAction(request,s,{type:'move',params:{dx:1,dy:0}},1,key)).status()).toBe(409);
 expect((await postAction(request,s,{type:'move',params:{dx:100,dy:0}},1)).status()).toBe(422);
 const o=await (await request.get(path(s,'observation'),{headers:auth(s)})).json();expect(o.seq).toBe(1);
 const replay=await (await request.get(path(s,'replay'),{headers:auth(s)})).json();expect(replay.frames).toHaveLength(2);expect(replay.integrity).toBe('sha256-chain-valid');expect(JSON.stringify(replay)).not.toContain(s.token);
 await cancel(request,s);
});

test('Catalog has ten native packs and never ships hidden answer definitions',async({request})=>{
 const packs=await (await request.get('/api/v1/benchmarks')).json();expect(packs).toHaveLength(10);
 const health=await (await request.get('/api/v1/health')).json();const real=['gsm8k','math','arc12','bfcl'];
 for(const pack of packs){expect(pack.native_ready).toBe(!['swebench','livecodebench'].includes(pack.id)||health.code_sandbox_ready);expect(pack.runner_status).toBe(pack.playable_tasks?'STATIC_READY':'NOT_CONFIGURED');expect(pack.imported_tasks).toBe(pack.playable_tasks+pack.catalog_only_tasks);expect(pack.evaluation_label).toBe(real.includes(pack.id)?'UNVERIFIED':'GEB_NATIVE');expect(pack.stages).toHaveLength(3);expect(pack.stages.every(s=>s.origin===(real.includes(pack.id)?'upstream':'geb'))).toBe(true);expect(pack.protocol.real).toBeTruthy();expect(pack.protocol.differs).toBeTruthy();expect(pack.challenge).toBeUndefined();expect(pack.answer).toBeUndefined();}
 for(const secret of ['"private"','"reference"','"hints"','"answer"','test_patch','ground_truth'])expect(JSON.stringify(packs)).not.toContain(secret);
 expect((await request.post('/api/v1/sessions',{data:{mode:'verified'}})).status()).toBe(422);
 expect((await request.post('/api/v1/sessions',{data:{actor:'spectator'}})).status()).toBe(422);
 expect((await request.post('/api/v1/sessions',{data:{world:'nonexistent'}})).status()).toBe(422);
});

test('Action budget and read-only actor boundaries are enforced server-side',async({request})=>{
 const s=await create(request,{actor:'agent',max_actions:10});
 expect((await postAction(request,s,move,0)).status()).toBe(403);
 let result;for(let i=0;i<10;i++){const response=await request.post(path(s,'agent-step'),{headers:auth(s),data:{}});expect(response.status()).toBe(200);result=await response.json();}
 expect(result.status).toBe('FAILED');expect(result.observation.remaining_budget.actions).toBe(10);
 expect((await request.post(path(s,'agent-step'),{headers:auth(s),data:{}})).status()).toBe(422);
});

test('WebSocket authenticates and resumes only events after last_seq',async({page,request})=>{
 const s=await create(request);await postAction(request,s,move,0);
 await page.goto('/');
 const message=await page.evaluate(({run_id,token})=>new Promise((resolve,reject)=>{
  const socket=new WebSocket(`${location.origin.replace('http','ws')}/api/v1/sessions/${run_id}/stream`);
  const timeout=setTimeout(()=>{socket.close();reject(new Error('WebSocket timeout'));},5000);
  socket.onopen=()=>socket.send(JSON.stringify({token,last_seq:0}));
  socket.onmessage=e=>{clearTimeout(timeout);socket.close();resolve(JSON.parse(e.data));};socket.onerror=reject;
 }),s);
 expect(message.type).toBe('replay.sync');expect(message.frames).toHaveLength(1);expect(message.frames[0].seq).toBe(1);await cancel(request,s);
});

test('Configured model records reported usage, provenance, and exact cost',async({request})=>{
 await configureMock(request,'valid');const s=await create(request,{actor:'agent',model:'configured'});
 const response=await request.post(path(s,'agent-step'),{headers:auth(s),data:{}});expect(response.status()).toBe(200);
 const result=await (await request.get(path(s,'results'),{headers:auth(s)})).json();
 expect(result.metrics.input_tokens).toBe(100);expect(result.metrics.output_tokens).toBe(20);expect(result.metrics.cost_usd).toBeCloseTo(0.00036,8);expect(result.metrics.reserved_usd).toBe(0);
 expect(result.provenance.model).toBe('geb-qa-fixture');expect(result.provenance.prompt_hash).toMatch(/^[0-9a-f]{64}$/);expect(result.provenance.seed).toBe(42);
 const replay=await (await request.get(path(s,'replay'),{headers:auth(s)})).json();expect(JSON.stringify(replay)).not.toContain('geb-test-only');await cancel(request,s);
});

test('Malformed model actions still count usage and leave an auditable event',async({request})=>{
 await configureMock(request,'malformed');const s=await create(request,{actor:'agent',model:'configured'});
 const response=await request.post(path(s,'agent-step'),{headers:auth(s),data:{}});expect(response.status()).toBe(422);
 const result=await (await request.get(path(s,'results'),{headers:auth(s)})).json();expect(result.metrics.input_tokens).toBe(100);expect(result.metrics.cost_usd).toBeCloseTo(0.00036,8);expect(result.metrics.game_actions).toBe(0);
 const replay=await (await request.get(path(s,'replay'),{headers:auth(s)})).json();expect(replay.frames.at(-1).events[0].kind).toBe('agent.invalid_action');await cancel(request,s);
});

test('Model infrastructure errors preserve reservations without false task failure',async({request})=>{
 await configureMock(request,'unavailable');const s=await create(request,{actor:'agent',model:'configured'});
 const response=await request.post(path(s,'agent-step'),{headers:auth(s),data:{}});expect(response.status()).toBe(502);
 const result=await (await request.get(path(s,'results'),{headers:auth(s)})).json();expect(result.status).toBe('RUNNING');expect(result.metrics.reserved_usd).toBeGreaterThan(0);expect(result.metrics.submissions).toBe(0);
 const replay=await (await request.get(path(s,'replay'),{headers:auth(s)})).json();expect(replay.frames.at(-1).events[0].kind).toBe('runner.error');await cancel(request,s);
});

test('Cost guard rejects an unaffordable request before calling the provider',async({request})=>{
 await configureMock(request,'valid');const s=await create(request,{actor:'agent',model:'configured',max_cost_usd:0.000001});
 expect((await request.post(path(s,'agent-step'),{headers:auth(s),data:{}})).status()).toBe(429);
 expect((await (await request.get('http://127.0.0.1:3101/stats')).json()).calls).toBe(0);await cancel(request,s);
});

test('Cancellation wins over an in-flight model action and its cost remains recorded',async({request})=>{
 await configureMock(request,'slow');const s=await create(request,{actor:'agent',model:'configured'});
 const pending=request.post(path(s,'agent-step'),{headers:auth(s),data:{}});
 await expect.poll(async()=> (await (await request.get('http://127.0.0.1:3101/stats')).json()).calls).toBe(1);
 await cancel(request,s);expect((await pending).status()).toBe(409);
 const result=await (await request.get(path(s,'results'),{headers:auth(s)})).json();expect(result.status).toBe('CANCELLED');expect(result.metrics.game_actions).toBe(0);expect(result.metrics.input_tokens).toBe(100);
 await configureMock(request,'valid');
});


test('Configured model and real Worker complete an imported task through the same world',async({request})=>{
 await configureMock(request,'task-agent');
 const s=await create(request,{actor:'agent',model:'configured',world:'gsm8k',task_id:'qa-gsm',mode:'challenge'});
 let state=s.observation;
 for(let i=0;i<80&&state.status==='RUNNING';i++){const response=await request.post(path(s,'agent-step'),{headers:auth(s),data:{}});expect(response.status()).toBe(200);state=(await response.json()).observation;}
 expect(state.status).toBe('FINISHED');
 const result=await (await request.get(path(s,'results'),{headers:auth(s)})).json();expect(result.evaluation_label).toBe('UNVERIFIED');expect(result.verified).toBe(false);expect(result.metrics.benchmark_success).toBe(true);expect(result.task.id).toBe('qa-gsm');expect(result.evidence.evaluations).toHaveLength(1);expect(result.evidence.evaluations[0].evaluator_version).toBe('geb-static-v2');
 const replay=await (await request.get(path(s,'replay'),{headers:auth(s)})).json();expect(JSON.stringify(replay)).not.toContain('PRIVATE_REFERENCE_SOLUTION');expect(replay.frames.some(f=>f.events.some(e=>e.kind==='runner.evaluated'))).toBe(true);
 await configureMock(request,'valid');
});

test('Imported tasks require a matching region, strict attempts and an actual model for agents',async({request})=>{
 for(const config of [{actor:'agent',model:'builtin',world:'gsm8k',task_id:'qa-gsm',mode:'challenge'},{world:'math',task_id:'qa-gsm',mode:'challenge'},{world:'gsm8k',task_id:'qa-gsm',mode:'adventure'},{task_id:'missing'}])expect((await request.post('/api/v1/sessions',{data:config})).status()).toBe(422);
 const tasks=await (await request.get('/api/v1/tasks')).json();expect(tasks.worker_ready).toBe(true);expect(tasks.total).toBe(33);expect(tasks.tasks).toHaveLength(24);expect(JSON.stringify(tasks)).not.toContain('PRIVATE_REFERENCE_SOLUTION');expect(tasks.tasks[0].expected).toBeUndefined();
});

test('Source catalog pages, searches and exposes readable tasks without enabling missing runners',async({request})=>{
 const first=await (await request.get('/api/v1/tasks?pack=gsm8k&limit=24')).json();
 const last=await (await request.get('/api/v1/tasks?pack=gsm8k&offset=24&limit=24')).json();
 expect(first.total).toBe(31);expect(last.tasks).toHaveLength(7);
 expect(new Set([...first.tasks,...last.tasks].map(t=>t.id)).size).toBe(31);
 const search=await (await request.get('/api/v1/tasks?pack=gsm8k&split=test&q=fixture%2029')).json();
 expect(search.total).toBe(1);expect(search.tasks[0].id).toBe('qa-page-029');
 expect(search.splits).toEqual([{split:'test',count:10},{split:'training',count:21}]);
 expect((await request.get('/api/v1/tasks?limit=101')).status()).toBe(422);
 const detail=await (await request.get('/api/v1/tasks/qa-catalog')).json();
 expect(detail.task.playable).toBe(false);expect(detail.prompt).toContain('repair the failing counter');
 expect(detail.public_data.context).toContain('fixture/example');expect(detail.expected).toBeUndefined();
 const gsm=await (await request.get('/api/v1/tasks/qa-gsm')).json();
 expect(gsm.task.playable).toBe(true);expect(JSON.stringify(gsm)).not.toContain('PRIVATE_REFERENCE_SOLUTION');
 expect((await request.post('/api/v1/sessions',{data:{actor:'human',world:'swebench',mode:'challenge',task_id:'qa-catalog'}})).status()).toBe(422);
 expect((await request.get('/api/v1/tasks/no-such-task')).status()).toBe(404);
});
