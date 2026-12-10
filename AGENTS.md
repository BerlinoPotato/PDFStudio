# PDF Studio project rules

- Release decision of 2 December 2026: keep 0.1.106 as the installed offline baseline. Skip the retired 0.1.107 review build. Deliver the next application change as 0.1.108 from the offline baseline, excluding the online-image branch. Verify the resulting version before packaging.

- Bump the application version for every delivered change set, including small fixes, UI edits and maintenance. Do not reuse a previously delivered version.
- Use the public format `major.minor.revision`, with exactly three digits in the revision, such as `0.1.002`.
- Run `python scripts/bump_version.py` once per change set. `pdfstudio/__init__.py` is the canonical version; the script synchronizes Python and npm package metadata using their normalized numeric form.
- Run `python scripts/bump_version.py --check` before handoff. Keep the version visible in small text on the landing page and other app views, using the version returned by the backend.
- Rebuild affected UI and standalone outputs before delivery. Preserve open user sessions when applying updates.
- Keep document processing on the device and preserve source files.
- Before implementation, present the plan and design together in one self-contained, offline HTML page. HTML is the only user-facing format for plan and design reviews. Share a direct link in chat and use the same page for revisions and approval.
- Lead with the decision to approve. Show the proposed interaction visually. When there is an existing workflow, let the reviewer compare Before and After using the same example and call out what changes. For a new feature, demonstrate the proposed flow. Use working controls for the decisions or interactions under review.
- On that page, include the implementation steps and how each change will be verified. Keep supporting detail expandable. Check the offline page and its controls before sharing. Preserve the project's existing approval, development and testing steps.
- Use the [reader panel and colors review](docs/superpowers/specs/2026-12-09-reader-panel-colors.html) as the preferred example. Lead with one decision and place working controls directly in a recognizable screen with realistic content. Keep implementation notes collapsed.
- For an existing app, start from a screenshot of the current screen using sample data or render the actual app components. Show the proposed change in that same screen, at its intended location and scale. Preserve the surrounding navigation, labels, and layout. Let me operate the control in context and see the result. Identify any simulated native or system dialog. Check the preview against the running app before sharing it.
