# Large text workspace and draft tabs
Approved review: docs/superpowers/specs/2026-12-09-text-tabs-review.html. Baseline 9fb4820. Start 12:39 Shanghai; next checkpoint before 13:09.
- [x] All import paths open original text directly. Test explicit PDF preparation, binary/encoding policies, maximum UTF-8 length and exact save.
- [x] Page source content and formatting at 64 MiB. Preserve Unicode offsets, Markdown companions and JSON lexical state. Verify first, middle and last content.
- [ ] Implement Markdown colors, tabbed drafts and timed notices. Cover selection, keyboard, cancel/save, file state and local-only rendering.
- [ ] Bump once, build standalone, independently review and verify isolated installed release. Preserve live sessions.

12:49 Shanghai. 153 affected backend/import/desktop/PDF tests passed. The 64 MiB boundary, source-only open, explicit preparation, Markdown companions and UTF-8 Save as have red/green coverage. The Edge large-draft probe edited the final section, rejected overflow and preserved the final UTF-8 bytes. Independent review found Markdown tab scroll restoration happening before content layout; the UI implementation and probe for that case are in progress. Final installer awaits the frozen build. Next checkpoint before 13:09.
