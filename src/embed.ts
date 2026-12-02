/**
 * Inside VS Code the editor runs in a frame nested in the webview, and VS Code only hears key presses
 * from the webview itself: Ctrl+Shift+P, Ctrl+P, Ctrl+W and the rest would die here. Shortcuts the editor
 * does not use itself are passed up; the extension runs the matching VS Code command (vscode/extension.js).
 */
export function forwardKeysToVsCode() {
  window.addEventListener('keydown', (e) => {
    const fkey = /^F\d{1,2}$/.test(e.code);
    if (e.repeat || (!e.ctrlKey && !e.metaKey && !e.altKey && !fkey)) return;
    // Looked at once every handler has run: the editor's own shortcuts call preventDefault and stay here.
    setTimeout(() => {
      if (e.defaultPrevented) return;
      window.parent.postMessage({ xdraw: 'key', code: e.code, ctrl: e.ctrlKey, shift: e.shiftKey, alt: e.altKey, meta: e.metaKey }, '*');
    });
  });
}
