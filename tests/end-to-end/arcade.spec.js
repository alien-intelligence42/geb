import { test, expect } from '@playwright/test';

let games=[];
test.beforeAll(async({request})=>{const c=await (await request.get('/api/v1/arc3/environments')).json();games=c.games;});
test.beforeEach(()=>test.skip(!games.length,'Run npm run setup:arc3 to install the official offline environments.'));
const headers=s=>({Authorization:`Bearer ${s.token}`});
const url=s=>`/api/v1/arc3/runs/${s.run.run_id}`;
async function create(request,index=0,max_actions=500){const response=await request.post('/api/v1/arc3/runs',{data:{game_id:games[index].id,max_actions}});expect(response.status()).toBe(200);return response.json();}
async function act(request,s,seq,action,key=crypto.randomUUID()){return request.post(`${url(s)}/actions`,{headers:{...headers(s),'Idempotency-Key':key},data:{observation_seq:seq,action}});}

test('Official ARC catalog exposes all installed native previews without private environment source',async({request})=>{
 const c=await (await request.get('/api/v1/arc3/environments')).json();expect(c.ready).toBe(true);expect(c.games.length).toBeGreaterThanOrEqual(3);expect(c.games.slice(0,3).map(g=>g.id)).toEqual(['ls20-9607627b','ft09-0d8bbf25','vc33-5430563c']);expect(c.sdk_version).toBe('0.9.10');
 for(const game of c.games){expect(game.preview).toHaveLength(64);expect(game.preview.every(row=>row.length===64&&row.every(v=>v>=0&&v<16))).toBe(true);expect(game.environment_sha256).toMatch(/^[a-f0-9]{64}$/);expect(game.source_url).toMatch(/^https:\/\/(three\.)?arcprize\.org\//);expect(game.files).toBeUndefined();expect(game.baseline_actions).toBeUndefined();}
});

test('ARC actions enforce authentication, actual action space, sequence and idempotency',async({request})=>{
 const s=await create(request,2);const before=s.run;
 expect((await request.get(url(s))).status()).toBe(403);
 for(const action of [{name:'ACTION1'},{name:'ACTION6',x:64,y:2},{name:'ACTION6'},{name:'RESET',x:1,y:1},{name:'ACTION06',x:2,y:2}])expect((await act(request,s,0,action)).status()).toBe(422);
 expect(await (await request.get(url(s),{headers:headers(s)})).json()).toEqual(before);
 const key=crypto.randomUUID(),action={name:'ACTION6',x:32,y:32};
 const response=await act(request,s,0,action,key);expect(response.status()).toBe(200);const after=await response.json();expect(after.seq).toBe(1);expect(after.actions).toBe(1);
 expect(await (await act(request,s,0,action,key)).json()).toEqual(after);
 expect((await act(request,s,0,{name:'RESET'},key)).status()).toBe(409);
 expect((await act(request,s,0,{name:'RESET'})).status()).toBe(409);
 const replay=await (await request.get(`${url(s)}/replay`,{headers:headers(s)})).json();expect(replay.frames).toHaveLength(2);expect(replay.integrity).toBe('sha256-chain-valid');expect(JSON.stringify(replay)).not.toContain(s.token);
 const stopped=await (await request.post(`${url(s)}/finish`,{headers:headers(s),data:{}})).json();expect(stopped.status).toBe('STOPPED');expect((await act(request,s,stopped.seq,{name:'RESET'})).status()).toBe(422);
});

test('Native resets consume the shared action budget and concurrent requests commit once',async({request})=>{
 const s=await create(request,0,10);
 const requests=await Promise.all([act(request,s,0,{name:'RESET'}),act(request,s,0,{name:'RESET'})]);expect(requests.map(r=>r.status()).sort()).toEqual([200,409]);
 let current=await requests.find(r=>r.status()===200).json();
 for(let i=1;i<10;i++){const result=await act(request,s,current.seq,{name:'RESET'});expect(result.status()).toBe(200);current=await result.json();}
 expect(current.status).toBe('BUDGET_EXHAUSTED');expect(current.actions).toBe(10);expect(current.resets).toBe(10);expect(current.observation.frame).toEqual(s.run.observation.frame);
 expect((await act(request,s,current.seq,{name:'RESET'})).status()).toBe(422);
});

async function enter(page){await page.goto('/');await expect(page.locator('#connection')).toHaveText('本地核心已连接');await page.keyboard.press('Escape');await page.getByRole('button',{name:/远征地图/}).click();await page.locator('[data-open-arc]').click();await expect(page.locator('[data-arc-game]')).toHaveCount(games.length);}

test('Real keyboard gameplay survives refresh and provides an immutable visual replay',async({page})=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));await enter(page);await page.screenshot({path:'test-results/arc3-catalog.png',fullPage:true});
 await page.locator(`[data-arc-game="${games[0].id}"]`).click();await expect(page.locator('#arc-board')).toBeVisible();
 const initial=await page.locator('#arc-board').evaluate(c=>c.toDataURL());await page.locator('#arc-board').focus();await page.keyboard.press('ArrowRight');await expect(page.locator('#arc-action-count')).toHaveText('1 / 500');
 await expect(page.locator('#arc-feedback')).toContainText('ACTION4');const after=await page.locator('#arc-board').evaluate(c=>c.toDataURL());expect(after).not.toBe(initial);
 await page.reload();await expect(page.locator('#connection')).toHaveText('本地核心已连接');await page.keyboard.press('Escape');await page.getByRole('button',{name:/远征地图/}).click();await page.locator('[data-open-arc]').click();await page.getByRole('button',{name:'继续探索',exact:true}).click();await expect(page.locator('#arc-action-count')).toHaveText('1 / 500');expect(await page.locator('#arc-board').evaluate(c=>c.toDataURL())).toBe(after);
 await page.screenshot({path:'test-results/arc3-playing.png',fullPage:true});
 await page.getByRole('button',{name:'查看逐步回放',exact:true}).click();await expect(page.locator('#arc-frame-label')).toHaveText('1 / 2');expect(await page.locator('#arc-board').evaluate(c=>c.toDataURL())).toBe(initial);await expect(page.getByRole('button',{name:'→ · 原生动作 4',exact:true})).toBeDisabled();
 await page.getByRole('button',{name:'下一帧',exact:true}).click();expect(await page.locator('#arc-board').evaluate(c=>c.toDataURL())).toBe(after);
 await page.getByRole('button',{name:'返回当前进度',exact:true}).click();await expect(page.locator('#arc-action-count')).toHaveText('1 / 500');
 await page.getByRole('button',{name:'重置环境',exact:true}).click();await expect(page.locator('#arc-action-count')).toHaveText('2 / 500');await expect(page.locator('#arc-feedback')).toContainText('环境已重置');expect(await page.locator('#arc-board').evaluate(c=>c.toDataURL())).toBe(initial);
 await page.getByRole('button',{name:'结束本次探索',exact:true}).click();await expect(page.locator('#arc-feedback')).toContainText('探索记录已保存');await expect(page.getByRole('button',{name:'→ · 原生动作 4',exact:true})).toBeDisabled();expect(errors).toEqual([]);
});

test('Mobile pointer input uses native 64 by 64 coordinates and exports source evidence',async({page})=>{
 await page.setViewportSize({width:390,height:844});await enter(page);await page.locator(`[data-arc-game="${games[2].id}"]`).click();await expect(page.locator('#arc-board')).toBeVisible();
 const box=await page.locator('#arc-board').boundingBox();await page.locator('#arc-board').click({position:{x:box.width*10.5/64,y:box.height*20.5/64}});await expect(page.locator('#arc-action-count')).toHaveText('1 / 500');await expect(page.locator('#arc-feedback')).toContainText('(10, 20)');
 await page.screenshot({path:'test-results/arc3-mobile.png',fullPage:true});expect(await page.locator('.arcade-shell').evaluate(e=>e.scrollWidth<=e.clientWidth)).toBe(true);
 const pending=page.waitForEvent('download');await page.getByRole('button',{name:'导出记录',exact:true}).click();const download=await pending;const stream=await download.createReadStream();const chunks=[];for await(const chunk of stream)chunks.push(chunk);const report=JSON.parse(Buffer.concat(chunks).toString());
 expect(report.frames[1].action).toEqual({name:'ACTION6',x:10,y:20});expect(report.run.provenance.sdk_version).toBe('0.9.10');expect(report.run.verified).toBe(false);expect(report.run.provenance.environment_sha256).toHaveLength(64);
});
