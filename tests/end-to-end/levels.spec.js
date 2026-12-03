// Benchmark levels played through the visible workbench. Each region is one
// benchmark: the test acts as a person would and checks what the evaluator says.
import { test, expect } from '@playwright/test';
import { clickWorld, interactAtEntity, interactWithQuest } from './world-helpers.js';

const call = (page, suffix) => page.evaluate(async suffix => {
 const id = localStorage.getItem('geb.lastRun'), token = JSON.parse(localStorage.getItem('geb.credentials'))[id];
 return (await fetch(`/api/v1/sessions/${id}/${suffix}`, { headers: { Authorization: `Bearer ${token}` } })).json();
}, suffix);
async function enter(page, zone) {
 await page.goto('/');await expect(page.locator('#connection')).toHaveText('本地核心已连接');
 await page.locator('#start-human').click();await expect(page.locator('#panel')).not.toBeVisible();
 await page.getByRole('button',{name:/远征地图/}).click();await expect(page.locator('.world-card')).toHaveCount(10);
 await page.locator(`[data-zone="${zone}"]`).click();await page.getByRole('button',{name:'亲自探索',exact:true}).click();await expect(page.locator('#panel')).not.toBeVisible();
 const resident=(await call(page,'observation')).world_view.entities.find(entity=>entity.id==='mentor');
 await clickWorld(page.locator('#world'),resident.position.x,resident.position.y,.6);
 await interactAtEntity(page, 'mentor');await expect(page.locator('#event-log')).toContainText(`${resident.name.split('·').at(-1).trim()}：`);await page.getByRole('button',{name:'接受委托',exact:true}).click();
}
async function open(page, id, kind, readFirst = false) {
 await interactWithQuest(page, id);await expect(page.locator(`.bench[data-kind="${kind}"]`)).toBeVisible();
 if (!readFirst && await page.locator('[data-bench-start]').isVisible()) await page.locator('[data-bench-start]').click();
}
async function passed(page, count, metric) {
 await expect(page.locator('.bench-result')).toBeVisible();await expect(page.locator('.bench-metric')).toContainText(metric);
 await page.getByRole('button',{name:'回到地图',exact:true}).click();await expect(page.locator('#rune-count')).toHaveText(`${count} / 3`);
}
const sandboxReady = async request => (await (await request.get('/api/v1/health')).json()).code_sandbox_ready;

test('Regions state what they reproduce and BFCL calls are judged by the AST checker',async({page})=>{
 await page.goto('/');await expect(page.locator('#connection')).toHaveText('本地核心已连接');await page.locator('#start-human').click();
 await page.getByRole('button',{name:/远征地图/}).click();
 const card=page.locator('.world-card',{has:page.locator('[data-zone="bfcl"]')});
 await expect(card.locator('.native-badge')).toHaveText('真实原题');await expect(card.locator('.stage-list li')).toHaveCount(3);await expect(card).toContainText('与官方的差别');
 await expect(page.locator('.world-card',{has:page.locator('[data-zone="swebench"]')}).locator('.native-badge')).toHaveText('同协议原创');
 await page.locator('[data-close]').click();
 await enter(page,'bfcl');await expect(page.locator('#world-title')).toContainText('工具谷仓');await expect(page.locator('[data-quest-entity="bfcl-s2"]')).toBeDisabled();
 await expect(page.locator('#quest-list')).toContainText('simple');
 await open(page,'bfcl-s1','tools');
 await expect(page.locator('.bench-origin')).toContainText('真实原题 · BFCL v4');await expect(page.locator('.bench .native-badge')).toHaveText('UNVERIFIED');await expect(page.locator('.farm-commission')).toBeVisible();await expect(page.locator('.bench-rule',{has:page.locator('summary',{hasText:'评测规则'})})).toContainText('AST');
 await expect(page.getByRole('button',{name:'提交：不调用任何函数',exact:true})).toBeVisible();
 await page.locator('[data-add="0"]').click();await page.locator('#call-0-x').fill('4');await page.locator('#call-0-y').fill('five');
 await page.getByRole('button',{name:'提交 1 个调用',exact:true}).click();await expect(page.locator('#toast')).toContainText('y 需要整数');
 await page.locator('#call-0-y').fill('6');await page.getByRole('button',{name:'提交 1 个调用',exact:true}).click();await expect(page.locator('.challenge-feedback')).toContainText('AST 检查未通过');await expect(page.locator('.challenge-feedback')).not.toContainText('5');
 await page.locator('#call-0-y').fill('5');await page.getByRole('button',{name:'提交 1 个调用',exact:true}).click();await passed(page,1,'AST · simple');
 await page.reload();await expect(page.locator('#connection')).toHaveText('本地核心已连接');await page.locator('[data-farm-resume]').click();await expect(page.locator('[data-quest-entity="bfcl-s2"]')).toBeEnabled();await expect(page.locator('[data-quest-entity="bfcl-s3"]')).toBeDisabled();
 await open(page,'bfcl-s2','tools');await expect(page.locator('.doc')).toHaveCount(3);
 await page.locator('.doc',{hasText:'european_history.battle_details'}).getByRole('button').click();await page.locator('#call-0-battle').fill('Stalingrad');await page.getByRole('button',{name:'提交 1 个调用',exact:true}).click();await passed(page,2,'AST · multiple');
 await open(page,'bfcl-s3','tools');
 await page.locator('.doc',{hasText:'train_ticket.buy'}).getByRole('button').click();await page.locator('#call-0-origin').fill('New York');await page.locator('#call-0-destination').fill('Chicago');await page.locator('#call-0-date').fill('2023-06-30');
 await page.locator('.doc',{hasText:'musical_ticket.buy'}).getByRole('button').click();await page.locator('#call-1-show').fill('Mamma Mia');await page.locator('#call-1-date').fill('2023-06-30');
 await page.screenshot({path:'test-results/level-bfcl.png',fullPage:true});
 await page.getByRole('button',{name:'提交 2 个调用',exact:true}).click();await passed(page,3,'parallel_multiple');
 await interactWithQuest(page, 'guild_portal');await expect(page.locator('#panel')).toContainText('今天，帮上大忙了。');await expect(page.locator('#panel')).toContainText('450');
 const result=await call(page,'results');expect(result.provenance.world_version).toBe('0.5.0');expect(result.evaluation_label).toBe('UNVERIFIED');expect(result.verified).toBe(false);
 const replay=JSON.stringify(await call(page,'replay'));for(const secret of ['"private"','"reference"','ground_truth'])expect(replay).not.toContain(secret);
});

test('GSM8K ledger, MATH normalisation and ARC attempts follow the upstream rules',async({page})=>{
 await enter(page,'gsm8k');await open(page,'gsm8k-s1','ledger');await expect(page.locator('.bench-prompt')).toContainText("Janet’s ducks lay 16 eggs per day");
 await page.locator('#tape-expr').fill('16 - 3 - 4');await page.locator('#tape-expr').press('Enter');await expect(page.locator('.tape li')).toHaveCount(1);await expect(page.locator('.tape-value')).toHaveText('9');
 await page.locator('.tape-value').click();await expect(page.locator('#tape-expr')).toHaveValue('9');await page.locator('#tape-expr').pressSequentially(' * 2');await page.getByRole('button',{name:'记一步',exact:true}).click();await expect(page.locator('.tape li')).toHaveCount(2);
 await page.locator('#answer-input').fill('18.0');await page.getByRole('button',{name:'提交数字',exact:true}).click();await expect(page.locator('.challenge-feedback')).toContainText('数目不符');await expect(page.locator('.tape li')).toHaveCount(2);await expect(page.locator('#answer-input')).toHaveValue('18.0');
 await page.locator('#answer-input').fill('18');await page.getByRole('button',{name:'提交数字',exact:true}).click();await passed(page,1,'最终数字精确匹配');
 await enter(page,'math');await open(page,'math-s1','math');await expect(page.locator('.bench-prompt .tex').first()).toBeVisible();await expect(page.locator('.bench-prompt')).not.toContainText('\\left');
 await page.locator('#answer-input').fill('\\frac{729}{1}');await expect(page.locator('#tex-preview .tex-frac')).toBeVisible();
 await page.getByRole('button',{name:'提交答案',exact:true}).click();await expect(page.locator('.challenge-feedback')).toContainText('归一化');
 await page.locator('#answer-input').fill('\\boxed{729}');await page.getByRole('button',{name:'提交答案',exact:true}).click();await passed(page,1,'归一化后精确匹配');
 await enter(page,'arc12');await open(page,'arc12-s1','arc');await expect(page.locator('.arc-attempts')).toContainText('尝试 0 / 2');await expect(page.locator('.bench-origin')).toContainText('d037b0a7');
 await page.getByRole('button',{name:'提交 1 个输出',exact:true}).click();await expect(page.locator('.arc-attempts')).toContainText('尝试 1 / 2');
 for(const [x,y,color] of [[0,0,4],[2,0,8],[0,1,4],[2,1,8],[0,2,4],[1,2,7],[2,2,8]]){await page.locator(`[data-arc-color="${color}"]`).click();await page.locator(`[data-arc-cell="${x},${y}"]`).click();}
 await page.getByRole('button',{name:'提交 1 个输出',exact:true}).click();await passed(page,1,'1/1 测试输出逐格一致');
});

test('An ARC-AGI-3 style environment gives no instructions and reports WIN by itself',async({page})=>{
 await enter(page,'arc3');await open(page,'arc3-s1','probe');
 await expect(page.locator('.bench-prompt')).toContainText('没有说明');await expect(page.locator('.bench button[type=submit]')).toHaveCount(0);await expect(page.locator('.probe-state')).toHaveText('NOT_FINISHED');
 const screen=page.locator('#probe-screen');await screen.focus();
 const press=async keys=>{for(const key of keys){const before=await page.locator('.probe-status').textContent();await page.keyboard.press(key);await expect(page.locator('.probe-status')).not.toHaveText(before);}};
 await press(['ArrowUp']);await expect(page.locator('.probe-status')).toContainText('actions 1');
 await page.locator('[data-probe="RESET"]').click();await expect(page.locator('.probe-status')).toContainText('actions 2');
 await screen.focus();await press([...Array(4).fill('ArrowRight'),'ArrowDown','ArrowDown',...Array(4).fill('ArrowLeft')]);await expect(page.locator('.probe-status')).toContainText('levels_completed 1 / 2');
 await page.screenshot({path:'test-results/level-arc3.png',fullPage:true});
 await press(['ArrowRight','ArrowRight','ArrowRight','ArrowDown','ArrowDown','ArrowRight','ArrowRight','ArrowRight','ArrowRight','ArrowLeft','ArrowLeft','ArrowUp','ArrowUp','ArrowRight','ArrowRight']);
 await page.keyboard.press('ArrowRight');await passed(page,1,'2 / 2 关');
 const o=await call(page,'observation');expect(o.remaining_budget.submissions).toBe(0);expect(o.progress.inventory[0]).toContain('28 个动作');
});

test('GAIA research needs the archive, an attachment and a calculation',async({page})=>{
 await enter(page,'gaia');await interactWithQuest(page, 'gaia-s1');await expect(page.locator('.bench[data-kind="research"]')).toBeVisible();
 await page.locator('#tool-query').fill('第七次远征');await page.locator('#tool-query').press('Enter');await expect(page.locator('.hits li').first()).toContainText('第七次远征纪要');
 await page.locator('.hit').first().click();await expect(page.locator('.trace-entry').first()).toContainText('银帆号');
 await page.locator('#tool-query').fill('银帆号');await page.getByRole('button',{name:'检索',exact:true}).click();await page.locator('.hit',{hasText:'银帆号'}).first().click();await expect(page.locator('.trace-entry').first()).toContainText('首任船长');
 await page.locator('#research-notes').fill('银帆号 首任船长');
 await page.locator('#answer-input').fill('沈砚');await page.getByRole('button',{name:'提交最终答案',exact:true}).click();await expect(page.locator('.challenge-feedback')).toContainText('答案不符');await expect(page.locator('#research-notes')).toHaveValue('银帆号 首任船长');
 await page.locator('#answer-input').fill('顾衡.');await page.getByRole('button',{name:'提交最终答案',exact:true}).click();await passed(page,1,'最终答案精确匹配 · 4 次工具调用');
 await open(page,'gaia-s2','research');await page.locator('[data-file="manifest_seventh.csv"]').click();await expect(page.locator('.trace-entry').first()).toContainText('药水箱,12,140');
 await page.locator('#tool-expr').fill('40 - (12*140 + 25*420 + 180*60 + 45*80 + 60*30 + 35*12 + 150*18)/1000');await page.getByRole('button',{name:'计算',exact:true}).click();await expect(page.locator('.calc-result').first()).toHaveText('= 8.5');
 await page.screenshot({path:'test-results/level-gaia.png',fullPage:true});
 await page.locator('#answer-input').fill('8.5');await page.getByRole('button',{name:'提交最终答案',exact:true}).click();await passed(page,2,'最终答案精确匹配');
});

test('LiveCodeBench runs a real program on public and hidden tests',async({page,request})=>{
 test.skip(!await sandboxReady(request),'no python3 for the code sandbox');
 await enter(page,'livecodebench');await open(page,'livecodebench-s1','code');
 await page.locator('#answer-input').fill('[2, 1, 3, 2, 1, 0, 1]');await page.getByRole('button',{name:'提交输出',exact:true}).click();await expect(page.locator('.challenge-feedback')).toContainText('不一致');
 await page.locator('#answer-input').fill('[2,1,3,2,1,0,0]');await page.getByRole('button',{name:'提交输出',exact:true}).click();await passed(page,1,'输出预测精确匹配');
 await open(page,'livecodebench-s2','code');const editor=page.locator('#code-editor');
 await editor.fill('n, limit = map(int, input().split())\nweights = list(map(int, input().split()))\nprint(n)\n');
 await page.getByRole('button',{name:'运行公开样例',exact:true}).click();await expect(page.locator('.run-summary').first()).toContainText('0 / 2');await expect(page.locator('.case').first()).toContainText('失败');
 await editor.fill('import sys\ndata = sys.stdin.read().split()\nn, limit = int(data[0]), int(data[1])\nw = sorted(map(int, data[2:2 + n]))\nlo, hi, trips = 0, n - 1, 0\nwhile lo <= hi:\n    if w[lo] + w[hi] <= limit:\n        lo += 1\n    hi -= 1\n    trips += 1\nprint(trips)\n');
 await page.getByRole('button',{name:'运行公开样例',exact:true}).click();await expect(page.locator('.run-summary').first()).toContainText('2 / 2');
 await page.screenshot({path:'test-results/level-livecodebench.png',fullPage:true});
 await page.getByRole('button',{name:'提交评测',exact:true}).click();await passed(page,2,'10 / 10 用例通过');
 const replay=await call(page,'replay');expect(replay.frames.some(f=>f.events.some(e=>e.kind==='runner.executed'))).toBe(true);
 await open(page,'livecodebench-s3','code');await expect(page.locator('.feedback')).toContainText('Wrong Answer');
 await page.getByRole('button',{name:'提交评测',exact:true}).click();await expect(page.locator('.challenge-feedback')).toContainText('只有全部通过才算解出');await expect(page.locator('.dots .dot')).toHaveCount(7);
});

test('SWE-bench on a 390px screen: reproduce, patch, and resolve against hidden tests',async({page,request})=>{
 test.skip(!await sandboxReady(request),'no python3 for the code sandbox');
 await page.setViewportSize({width:390,height:844});await enter(page,'swebench');await open(page,'swebench-s1','repo',true);
 await expect(page.locator('.bench')).toHaveAttribute('data-bench-view','brief');await expect(page.locator('.bench-task')).toBeVisible();
 await expect(page.locator('.bench-task h3')).toHaveText('Issue #41');await expect(page.locator('.bench-prompt pre').first()).toContainText('merged = a.merge(b)');
 await page.locator('[data-bench-start]').click();await expect(page.locator('#repo-editor')).toBeVisible();
 await page.getByRole('button',{name:'运行可见测试',exact:true}).click();await expect(page.locator('.run-summary')).toContainText('14 / 14');
 await page.locator('#repo-new').fill('repro.py');await page.getByRole('button',{name:'新建',exact:true}).click();await expect(page.locator('#repo-editor')).toHaveValue('');
 await page.locator('#repo-editor').fill('from caravan import Manifest\na = Manifest()\na.add("potion crate", 40, 12)\nb = Manifest()\nb.add("potion crate", 100, 12)\nprint(a.merge(b).count("potion crate"))\n');
 await page.getByRole('button',{name:'运行 repro.py',exact:true}).click();await expect(page.locator('.run')).toContainText('100');
 
 await page.getByRole('button',{name:'提交补丁',exact:true}).click();await expect(page.locator('.run-summary')).toHaveText('UNRESOLVED');await expect(page.locator('.challenge-feedback')).toContainText('FAIL_TO_PASS 0/2 · PASS_TO_PASS 15/15');
 await page.locator('[data-path="caravan/manifest.py"]').click();const source=await page.locator('#repo-editor').inputValue();
 await page.locator('#repo-editor').fill(source.replace('        merged._items.update(self._items)\n        merged._items.update(other._items)\n','        for source in (self, other):\n            for name, (count, weight) in source._items.items():\n                merged.add(name, count, weight)\n'));
 await expect(page.locator('.repo-head')).toContainText('1 个文件未保存');await page.getByRole('button',{name:'保存',exact:true}).click();await expect(page.locator('.diff .add').first()).toBeVisible();
 await page.screenshot({path:'test-results/level-swebench-mobile.png',fullPage:true});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.getByRole('button',{name:'提交补丁',exact:true}).click();await passed(page,1,'FAIL_TO_PASS 2/2 · PASS_TO_PASS 15/15');
});

test('WebArena: a rendered site driven by id actions, judged on the answer and on site state',async({page})=>{
 await enter(page,'webarena');await open(page,'webarena-s1','web');const site=page.locator('.browser-page');
 await expect(page.locator('#web-url')).toHaveValue('http://bazaar.geb/admin/dashboard');await expect(page.locator('.sim-steps')).toContainText('0 / 30');
 await page.getByRole('tab',{name:/Agent 所见/}).click();await expect(page.locator('.axtree')).toContainText("[1] RootWebArea 'Dashboard");await page.getByRole('tab',{name:'所见画面'}).click();
 await page.locator('#sim-ids').check();await expect(site.locator('.node-id').first()).toBeVisible();await page.locator('#sim-ids').uncheck();
 await site.getByRole('link',{name:'Reports',exact:true}).click();await site.getByRole('link',{name:'Bestsellers',exact:true}).click();await expect(page.locator('#web-url')).toHaveValue(/reports\/bestsellers$/);
 const top=()=>site.locator('table tr').nth(1).locator('td').first().innerText();
 const allTime=await top();
 await page.locator('#answer-input').fill(allTime);await page.getByRole('button',{name:'stop · 提交',exact:true}).click();await expect(page.locator('.challenge-feedback')).toContainText('string_match');await expect(page.locator('.bench')).toBeVisible();
 await site.getByLabel('From',{exact:true}).fill('2022-01-01');await site.getByLabel('To',{exact:true}).fill('2022-12-31');await site.getByRole('button',{name:'Show Report',exact:true}).click();
 await expect(page.locator('#web-url')).toHaveValue(/from=2022-01-01&to=2022-12-31/);const best=await top();expect(best).not.toBe(allTime);
 await page.locator('#web-back').click();await expect(page.locator('#web-url')).toHaveValue(/bestsellers$/);await page.locator('#web-forward').click();await expect(page.locator('#web-url')).toHaveValue(/from=2022-01-01/);
 await page.screenshot({path:'test-results/level-webarena.png',fullPage:true});
 await page.locator('#answer-input').fill(best);await page.getByRole('button',{name:'stop · 提交',exact:true}).click();await passed(page,1,'string_match');
 await open(page,'webarena-s2','web');
 await site.getByRole('link',{name:'Sales',exact:true}).click();await site.getByLabel('Status',{exact:true}).selectOption('Canceled');await site.getByRole('button',{name:'Search',exact:true}).click();await expect(page.locator('#web-url')).toHaveValue(/status=canceled/);
 await site.getByRole('button',{name:'Purchase Date',exact:true}).click();await expect(page.locator('#web-url')).toHaveValue(/dir=asc/);await site.getByRole('button',{name:'Purchase Date',exact:true}).click();await expect(page.locator('#web-url')).toHaveValue(/dir=desc/);
 await site.locator('table tr').nth(1).getByRole('link').first().click();await expect(page.locator('#web-url')).toHaveValue(/orders\/\d+$/);
 await site.locator('.ax-main a.ax-link').filter({hasText:/^[A-Z][a-z]+ [A-Z][a-z]+$/}).first().click();await expect(page.locator('#web-url')).toHaveValue(/customers\/\d+$/);
 const profile=await site.innerText(),name=(await site.locator('.ax-heading').first().innerText()).trim();
 await page.locator('#answer-input').fill(`${name}, ${profile.match(/[\w.+-]+@[\w.-]+/)[0]}, ${profile.match(/\(\d{3}\) \d{3}-\d{4}/)[0]}`);await page.getByRole('button',{name:'stop · 提交',exact:true}).click();await passed(page,2,'string_match');
 await open(page,'webarena-s3','web');
 await site.getByRole('link',{name:'Catalog',exact:true}).click();await site.getByRole('link',{name:'Trailhead 45L Backpack',exact:true}).click();
 await site.getByLabel('Price',{exact:true}).fill('126.65');await page.getByRole('button',{name:'stop · 提交',exact:true}).click();await expect(page.locator('.challenge-feedback')).toContainText('program_html');
 await site.getByRole('button',{name:'Save',exact:true}).click();await expect(page.locator('.sim-notice')).toContainText('saved');
 await site.getByRole('link',{name:'Catalog',exact:true}).click();await site.getByRole('link',{name:'Kestrel Camp Stove',exact:true}).click();await site.getByLabel('Status',{exact:true}).selectOption('Disabled');await site.getByRole('button',{name:'Save',exact:true}).click();await expect(page.locator('.sim-notice')).toContainText('saved');
 await page.getByRole('button',{name:'stop · 提交',exact:true}).click();await passed(page,3,'program_html');
});

test('OSWorld: a simulated desktop judged on final system state, including an infeasible task',async({page})=>{
 await enter(page,'osworld');await open(page,'osworld-s1','desktop');const desk=page.locator('.desk'),dock=page.locator('.desk-dock');
 await expect(page.locator('.bench-prompt')).toContainText("copy any .jpg files found into another directory named 'cpjpg'");await expect(page.locator('.bench button[type=submit]')).toHaveCount(0);
 await page.getByRole('button',{name:/^DONE/}).click();await expect(page.locator('.challenge-feedback')).not.toContainText('已完成');await expect(page.locator('.bench')).toBeVisible();
 const run=async command=>{const before=await page.locator('.sim-steps').textContent();await desk.locator('.term-line input').fill(command);await desk.locator('.term-line input').press('Enter');await expect(page.locator('.sim-steps')).not.toHaveText(before);};
 await dock.getByRole('button',{name:'Terminal'}).click();await expect(desk.locator('.ax-terminal')).toBeVisible();
 await run('nosuchtool --help');await expect(desk.locator('.ax-terminal pre')).toContainText('command not found');
 await run("find ~/Desktop/photos -name '*.jpg' -exec cp {} ~/Desktop/cpjpg \\;");await run('ls ~/Desktop/cpjpg');await expect(desk.locator('.ax-terminal pre')).toContainText('.jpg');
 await page.screenshot({path:'test-results/level-osworld.png',fullPage:true});
 await page.getByRole('button',{name:/^DONE/}).click();await passed(page,1,'步');
 await open(page,'osworld-s2','desktop');
 await dock.getByRole('button',{name:'Terminal'}).click();await run('grep ERROR ~/logs/backup.log | tail -n 1');await expect(desk.locator('.ax-terminal pre')).toContainText('E-5127');
 await dock.getByRole('button',{name:'Text Editor'}).click();await desk.getByLabel('File path',{exact:true}).fill('~/Desktop/incident.txt');await desk.getByLabel('Document',{exact:true}).fill('E-5127');
 await desk.getByRole('button',{name:'Save',exact:true}).click();await expect(page.locator('.sim-notice')).toContainText('Saved');
 await desk.getByLabel('Document',{exact:true}).fill('E-0000');await desk.getByRole('button',{name:'Save',exact:true}).click();await expect(desk.getByLabel('Document',{exact:true})).toHaveValue('E-0000');
 await desk.getByLabel('Document',{exact:true}).fill('E-5127');await page.locator('[data-key="ctrl+s"]').click();await expect(desk.getByLabel('Document',{exact:true})).toHaveValue('E-5127');
 await dock.getByRole('button',{name:'Settings'}).click();await desk.getByRole('tab',{name:'Notifications',exact:true}).click();await desk.getByLabel('Do Not Disturb',{exact:true}).click();await expect(desk.getByLabel('Do Not Disturb',{exact:true})).toBeChecked();
 await page.getByRole('button',{name:/^DONE/}).click();await passed(page,2,'步');
 await open(page,'osworld-s3','desktop');
 await dock.getByRole('button',{name:'Settings'}).click();await desk.getByRole('tab',{name:'Bluetooth',exact:true}).click();await expect(desk).toContainText('No Bluetooth');
 await page.getByRole('button',{name:/^DONE/}).click();await expect(page.locator('.bench')).toBeVisible();await expect(page.locator('.challenge-feedback')).not.toContainText('已完成');
 await page.getByRole('button',{name:/^FAIL/}).click();await passed(page,3,'步');
});

test('The demonstration baseline replays every region through the public action API',async({request})=>{
 test.setTimeout(240000);
 const ready=await sandboxReady(request);
 for(const pack of await (await request.get('/api/v1/benchmarks')).json()){
  if(!ready&&['swebench','livecodebench'].includes(pack.id))continue;
  const session=await (await request.post('/api/v1/sessions',{data:{actor:'agent',world:pack.id,max_actions:1000}})).json(),headers={Authorization:`Bearer ${session.token}`};
  let state=session.observation,seen='';
  for(let i=0;i<1000&&state.status==='RUNNING';i++){const response=await request.post(`/api/v1/sessions/${session.run_id}/agent-step`,{headers,data:{}});expect(response.status(),`${pack.id} step ${i}`).toBe(200);state=(await response.json()).observation;if(state.challenge)seen+=JSON.stringify(state.challenge);}
  expect(state.status,pack.id).toBe('FINISHED');expect(state.progress.completed).toEqual(pack.stages.map(s=>s.id));
  for(const secret of ['"private"','"reference"','FAIL_TO_PASS":[','test_patch','ground_truth'])expect(seen,`${pack.id} leaks ${secret}`).not.toContain(secret);
  const result=await (await request.get(`/api/v1/sessions/${session.run_id}/results`,{headers})).json();expect(result.provenance.model).toBe('demonstration-baseline-v2');expect(result.metrics.cost_usd).toBe(0);
 }
});
