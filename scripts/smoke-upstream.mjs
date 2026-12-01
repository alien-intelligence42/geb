// Integration smoke using the locally imported upstream training samples.
// Test-only reference answers come from local files; no model ability or official score is measured.
import { chromium, expect } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
const root=fileURLToPath(new URL('..',import.meta.url));
mkdirSync(join(root,'test-results'),{recursive:true});
const temp=mkdtempSync(join(tmpdir(),'geb-source-ui-'));
const server=spawn(join(root,'target/debug/geb-server'),[],{env:{...process.env,GEB_PORT:'3002',GEB_DATA_DIR:temp,GEB_TASK_DIR:join(root,'data/tasks')},stdio:'ignore'});
let browser;
try{
 for(let i=0;i<600;i++){try{const r=await fetch('http://127.0.0.1:3002/api/v1/health');if(r.ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
 browser=await chromium.launch({executablePath:process.env.GEB_CHROMIUM});
 const page=await browser.newPage({viewport:{width:1440,height:1050}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const files=readdirSync(join(root,'data/tasks')).filter(file=>file.endsWith('.json'));
 const catalog=await (await fetch('http://127.0.0.1:3002/api/v1/tasks?limit=1')).json();
 expect(catalog.import_errors).toBe(0);expect(catalog.catalog_total).toBe(files.length);
 const packs=await (await fetch('http://127.0.0.1:3002/api/v1/benchmarks')).json();
 let total=0;
 for(const pack of packs){
  const first=await (await fetch(`http://127.0.0.1:3002/api/v1/tasks?pack=${pack.id}&limit=1`)).json();
  expect(first.total).toBe(pack.imported_tasks);total+=first.total;
  if(first.total){
   const last=await (await fetch(`http://127.0.0.1:3002/api/v1/tasks?pack=${pack.id}&offset=${first.total-1}&limit=1`)).json();
   expect(last.tasks).toHaveLength(1);
   const detail=await (await fetch(`http://127.0.0.1:3002/api/v1/tasks/${last.tasks[0].id}`)).json();
   expect(detail.prompt.length).toBeGreaterThan(0);expect(detail.expected).toBeUndefined();expect(detail.task.expected).toBeUndefined();
  }
  console.log(`${pack.id}: ${first.total} source tasks, ${pack.playable_tasks} locally playable, ${pack.interactive_tasks} native environments`);
 }
 expect(total).toBe(files.length);
 const pick=[files.find(f=>f.startsWith('gsm8k-training-00000')),files.find(f=>f.startsWith('arc12-training-1cf80156-'))].map(file=>{
  if(!file)throw new Error('Upstream smoke tasks are missing; run the benchmark data setup first.');
  return JSON.parse(readFileSync(join(root,'data/tasks',file),'utf8'));
 });
 async function tile(x,y){const b=await page.locator('#world').boundingBox();await page.locator('#world').click({position:{x:(x+.5)*b.width/16,y:(y+.5)*b.height/12}});}
 await page.goto('http://127.0.0.1:3002');await expect(page.locator('#connection')).toHaveText('本地核心已连接');await page.getByRole('button',{name:'开始冒险',exact:true}).click();
 await page.getByRole('button',{name:/远征地图/}).click();await page.locator('[data-tasks=""]').click();
 await expect(page.locator('#catalog-summary')).toContainText(`共收录 ${files.length.toLocaleString('zh-CN')} 题`);
 await expect(page.locator('[data-task-id]')).toHaveCount(Math.min(files.length,24));
 await page.screenshot({path:join(root,'test-results/full-benchmark-catalog.png'),fullPage:true});
 await page.getByRole('button',{name:'返回远征地图',exact:true}).click();await page.keyboard.press('Escape');
 for(const task of pick){
  if(await page.locator('#results-worlds').isVisible())await page.locator('#results-worlds').click();else await page.getByRole('button',{name:/远征地图/}).click();
  await page.locator(`[data-tasks="${task.pack}"]`).click();await page.locator('#catalog-query').fill(task.id);await page.locator(`[data-import-human="${task.id}"]`).click();
  await tile(7,5);await page.getByRole('button',{name:'接受委托',exact:true}).click();await tile(12,6);await expect(page.locator('#panel')).toContainText('UNVERIFIED');
  if(task.kind==='gsm8k')await page.locator('#answer-input').fill(task.expected.split('#### ').at(-1).trim());
  else{
   for(let index=0;index<task.expected.length;index++){
    const grid=task.expected[index];await page.locator('#arc-test').selectOption(String(index));await page.locator('#arc-rows').fill(String(grid.length));await page.locator('#arc-cols').fill(String(grid[0].length));await page.locator('#arc-resize').click();
    for(let y=0;y<grid.length;y++)for(let x=0;x<grid[y].length;x++)if(grid[y][x]!==0){await page.locator(`[data-arc-color="${grid[y][x]}"]`).click();await page.locator(`[data-arc-cell="${x},${y}"]`).click();}
   }
  }
  await page.screenshot({path:join(root,`test-results/upstream-${task.pack}.png`),fullPage:true});
  await page.locator('#challenge-form button[type=submit]').click();await expect(page.locator('#panel')).not.toBeVisible();await expect(page.locator('#rune-count')).toHaveText('1 / 1');await tile(7,2);await expect(page.locator('#panel')).toContainText('传送门，再次点亮。');
  const result=await page.evaluate(async()=>{const id=localStorage.getItem('geb.lastRun'),token=JSON.parse(localStorage.getItem('geb.credentials'))[id];return(await fetch(`/api/v1/sessions/${id}/results`,{headers:{Authorization:`Bearer ${token}`}})).json();});
  if(!result.metrics.benchmark_success||result.evaluation_label!=='UNVERIFIED'||result.task.provenance.upstream_version!==task.provenance.upstream_version)throw new Error('Incorrect upstream provenance or verdict');
  console.log(`${task.pack}: real upstream task ${task.upstream_task_id} completed through browser and Worker`);
 }
 if(errors.length)throw new Error(errors.join('\n'));
}finally{
 if(browser)await browser.close();server.kill('SIGINT');await once(server,'exit');rmSync(temp,{recursive:true,force:true});
}
