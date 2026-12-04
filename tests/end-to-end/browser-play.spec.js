import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { farmArt } from '../helpers/farm-geometry.mjs';

async function observation(page){
 return page.evaluate(()=>new Promise((resolve,reject)=>{
  const id=localStorage.getItem('geb.lastRun'),request=indexedDB.open('geb.browser.v1',1);
  request.onerror=()=>reject(request.error);
  request.onsuccess=()=>{const db=request.result,query=db.transaction('frames').objectStore('frames').index('run_id').getAll(id);
   query.onsuccess=()=>{db.close();resolve(query.result.at(-1).observation);};query.onerror=()=>{db.close();reject(query.error);};};
 }));
}
async function enter(page,world){
 const door=farmArt.FARM_LOCATIONS.find(location=>location.id===world).door;
 await page.addInitScript(door=>{if(!localStorage.getItem('geb.farm.v1'))localStorage.setItem('geb.farm.v1',JSON.stringify({...door,visited:[]}));},door);
 await page.goto('/');await expect(page.locator('#connection')).toHaveText('本机存档已开启');
 await expect(page.locator('.farm-nearby [data-farm-interact]')).toBeVisible();await page.keyboard.press('e');
 await expect(page.locator('#farm-screen')).toBeHidden();
 await page.locator('[data-farm-resident]').click();await interact(page,'mentor');
 await page.getByRole('button',{name:'接受委托',exact:true}).click();
}
async function interact(page,id){
 await expect.poll(async()=>{const o=await observation(page),target=o.world_view.entities.find(e=>e.id===id),p=o.world_view.walk_position??o.world_view.player;return Math.hypot(p.x-target.position.x,p.y-target.position.y);},{timeout:20000}).toBeLessThanOrEqual(1.1);
 await page.locator('#world').focus();await page.keyboard.press('e');
}
async function bench(page,id){
 await page.locator(`[data-quest-entity="${id}"]`).click();await interact(page,id);
 await expect(page.locator('.bench')).toBeVisible();
 if(await page.locator('[data-bench-start]').isVisible())await page.locator('[data-bench-start]').click();
}
test('a real clear, local rewards, backup import and offline reload need no backend',async({page,context,browser})=>{
 test.setTimeout(120000);
 const apiRequests=[],errors=[];page.on('request',r=>{if(new URL(r.url()).pathname.startsWith('/api/'))apiRequests.push(r.url());});page.on('pageerror',e=>errors.push(e.message));
 await enter(page,'gsm8k');await bench(page,'gsm8k-s1');
 await page.locator('#answer-input').fill('18');await page.getByRole('button',{name:'提交数字',exact:true}).click();
 await expect(page.locator('.farm-reward-card[data-first-clear="true"]')).toBeVisible();
 expect((await observation(page)).progress.completed).toEqual(['gsm8k-s1']);
 await page.locator('[data-farm-result-home]').click();await expect(page.locator('#farm-screen')).toBeVisible();
 await page.locator('[data-farm-history]').click();
 const download=page.waitForEvent('download');await page.locator('[data-export-save]').click();
 const file=await download,bytes=await readFile(await file.path()),save=JSON.parse(bytes);
 expect(save.format).toBe('geb-browser-save');expect(save.sessions).toHaveLength(1);
 await page.locator('#panel [data-close]').click();
 await page.evaluate(()=>navigator.serviceWorker.ready);await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
 await context.setOffline(true);await page.reload();await expect(page.locator('#connection')).toHaveText('本机存档已开启');
 await page.locator('[data-farm-inventory]').click();await expect(page.locator('.farm-bag')).toHaveAttribute('data-coins','25');
 await context.setOffline(false);
 const other=await browser.newContext({storageState:{cookies:[],origins:[{origin:'http://127.0.0.1:3200',localStorage:[{name:'geb.locale',value:'zh-CN'}]}]},viewport:{width:390,height:844}}),restored=await other.newPage();
 try{
  await restored.goto('/');await expect(restored.locator('#connection')).toHaveText('本机存档已开启');
  await restored.locator('[data-farm-history]').click();await restored.locator('[data-save-file]').setInputFiles({name:'farm-save.json',mimeType:'application/json',buffer:bytes});
  await expect(restored.locator('[data-confirm-import]')).toBeVisible();await Promise.all([restored.waitForEvent('load'),restored.locator('[data-confirm-import]').click()]);
  await expect(restored.locator('#connection')).toHaveText('本机存档已开启');await expect(restored.locator('#farm-screen')).toBeVisible();
  await expect.poll(()=>restored.evaluate(()=>localStorage.getItem('geb.lastRun'))).toBe(save.ui['geb.lastRun']);
  expect(JSON.parse(await restored.evaluate(()=>localStorage.getItem('geb.farm.v1')))).toEqual(JSON.parse(save.ui['geb.farm.v1']));
  await restored.locator('[data-farm-inventory]').click();await expect(restored.locator('.farm-bag')).toHaveAttribute('data-coins','25');
  expect(await restored.evaluate(()=>document.documentElement.scrollHeight<=innerHeight+1)).toBe(true);
 }finally{await other.close();}
 expect(apiRequests).toEqual([]);expect(errors).toEqual([]);
});

test('a packaged Python worker executes a real code commission and preserves the next draft',async({page,context})=>{
 test.setTimeout(120000);
 const errors=[],apis=[];page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(new URL(r.url()).pathname.startsWith('/api/'))apis.push(r.url());});
 const levels=JSON.parse(await readFile(new URL('../../packs/levels/livecodebench.json',import.meta.url),'utf8'));
 await enter(page,'livecodebench');await bench(page,'livecodebench-s1');
 await page.locator('#answer-input').fill(levels[0].answer);await page.getByRole('button',{name:'提交输出',exact:true}).click();
 await expect(page.locator('.farm-reward-card')).toBeVisible();await page.locator('#panel [data-close]').click();
 await bench(page,'livecodebench-s2');
 const source=levels[1].reference.find(step=>step.act==='write').args.code;
 await page.locator('#code-editor').fill(source);await page.locator('#code-run').click();
 await expect(page.locator('.run-summary').first()).toContainText('通过',{timeout:45000});
 await expect(page.locator('.bench-fine').filter({hasText:'代码在你的浏览器里运行'})).toBeVisible();
 await page.evaluate(()=>navigator.serviceWorker.ready);await context.setOffline(true);
 await page.getByRole('button',{name:'提交评测',exact:true}).click();
 await expect(page.locator('.farm-reward-card[data-first-clear="true"]')).toBeVisible({timeout:30000});
 expect((await observation(page)).progress.completed).toEqual(['livecodebench-s1','livecodebench-s2']);
 await page.locator('#panel [data-close]').click();await bench(page,'livecodebench-s3');await page.locator('#code-editor').fill('# my saved draft\nprint(42)');
 await page.reload();await expect(page.locator('#connection')).toHaveText('本机存档已开启');
 await page.locator('[data-farm-resume]').click();await expect(page.locator('.bench')).toBeVisible();
 if(await page.locator('[data-bench-start]').isVisible())await page.locator('[data-bench-start]').click();
 await expect(page.locator('#code-editor')).toHaveValue('# my saved draft\nprint(42)');
 expect(errors).toEqual([]);expect(apis).toEqual([]);
});
