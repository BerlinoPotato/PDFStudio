# Quick reopening implementation plan
Approved design in specs/2026-12-10-quick-reopen.html. Ship 0.1.119.
- Persist a default-on last-window preference and expose it in desktop Settings. Test migration, updates and independence from confirmation reminders.
- Honor the preference in the Windows host on last-window close; reuse current tray, exit, and unsaved-work paths. Test both settings and multiple windows.
- Name the engine PDF Studio Engine in its Windows version resource. Verify host/engine names and test installed close, reopen and quit using a disposable profile.
- Build and sign the installer, publish locally, install side by side and verify the Start menu target.

Delivered and verified on Windows on 2026-12-10. All 14 desktop/preference tests and 80 UI tests passed. The installed app restored the same host, engine, PDF page and unsaved draft. Both processes exited on confirmed quit. Canceling quit, independent windows and preference persistence across restarts passed. The Start menu target and both executable descriptions matched 0.1.119. Verified the installer against the locally published signed stable catalog.
