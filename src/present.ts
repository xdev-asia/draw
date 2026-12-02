import { create } from 'zustand';
import { usePlayer } from './flow';
import { useStore } from './store';

/**
 * Presentation mode: the diagram alone, full screen, played as a guided tour. The editor's panels and tools step
 * aside (App adds .presenting), Run flow starts with the guided camera, a title card opens it and an end card closes
 * it. Esc, the player's close button or leaving full screen ends it.
 */
interface PresentState {
  on: boolean;
  enter(flowId?: string): void;
  exit(): void;
}

let enteredFullscreen = false;

export const usePresent = create<PresentState>((set, get) => ({
  on: false,
  enter(flowId) {
    if (get().on) return;
    useStore.getState().select([]);
    useStore.getState().setEditing(null);
    set({ on: true });
    const el = document.documentElement;
    if (!document.fullscreenElement && el.requestFullscreen) {
      el.requestFullscreen({ navigationUI: 'hide' }).then(() => (enteredFullscreen = true), () => (enteredFullscreen = false));
    }
    // The player opens once the panels are gone, so the camera measures the full-screen canvas.
    requestAnimationFrame(() => requestAnimationFrame(() => usePlayer.getState().start(flowId)));
  },
  exit() {
    if (!get().on) return;
    set({ on: false });
    if (usePlayer.getState().open) usePlayer.getState().stop();
    if (enteredFullscreen && document.fullscreenElement) document.exitFullscreen().catch(() => {});
    enteredFullscreen = false;
  },
}));

// Leaving full screen (the browser's own Esc) or closing the player ends the presentation too.
if (typeof document !== 'undefined') {
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement && enteredFullscreen) {
      enteredFullscreen = false;
      usePresent.getState().exit();
    }
  });
}
usePlayer.subscribe((s, prev) => {
  if (prev.open && !s.open && usePresent.getState().on) usePresent.getState().exit();
});
