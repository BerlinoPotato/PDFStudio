# Single file strip implementation plan
Approved review: docs/superpowers/specs/2026-12-10-folder-tabs-review.html.
- Add regression coverage for one shared strip, opening order and duplicate identity, tooltip and reduced-motion behavior, file actions, and keyboard switching.
- Replace the parallel sidebar and text navigator with the strip. Keep pending imports actionable, preserve modal and close safeguards, focus view, document position, drafts and native viewer bounds.
- Check external file dropping on the application shell and embedded surfaces while preserving internal drags.
- Build 0.1.115 from the offline 0.1.114 branch, review the integrated diff, run affected tests and exercise the packaged window with real files and local drops. Install alongside the existing window, verify the Start menu target and repeat acceptance.
