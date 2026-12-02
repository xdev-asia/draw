import type { LogEvent, OnLog } from './ai.ts';

/**
 * Merge the many small streamed fragments (one per token) into a few events per interval, so the
 * browser and the agent socket see a steady trickle instead of thousands of tiny messages.
 */
export function batchLogs(send: (events: LogEvent[]) => void, ms = 120): { log: OnLog; flush: () => void } {
  let queue: LogEvent[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;
  const flush = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    if (queue.length) send(queue);
    queue = [];
  };
  const log: OnLog = (e) => {
    const last = queue[queue.length - 1];
    if (last && last.k === e.k && (e.k === 'think' || e.k === 'out')) last.t += e.t;
    else queue.push({ ...e });
    if (!timer) timer = setTimeout(flush, ms);
  };
  return { log, flush };
}
