# HTML workspace, Atlas editing and presentation implementation plan

Use Superpowers subagent-driven development for the independent host, workspace and editor tasks.

**Goal** Open local HTML inside PDF Studio, edit a working copy of Fabric Atlas with its live content visible, and present the current page full screen.

**Design** See ../specs/2026-12-02-html-inside-workspace.html and the approved Read, Edit and Present flow. Keep the trusted controls in their own origin. Keep the document in an isolated WebView2 child control.

**Checkpoints** Work underway at 11:44 Bangkok on December 2. Next progress checkpoint by 12:10.

- [x] Embed the document viewer, editor and unsaved preview under the main Windows form in native/WindowHost.cs and native/HtmlViewer.cs. Add HTML entries in web/src/App.tsx. Verify a mixed drop, switching documents, paused media and working-copy handling.
- [x] Render the live working document in native/HtmlProjectEditor.cs alongside the trusted controls. Locate supported source data in web/HtmlEditModel.mjs and expose record editing in native/HtmlEditSurface.html. Check escaped values, ambiguous data, source integrity and the actual Atlas file on a disposable copy.
- [x] Present the active WebView from the main form. Verify F11, Escape, exit control, restored window geometry, retained page state and no duplicate top-level document window.
- [x] Bump with scripts/bump_version.py once per change set, verify synchronized versions, rebuild affected assets and standalone, exercise the integrated app and deliver the verified build side by side.

## Check record

- 0.1.101 workspace, 0.1.102 live editor, 0.1.103 presentation. Each bump and metadata check succeeded.
- Previous release timed out waiting for the HTML row after a mixed drop. The candidate displayed both rows and kept the htmx fragment and media position when switching files in the same window.
- Eight focused Python tests passed for desktop and local-file behavior. The native toolbar test timed out at the old 14-second limit. Updated the test to locate the nested toolbar through its combo box and reran it.
- 12:07 checkpoint. The candidate passed full-window F11/Escape, retained page/seek state, local-folder confirmation and working-copy preview/save/reopen. The actual Atlas rendered 75 cards and persisted an edit to its copy. A later integrated run selected the wrong debug profile while checking unsaved preview; added an explicit wait for the editor's live page before selecting Source elements. The Settings quit preflight and explicit file selection changes are in 0.1.104. The prior standalone packaging pass was an intermediate build and is excluded from delivery. Next user-facing checkpoint by 12:32 Bangkok.

- The frozen 0.1.104 source passed the actual Atlas and static editor acceptance runs. The final desktop dialog test passed mixed import, folder grant, live editor, unsaved preview, save/reopen, cancellation of Settings exit, subsequent save, and original-file hashes. Ten focused Python tests and fifteen model and drop tests passed. Six workspace UI tests passed. The headless mocked Edge smoke assertions passed but its browser teardown hung. The real WebView2 presenter probe exited successfully using Chromium input events.
- The finished standalone passed all four Windows acceptance runs: full desktop with copy dialogs and canceled quit, real 75-card Atlas, static formatting/dragging, and retained-state presentation. All four native/engine product versions are 0.1.104. SHA-256 checks matched all 276 production UI files. Packaged launcher SHA-256 is 5266B22CC9F849A6356619917075314FB010D1C5CA86AC5F055FAB4F496F6AEA.
- 12:27 checkpoint. Packaged checks passed and the installer finished building. Side-by-side installation and installed-launcher validation are in progress. Next checkpoint by 12:50 Bangkok.
- Delivered 0.1.104 side by side. Installer SHA-256 4138DAEC3CB353B70F1305250CD7FEBFD428A9D91517EA912F473FD476FAB173. The installed launcher matched the packaged hash, and the Start menu shortcut targets versions/0.1.104/PDFStudio.exe. A fresh installed session reported v0.1.104 and passed mixed drop, single-window switching, local htmx, media seek/ranges, denied sibling access and original-file hashes.
