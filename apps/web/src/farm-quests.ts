/** The village gives practical rewards for benchmark work; source tasks stay intact. */
export interface FarmQuest {
 resident: string;
 role: string;
 request: string;
 outcomes: [string, string, string];
 thanks: string;
}

export const FARM_QUESTS: Record<string, FarmQuest> = {
 gsm8k: {
  resident: '米洛', role: '杂货铺掌柜',
  request: '小摊要重新开张，账房却忙不过来。帮我核对几份订单练习，我把备好的招牌、价目牌和铜铃交给你。',
  outcomes: ['杂货铺木招牌', '糕点价目牌', '账房铜铃'],
  thanks: '招牌挂起来了。下次路过，来看看摊位添了些什么。',
 },
 arc12: {
  resident: '芙萝', role: '花园管护人',
  request: '我想把花圃种得有些新花样。观察这些图案，找出变化规律吧；纹样、彩石和拱门图纸，我都准备好了。',
  outcomes: ['花圃纹样', '彩石边饰', '花园拱门图纸'],
  thanks: '花圃有了新的模样。你愿意停下来观察，花园就能慢慢长好。',
 },
 webarena: {
  resident: '柯拉', role: '河畔集市账房',
  request: '集市要添一个花种摊。先到示例店铺查查畅销榜、理清订单，再把我准备好的清单和陈列用品带回去。',
  outcomes: ['花种摊位清单', '摊主联络簿', '集市陈列架'],
  thanks: '该找谁、该备什么，这下都清楚了。谢谢你帮忙把集市理顺。',
 },
 bfcl: {
  resident: '阿榛', role: '谷仓工具管理员',
  request: '水渠要修，工具总得交给会用的人。来读一读这些调用样例，选对工具、填好参数，我就放心把工具箱交给你。',
  outcomes: ['水渠工具箱', '分类工具架', '出行工具包'],
  thanks: '工具总算各就各位。以后需要帮手，来谷仓找我。',
 },
 swebench: {
  resident: '布兰', role: '修补工坊师傅',
  request: '水泵的备件等着装箱，清单系统却出了毛病。来看看这些修补工单，修好一处，我们就能腾出手备好一件建设用品。',
  outcomes: ['水泵备件箱', '工坊称重台', '铜币校准器'],
  thanks: '可靠的修补能省掉不少返工。备件已经装箱，可以送去水渠了。',
 },
 livecodebench: {
  resident: '阿禾', role: '风车看守人',
  request: '风车工房缺个细心的帮手。读懂程序、写出可靠的代码，再把故障修好；我们一起备齐传动带和调度用品，让风车重新忙起来。',
  outcomes: ['风车传动带', '货运调度册', '风车信号灯'],
  thanks: '传动带已经备好。等水泵和工具也齐了，就能让水流起来。',
 },
 math: {
  resident: '星禾', role: '观测塔守望人',
  request: '星灯、桌布和风铃都备好了，就等聚会开场。来试试塔里的数学练习吧，每解出一题，就带一份布置回去。',
  outcomes: ['观星灯串', '星图桌布', '观测塔风铃'],
  thanks: '灯串可以挂到广场了。等大家忙完，我们一起看看今晚的星星。',
 },
 osworld: {
  resident: '诺瓦', role: '温室记录员',
  request: '春日照片散得满桌都是。先在这台练习桌面上试试查找和归档，完成后，带上我准备好的相册和记录用品。',
  outcomes: ['春日聚会相册', '温室记录柜', '设备状况牌'],
  thanks: '相册已经装订好了。把它放到广场，大家都能留下自己的故事。',
 },
 gaia: {
  resident: '知秋', role: '林间图书管理员',
  request: '欢迎旗还没挂起来。帮图书馆查清几段旧档案吧，找到有证据的答案，我就把准备好的聚会物件交给你。',
  outcomes: ['聚会欢迎旗', '野餐物资册', '林间路标'],
  thanks: '有证据的故事才值得留下。欢迎旗准备好了，带去广场吧。',
 },
 arc3: {
  resident: '艾琳', role: '矿洞探索向导',
  request: '矿洞里的装置都没有说明书。先观察，再尝试，从变化里找规则；每弄懂一台，我就送你一件发光或发声的小物件。',
  outcomes: ['矿晶灯', '折光灯罩', '回声八音盒'],
  thanks: '你亲手摸清了装置的规律。把矿晶灯带回去，让广场亮起来吧。',
 },
};

export interface FarmProject {
 id: string;
 title: string;
 description: string;
 result: string;
 requirements: { pack: string; stage: number; item: string }[];
}

export const FARM_PROJECTS: FarmProject[] = [
 { id: 'first-stall', title: '第一家开张的小摊', description: '帮米洛核对一份账房样例，带回木招牌，让空摊位重新迎客。', result: '杂货摊开张了，木招牌旁摆上了新鲜收成。', requirements: [{ pack: 'gsm8k', stage: 1, item: FARM_QUESTS.gsm8k.outcomes[0] }] },
 { id: 'garden', title: '把花园还给春天', description: '芙萝准备纹样，柯拉提供花种清单。凑齐两样，一起布置新的花圃。', result: '花圃种好了，彩色花朵围住了农场的小路。', requirements: [{ pack: 'arc12', stage: 1, item: FARM_QUESTS.arc12.outcomes[0] }, { pack: 'webarena', stage: 1, item: FARM_QUESTS.webarena.outcomes[0] }] },
 { id: 'water', title: '让水流起来', description: '去谷仓借工具、到工坊领备件，再带回风车传动带。三位居民一起修好灌溉设施。', result: '水泵开始转动，清水沿着水渠流进田地。', requirements: [{ pack: 'bfcl', stage: 1, item: FARM_QUESTS.bfcl.outcomes[0] }, { pack: 'swebench', stage: 1, item: FARM_QUESTS.swebench.outcomes[0] }, { pack: 'livecodebench', stage: 1, item: FARM_QUESTS.livecodebench.outcomes[0] }] },
 { id: 'festival', title: '广场上的春日聚会', description: '备好星灯、相册、欢迎旗和矿晶灯。让忙了一天的居民有个相聚的地方。', result: '广场挂起了灯和旗子，春日聚会准备好了。', requirements: [{ pack: 'math', stage: 1, item: FARM_QUESTS.math.outcomes[0] }, { pack: 'osworld', stage: 1, item: FARM_QUESTS.osworld.outcomes[0] }, { pack: 'gaia', stage: 1, item: FARM_QUESTS.gaia.outcomes[0] }, { pack: 'arc3', stage: 1, item: FARM_QUESTS.arc3.outcomes[0] }] },
];
