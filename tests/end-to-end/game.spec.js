import { test, expect } from '@playwright/test';

async function startHuman(page) {
 await page.goto('/');await expect(page.locator('#connection')).toHaveText('本地核心已连接');
 await page.getByRole('button',{name:'开始冒险',exact:true}).click();
 await expect(page.locator('#panel')).not.toBeVisible();
}
async function tile(page,x,y) {
 const box=await page.locator('#world').boundingBox();
 await page.locator('#world').click({position:{x:(x+.5)*box.width/16,y:(y+.5)*box.height/12}});
}
async function finishChapter(page) {
 await tile(page,7,5);await expect(page.locator('#event-log')).toContainText('艾琳：');await page.getByRole('button',{name:'接受委托',exact:true}).click();
 await tile(page,3,4);await expect(page.locator('#panel')).toBeVisible();await expect(page.locator('#panel')).toContainText('远征队的补给');
 await page.locator('#answer-input').fill('48');await page.getByRole('button',{name:'验证答案',exact:true}).click();await expect(page.locator('.challenge-feedback')).toContainText('验证未通过');
 await page.locator('#answer-input').fill('49');await page.getByRole('button',{name:'验证答案',exact:true}).click();await expect(page.locator('#panel')).not.toBeVisible();await expect(page.locator('#rune-count')).toHaveText('1 / 3');
 await tile(page,12,4);await expect(page.locator('#panel')).toContainText('镜中的符文');
 for(const cell of ['2,0','1,1','1,2','2,2'])await page.locator(`[data-cell="${cell}"]`).click();
 await page.getByRole('button',{name:'验证答案',exact:true}).click();await expect(page.locator('#panel')).not.toBeVisible();await expect(page.locator('#rune-count')).toHaveText('2 / 3');
 await tile(page,12,8);await expect(page.locator('#panel')).toContainText('唤醒传送网络');
 await page.getByRole('switch',{name:'传送网络',exact:true}).click();await expect(page.locator('#toast')).toContainText('依赖未满足');
 for(const name of ['主电源','冷却系统','传送网络']){await page.getByRole('switch',{name,exact:true}).click();await expect(page.getByRole('switch',{name,exact:true})).toHaveAttribute('aria-checked','true');}
 await page.getByRole('button',{name:'验证设备',exact:true}).click();await expect(page.locator('#panel')).not.toBeVisible();await expect(page.locator('#rune-count')).toHaveText('3 / 3');
 await tile(page,7,2);await expect(page.locator('#panel')).toContainText('传送门，再次点亮。');await expect(page.locator('#panel')).toContainText('450');
}

test('Human completes the chapter through visible UI, rejects wrong answers and replays',async({page})=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));await startHuman(page);
 await page.screenshot({path:'test-results/guild-desktop.png',fullPage:true});
 await finishChapter(page);await page.screenshot({path:'test-results/results-desktop.png',fullPage:true});
 await page.getByRole('button',{name:'回看远征',exact:true}).click();await expect(page.locator('#mode-tag')).toHaveText('REPLAY');await expect(page.locator('#pause')).toContainText('继续');
 await page.locator('#step').click();await expect(page.locator('#agent-detail')).toContainText('第 2 /');
 expect(errors).toEqual([]);
});

test('Agent completes through public API and provides an authenticated replay',async({page})=>{
 await page.goto('/');await expect(page.locator('#connection')).toHaveText('本地核心已连接');
 await page.getByRole('button',{name:'观看 Agent',exact:true}).click();
 await page.getByRole('button',{name:'启动 Agent 远征',exact:true}).click();await page.locator('#speed').selectOption('350');
 await expect(page.locator('#panel')).toContainText('传送门，再次点亮。',{timeout:60000});
 await expect(page.locator('#agent-name')).toHaveText('本地规则 Agent');
 const result=await page.evaluate(async()=>{const id=localStorage.getItem('geb.lastRun'),token=JSON.parse(localStorage.getItem('geb.credentials'))[id];const r=await fetch(`/api/v1/sessions/${id}/results`,{headers:{Authorization:`Bearer ${token}`}});return r.json();});
 expect(result.verified).toBe(false);expect(result.evaluation_label).toBe('GEB_NATIVE');expect(result.metrics.native_success).toBe(true);expect(result.metrics.cost_usd).toBe(0);
});

test('390px touch viewport completes the full chapter without overflow',async({page})=>{
 await page.setViewportSize({width:390,height:844});await startHuman(page);
 await page.screenshot({path:'test-results/guild-mobile.png',fullPage:true});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
 await page.getByRole('button',{name:'向上移动',exact:true}).click();await expect(page.locator('#coordinates')).toHaveText('07 : 08');
 await finishChapter(page);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
});

test('Ten regions disclose runner prerequisites and can start native practice',async({page})=>{
 await startHuman(page);await page.getByRole('button',{name:/远征地图/}).click();await expect(page.locator('.world-card')).toHaveCount(10);await expect(page.locator('.runner-state').nth(1)).toHaveText('正式评测：未配置');
 await page.locator('[data-zone="bfcl"]').click();await page.getByRole('button',{name:'亲自探索',exact:true}).click();
 await expect(page.locator('#world-title')).toContainText('Tool Sanctum');
 await expect(page.locator('#map-area')).toHaveText('星象神殿');await expect(page.locator('.scene-label')).not.toBeVisible();await expect(page.locator('.location-label .small-muted')).toHaveText('/ EXPEDITION');
 await expect(page.locator('[data-quest-entity="tool-2"]')).toBeDisabled();
 await tile(page,7,8);await expect(page.locator('#event-log')).toContainText('艾琳：');await page.getByRole('button',{name:'接受委托',exact:true}).click();
 await tile(page,11,3);await expect(page.locator('#toast')).toContainText('尚未解锁');
 await page.screenshot({path:'test-results/region-sanctum.png',fullPage:true});
 for(const [index,city,unit] of [[0,'Singapore','celsius'],[1,'Shanghai','celsius'],[2,'Oslo','fahrenheit']]){
  const id=index===0?'tool':`tool-${index+1}`;
  await page.locator(`[data-quest-entity="${id}"]`).click();await expect(page.locator('#tool-json')).toBeVisible();
  await page.locator('#tool-json').fill(JSON.stringify({name:'get_weather',arguments:{city,unit}}));
  await page.getByRole('button',{name:'验证答案',exact:true}).click();await expect(page.locator('#rune-count')).toHaveText(`${index+1} / 3`);
  if(index===0){await page.reload();await page.getByRole('button',{name:'继续上次远征',exact:true}).click();await expect(page.locator('[data-quest-entity="tool-2"]')).toBeEnabled();await expect(page.locator('[data-quest-entity="tool-3"]')).toBeDisabled();}
 }
 await page.locator('[data-quest-entity="guild_portal"]').click();await expect(page.locator('#panel')).toContainText('传送门，再次点亮。');await expect(page.locator('#panel')).toContainText('450');
 const result=await page.evaluate(async()=>{const id=localStorage.getItem('geb.lastRun'),token=JSON.parse(localStorage.getItem('geb.credentials'))[id];return (await fetch(`/api/v1/sessions/${id}/results`,{headers:{Authorization:`Bearer ${token}`}})).json();});
 expect(result.provenance.world_version).toBe('0.3.0');
});

test('Mobile regional devices expose their actual dependencies through all three stages',async({page})=>{
 await page.setViewportSize({width:390,height:844});await startHuman(page);await page.getByRole('button',{name:/远征地图/}).click();await page.locator('[data-zone="osworld"]').click();await page.getByRole('button',{name:'亲自探索',exact:true}).click();
 await tile(page,7,8);await page.getByRole('button',{name:'接受委托',exact:true}).click();
 await page.screenshot({path:'test-results/region-citadel-mobile.png',fullPage:true});
 for(const [index,devices] of [[0,['主电源','冷却系统','传送网络']],[1,['蓄能电池','中继器','信标']],[2,['发电机','循环泵','护盾','星门']]]){
  const id=index===0?'control':`control-${index+1}`;
  await page.locator(`[data-quest-entity="${id}"]`).click();
  await expect(page.getByRole('switch')).toHaveCount(devices.length);if(index>0)await expect(page.locator('.device-screen')).toContainText(`前置设备：${devices[0]}`);
  await page.getByRole('switch',{name:devices.at(-1),exact:true}).click();await expect(page.locator('#toast')).toContainText('依赖未满足');
  for(const name of devices){await page.getByRole('switch',{name,exact:true}).click();await expect(page.getByRole('switch',{name,exact:true})).toHaveAttribute('aria-checked','true');}
  await page.getByRole('button',{name:'验证设备',exact:true}).click();await expect(page.locator('#rune-count')).toHaveText(`${index+1} / 3`);
 }
 await page.locator('[data-quest-entity="guild_portal"]').click();await expect(page.locator('#panel')).toContainText('传送门，再次点亮。');expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});


test('Refresh restores the exact session and replay can start another expedition',async({page})=>{
 await startHuman(page);await page.locator('#world').focus();await page.keyboard.press('ArrowUp');await expect(page.locator('#coordinates')).toHaveText('07 : 08');
 const originalId=await page.evaluate(()=>localStorage.getItem('geb.lastRun'));
 await page.reload();await expect(page.locator('#connection')).toHaveText('本地核心已连接');await page.getByRole('button',{name:'继续上次远征',exact:true}).click();await expect(page.locator('#coordinates')).toHaveText('07 : 08');
 await page.locator('[data-open="library"]').click();await page.locator(`[data-replay="${originalId}"]`).click();await expect(page.locator('#mode-tag')).toHaveText('REPLAY');
 await page.locator('[data-open="home"]').click();await page.getByRole('button',{name:'开始冒险',exact:true}).click();await expect(page.locator('#mode-tag')).toHaveText('HUMAN · ADVENTURE');
 expect(await page.evaluate(()=>localStorage.getItem('geb.lastRun'))).not.toBe(originalId);
});


async function startImported(page,pack){
 await startHuman(page);await page.getByRole('button',{name:/远征地图/}).click();await page.locator(`[data-tasks="${pack}"]`).click();await page.locator(`[data-import-human="${pack==='gsm8k'?'qa-gsm':'qa-arc'}"]`).click();
 await tile(page,7,5);await page.getByRole('button',{name:'接受委托',exact:true}).click();await tile(page,12,6);await expect(page.locator('#panel')).toBeVisible();
}

test('Human imported arithmetic task is independently evaluated and exports provenance',async({page})=>{
 await startImported(page,'gsm8k');await expect(page.locator('#panel')).toContainText('UNVERIFIED');await page.locator('#answer-input').fill('11');await page.getByRole('button',{name:'验证答案',exact:true}).click();await expect(page.locator('.challenge-feedback')).toContainText('验证未通过');
 await page.locator('#answer-input').fill('12');await page.getByRole('button',{name:'验证答案',exact:true}).click();await expect(page.locator('#panel')).not.toBeVisible();await tile(page,7,2);await expect(page.locator('#panel')).toContainText('UNVERIFIED');await expect(page.locator('#panel')).toContainText('geb-static-v1');
});

test('ARC source task supports ten colors, resizing and all test inputs on mobile',async({page})=>{
 await page.setViewportSize({width:390,height:844});await startImported(page,'arc12');await expect(page.locator('[data-arc-color]')).toHaveCount(10);
 for(const [index,color] of [[0,4],[1,6]]){
  await page.locator('#arc-test').selectOption(String(index));await page.locator('#arc-cols').fill('2');await page.locator('#arc-resize').click();await page.locator(`[data-arc-color="${color}"]`).click();await page.locator('[data-arc-cell="0,0"]').click();await page.locator('[data-arc-cell="1,0"]').click();
 }
 await page.screenshot({path:'test-results/arc-mobile.png',fullPage:true});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
 await page.getByRole('button',{name:'验证答案',exact:true}).click();await expect(page.locator('#panel')).not.toBeVisible();await expect(page.locator('#rune-count')).toHaveText('1 / 1');await tile(page,7,2);await expect(page.locator('#panel')).toContainText('UNVERIFIED');
 await page.getByRole('button',{name:'回看远征',exact:true}).click();
 for(let i=0;i<30;i++){await page.locator('#step').click();if(await page.locator('.arc-workspace').isVisible())break;}
 await expect(page.locator('.arc-workspace')).toBeVisible();await expect(page.locator('.arc-workspace > div').nth(1).locator('.arc-color-0')).toHaveCount(1);
});

test('Imported task submission budget ends the run after three failed worker evaluations',async({page})=>{
 await startImported(page,'gsm8k');
 for(let i=0;i<3;i++){await page.locator('#answer-input').fill('0');await page.getByRole('button',{name:'验证答案',exact:true}).click();if(i<2)await expect(page.locator('.challenge-meta')).toContainText(`尝试 ${i+1} 次`);}
 await expect(page.locator('#panel')).toContainText('本次运行已达到预算限制');await expect(page.locator('#panel')).toContainText('UNVERIFIED');
});
