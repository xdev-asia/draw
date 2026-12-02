import { create } from 'zustand';
import { uid } from './model';

/** Images of an existing diagram (screenshots, PDF pages) waiting for an AI review. */
export interface Attachment {
  id: string;
  name: string;
  dataUrl: string;
}

interface AttachState {
  items: Attachment[];
  /** Bumped when something asks for the AI panel to come forward. */
  focus: number;
  add(items: { name: string; dataUrl: string }[], focus?: boolean): void;
  remove(id: string): void;
  clear(): void;
}

export const MAX_ATTACHMENTS = 4;

export const useAttachments = create<AttachState>((set) => ({
  items: [],
  focus: 0,
  add(items, focus = false) {
    set((s) => ({
      items: [...s.items, ...items.map((i) => ({ ...i, id: uid('att') }))].slice(-MAX_ATTACHMENTS),
      focus: focus ? s.focus + 1 : s.focus,
    }));
  },
  remove(id) {
    set((s) => ({ items: s.items.filter((i) => i.id !== id) }));
  },
  clear() {
    set({ items: [] });
  },
}));
