# xDev Draw for VS Code

System-design diagrams inside VS Code, with the workspace as the drawing folder.

- Opening a `*.xdraw.json` file shows the editor. Changes save to the file on their own.
- `.drawio`, `.drawio.png` and `.drawio.svg` open with **Open With… › xDev Draw**; they are saved as a `.xdraw.json` next to them.
- Command Palette:
  - **xDev Draw: New diagram** creates `diagrams/<name>.xdraw.json` (also in the Explorer's folder menu).
  - **xDev Draw: Draw the architecture of this workspace with AI** creates a diagram and has Claude (or Codex)
    read the workspace, read-only, and draw it. The terminal in the AI panel shows each file it reads.
  - **xDev Draw: Open the editor**, **xDev Draw: Show the log**.
- AI runs through the `claude` and `codex` CLIs signed in on this machine. Nothing is sent anywhere else.
- Export SVG or PNG next to the diagram (Export › Into the drawing folder) to embed it in Markdown docs.

The extension runs the xdev-draw server with VS Code's own Node runtime, on a free local port, only for this window.
