# Reader workspace implementation plan
Use Superpowers subagent-driven development for the approved reader preview.
Goal: reorder file titles, identify the active tab and simplify PDF reading.
Architecture: share the window file order across tabs and menus. Store reader controls visibility per window and style the page surround with theme colors.
- FileStrip and App: test reordering, implement tab gestures and accessible menu movement. Preserve selection, drag-out and external file imports.
- Reader, FileStrip and App: test default-visible toolbar and window-level toggling. Preserve page, zoom and Focus view. Apply the approved workspace colors and check both themes.
- Build the UI and native release. Exercise real pointer interactions and page state on Windows. Verify installer, version, signed local catalog and Start menu target.
Verified and installed on 10 December 2026. All 92 scoped interaction tests passed. Installed Windows checks covered 14-file overflow reordering, keyboard movement, external file import, focus view, page and zoom retention, light and dark themes and forced colors. Published and verified the local stable release catalog.
