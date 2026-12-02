import { test, expect } from '@playwright/test';
import { clickWorld, expectLiveWorld, lookAtWorld } from './world-helpers.js';

const auth=s=>({Authorization:`Bearer ${s.token}`});
const endpoint=s=>`/api/v1/arc3/journeys/${s.id}`;
async function snapshot(page,request){
 const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('geb.corridor.trial')));
 return {saved,state:await (await request.get(endpoint(saved),{headers:auth(saved)})).json()};
}
async function open(page){
 await page.goto('/');await expect(page.locator('#connection')).toHaveText('本地核心已连接');
 await page.locator('#start-lake').click();await expect(page.locator('#optics-mission')).toContainText('先找到旧探照灯');
 await expect(page.locator('#camp-voyage')).toBeHidden();await expect(page.locator('#camp-life')).toBeHidden();
 await expectLiveWorld(page.locator('#corridor-map'));
}
async function approach(page){
 await page.locator('#lake-guide-action').click();
 await expect(page.locator('#optics-controls')).toBeVisible({timeout:15000});
}
async function openMenu(page){
 await page.locator('#lake-menu-open').click();
 await expect(page.locator('#lake-menu')).toBeVisible();
}
async function toggleExploration(page){
 await openMenu(page);
 await page.locator('#lake-explore').click();
 await expect(page.locator('#lake-menu')).toBeHidden();
}
async function pose(page){return page.locator('#corridor-map').evaluate(canvas=>{const detail={};canvas.dispatchEvent(new CustomEvent('geb:pose',{detail}));return detail.result;});}
async function settled(page){await page.waitForFunction(()=>{const detail={};document.querySelector('#corridor-map').dispatchEvent(new CustomEvent('geb:pose',{detail}));return detail.result?.predicted===null;});return pose(page);}
const turn=(page,delta,number)=>page.getByRole('button',{name:`向${delta<0?'左':'右'}转动${number}号反光镜`,exact:true}).click();

for(const width of [1440,390])test(`The physical light route at ${width}px responds to errors, saves and opens a real lookout`,async({page,request})=>{
 await page.setViewportSize({width,height:width===390?844:1050});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await open(page);
 const canvas=page.locator('#corridor-map');
 await page.screenshot({path:`test-results/optics-opening-${width}.png`,fullPage:true});
 await approach(page);await expect(page.locator('#optics-power')).toHaveText(/打开电源/);
 await page.locator('#optics-power').click();
 await expect(canvas).toHaveAttribute('data-optics-powered','true');await expect(canvas).toHaveAttribute('data-optics-aligned','0');
 await expect(page.locator('#corridor-puzzle')).not.toBeVisible();
 // A distant physical click approaches the first mirror without secretly turning it.
 await clickWorld(canvas,4,4,.66);
 await expect(page.getByRole('button',{name:'向左转动1号反光镜',exact:true})).toBeVisible();
 await expect(canvas).toHaveAttribute('data-optics-aligned','0');
 await turn(page,-1,1);await expect(canvas).toHaveAttribute('data-optics-aligned','1');
 await approach(page);await expect(page.getByRole('button',{name:'向右转动2号反光镜',exact:true})).toBeVisible();
 await turn(page,1,2);
 await expect(page.locator('#optics-mission')).toContainText('光偏离了下一面镜子');
 await expect(canvas).toHaveAttribute('data-optics-lit','false');
 // Wrong orientation stays a visible, reversible experiment, with no answer form.
 await turn(page,1,2);await expect(page.locator('#optics-mission')).toContainText('沿着光，继续往前');
 await approach(page);await expect(page.getByRole('button',{name:'向左转动3号反光镜',exact:true})).toBeVisible();
 await page.locator('#corridor-map').focus();await page.keyboard.press('q');
 await expect(canvas).toHaveAttribute('data-optics-lit','true');
 await expect(page.locator('#lake-guide-title')).toContainText('码头');
 await toggleExploration(page);
 await page.screenshot({path:`test-results/optics-lit-${width}.png`,fullPage:true});
 let {state}=await snapshot(page,request);
 expect(state.corridor.optics.mirrors).toEqual([3,2,1]);
 expect(state.corridor.optics.segments).toHaveLength(4);
 expect(state.corridor.optics.restored).toBe(true);expect(state.corridor.tiles[2][0]).toBe(3);
 expect(state.signals).toBe(0);expect(state.corridor.seals).toEqual([false,false,false]);expect(state.corridor.bridges).toEqual([false,false]);
 await turn(page,1,3);await expect(canvas).toHaveAttribute('data-optics-lit','false');
 await expect(page.locator('#optics-mission')).toContainText('灯还需要这束光');
 await page.reload();await expect(page.locator('#connection')).toHaveText('本地核心已连接');await page.locator('#start-lake').click();
 await expect(canvas).toHaveAttribute('data-optics-lit','false');await expect(page.locator('#optics-mission')).toContainText('已完成');
 await turn(page,-1,3);await expect(canvas).toHaveAttribute('data-optics-lit','true');
 // Two adjacent devices must agree between the on-screen prompt and E after looking around.
 await clickWorld(canvas,1,2,.01);
 await page.waitForFunction(()=>{const detail={};document.querySelector('#corridor-map').dispatchEvent(new CustomEvent('geb:pose',{detail}));return detail.result?.predicted===null&&Math.hypot(detail.result.authoritative.x-1,detail.result.authoritative.y-2)<.01;});
 await lookAtWorld(canvas,1,1,.74);await expect(page.locator('#optics-controls strong')).toHaveText('3号反光镜');
 await lookAtWorld(canvas,1,3,.74);await expect(page.locator('#optics-controls strong')).toHaveText('码头航灯');
 await canvas.focus();await page.keyboard.press('e');await expect(page.locator('#corridor-notice')).toContainText('暖光落在湖面');
 await expect(canvas).toHaveAttribute('data-optics-lit','true');
 await page.locator('#lake-guide-action').click();await expect.poll(async()=>Math.hypot((await pose(page)).authoritative.x,(await pose(page)).authoritative.y-2)).toBeLessThan(.01);
 await expect(page.locator('#corridor-puzzle')).not.toBeVisible();
 await toggleExploration(page);
 await expect(page.locator('#lake-explore')).toHaveAttribute('aria-expanded','false');
 await toggleExploration(page);
 await openMenu(page);
 await page.locator('#lake-reference>summary').click();
 await expect(page.locator('#camp-life')).toBeVisible();
 await page.locator('#lake-explore').click();
 await expect(page.locator('#lake-menu')).toBeHidden();
 await openMenu(page);
 await expect(page.locator('#camp-life')).toBeHidden();
 await page.locator('#lake-reference>summary').click();
 await page.locator('#lake-menu-close').click();
 await expect(page.locator('#lake-menu')).toBeHidden();
 ({state}=await snapshot(page,request));
 expect(state.corridor.journal.filter(text=>text.includes('你亲手接通'))).toHaveLength(1);
 expect(await page.locator('.corridor-shell').evaluate(e=>e.scrollWidth<=e.clientWidth)).toBe(true);
 expect(errors).toEqual([]);
});

test('An interaction key stops held lake movement even while a move is awaiting the server',async({page})=>{
 await open(page);
 let moves=0;
 await page.route('**/arc3/journeys/*/corridor/actions',async route=>{
  if(route.request().postDataJSON().action.type==='walk'){moves++;await new Promise(resolve=>setTimeout(resolve,150));}
  await route.continue();
 });
 await page.locator('#corridor-map').focus();await page.keyboard.down('d');
 await expect.poll(()=>moves,{intervals:[20]}).toBe(1);
 await page.keyboard.press('e');
 const stopped=(await settled(page)).authoritative,count=moves;
 await page.waitForTimeout(350);await page.keyboard.up('d');expect(moves).toBe(count);
 expect(stopped.x).toBeGreaterThan(2);expect(stopped.x).toBeLessThan(2.7);
 await page.keyboard.down('d');await expect.poll(()=>moves,{intervals:[20]}).toBeGreaterThan(count);await page.keyboard.up('d');
 expect((await settled(page)).authoritative.x).toBeGreaterThan(stopped.x);
});

test('Optical actions require the right journey, current sequence and physical proximity',async({request})=>{
 const s=await (await request.post('/api/v1/arc3/trials')).json();
 const send=(action,headers=auth(s),seq=0)=>request.post(`${endpoint(s)}/corridor/actions`,{headers,data:{observation_seq:seq,action}});
 expect((await send({type:'rotate',mirror:0,delta:1},{})).status()).toBe(403);
 for(const action of [{type:'interact',entity_id:'lamp-source'},{type:'rotate',mirror:0,delta:1},{type:'rotate',mirror:3,delta:1},{type:'rotate',mirror:0,delta:4}])expect((await send(action)).status()).toBe(422);
 expect((await send({type:'move',dx:1,dy:0})).status()).toBe(200);
 expect((await send({type:'rotate',mirror:0,delta:1})).status()).toBe(409);
 const state=await (await request.get(endpoint(s),{headers:auth(s)})).json();
 expect(state.corridor.optics).toMatchObject({powered:false,turns:0,restored:false,lit:false,mirrors:[0,0,2]});
});
