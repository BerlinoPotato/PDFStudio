# Reader panel and Markdown text accents implementation plan

> For agentic workers: use superpowers:executing-plans or superpowers:subagent-driven-development. Check off each step after verification.

**Goal:** Deliver the approved sidebar toggle and two Markdown text accents in the next offline Windows build.

**Architecture:** Manage panel visibility in App for the life of the window. Style the iframe document and sectioned React reader consistently.

**Tech stack:** React, TypeScript, CSS, Python, Edge WebView2.
**Spec:** docs/superpowers/specs/2026-12-09-reader-panel-colors.html

## Global constraints

Build from formatted-paste commit bb23054 (0.1.112). Preserve the offline boundary, original source files, open sessions and formatted paste. Target the next unused version, 0.1.113.

## Review focus

Keyboard focus after collapse, hidden file actions, reader focus mode, open tabs and unsaved drafts, and palette parity across reader paths and color schemes.

## File panel

- [x] In tests/test_ui_interactions.mjs add a failing keyboard-driven toggle check. Compare available reading width, selected tab and draft content before and after. Switch modes while collapsed and verify the list returns on expansion. Check focus mode and the narrow layout.
- [x] In web/src/App.tsx and web/src/styles.css add an initially expanded panel with a top-mounted icon button, accessible action name, aria-expanded and a controlled list. Retain the document workspace and keep hidden actions outside keyboard navigation.
- [x] Run the focused UI check and review the diff.

## Markdown accents

- [x] Add focused assertions covering heading and strong colors in the framed and sectioned Markdown paths. Verify the baseline fails the approved color expectations.
- [x] Adjust heading and strong foregrounds in pdfstudio/source_formats.py and web/src/TextPreview.css. Use #1859a3 and #703764 on light backgrounds and verify legible dark counterparts. Exercise links, code, tables and formatted paste as regression controls.
- [x] Verify both rendering paths, theme contrast, and source-view continuity.

## Delivery

- [x] Use the existing bump tool once and run its check. Build the UI and standalone installer on the offline 0.1.112 lineage.
- [x] Review changes and smoke-test the packaged reader. Apply the update using the existing session-preserving delivery workflow. Report actual version, checks and package location.

Verified on 2026-12-09. 73 UI and formatted-paste tests and 22 source-format tests passed. Installed WebView2 checks exercised keyboard focus, desktop and narrow layouts, PDF focus mode, unsaved edits across modes, both themes, short and sectioned Markdown, source view and formatted paste. Setup updated the Start menu target and preserved the open 0.1.112 session.
