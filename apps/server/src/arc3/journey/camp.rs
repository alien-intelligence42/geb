//! Optional camp projects use exploration evidence; they cannot award ARC progress.
use super::*;

pub(super) const FINDS: [(i32, i32); 3] = [(1, 8), (7, 7), (12, 5)];
const MATERIALS: [&str; 3] = ["漂流木", "旧铜铃", "彩玻璃"];
const TITLES: [&str; 3] = ["湖畔引路灯", "听风花架", "归航灯"];
const DESCRIPTIONS: [&str; 3] = [
    "用岸边的漂流木做灯柱，把镜面石碑的对称纹样刻在灯罩上。夜里回家，也能认出路。",
    "把第二座岛上的铜铃挂在花架上，让回声与花一起留在营地。花架建成后，浇水过夜一次就能开花。",
    "用最后一座岛的彩玻璃拼好灯罩，让三段回声照亮归航钟。远征队回来的时候，会看见有人在等。",
];
#[derive(Clone, Default, Serialize, Deserialize)]
pub(super) struct Projects {
    gathered: [bool; 3],
    pub(super) built: [bool; 3],
}
fn requirements(c: &Corridor, nodes: &[Value], i: usize) -> Vec<(&'static str, bool)> {
    let mut r = vec![(MATERIALS[i], c.projects.gathered[i])];
    match i {
        0 => r.push(("解开镜面石碑", c.seals[0])),
        1 => {
            r.push(("建好湖畔引路灯", c.projects.built[0]));
            r.push(("从第一扇回声门带回回声", nodes[0]["recovered"] == true));
            r.push(("回声花 × 1", c.flowers > 0));
        }
        _ => {
            r.push(("建好听风花架", c.projects.built[1]));
            r.push(("找齐三段回声", nodes.iter().all(|n| n["recovered"] == true)));
        }
    }
    r
}
pub(super) fn public(c: &Corridor, nodes: &[Value]) -> Value {
    let projects: Vec<Value> = (0..3).map(|i| {
        let requirements = requirements(c, nodes, i);
        json!({"id":i,"title":TITLES[i],"description":DESCRIPTIONS[i],"built":c.projects.built[i],
            "ready":!c.projects.built[i] && requirements.iter().all(|(_, met)|*met),
            "source_id":format!("find-{i}"),"material":MATERIALS[i],"gathered":c.projects.gathered[i],
            "requirements":requirements.iter().map(|(label,met)|json!({"label":label,"met":met})).collect::<Vec<_>>()})
    }).collect();
    let mut letters = vec![
        json!({"from":"艾琳","title":"留一盏回家的灯","body":"岸边漂来一些木料。等你读懂镜面石碑，我们就把它的纹样刻进灯罩。门后的世界有自己的规律，但你每次回来，都可以给这里留下一点变化。"}),
    ];
    if nodes[0]["recovered"] == true {
        letters.push(json!({"from":"符文研究员","title":"桥那边的风","body":"你的第一段回声接通了木桥，我终于听见营地的钟声。第二座岛西岸还留着旧铜铃，请把它带给艾琳。至于折光庭院，先放下上一扇门的经验，重新观察它怎样回应你。"}));
    }
    if nodes[1]["recovered"] == true {
        letters.push(json!({"from":"工程师 · 诺瓦","title":"灯罩还缺最后一块","body":"第二段航路接通了。归航核心南边留着一包彩玻璃，可以带回营地做灯罩。最后的信标还在门内；你的每一次尝试，都让我们离归途近一点。"}));
    }
    if nodes[2]["recovered"] == true {
        letters.push(json!({"from":"远征队","title":"我们看见湖了","body":"三段回声已经连成一条完整的航路。请回营地敲响归航钟，我们会循着钟声回来。等归航灯亮起，再在营火边歇一晚吧，这一次不用急着出发。"}));
    }
    json!({"projects":projects,"letters":letters})
}
pub(super) fn entities(c: &Corridor, nodes: &[Value]) -> Vec<Value> {
    (0..3)
        .map(|i| {
            json!({"id":format!("find-{i}"),"name":MATERIALS[i],"kind":"find",
        "position":{"x":FINDS[i].0,"y":FINDS[i].1},"completed":c.projects.gathered[i],
        "locked":i>0 && nodes[i-1]["recovered"]!=true})
        })
        .collect()
}
pub(super) fn gather(c: &mut Corridor, nodes: &[Value], i: usize) -> Result<String, ApiError> {
    if i >= 3 || !near(c, FINDS[i]) || (i > 0 && nodes[i - 1]["recovered"] != true) {
        return Err(ApiError(422, "先接通航路，走近岛上的材料。".into()));
    }
    if c.projects.gathered[i] {
        return Ok("这里的材料已经收进背包了。可以在营地手账查看修复计划。".into());
    }
    c.projects.gathered[i] = true;
    Ok(format!(
        "你找到了一包{}。材料已收进背包，回营地找艾琳一起修复吧。",
        MATERIALS[i]
    ))
}
pub(super) fn build(c: &mut Corridor, nodes: &[Value], i: usize) -> Result<String, ApiError> {
    if i >= 3 || c.active.is_some() || !near(c, GUIDE) {
        return Err(ApiError(
            422,
            "先放下石板，走到艾琳身旁商量营地修复。".into(),
        ));
    }
    if c.projects.built[i] {
        return Err(ApiError(422, "这项营地修复已经完成。".into()));
    }
    if !requirements(c, nodes, i).iter().all(|(_, met)| *met) {
        return Err(ApiError(
            422,
            "材料或航路线索还没有齐备，请查看营地手账。".into(),
        ));
    }
    if i == 1 {
        c.flowers -= 1;
    }
    c.projects.built[i] = true;
    let note = match i {
        0 => "艾琳与你把湖畔引路灯立好。石碑上的纹样，现在照亮了回家的小路。",
        1 => "你们把铜铃挂上听风花架，栽下回声花。此后花圃浇水过夜一次就能开花。",
        _ => "彩玻璃映出三段回声，归航灯亮起来了。湖畔的小营地，成了远征队认得的家。",
    }
    .to_string();
    c.journal.push(note.clone());
    Ok(note)
}
