import { test, expect } from '@playwright/test';
import { clickWorld, expectLiveWorld, lookAtWorld, projectWorld } from './world-helpers.js';

async function startHuman(page) {
 await page.goto('/');await expect(page.locator('#connection')).toHaveText('本地核心已连接');
 await page.getByRole('button',{name:'开始冒险',exact:true}).click();
 await expect(page.locator('#panel')).not.toBeVisible();
}
async function terminal(page,x,y) {
 await clickWorld(page.locator('#world'),x,y,.6);
}
async function finishChapter(page) {
 await terminal(page,7,5);await expect(page.locator('#event-log')).toContainText('艾琳：');await page.getByRole('button',{name:'接受委托',exact:true}).click();
 await page.locator('[data-quest-entity="supply"]').click();await expect(page.locator('#panel')).toBeVisible();await expect(page.locator('#panel')).toContainText('远征队的补给');
 await page.locator('#answer-input').fill('48');await page.getByRole('button',{name:'验证答案',exact:true}).click();await expect(page.locator('.challenge-feedback')).toContainText('验证未通过');
 await page.locator('#answer-input').fill('49');await page.getByRole('button',{name:'验证答案',exact:true}).click();await expect(page.locator('#panel')).not.toBeVisible();await expect(page.locator('#rune-count')).toHaveText('1 / 3');
 await page.locator('[data-quest-entity="runes"]').click();await expect(page.locator('#panel')).toContainText('镜中的符文');
 for(const cell of ['2,0','1,1','1,2','2,2'])await page.locator(`[data-cell="${cell}"]`).click();
 await page.getByRole('button',{name:'验证答案',exact:true}).click();await expect(page.locator('#panel')).not.toBeVisible();await expect(page.locator('#rune-count')).toHaveText('2 / 3');
 await page.locator('[data-quest-entity="control"]').click();await expect(page.locator('#panel')).toContainText('唤醒传送网络');
 await page.getByRole('switch',{name:'传送网络',exact:true}).click();await expect(page.locator('#toast')).toContainText('依赖未满足');
 for(const name of ['主电源','冷却系统','传送网络']){await page.getByRole('switch',{name,exact:true}).click();await expect(page.getByRole('switch',{name,exact:true})).toHaveAttribute('aria-checked','true');}
 await page.getByRole('button',{name:'验证设备',exact:true}).click();await expect(page.locator('#panel')).not.toBeVisible();await expect(page.locator('#rune-count')).toHaveText('3 / 3');
 await page.locator('[data-quest-entity="guild_portal"]').click();await expect(page.locator('#panel')).toContainText('传送门，再次点亮。');await expect(page.locator('#panel')).toContainText('450');
}

test('Human completes the chapter through visible UI, rejects wrong answers and replays',async({page})=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));await startHuman(page);
 await page.screenshot({path:'test-results/guild-desktop.png',fullPage:true});
 await finishChapter(page);await page.screenshot({path:'test-results/results-desktop.png',fullPage:true});
 await page.getByRole('button',{name:'回看远征',exact:true}).click();await expect(page.locator('#mode-tag')).toHaveText('REPLAY');await expect(page.locator('#pause')).toContainText('继续');
 await page.locator('#step').click();await expect(page.locator('#agent-detail')).toContainText('第 2 /');
 expect(errors).toEqual([]);
});

test('First-person look and right-drag preserve position, while keyboard movement and E still interact',async({page})=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));await startHuman(page);
 const canvas=page.locator('#world');await expectLiveWorld(canvas);
 await expect(page.getByRole('button',{name:'进入第一人称',exact:true})).toBeVisible();
 await lookAtWorld(canvas,7,5,.6);
 await canvas.scrollIntoViewIfNeeded();
 const box=await canvas.boundingBox(),original=await projectWorld(canvas,7,5,.6);
 expect(Math.abs(original.x-box.width/2)).toBeLessThan(1);
 expect(Math.abs(original.y-box.height/2)).toBeLessThan(1);
 await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
 await page.mouse.down({button:'right'});
 await page.mouse.move(box.x+box.width/2+80,box.y+box.height/2+12,{steps:8});
 await page.mouse.up({button:'right'});
 await expect.poll(async()=>Math.abs((await projectWorld(canvas,7,5,.6)).x-original.x)).toBeGreaterThan(5);
 await expect(page.locator('#coordinates')).toHaveText('07 : 09');
 await page.getByRole('button',{name:'重置朝向',exact:true}).click();
 await expect.poll(async()=>Math.abs((await projectWorld(canvas,7,5,.6)).x-original.x)).toBeLessThan(1);
 await page.getByRole('button',{name:'进入第一人称',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>document.pointerLockElement?.id)).toBe('world');
 await expect(page.getByRole('button',{name:'进入第一人称',exact:true})).toHaveText('Esc 释放鼠标');
 await canvas.focus();
 for(const [key,position] of [['ArrowUp','07 : 08'],['ArrowDown','07 : 09'],['w','07 : 08'],['a','06 : 08'],['d','07 : 08'],['w','07 : 07'],['w','07 : 06']]){
  await page.keyboard.press(key);await expect(page.locator('#coordinates')).toHaveText(position);
 }
 await page.keyboard.press('e');await expect(page.getByRole('button',{name:'接受委托',exact:true})).toBeVisible();
 await expect.poll(()=>page.evaluate(()=>document.pointerLockElement)).toBeNull();
 await expect(page.getByRole('heading',{name:'PAUSED',exact:true})).toBeHidden();
 await page.getByRole('button',{name:'接受委托',exact:true}).click();
 await page.getByRole('button',{name:'进入第一人称',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>document.pointerLockElement?.id)).toBe('world');
 await expect(page.getByRole('button',{name:'进入第一人称',exact:true})).toHaveText('Esc 释放鼠标');
 await page.keyboard.press('Escape');
 await expect.poll(()=>page.evaluate(()=>document.pointerLockElement)).toBeNull();
 await expect(page.locator('#panel')).not.toBeVisible();
 await expect(page.locator('#coordinates')).toHaveText('07 : 06');
 const pause=page.getByRole('region',{name:'视角暂停'});
 await expect(pause.getByRole('heading',{name:'PAUSED',exact:true})).toBeVisible();
 await pause.getByText('SETTINGS · 视角设置',{exact:true}).click();
 const sensitivity=pause.getByRole('slider',{name:'鼠标灵敏度'}),rain=pause.getByRole('checkbox',{name:'显示雨效'});
 await sensitivity.focus();await sensitivity.press('End');await expect(sensitivity).toHaveValue('6');
 await rain.uncheck();await expect(rain).not.toBeChecked();
 await pause.getByRole('button',{name:'RESUME · 继续探索',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>document.pointerLockElement?.id)).toBe('world');
 await expect(page.getByRole('button',{name:'进入第一人称',exact:true})).toHaveText('Esc 释放鼠标');
 await expect(page.getByRole('heading',{name:'PAUSED',exact:true})).toBeHidden();
 await page.keyboard.press('Escape');
 await expect(pause.getByRole('heading',{name:'PAUSED',exact:true})).toBeVisible();
 await expect(sensitivity).toHaveValue('6');await expect(rain).not.toBeChecked();
 await expect(page.locator('#coordinates')).toHaveText('07 : 06');
 expect(errors).toEqual([]);
});

test('Agent completes through public API and provides an authenticated replay',async({page})=>{
 await page.goto('/');await expect(page.locator('#connection')).toHaveText('本地核心已连接');
 await page.getByRole('button',{name:'观看 Agent',exact:true}).click();
 await page.getByRole('button',{name:'启动 Agent 远征',exact:true}).click();await page.locator('#speed').selectOption('350');
 await expect(page.locator('#panel')).toContainText('传送门，再次点亮。',{timeout:60000});
 await expect(page.locator('#agent-name')).toHaveText('演示基线');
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
 await terminal(page,7,5);await page.getByRole('button',{name:'接受委托',exact:true}).click();await page.locator('[data-quest-entity]:not([data-quest-entity="guild_portal"])').first().click();await expect(page.locator('#panel')).toBeVisible();
}

test('Human imported arithmetic task is independently evaluated and exports provenance',async({page})=>{
 await startImported(page,'gsm8k');await expect(page.locator('#panel')).toContainText('UNVERIFIED');await expect(page.locator('.bench-origin')).toHaveText('测试样例');await page.locator('#tape-expr').fill('3 * 4');await page.getByRole('button',{name:'记一步',exact:true}).click();await expect(page.locator('.tape')).toContainText('12');
 await page.locator('#answer-input').fill('11');await page.getByRole('button',{name:'提交数字',exact:true}).click();await expect(page.locator('.challenge-feedback')).toContainText('验证未通过');
 await page.locator('#answer-input').fill('12');await page.getByRole('button',{name:'提交数字',exact:true}).click();await expect(page.locator('#panel')).not.toBeVisible();await page.locator('[data-quest-entity="guild_portal"]').click();await expect(page.locator('#panel')).toContainText('UNVERIFIED');await expect(page.locator('#panel')).toContainText('geb-static-v2');
});

test('ARC source task supports ten colors, resizing and all test inputs on mobile',async({page})=>{
 await page.setViewportSize({width:390,height:844});await startImported(page,'arc12');await expect(page.locator('[data-arc-color]')).toHaveCount(10);
 for(const [index,color] of [[0,4],[1,6]]){
  await page.locator('#arc-test').selectOption(String(index));await page.locator('#arc-cols').fill('2');await page.locator('#arc-resize').click();await page.locator(`[data-arc-color="${color}"]`).click();await page.locator('[data-arc-cell="0,0"]').click();await page.locator('[data-arc-cell="1,0"]').click();
 }
 await page.screenshot({path:'test-results/arc-mobile.png',fullPage:true});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
 await page.getByRole('button',{name:'提交 2 个输出',exact:true}).click();await expect(page.locator('#panel')).not.toBeVisible();await expect(page.locator('#rune-count')).toHaveText('1 / 1');await page.locator('[data-quest-entity="guild_portal"]').click();await expect(page.locator('#panel')).toContainText('UNVERIFIED');
 await page.getByRole('button',{name:'回看远征',exact:true}).click();
 for(let i=0;i<30;i++){await page.locator('#step').click();if(await page.locator('.arc-workspace').isVisible())break;}
 await expect(page.locator('.arc-workspace')).toBeVisible();await expect(page.locator('.arc-workspace > div').nth(1).locator('.arc-color-0')).toHaveCount(1);
});

test('Imported task submission budget ends the run after three failed worker evaluations',async({page})=>{
 await startImported(page,'gsm8k');
 for(let i=0;i<3;i++){await page.locator('#answer-input').fill('0');await page.getByRole('button',{name:'提交数字',exact:true}).click();if(i<2)await expect(page.locator('.bench-budget')).toContainText(`已评测 ${i+1} 次`);}
 await expect(page.locator('#panel')).toContainText('本次运行已达到预算限制');await expect(page.locator('#panel')).toContainText('UNVERIFIED');
});
