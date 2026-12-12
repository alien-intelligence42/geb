import type { Frame } from './types';

interface Replay {
  frames: readonly Frame[];
  configuration?: {
    initial_actor?: string;
    session?: { mode?: string; task_id?: string | null };
  };
  benchmark_task?: unknown;
}

// Keep the recorded timestamps intact. Older exports without the initial
// actor use wall time because a human may have taken over an agent run.
export function replayTimes({ frames, configuration, benchmark_task }: Replay): number[] {
  const session = configuration?.session;
  const canPause = configuration?.initial_actor === 'human' &&
    session?.mode === 'adventure' && session.task_id == null && benchmark_task == null &&
    !frames[0]?.observation.task;
  let paused = 0;
  let ended: number | undefined;
  return frames.map(({ timestamp_ms, observation }, index) => {
    // The preceding frame owns the interval, even on resume or cancellation.
    const previous = frames[index - 1];
    if (canPause && previous?.observation.status === 'PAUSED') {
      paused += Math.max(0, timestamp_ms - previous.timestamp_ms);
    }
    if (observation.status !== 'RUNNING' && observation.status !== 'PAUSED') {
      ended ??= timestamp_ms;
    }
    return Math.max(0, (ended ?? timestamp_ms) - frames[0].timestamp_ms - paused);
  });
}
