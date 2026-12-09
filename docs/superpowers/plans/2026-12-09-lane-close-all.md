# Newest attachment and close all files
Approved design: docs/superpowers/specs/2026-12-09-attachment-focus.html. Start 13:45 Shanghai; next checkpoint by 14:14.
- [x] Order open files by attachment, select/focus newest successful item, preserve deliberate selection and Organize state.
- [x] Implement current-window bulk close, including native HTML. Collect unsaved items first, ask once, and leave everything open on cancel.
- [x] Verify workspace-local idempotent backend batch removal, session scope, original bytes, auth and concurrent imports.
- [x] Review affected UI, native and backend tests. Bump once to 0.1.110, build and verify actual standalone and disposable installed UI. Publish installer and checksum preserving existing sessions.

13:51 Shanghai. 72 focused Python tests passed, covering native picker compatibility, authentication, workspace isolation, locked temporary files, import jobs, launch and window transfer. Independent backend review found no blocking issues.

13:58 Shanghai. Source frozen after 66 UI interactions, four bridge checks, TypeScript, Edge with 18 attachments, and native WebView2 inspection/cancel/approved discard during preview startup. The native check reproduced a startup-abort popup and passed after guarding preview teardown. Packaging and disposable installation pending.

14:05 Shanghai. Delivered 0.1.110 from 8456430 after adding the prepared-text/save-generation guard and rerunning the 66 UI tests and typecheck. The release host passed full HTML editor and focused bulk close acceptance. The installed Windows app passed newest-file ordering, keyboard focus, manual selection during import, mixed HTML/PDF, clean close, dirty cancel/discard, second-window isolation, and prepared edit protection. Source files remained byte-identical. The disposable install, Office/PDF runtime regression checks, in-use install/uninstall handling, and final uninstall all passed. No change to the normal installation.

Installer: dist/installers/PDFStudio-Setup-0.1.110.exe, 658826461 bytes. SHA-256: c79d6fc7b767cafe0ae3da9f3a4ec74f3b0acdeea510a2acb3381508e8064917. Logs in tmp/release-110-qa: accept.log, installed-runtime.log, installed-desktop.log, installed-html-editor.log.
