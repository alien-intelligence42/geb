import { icon } from './icons';
import { localizeHTML, translateText, verbatim } from './i18n';
import type { Entity, Observation } from './types';

function locked(o: Observation, challenge: string) {
  const order = o.world_view.quest_order ?? [];
  const index = order.indexOf(challenge);
  return index > 0 && order.slice(0, index).some(id => !o.progress.completed.includes(id));
}

export function blockedReason(o: Observation, target: Entity) {
  if (target.challenge_id && !o.progress.quest_started) return '请先与公会导师交谈并接受任务';
  if (target.challenge_id && locked(o, target.challenge_id)) return '这处试炼尚未解锁，请先完成任务列表中的前置试炼';
  if (target.completed) return '这个挑战已经完成';
  if (target.kind === 'portal' && o.world_view.entities.some(e => e.challenge_id && !e.completed)) {
    return '符文尚未集齐，传送门仍然沉睡';
  }
  return '';
}

export function interactionLabel(o: Observation, target: Entity) {
  if (o.challenge) return '继续挑战';
  if (blockedReason(o, target)) return '';
  switch (target.kind) {
    case 'mentor': return o.progress.quest_started ? '向艾琳问路' : '与艾琳交谈';
    case 'merchant': return '与米洛交谈';
    case 'engineer': return '与诺瓦交谈';
    case 'rune': return '研究符文';
    case 'station': return '开始试炼';
    case 'portal': return '点亮传送门';
    default: return '交互';
  }
}

const steps: Record<string, string> = {
  supply: '去西边找米洛，帮远征队筹备补给。',
  runes: '去东边的研究台，复原镜中的符文。',
  control: '去东南角找诺瓦，修好传送网络。',
};

export function nextTrial(o: Observation) {
  return o.world_view.entities.find(e => e.challenge_id &&
    !o.progress.completed.includes(e.challenge_id) && !locked(o, e.challenge_id));
}

export function directions(o: Observation, next?: Entity) {
  if (!next) return '所有符文已就绪，前往北侧传送门';
  if (o.task) return '前往试炼站完成源任务。';
  return steps[next.challenge_id!] ?? `下一站 · ${next.name}`;
}

// Return the next useful action without advancing the simulation or revealing a solution.
export function guidance(o: Observation | null, replay: boolean, nearby?: Entity) {
  const active = o?.actor === 'human' && !replay;
  const targets = o?.world_view.entities.filter(e => e.challenge_id) ?? [];
  const done = (id: string) => o?.progress.completed.includes(id);
  const next = o ? nextTrial(o) : undefined;
  const portal = o?.progress.portal_open;
  const started = o?.progress.quest_started;
  const canWalk = active && o.status === 'RUNNING' && started && !o.challenge;
  const rows = [...targets.map(e => ({
    entity: e.id,
    title: e.name,
    complete: done(e.challenge_id!),
    blocked: locked(o!, e.challenge_id!),
  })), {
    entity: 'guild_portal',
    title: '激活公会传送门',
    complete: portal,
    blocked: !!next,
  }];
  const list = document.querySelector<HTMLElement>('#quest-list')!;
  // Keep focus and pointer targets stable while walking to an objective.
  const state = JSON.stringify([o?.run_id, canWalk, started, portal, o?.progress.completed]);
  if (list.dataset.state !== state) {
    list.dataset.state = state;
    list.replaceChildren(...rows.map(({entity, title, complete, blocked}) => {
      const item = document.createElement('li');
      if (o?.world_view.id === 'guild') item.dataset.entity = entity;
      const recommended = started && entity === (next?.id ?? 'guild_portal');
      item.className = complete ? 'done' : blocked ? 'locked' : recommended ? 'current' : '';
      const note = !started ? '' : complete ? '已获得符文' : blocked
        ? entity === 'guild_portal' ? '收集全部符文后解锁' : '完成前置试炼后解锁' : '';
      const enabled = !!canWalk && !blocked && !complete;
      item.innerHTML = localizeHTML(`<span class="quest-check">${icon(complete ? 'check' : entity === 'guild_portal' ? 'compass' : 'gem')}</span>
        <div><button class="quest-link"></button>${note && !portal ? '<small>' + note + '</small>' : ''}</div>
        ${enabled ? icon('chevron') : ''}`);
      const button = item.querySelector('button')!;
      button.dataset.questEntity = entity;
      button.disabled = !enabled;
      button.textContent = translateText(o?.task && entity !== 'guild_portal' ? verbatim(title) : title);
      return item;
    }));
  }

  const action = document.querySelector<HTMLButtonElement>('#next-stop')!;
  const mentor = document.querySelector<HTMLButtonElement>('#meet-mentor')!;
  mentor.hidden = !(active && o.status === 'RUNNING' && !started);
  let message = o?.message ?? '';
  let label = '';
  let destination = '';
  if (active && o.status === 'PAUSED') {
    message = '远征已暂停';
    label = '继续远征';
  } else if (active && o.status === 'RUNNING') {
    if (o.challenge) {
      message = '还有一项挑战正在进行。';
      label = '继续挑战';
    } else if (!started) {
      message = '与公会导师艾琳交谈，领取委托';
      mentor.innerHTML = translateText(nearby?.kind === 'mentor' ? '交谈' : '找艾琳') + icon('chevron');
    } else {
      message = directions(o, next);
      label = !next ? '点亮传送门' : nearby?.id === next.id ? interactionLabel(o, next) : '带我去';
      destination = next?.id ?? 'guild_portal';
    }
  }
  const text = document.querySelector<HTMLElement>('#map-hint')!;
  text.textContent = translateText(message);
  action.hidden = !label;
  action.dataset.target = destination;
  action.innerHTML = translateText(label) + icon('chevron');
  return destination;
}
