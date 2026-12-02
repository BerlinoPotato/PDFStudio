# Interactive HTML implementation plan

> Use Superpowers subagent-driven development or executing-plans after confirming the release source. Steps below are independently verifiable.

**Goal:** Open local interactive HTML in place and edit a source-preserving working copy.

**Architecture:** Route native drops in the Windows host. Keep untrusted pages in a distinct WebView2 environment. Keep project file permissions, copy creation and writes in trusted code. Browser-only imports retain the existing static reader.

**Tech stack:** Windows Forms, WebView2, Python, React and TypeScript.

**Spec:** [Interactive review](../specs/2026-12-02-interactive-html-review.html) and [technical design](../specs/2026-12-02-interactive-html-design.md).

## Release source

- [x] Compare canonical version, build recipe, desktop entry point, review directory and installer. The 0.1.018 recipe excludes the native host. The suffixed 0.1.042 recipe builds it. The prepared 0.1.042 review launcher runs the packaged executable. Git main contains the older application.
- [x] Recovered the 0.1.042 baseline in build/html-source-baseline. All 25 package modules matched the archived Python code objects in the 0.1.042 desktop engine after normalizing compilation filenames. Applied the newer source to the active checkout and retained the machine-suffixed inputs. Existing baseline desktop entry verification passed.

### Delivery notes

The release uses 0.1.100 so the literal public and normalized package versions agree. Review packaging targets a new side-by-side directory. The 11:01 Bangkok checkpoint recorded successful native file drop, offline htmx, media seeking, selected-word formatting, movement, and 91 focused Python tests. The recovered UI harness now loads the comment modules and supplies the empty comment response for its fixtures. All 52 existing UI checks passed after that repair. Final native freeze, packaged acceptance and installer delivery remain. Next checkpoint by 11:31 Bangkok.

## Global constraints and review focus

Keep source files on device and intact. Version and package each delivered increment. Exercise mixed drops, path aliases and junctions, late-loaded resources, interrupted saves, and edits to runtime-generated elements.

## Desktop playback

- [x] Add native acceptance fixtures for a mixed drop containing Training Brief.htm, offline nested scripts, a sibling folder, local htmx fragments and seekable media. Run against the selected baseline and capture the missing behavior.
- [x] Extend the selected desktop drop handler and native build recipe. Route the original OS file path to a dedicated read-only viewer, and route remaining files through the existing import entry point. Verify the two paths in the same drop.
- [x] Implement per-document resource resolution, folder grants, locate-file mappings and cleanup. Exercise encoded filenames, junction targets, missing content, denied requests and two open document sessions.
- [x] Verify native API separation, outbound request restrictions, media seeking and a delayed htmx GET in the packaged viewer. Verify browser static import and PDF preparation.

## Working-copy editor

- [x] Write failure-first copy and save tests for standalone files, multi-file trees, overlapping destinations, copy cancellation, external changes and failed saves.
- [x] Implement native destination selection and working-copy operations. Verify file hashes before and after copy cancellation, edits and reopen.
- [x] Add failing interaction checks for text, headings, lists, pills, independent preset and custom colors, hex values, font size, flow moves, positioned moves, keyboard controls and undo/redo.
- [x] Implement selection and source-backed changes in a script-disabled editor, then preview in the isolated viewer. Verify styling and movement persist through save/reopen and adjacent scripts and links survive.

## Local fragments and delivery

- [x] Add a delayed-fragment fixture and a script-generated element. Verify the local fragment displays its source filename, saves there, and survives reload. Verify ambiguous generated content remains read-only.
- [x] Review affected changes, bump and check version, rebuild affected UI and standalone output, then exercise the packaged normal entry points in a separate review directory. Record evidence and limitations for each increment.


## Release verification ? 2 December 2026

- Application and release package version: 0.1.100. The earlier desktop source was recovered against the 0.1.042 packaged engine and built in a separate review directory. All 25 PDFStudio modules in the new engine matched the compiled active source. Backend, Python project, npm package and both lockfile version entries agree.
- The complete Python suite passed 177 tests in 298.65 seconds with a fresh workspace-local temporary directory. The first run passed 176 with one WinError 5 replacing a feedback preferences file under system temp. That test passed separately before the successful complete rerun. Historical duplicate source snapshots were excluded from collection.
- The existing UI suite passed 52 tests. The 11 editor-model tests and two desktop/browser drop tests passed. The recovered UI test harness now loads the current comment modules and provides their API fixture.
- The packaged Windows launcher passed mixed PDF/HTML drop, nested local scripts and CSS, an offline htmx 2.0.11 GET, WAV playback/seek and byte ranges, missing resources, a real sibling permission dialog, blocked writes and file-picker isolation. Browser static import and PDF preparation passed their existing checks.
- Real WebView2 editor checks passed independent colors, selected words, pill, pointer and keyboard movement, undo/redo, base-aware local fragment ownership, external file conflict handling, source-preserving save/reopen, and script-disabled editing. The Windows working-copy harness checked project boundaries, recovery files, cancellation, download markers and encodings. A separate smoke run on the frozen packaged executable exercised Locate file, project-folder selection, destination selection and copy confirmation. The relocated resource returned the expected content, the copied project opened in the editor, and the entry and nested WAV matched their source bytes.
- The packaged dialog run covered cancel, standalone copy, unsaved preview, disk save and a second native drop of the saved copy. Fixture source hashes stayed unchanged.
- Isolated installer extraction succeeded. Launcher SHA-256 C88CB846ED297BA10F7651923FE0A1019503F56AA5EE80139589DF17FD5A7750. Installer SHA-256 91FABE2FA6C4AF1C61A11B31D8ED8F8EE956FC4EA175BCD5AC0770679D36C01B.
- The per-user side-by-side installer exited successfully. The Start menu shortcut resolves to versions/0.1.100/PDFStudio.exe. The installed launcher hash matches the packaged launcher, and a fresh mixed-drop, offline htmx and media smoke session passed using the installed executable.
