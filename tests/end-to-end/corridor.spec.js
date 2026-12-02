import { test, expect } from '@playwright/test';
import { expectLiveWorld, lookAtWorld, lakeMenuAction, closeLakeJourney } from './world-helpers.js';

// These regressions exercise the optional camp and ARC routes; the new opening has its own suite.
test.beforeEach(async ({page}) => {
 await page.addInitScript(() => localStorage.setItem('geb.lake.explore', 'true'));
});

const auth=s=>({Authorization:`Bearer ${s.token}`});
const base=s=>`/api/v1/arc3/journeys/${s.id}`;
const answer=[[[0,0,1],[0,1,0],[0,1,1]]];
async function start(request){const r=await request.post('/api/v1/arc3/trials');expect(r.status()).toBe(200);return r.json();}
async function action(request,s,seq,action){return request.post(`${base(s)}/corridor/actions`,{headers:auth(s),data:{observation_seq:seq,action}});}
async function enter(page){await page.goto('/');await expect(page.locator('#connection')).toHaveText('本地核心已连接');await page.locator('[data-open-corridor]').click();await expect(page.locator('#corridor-position')).toHaveText('2 : 9');}
async function lakePose(page){return page.locator('#corridor-map').evaluate(canvas=>{const detail={};canvas.dispatchEvent(new CustomEvent('geb:pose',{detail}));return detail.result;});}
async function settleMotion(page){
 await page.waitForFunction(()=>{const detail={};document.querySelector('#corridor-map').dispatchEvent(new CustomEvent('geb:pose',{detail}));return detail.result.predicted===null;});
 return (await lakePose(page)).authoritative;
}
async function solveFirst(page){
 await page.locator('[data-corridor-study="seal-0"]').click();await expect(page.locator('#corridor-puzzle')).toBeVisible();
 await page.getByRole('button',{name:'让石碑回应',exact:true}).click();await expect(page.locator('.corridor-puzzle-feedback')).toContainText('刻痕还没有呼应');
 for(const cell of ['2,0','1,1','1,2','2,2'])await page.locator(`[data-arc-cell="${cell}"]`).click();
 await page.getByRole('button',{name:'让石碑回应',exact:true}).click();await expect(page.locator('#corridor-puzzle')).not.toBeVisible();
 await expect(page.locator('[data-corridor-target="gate-0"]')).toBeEnabled();
}

test('Trial world authenticates movement, seals and chamber proximity without granting native success',async({request})=>{
 const s=await start(request);expect(s.state.mode).toBe('trial');expect(s.state.corridor.player).toEqual({x:2,y:9});
 expect((await request.get(base(s))).status()).toBe(403);
 expect((await action(request,s,0,{type:'submit',answer})).status()).toBe(422);
 expect((await action(request,s,0,{type:'interact',entity_id:'seal-1'})).status()).toBe(422);
 const arc=()=>request.post('/api/v1/arc3/runs',{headers:auth(s),data:{journey_id:s.id,game_id:s.state.nodes[0].game_id}});
 expect((await arc()).status()).toBe(422);
 let response=await action(request,s,0,{type:'move',dx:1,dy:0});expect(response.status()).toBe(200);
 expect((await action(request,s,0,{type:'move',dx:1,dy:0})).status()).toBe(409);
 response=await action(request,s,1,{type:'interact',entity_id:'seal-0'});expect(response.status()).toBe(200);
 const open=await response.json();expect(open.state.corridor.active.data.examples).toHaveLength(2);expect(open.state.corridor.active.answer).toBeUndefined();
 expect((await action(request,s,2,{type:'move',dx:1,dy:0})).status()).toBe(422);
 response=await action(request,s,2,{type:'submit',answer});expect(response.status()).toBe(200);
 let state=(await response.json()).state;expect(state.corridor.seals).toEqual([true,false,false]);expect(state.signals).toBe(0);expect(state.corridor.bridges).toEqual([false,false]);
 expect((await arc()).status()).toBe(422);
 for(const seq of [3,4])expect((await action(request,s,seq,{type:'move',dx:1,dy:0})).status()).toBe(200);
 expect((await action(request,s,5,{type:'move',dx:1,dy:0})).status()).toBe(422);
 if(state.arc_ready){
  const r=await arc();expect(r.status()).toBe(200);const run=await r.json();expect(run.run.signal_recovered).toBe(false);
  expect((await request.get(base(s),{headers:auth(s)})).status()).toBe(200);
 }
 expect((await request.post(`${base(s)}/debrief`,{headers:auth(s),data:{}})).status()).toBe(422);
 state=await (await request.get(base(s),{headers:auth(s)})).json();expect(state.corridor.player).toEqual({x:5,y:9});expect(state.corridor.seq).toBe(5);
 expect(JSON.stringify(state)).not.toContain(s.token);
});

test('A player walks, solves a seal, enters native ARC and returns to the same island',async({page,request})=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));await enter(page);
 await page.screenshot({path:'test-results/corridor-desktop.png',fullPage:true});
 await expect(page.locator('[data-corridor-target="gate-1"]')).toBeDisabled();
 await solveFirst(page);const pos=await page.locator('#corridor-position').textContent();
 await page.reload();await expect(page.locator('#connection')).toHaveText('本地核心已连接');await page.locator('[data-open-corridor]').click();
 await expect(page.locator('#corridor-position')).toHaveText(pos);await expect(page.locator('[data-corridor-target="gate-0"]')).toBeEnabled();
 const health=await (await request.get('/api/v1/health')).json();
 if(health.arc3_ready){
  // Use the visible route control to approach the actual gate; the seal's
  // nearest approach tile may change with the authoritative map layout.
  await page.locator('[data-corridor-target="gate-0"]').click();
  await expect(page.locator('#arc-action-count')).toHaveText('0 / 500');
  await page.locator('#arc-close').click();await expect(page.locator('#corridor-map')).toBeVisible();
  const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('geb.corridor.trial')));
  const state=await (await request.get(base(saved),{headers:auth(saved)})).json();
  const gate=state.corridor.entities.find(entity=>entity.id==='gate-0');
  await lookAtWorld(page.locator('#corridor-map'),gate.position.x,gate.position.y,.6);
  await lakeMenuAction(page,'进入第一人称');
  await expect.poll(()=>page.evaluate(()=>document.pointerLockElement?.id)).toBe('corridor-map');
  await expect(page.locator('.corridor-shell').getByRole('button',{name:'进入第一人称',exact:true,includeHidden:true})).toHaveText('Esc 释放鼠标');
  await page.keyboard.press('e');await expect(page.locator('#arc-board')).toBeVisible();await expect(page.locator('[data-arc-game]')).toHaveCount(0);
  await expect(page.locator('#arc-action-count')).toHaveText('0 / 500');
  await expect(page.locator('.corridor-map-panel')).toHaveAttribute('inert','');
  await expect.poll(()=>page.evaluate(()=>document.pointerLockElement)).toBeNull();
  await expect(page.locator('#lake-menu')).toBeHidden();
  await page.locator('#arc-board').focus();await page.keyboard.press('ArrowRight');await expect(page.locator('#arc-action-count')).toHaveText('1 / 500');
  await page.locator('#arc-close').click();await expect(page.locator('#corridor-map')).toBeVisible();await expect(page.locator('#corridor-score')).toContainText('0 / 3');
  await page.locator('[data-corridor-target="gate-0"]').click();await expect(page.locator('#arc-action-count')).toHaveText('1 / 500');
  await page.locator('#arc-close').click();
 }
 await closeLakeJourney(page);await expect(page.locator('#panel')).toBeVisible();expect(errors).toEqual([]);
});

test('The 3D lake can reopen repeatedly without losing movement, saved position or camera controls',async({page})=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));await enter(page);
 const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('geb.corridor.trial')).id);
 for(const direction of [1,-1]){
  const canvas=page.locator('#corridor-map');await expectLiveWorld(canvas);
  await expect(page.locator('.corridor-shell').getByRole('button',{name:'重置朝向',exact:true,includeHidden:true})).toHaveCount(1);
  const start=(await lakePose(page)).authoritative,key=direction===1?'d':'a';
  await canvas.focus();await page.keyboard.down(key);
  await page.waitForFunction(({x,direction})=>{const detail={};document.querySelector('#corridor-map').dispatchEvent(new CustomEvent('geb:pose',{detail}));return (detail.result.position.x-x)*direction>.22;},{x:start.x,direction});
  await page.keyboard.up(key);const position=await settleMotion(page);
  expect((position.x-start.x)*direction).toBeGreaterThan(.22);expect(position.y).toBe(9);
  const label=await page.locator('#corridor-position').textContent();
  await closeLakeJourney(page);await expect(page.locator('#corridor-map')).toHaveCount(0);
  await page.locator('[data-open-corridor]').click();
  await expect(page.locator('#corridor-position')).toHaveText(label);
  expect((await lakePose(page)).authoritative).toEqual(position);
 }
 await expectLiveWorld(page.locator('#corridor-map'));
 expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('geb.corridor.trial')).id)).toBe(saved);
 expect(errors).toEqual([]);
});

test('390px touch play preserves the seal draft across refresh and has no horizontal overflow',async({page})=>{
 await page.setViewportSize({width:390,height:844});await enter(page);
 const right=page.getByRole('button',{name:'回廊向右',exact:true});await right.scrollIntoViewIfNeeded();const box=await right.boundingBox();
 await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();
 await page.waitForFunction(()=>{const detail={};document.querySelector('#corridor-map').dispatchEvent(new CustomEvent('geb:pose',{detail}));return detail.result.position.x>2.9;});
 await page.mouse.up();const position=await settleMotion(page);
 expect(Math.hypot(position.x-3,position.y-8)).toBeLessThanOrEqual(1.05);
 await page.locator('#corridor-interact').click();await expect(page.locator('#corridor-puzzle')).toBeVisible();
 await page.locator('[data-arc-cell="2,0"]').click();
 await page.reload();await expect(page.locator('#connection')).toHaveText('本地核心已连接');await page.locator('[data-open-corridor]').click();
 await expect(page.locator('#corridor-puzzle')).toBeVisible();await expect(page.locator('[data-arc-cell="2,0"]')).toHaveClass(/arc-color-1/);
 await page.screenshot({path:'test-results/corridor-seal-mobile.png',fullPage:true});
 expect(await page.locator('#corridor-puzzle').evaluate(e=>e.scrollWidth<=e.clientWidth)).toBe(true);
 await page.getByRole('button',{name:'暂时离开',exact:true}).click();await expect(page.locator('#corridor-puzzle')).not.toBeVisible();
 await page.screenshot({path:'test-results/corridor-mobile.png',fullPage:true});expect(await page.locator('.corridor-shell').evaluate(e=>e.scrollWidth<=e.clientWidth)).toBe(true);
});

test('An unavailable native chamber keeps the lake and optional stone study usable',async({page,request})=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/arc3/journeys/*/corridor/actions',async route=>{
  const body=route.request().postDataJSON();
  if(body.action?.type==='interact'&&body.action.entity_id==='gate-0'){
   await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:{message:'回声门暂时无法响应。营地与观察练习仍可探索，已有进度会保留。'}})});
  }else await route.continue();
 });
 await enter(page);await page.locator('[data-corridor-target="gate-0"]').click();
 await expect(page.locator('#corridor-notice')).toContainText('回声门暂时无法响应');
 await expect(page.locator('#corridor-map')).toBeVisible();
 await expect(page.locator('#corridor-fieldwork')).not.toBeVisible();
 const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('geb.corridor.trial')));
 const state=await (await request.get(base(saved),{headers:auth(saved)})).json();
 expect(state.corridor.seals).toEqual([false,false,false]);expect(state.signals).toBe(0);
 await page.locator('[data-corridor-study="seal-0"]').click();
 await expect(page.locator('#corridor-puzzle')).toBeVisible();
 await page.getByRole('button',{name:'暂时离开',exact:true}).click();
 await page.locator('#camp-book-open').click();await expect(page.locator('#camp-book')).toBeVisible();
 await page.keyboard.press('Escape');await closeLakeJourney(page);
 await expect(page.locator('#panel')).toBeVisible();expect(errors).toEqual([]);
});

for(const width of [1440,390])test(`Camp life at ${width}px grows a flower across two watered nights, saves it, and decorates Eileen’s cottage`,async({page,request})=>{
 await page.setViewportSize({width,height:width===390?844:1050});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));await enter(page);
 const go=async(id,notice)=>{await page.locator(`[data-camp-target="${id}"]`).click();await expect(page.locator('#corridor-notice')).toContainText(notice);};
 const act=id=>page.locator(`[data-camp-action="${id}"]`).click();
 await go('garden','工具篮');await act('plant');await expect(page.locator('#camp-life')).toContainText('种子已种下');
 for(let day=2;day<=3;day++){
  await act('water');await expect(page.locator('#camp-life')).toContainText('今天已浇水');
  await go('campfire','营火噼啪');await act('rest');await expect(page.locator('#camp-calendar')).toContainText(`第 ${day} 天`);
  await go('garden',day===3?'花开了':'幼苗');
 }
 await act('harvest');await expect(page.locator('#camp-life')).toContainText('回声花 × 1');
 await page.reload();await expect(page.locator('#connection')).toHaveText('本地核心已连接');await page.locator('[data-open-corridor]').click();
 await expect(page.locator('#camp-life')).toContainText('回声花 × 1');await expect(page.locator('#camp-calendar')).toContainText('第 3 天');
 await go('guide','愿意把它送给我');await act('gift');await expect(page.locator('#camp-life')).toContainText('小屋门口');await expect(page.locator('#camp-life')).toContainText('回声花 × 0');
 await expect(page.locator('[data-camp-action="gift"]')).toHaveCount(0);
 const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('geb.corridor.trial')));
 const state=await (await request.get(base(saved),{headers:auth(saved)})).json();
 expect(state.corridor.life.gifted).toBe(true);expect(state.signals).toBe(0);expect(state.corridor.bridges).toEqual([false,false]);expect(state.corridor.seals).toEqual([false,false,false]);
 await page.screenshot({path:`test-results/corridor-camp-gift-${width}.png`,fullPage:true});expect(await page.locator('.corridor-shell').evaluate(e=>e.scrollWidth<=e.clientWidth)).toBe(true);expect(errors).toEqual([]);
});

for(const width of [1440,390])test(`Camp repair at ${width}px connects shore materials, the mirror seal, and Eileen’s hand-in`,async({page,request})=>{
 await page.setViewportSize({width,height:width===390?844:1050});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));await enter(page);
 await page.locator('#camp-book-open').click();await expect(page.locator('#camp-book')).toBeVisible();
 await expect(page.locator('.camp-letter')).toContainText('留一盏回家的灯');
 await expect(page.locator('[data-book-target="find-1"]')).toBeDisabled();
 const pos=await page.locator('#corridor-position').textContent();await page.keyboard.down('d');await page.waitForTimeout(200);await page.keyboard.up('d');await expect(page.locator('#corridor-position')).toHaveText(pos);
 await page.screenshot({path:`test-results/camp-book-${width}.png`,fullPage:true});
 expect(await page.locator('#camp-book').evaluate(e=>e.scrollWidth<=e.clientWidth)).toBe(true);
 await page.locator('[data-book-target="find-0"]').click();await expect(page.locator('#camp-book')).not.toBeVisible();await expect(page.locator('#corridor-notice')).toContainText('找到了一包漂流木');
 const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('geb.corridor.trial')));
 let state=await (await request.get(base(saved),{headers:auth(saved)})).json();
 expect(state.corridor.community.projects[0].gathered).toBe(true);expect(state.corridor.community.projects[0].ready).toBe(false);
 expect((await action(request,saved,state.corridor.seq,{type:'build',project:0})).status()).toBe(422);
 await solveFirst(page);await page.locator('#camp-book-open').click();await page.getByRole('button',{name:'找艾琳一起修复',exact:true}).click();
 await expect(page.locator('#camp-book')).toBeVisible();await page.locator('[data-build-project="0"]').click();
 await expect(page.locator('[data-project="0"]')).toContainText('已落成');await expect(page.locator('.camp-book-feedback')).toContainText('引路灯立好');
 await expect(page.locator('[data-build-project="0"]')).toHaveCount(0);
 await page.keyboard.press('Escape');await expect(page.locator('#camp-book')).not.toBeVisible();
 await page.screenshot({path:`test-results/camp-lanterns-${width}.png`,fullPage:true});
 await page.reload();await expect(page.locator('#connection')).toHaveText('本地核心已连接');await page.locator('[data-open-corridor]').click();await page.locator('#camp-book-open').click();
 await expect(page.locator('[data-project="0"]')).toContainText('已落成');
 state=await (await request.get(base(saved),{headers:auth(saved)})).json();
 expect(state.corridor.life.improvements).toEqual([true,false,false]);expect(state.signals).toBe(0);expect(state.corridor.bridges).toEqual([false,false]);
 expect((await action(request,saved,state.corridor.seq,{type:'build',project:0})).status()).toBe(422);
 expect((await action(request,saved,state.corridor.seq,{type:'build',project:1})).status()).toBe(422);
 expect(errors).toEqual([]);
});
