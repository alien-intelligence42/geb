import { FARM_LOCATIONS } from './farm-art';
import { FARM_PROJECTS, FARM_QUESTS } from './farm-quests';
import type { FarmProgress } from './farm-progress';
import type { Pack } from './types';

const escape = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

export function farmJournalMarkup(progress: FarmProgress, packs: Pack[]): string {
  const state = progress.snapshot();
  const project = FARM_PROJECTS.find(p => p.id === state.selected) ?? FARM_PROJECTS[0];
  const complete = (pack: string, stage: number) => {
    const id = packs.find(p => p.id === pack)?.stages?.[stage - 1]?.id;
    return !!id && !!state.completed[pack]?.includes(id);
  };
  const done = project.requirements.filter(r => complete(r.pack, r.stage)).length;
  const restored = state.restored.includes(project.id);
  return `<button class="farm-detail-close" aria-label="关闭委托手账">×</button>
    <div class="farm-detail-kicker">田野之间 · 村民委托 <span>${state.restored.length} / ${FARM_PROJECTS.length} 处焕新</span></div>
    <h2>一起把日子过热闹</h2>
    <p class="farm-board-intro">挑一件想帮忙的事。村民会把成果交给你，带回来，就能让农场有一点新的变化。</p>
    <nav class="farm-project-tabs" aria-label="建设计划">${FARM_PROJECTS.map(p => {
      const count = p.requirements.filter(r => complete(r.pack, r.stage)).length;
      return `<button data-project-select="${p.id}" aria-pressed="${p.id === project.id}"><span>${state.restored.includes(p.id) ? '✓' : count === p.requirements.length ? '✦' : '○'}</span><strong>${escape(p.title)}</strong><small>${state.restored.includes(p.id) ? '已布置' : `${count} / ${p.requirements.length}`}</small></button>`;
    }).join('')}</nav>
    <section class="farm-project" data-project="${project.id}">
      <div class="farm-project-heading"><h3>${escape(project.title)}</h3><span>${done} / ${project.requirements.length} 份成果</span></div>
      <p>${escape(project.description)}</p>
      <ol class="farm-requests">${project.requirements.map(r => {
        const location = FARM_LOCATIONS.find(l => l.id === r.pack)!;
        const quest = FARM_QUESTS[r.pack];
        const stage = packs.find(p => p.id === r.pack)?.stages?.[r.stage - 1];
        const finished = complete(r.pack, r.stage);
        return `<li class="${finished ? 'is-done' : ''}" data-request="${r.pack}"><span class="farm-request-check">${finished ? '✓' : '○'}</span><div><strong>${escape(r.item)}</strong><span>${escape(quest.resident)} · ${escape(location.name)}</span><small>${escape(stage?.title ?? '第一份委托')} · ${escape(location.subtitle)}</small></div><button data-project-go="${r.pack}">${finished ? '再去看看' : '去帮忙'}</button></li>`;
      }).join('')}</ol>
      <div class="farm-project-reward"><span>农场会有什么变化</span><p>${escape(project.result)}</p></div>
      <button class="farm-enter" data-project-restore="${project.id}" ${state.loading || !progress.isReady(project.id) || restored ? 'disabled' : ''}>${restored ? '已经布置好了 ✓' : state.loading ? '正在找回委托记录…' : progress.isReady(project.id) ? '成果齐了 · 一起布置' : '把这些成果带回来'}</button>
    </section>
    <small class="farm-board-note">每份成果来自一次实际过关。自由选择去哪里，离开地点会保留挑战进度。</small>`;
}
