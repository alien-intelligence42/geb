import { saveKey } from './runtime';
import type { Challenge } from './types';

// Drafts belong to the local player. Keep them separate from authoritative
// observations, recorded actions and exported replays.
const key = (run: string) => saveKey('draft.' + run);

export function saveDraft(run: string, id: string, answer: string | number[][]) {
  try {
    if (answer === '') localStorage.removeItem(key(run));
    else localStorage.setItem(key(run), JSON.stringify({id, answer}));
  } catch { /* Editing remains available even if storage is full. */ }
}

export function loadDraft(run: string, challenge: Challenge): string | number[][] | undefined {
  try {
    const saved = JSON.parse(localStorage.getItem(key(run)) ?? 'null');
    if (saved?.id !== challenge.id) return;
    const answer = saved.answer;
    if (challenge.kind !== 'grid') return typeof answer === 'string' ? answer : undefined;
    const {width, height} = challenge.data;
    if (Array.isArray(answer) && answer.length === height && answer.every(row =>
      Array.isArray(row) && row.length === width && row.every(cell => cell === 0 || cell === 1))) return answer;
  } catch { /* Ignore malformed drafts without losing the saved expedition. */ }
}

export function discardDraft(run: string) {
  try { localStorage.removeItem(key(run)); } catch { /* Storage unavailable. */ }
}
