import { IconButton, StatusDot, toast } from '@xdev-asia/ui';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { LogEvent } from '../api';
import { useT } from '../i18n';

/** Append streamed events, merging fragments of the same kind into one block. Caps the size. */
export function appendLogs(into: LogEvent[], events: LogEvent[]): LogEvent[] {
  const out = into.slice();
  for (const e of events) {
    const last = out[out.length - 1];
    if (last && last.k === e.k && (e.k === 'think' || e.k === 'out')) out[out.length - 1] = { k: e.k, t: last.t + e.t };
    else out.push(e);
  }
  // Keep the tail: a long run should not slow the panel down.
  let size = 0;
  for (let i = out.length - 1; i >= 0; i--) {
    size += out[i].t.length;
    if (size > 200_000) return out.slice(i + 1);
  }
  return out;
}

/**
 * The live view of what the CLI is doing: the command, its reasoning as it streams, the answer
 * being written, and the token count at the end. Follows the output unless you scroll up.
 */
export function Terminal({ logs, live, title, onClose }: { logs: LogEvent[]; live: boolean; title: string; onClose?: () => void }) {
  const tr = useT();
  const ref = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const [wrap, setWrap] = useState(true);

  useLayoutEffect(() => {
    const el = ref.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [logs]);
  useEffect(() => {
    stick.current = true;
  }, [title]);

  const copy = () => {
    const text = logs.map((l) => (l.k === 'cmd' ? `$ ${l.t}` : l.k === 'info' ? `# ${l.t}` : l.t)).join('\n');
    navigator.clipboard?.writeText(text).then(() => toast(tr('toast.copied')), () => {});
  };

  return (
    <section className="term" aria-label={tr('term.title')}>
      <header className="term-head">
        <StatusDot state={live ? 'working' : 'idle'} pulse={live} label={<span className="term-title">{title}</span>} />
        <span className="term-actions">
          <IconButton size="sm" icon="type" label={wrap ? tr('term.noWrap') : tr('term.wrap')} onClick={() => setWrap((w) => !w)} />
          <IconButton size="sm" icon="copy" label={tr('term.copy')} onClick={copy} disabled={!logs.length} />
          {onClose && <IconButton size="sm" icon="close" label={tr('term.close')} onClick={onClose} />}
        </span>
      </header>
      <div
        ref={ref} className={`term-body${wrap ? ' wrap' : ''}`} role="log" aria-live="off" tabIndex={0}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
        }}
      >
        {!logs.length && <span className="term-dim">{live ? tr('term.waiting') : tr('term.empty')}</span>}
        {logs.map((l, i) => (
          <div key={i} className={`term-line k-${l.k}`}>
            {l.k === 'cmd' && <span className="term-prompt">$ </span>}
            {l.k === 'think' && <span className="term-tag">{tr('term.thinking')} </span>}
            {l.t}
          </div>
        ))}
        {live && <span className="term-cursor" aria-hidden>▍</span>}
      </div>
    </section>
  );
}
