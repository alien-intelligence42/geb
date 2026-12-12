import { test, expect } from '@playwright/test';

const auth=s=>({Authorization:`Bearer ${s.token}`});
const route=s=>`/api/v1/arc3/journeys/${s.run_id}`;
async function create(request,world='guild'){
 const r=await request.post('/api/v1/sessions',{data:{world,actor:'agent',mode:'adventure',max_actions:300}});
 expect(r.status()).toBe(200);return r.json();
}
async function finish(request,s){
 for(let i=0;i<300;i++){
  const r=await request.post(`/api/v1/sessions/${s.run_id}/agent-step`,{headers:auth(s),data:{}});
  expect(r.status()).toBe(200);const value=await r.json();
  if(value.observation.status==='FINISHED')return value.observation;
 }
 throw new Error('Native expedition did not finish');
}
async function journal(request,s){return (await request.get(route(s),{headers:auth(s)})).json();}

test('Story gates use authenticated guild and rune evidence; clients cannot grant signals',async({request})=>{
 const guild=await create(request),runes=await create(request,'arc12');
 expect((await request.get(route(guild))).status()).toBe(403);
 expect((await request.get(route(guild),{headers:auth(runes)})).status()).toBe(403);
 expect((await request.get(route(runes),{headers:auth(runes)})).status()).toBe(422);
 expect((await journal(request,guild)).phase).toBe('GUILD');
 const proof={run_id:runes.run_id,token:runes.token};
 expect((await request.post(`${route(guild)}/runes`,{headers:auth(guild),data:proof})).status()).toBe(422);
 await finish(request,guild);expect((await journal(request,guild)).phase).toBe('RUNES');
 expect((await request.post(`${route(guild)}/runes`,{headers:auth(guild),data:proof})).status()).toBe(422);
 await finish(request,runes);
 expect((await request.post(`${route(guild)}/runes`,{headers:auth(guild),data:{...proof,token:'wrong'}})).status()).toBe(403);
 const first=await request.post(`${route(guild)}/runes`,{headers:auth(guild),data:proof});expect(first.status()).toBe(200);
 const state=await first.json();expect(state.phase).toBe('SIGNALS');expect(state.signals).toBe(0);
 expect(state.nodes.map(n=>n.unlocked)).toEqual([true,false,false]);
 expect(await (await request.post(`${route(guild)}/runes`,{headers:auth(guild),data:proof})).json()).toEqual(state);
 expect((await request.post(`${route(guild)}/debrief`,{headers:auth(guild),data:{signals:3}})).status()).toBe(422);
 for(const [headers,game_id,status] of [[auth(runes),state.nodes[0].game_id,403],[auth(guild),state.nodes[1].game_id,422]]){
  expect((await request.post('/api/v1/arc3/runs',{headers,data:{game_id,journey_id:guild.run_id}})).status()).toBe(status);
 }
 const launch=()=>request.post('/api/v1/arc3/runs',{headers:auth(guild),data:{game_id:state.nodes[0].game_id,journey_id:guild.run_id}});
 expect((await launch()).status()).toBe(422);
 expect((await request.post(`${route(guild)}/corridor`,{headers:auth(guild),data:{}})).status()).toBe(200);
 // Starting a native run through the API cannot skip the map's seal or distance gate.
 expect((await launch()).status()).toBe(422);

});

test('Main story connects completed guild, rune hand-in and native expedition; refresh and return keep context',async({page,request})=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const guild=await create(request),runes=await create(request,'arc12');await finish(request,guild);await finish(request,runes);
 await page.addInitScript(({guild,runes})=>{
  localStorage.setItem('geb.credentials',JSON.stringify({[guild.run_id]:guild.token,[runes.run_id]:runes.token}));
  localStorage.setItem('geb.journey',guild.run_id);localStorage.setItem('geb.journey.runes',runes.run_id);
 },{guild,runes});
 await page.goto('/');await expect(page.locator('#connection')).toHaveText('本地核心已连接');
 await expect(page.locator('#panel [data-open-arc]')).toHaveCount(0);
 await page.locator('#panel [data-open-journey]').click();await expect(page.locator('.story-chapter')).toContainText('石上留下的航路');
 await page.getByRole('button',{name:'将拓印交给艾琳',exact:true}).click();
 await expect(page.locator('.story-chapter')).toContainText('门后仍在变化的世界');
 await expect(page.locator('.story-nodes article')).toHaveCount(3);
 await page.screenshot({path:'test-results/journey-desktop.png',fullPage:true});
 await page.reload();await expect(page.locator('#connection')).toHaveText('本地核心已连接');await page.locator('#panel [data-open-journey]').click();
 await expect(page.locator('.story-chapter')).toContainText('门后仍在变化的世界');
 await page.getByRole('button',{name:'走进异律回廊',exact:true}).click();
 await expect(page.locator('#corridor-map')).toBeVisible();
 await expect(page.locator('[data-corridor-target="gate-0"]')).toBeEnabled();
 await expect(page.locator('[data-corridor-target="gate-1"]')).toBeDisabled();
 await page.locator('#corridor-close').click();
 await expect(page.locator('.story-chapter')).toContainText('门后仍在变化的世界');
 await page.setViewportSize({width:390,height:844});
 await page.screenshot({path:'test-results/journey-mobile.png',fullPage:true});
 expect(await page.locator('#panel').evaluate(e=>e.scrollWidth<=e.clientWidth)).toBe(true);
 await page.keyboard.press('Escape');
 await page.locator('.rail [data-open="home"]').click();
 await page.locator('#start-human').click();
 await page.locator('.journal-link').click();
 await expect(page.locator('.story-chapter')).toContainText('门后仍在变化的世界');
 expect(await page.evaluate(()=>localStorage.getItem('geb.journey'))).toBe(guild.run_id);
 expect(errors).toEqual([]);
});

test('New adventurer starts the story in the guild without an ARC installation',async({page})=>{
 await page.goto('/');await expect(page.locator('#connection')).toHaveText('本地核心已连接');
 await page.locator('#panel [data-open-journey]').click();await expect(page.locator('.story-chapter')).toContainText('重启公会传送门');
 await page.getByRole('button',{name:'从公会出发',exact:true}).click();await expect(page.locator('#panel')).not.toBeVisible();
 await expect(page.locator('#world-title')).toContainText('The Guild');
 await page.locator('[data-open-journey]').click();await expect(page.locator('#story-guild')).toHaveText('继续公会委托');
});

test('A guild victory survives another start before the journal is opened',async({page,request})=>{
 const first=await create(request);
 expect((await request.post(`/api/v1/sessions/${first.run_id}/cancel`,{headers:auth(first),data:{}})).status()).toBe(200);
 const winner=await create(request);
 await finish(request,winner);
 await page.addInitScript(({first,winner})=>{
  if(localStorage.getItem('geb.lastRun'))return;
  localStorage.setItem('geb.credentials',JSON.stringify({[first.run_id]:first.token,[winner.run_id]:winner.token}));
  localStorage.setItem('geb.journey',first.run_id);
  localStorage.setItem('geb.journey.latest',winner.run_id);
  localStorage.setItem('geb.lastRun',winner.run_id);
 },{first,winner});
 await page.goto('/');
 await expect(page.locator('#welcome-status')).toHaveText('本地核心已连接');
 await page.locator('#resume-last').click();
 await expect(page.locator('#results-worlds')).toBeVisible();
 await page.keyboard.press('Escape');
 await page.locator('.rail [data-open="home"]').click();
 await page.locator('#start-human').click();
 await expect(page.locator('#meet-mentor')).toBeVisible();
 expect(await page.evaluate(()=>localStorage.getItem('geb.lastRun'))).not.toBe(winner.run_id);

 await page.reload();
 await expect(page.locator('#welcome-status')).toHaveText('本地核心已连接');
 await page.locator('#panel [data-open-journey]').click();
 await expect(page.locator('.story-chapter')).toContainText('石上留下的航路');
 expect(await page.evaluate(()=>localStorage.getItem('geb.journey'))).toBe(winner.run_id);
});
