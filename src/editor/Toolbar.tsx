import { Circle, Frame, Hand, Minus, MousePointer2, MoveUpRight, Play, Presentation, Square, StickyNote, Type } from 'lucide-react';
import { usePlayer } from '../flow';
import { usePresent } from '../present';
import { useT, type Key } from '../i18n';
import { useStore, type Tool } from '../store';

const TOOLS: { tool: Tool; icon: typeof Square; label: Key; key: string }[] = [
  { tool: 'select', icon: MousePointer2, label: 'tool.select', key: 'V' },
  { tool: 'hand', icon: Hand, label: 'tool.hand', key: 'H' },
  { tool: 'frame', icon: Frame, label: 'tool.frame', key: 'F' },
  { tool: 'rect', icon: Square, label: 'tool.rect', key: 'R' },
  { tool: 'ellipse', icon: Circle, label: 'tool.ellipse', key: 'O' },
  { tool: 'line', icon: Minus, label: 'tool.line', key: 'L' },
  { tool: 'arrow', icon: MoveUpRight, label: 'tool.arrow', key: 'Shift+L' },
  { tool: 'text', icon: Type, label: 'tool.text', key: 'T' },
  { tool: 'note', icon: StickyNote, label: 'tool.note', key: 'N' },
];

/** The floating tool bar at the bottom of the canvas. One tool at a time; a drawing tool returns to Move after use. */
export function Toolbar() {
  const tr = useT();
  const tool = useStore((s) => s.tool);
  const playing = usePlayer((s) => s.open);
  return (
    <div className="toolbar" role="toolbar" aria-label={tr('tool.group')}>
      {TOOLS.map(({ tool: id, icon: Icon, label, key }, i) => (
        <span key={id} className="toolbar-slot">
          {(i === 2 || i === 5 || i === 7) && <span className="toolbar-sep" aria-hidden />}
          <button
            type="button" className="tool-btn" aria-pressed={tool === id} title={`${tr(label)} (${key})`} aria-label={tr(label)}
            onClick={() => useStore.getState().setTool(id)}
          >
            <Icon size={17} strokeWidth={1.75} aria-hidden />
          </button>
        </span>
      ))}
      <span className="toolbar-sep" aria-hidden />
      <button
        type="button" className="tool-btn run-flow" aria-pressed={playing} title={`${tr('flow.run')} (P)`} aria-label={tr('flow.run')}
        onClick={() => (playing ? usePlayer.getState().stop() : usePlayer.getState().start())}
      >
        <Play size={16} strokeWidth={1.75} aria-hidden />
        <span>{tr('flow.run')}</span>
      </button>
      {/* Full screen, the diagram builds itself, then a guided tour of the flow. */}
      <button
        type="button" className="tool-btn run-flow present-btn-tool" title={`${tr('present.start')} (Shift+P)`} aria-label={tr('present.start')}
        onClick={() => usePresent.getState().enter(usePlayer.getState().flowId)}
      >
        <Presentation size={16} strokeWidth={1.75} aria-hidden />
        <span>{tr('present.start')}</span>
      </button>
    </div>
  );
}
