# PDF Studio project rules

- Release decision of 2 December 2026: keep 0.1.106 as the installed offline baseline. Skip the retired 0.1.107 review build. Deliver the next application change as 0.1.108 from the offline baseline, excluding the online-image branch. Verify the resulting version before packaging.

- Bump the application version for every delivered change set, including small fixes, UI edits and maintenance. Do not reuse a previously delivered version.
- Use the public format `major.minor.revision`, with exactly three digits in the revision, such as `0.1.002`.
- Run `python scripts/bump_version.py` once per change set. `pdfstudio/__init__.py` is the canonical version; the script synchronizes Python and npm package metadata using their normalized numeric form.
- Run `python scripts/bump_version.py --check` before handoff. Keep the version visible in small text on the landing page and other app views, using the version returned by the backend.
- Rebuild affected UI and standalone outputs before delivery. Preserve open user sessions when applying updates.
- Keep document processing on the device and preserve source files.
- Present designs for approval as self-contained interactive HTML. Lead with the decisions, illustrate the proposed behavior, and put supporting details beneath each key point. Link the HTML review directly in chat.
