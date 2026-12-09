# Offline text reader and pasted drafts implementation plan

Approved scope is the interactive text-reader design and the subsequent Paste text discussion. The window owns unsaved drafts. A closed window releases them. Next progress checkpoint by 12:17 Shanghai.

- [x] Add tests for authenticated Markdown preview, native Save As cancellation, exact UTF-8 output, collisions and size limits. Reuse the local Markdown sanitizer and existing save-copy conventions in pdfstudio/app.py.
- [x] Implement read-only structured previews in web/src/TextPreview.tsx. Exercise invalid syntax, quoting, nested data and offline rendering.
- [x] Integrate SourceReader and App with editable window-local pasted drafts. Verify selection changes, close/cancel/save, format switching, regular document imports and image companions.
- [x] Build from tracked c43acfe (offline 0.1.106), with only this feature and synchronized 0.1.108 metadata overlaid. Exclude retired source and sync-conflict copies.
- [x] Verify affected tests, UI, standalone, packaged installer payload and release version. Deliver installer with checksum; keep live sessions open.

11:58 Shanghai checkpoint. Browser/source functionality passed. A native smoke run of the first standalone produced the Tcl startup error seen by the user. This candidate is withheld. Windows uses Win32 Save As; the non-Windows Tk fallback caused PyInstaller to collect a startup hook requiring absent Tcl data. Rebuild and verify the Windows launcher on an isolated desktop and test install before delivery.

Fresh verification before the packaging correction: 37 focused backend, source-format and desktop tests passed; 64 import, image, launch and PDF workflow tests passed, with 2 unrelated Office tests deselected. Eleven formatter tests and eight focused interaction tests passed on the staged checkout. An Edge acceptance run exercised clipboard paste, local Markdown preview, JSON, CSV import and canceled draft close. Source/UI changes have been frozen. Next checkpoint by 12:17 Shanghai.

12:02 Shanghai. The rebuilt standalone passed the private-desktop native entry, Unicode path, Explorer reuse, independent windows and shutdown checks. Inspected the frozen engine archive to confirm it excludes the Tk startup hook. All 56 UI interaction tests and 11 formatter tests passed. Verified release metadata, the 17 staged product inputs and installer SHA-256 7482dc533866ee0671eaa8f9de701a34b63f9492261185c1825a1d9fdc24878a. Disposable installation and installed-reader acceptance in progress.

Installed acceptance passed from a disposable Unicode path: all seven paste formats, exact source, independent drafts, selecting and discarding, native launch and Explorer reuse. The installer regression passed, including offline Office conversion and source preparation, refusing to remove a live session, and preserving user documents on uninstall. The verified final executable is dist/installers/PDFStudio-Setup-0.1.108.exe (658805349 bytes). The existing user installation was left in place.
