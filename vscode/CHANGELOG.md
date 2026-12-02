# Changelog

## 0.1.0 - 2026-12-02

### Added

- **System-design diagrams in VS Code.** Opening a `*.xdraw.json` file shows the editor; changes save to the file on their own. `.drawio`, `.drawio.png` and `.drawio.svg` open with **Open With… › xDev Draw** and are saved as an `.xdraw.json` next to them.
- **AI drawing with the CLIs you are signed in to.** Claude Code or Codex draws, reviews or redraws a diagram; **xDev Draw: Draw the architecture of this workspace with AI** has the AI read the workspace, read-only, and draw it. The AI panel's terminal shows each file it reads.
- **Node library and icons.** About 160 presets and 159 icons drawn by Codex; right-click or Tab adds a node, a connected one after the selected node; icon colour; groups with an icon (VPC, region, subnet).
- **Run flow.** Walk through a diagram step by step with subtitles and narration, a guided camera that zooms into each step and back out at the end, and AI-suggested flows.
- **Save where you choose.** The save dialog picks a folder in the workspace, makes new folders and never overwrites a file without asking.
- **Export.** SVG or PNG (up to 8K) next to the diagram, ready to embed in Markdown docs.
