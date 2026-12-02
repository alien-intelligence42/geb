import { test, expect } from '@playwright/test';
import { closeLakeJourney } from './world-helpers.js';

const board=page=>page.locator('#corridor-fieldwork #arc-board');
const stage=page=>page.locator('#corridor-fieldwork .arcade-stage');
const image=page=>board(page).evaluate(canvas=>canvas.toDataURL());

test.beforeEach(async({request})=>{
 const health=await(await request.get('/api/v1/health')).json();
 test.skip(!health.arc3_ready,'The native-stage regressions require the official offline ARC environments.');
});

async function enterNative(page){
 await page.goto('/');
 await expect(page.locator('#connection')).toHaveText('本地核心已连接');
 await page.locator('#start-benchmark').click();
 await expect(page.locator('#lake-guide')).toHaveAttribute('data-guide-state','benchmark-0-approach');
 await page.locator('#lake-guide-action').click();
 await expect(page.locator('#lake-guide')).toHaveAttribute('data-guide-state','benchmark-0-ready');
 await page.locator('#lake-guide-action').click();
 await expect(board(page)).toBeVisible();
 await expectIdle(page,0);
 const saved=await page.evaluate(()=>{
  const journey=JSON.parse(localStorage.getItem('geb.corridor.trial'));
  return JSON.parse(localStorage.getItem('geb.arc3.runs')).find(run=>run.journey_id===journey.id);
 });
 expect(saved.game_id).toBe('ls20-9607627b');
 await board(page).focus();
 return saved;
}
function actionPosts(page){
 const sent=[];
 page.on('request',request=>{
  if(request.method()==='POST'&&/^\/api\/v1\/arc3\/runs\/[^/]+\/actions$/.test(new URL(request.url()).pathname))sent.push(request.postDataJSON());
 });
 return sent;
}
async function readRun(request,saved){
 const response=await request.get(`/api/v1/arc3/runs/${saved.id}`,{headers:{Authorization:`Bearer ${saved.token}`}});
 expect(response.status()).toBe(200);return response.json();
}
async function expectIdle(page,actions){
 await expect(page.locator('#arc-action-count')).toHaveText(`${actions} / 500`);
 await expect(stage(page)).toHaveAttribute('aria-busy','false');
}
async function expectFrame(page,peeking,expected){
 await expect(board(page)).toHaveAttribute('data-peeking',String(peeking));
 await expect(page.locator('#arc-peek')).toHaveAttribute('aria-pressed',String(peeking));
 await expect.poll(()=>image(page)).toBe(expected);
}
async function holdPeek(page){
 const peek=page.locator('#arc-peek');await expect(peek).toBeEnabled();
 const box=await peek.boundingBox();expect(box).not.toBeNull();
 await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();
}
async function leave(page){await page.locator('#arc-close').click();await closeLakeJourney(page);}

test('Holding comparison shows the preceding real frame, blocks actions, and restores current input on release or interruption',async({page,request})=>{
 test.setTimeout(90000);
 await page.setViewportSize({width:1440,height:900});
 const saved=await enterNative(page),sent=actionPosts(page),before=await image(page);
 const original=await board(page).elementHandle();
 await page.keyboard.press('ArrowRight');await expectIdle(page,1);
 const current=await image(page);expect(current).not.toBe(before);

 await holdPeek(page);
 try{
  await expectFrame(page,true,before);
  await expect(page.locator('[data-arc-action="ACTION3"]')).toBeDisabled();
  await page.keyboard.press('ArrowLeft');
  expect(sent).toHaveLength(1);
 }finally{await page.mouse.up();}
 await expectFrame(page,false,current);
 await expect(page.locator('[data-arc-action="ACTION3"]')).toBeEnabled();

 await board(page).focus();await page.keyboard.down('v');
 await expectFrame(page,true,before);
 await page.keyboard.press('ArrowUp');expect(sent).toHaveLength(1);
 await page.keyboard.up('v');await expectFrame(page,false,current);

 await page.keyboard.down('v');await expectFrame(page,true,before);
 await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
 await expectFrame(page,false,current);await page.keyboard.up('v');
 await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
 await board(page).focus();await page.keyboard.down('v');
 await expectFrame(page,true,before);
 try{
  // Deterministically exercise the browser's visibility interruption without
  // another renderer or changing any authoritative game state.
  await page.evaluate(()=>{
   Object.defineProperty(document,'hidden',{configurable:true,value:true});
   document.dispatchEvent(new Event('visibilitychange'));
  });
  await expectFrame(page,false,current);
 }finally{
  await page.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));});
  await page.keyboard.up('v');
 }
 expect(await original.evaluate(canvas=>canvas.isConnected&&canvas===document.querySelector('#arc-board'))).toBe(true);
 expect(sent.map(body=>body.action.name)).toEqual(['ACTION4']);
 expect((await readRun(request,saved)).actions).toBe(1);
 await board(page).focus();await page.keyboard.press('ArrowLeft');await expectIdle(page,2);
 expect(sent.map(body=>body.action.name)).toEqual(['ACTION4','ACTION3']);
 expect((await readRun(request,saved)).actions).toBe(2);
 await leave(page);
});

test('Mobile tools preserve note typing, optional experiments and read-only replay without consuming native actions',async({page,request})=>{
 test.setTimeout(90000);
 await page.setViewportSize({width:390,height:844});
 const saved=await enterNative(page),sent=actionPosts(page);
 await page.keyboard.press('ArrowRight');await expectIdle(page,1);
 const current=await image(page);
 await expect(page.locator('#arc-tools')).toBeHidden();
 await page.locator('#arc-tools-toggle').click();
 await expect(page.locator('#arc-tools-toggle')).toHaveAttribute('aria-expanded','true');
 await expect(page.locator('#arc-tools')).toBeVisible();
 await page.locator('#arc-field-tools > summary').click();
 const note=page.locator('#arc-note-input');await note.fill('我的猜想：');
 await page.keyboard.down('v');
 await expect(note).toBeFocused();await expect(note).toHaveValue('我的猜想：v');
 await expectFrame(page,false,current);await page.keyboard.up('v');
 await expect(note).toBeFocused();
 await page.locator('#arc-optional-tools > summary').click();
 await expect(page.locator('#arc-optional-tools')).toHaveAttribute('open','');
 await expect(page.locator('#arc-optional-tools .arcade-optional-content')).toBeVisible();
 await page.locator('#arc-optional-tools > summary').click();
 await expect(page.locator('#arc-optional-tools')).not.toHaveAttribute('open');
 await page.locator('#arc-replay').click();
 await expect(page.locator('#arc-timeline')).toBeVisible();
 await expect(page.locator('#arc-replay')).toHaveText('返回当前进度');
 await page.locator('#arc-next').click();
 await expect(page.locator('#arc-frame-label')).toHaveText('2 / 2');
 await page.locator('#arc-replay').click();
 await expect(page.locator('#arc-timeline')).toHaveCount(0);
 await expectFrame(page,false,current);
 await expect(note).toHaveValue('我的猜想：v');
 expect(sent.map(body=>body.action.name)).toEqual(['ACTION4']);
 expect((await readRun(request,saved)).actions).toBe(1);
 await page.locator('#arc-tools-close').click();
 await expect(page.locator('#arc-tools')).toBeHidden();
 await expect(page.locator('#arc-tools-toggle')).toHaveAttribute('aria-expanded','false');
 await expect(board(page)).toBeFocused();
 await page.keyboard.press('ArrowLeft');await expectIdle(page,2);
 expect(sent.map(body=>body.action.name)).toEqual(['ACTION4','ACTION3']);
 await leave(page);
});

test('The default native board, action controls and tool entry fit desktop, phone and landscape viewports',async({page})=>{
 test.setTimeout(90000);
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 await enterNative(page);
 const original=await board(page).elementHandle();
 for(const viewport of [{width:1440,height:900},{width:1280,height:720},{width:390,height:844},{width:844,height:390}]){
  await page.setViewportSize(viewport);await page.evaluate(()=>window.scrollTo(0,0));
  await expect(page.locator('#arc-tools')).toBeHidden();
  for(const selector of ['#arc-board','.arcade-inputs','#arc-peek','#arc-tools-toggle','#arc-close']){
   await expect(page.locator(selector)).toBeVisible();
   await expect(page.locator(selector)).toBeInViewport({ratio:1});
  }
  for(const button of await page.locator('[data-arc-action]').all())await expect(button).toBeInViewport({ratio:1});
  expect(await page.locator('.arcade-embedded').evaluate(element=>element.scrollWidth<=element.clientWidth+1)).toBe(true);
  expect(await original.evaluate(canvas=>canvas.isConnected&&canvas===document.querySelector('#arc-board'))).toBe(true);
  await page.screenshot({path:`test-results/native-stage-${viewport.width}x${viewport.height}.png`});
 }
 expect(errors).toEqual([]);
 await leave(page);
});
