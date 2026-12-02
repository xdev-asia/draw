/**
 * The public web build (GitHub Pages, draw.xdev.asia) has no server behind it: drawing, the library, Run flow
 * with the browser's voices, opening and exporting files all work; AI, the drawing folder and the Piper voices
 * need the app on your own machine (the install dialog), so they are hidden instead of failing.
 * Set at build time: VITE_XDRAW_STATIC=1 npm run build:static.
 */
export const STATIC = import.meta.env.VITE_XDRAW_STATIC === '1';

/** Where the source and the issues live, for the public build's pointers. */
export const REPO_URL = 'https://github.com/xdev-asia/draw';
