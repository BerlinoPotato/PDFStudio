# Interactive HTML in PDFStudio

## Opening a document

A Windows desktop user drops an HTML or HTM file of any name. Open that exact file in place with its own directory as the initial resource root. Use a native OS drop path. Browser file inputs provide bytes and cannot establish that desktop permission. Browser-only sessions retain static import and explain the desktop option. Preserve mixed drops, existing imports and the static PDF preparation workflow.

## Approaches considered

The existing sanitized preview provides static reading and PDF output but removes JavaScript. Importing a folder before viewing would preserve relative paths but makes users select a project and copy media. The selected approach uses an isolated read-only viewer for the original path, with a working copy created on Edit.

## Playback

Give each project its own web origin and isolated WebView2 context, separate from the Studio UI, credentials and native messaging. Serve approved local files on demand, preserving their relative URL hierarchy, content types and media range requests. Project-root links start from the entry directory by default. Support local scripts, styles, images, nested pages, media and bundled htmx GET fragments. Keep internet, loopback services, native launches, writes, file pickers and device permissions unavailable to page code. Online and server-generated features may require unavailable services. Durable per-project quiz progress is deferred.

Resolve actual filesystem targets before use, including Windows junctions. Confine access to approved locations. For a referenced sibling directory outside the initial root, show the folder and requested asset in trusted Studio UI. Grant read access to that folder for this document session only. Offer Locate file for a moved asset and remember its mapping for the session. Show resource errors without interrupting unaffected content. Stop playback and release permissions when the document closes.

## Editing and saving

Edit opens a native destination prompt. A standalone document becomes a new HTML file. For a project, show the proposed source folders, size and destination before copying. Copy the confirmed project tree with its relative paths, including assets loaded only after interaction. If the entry is in a broad or unrelated folder, let the user choose the project boundary at copy time. Reject overlapping source and destination trees and collisions. Keep the original available if copying fails or is canceled.

Use a script-disabled editing surface with identifiable source elements. Apply changes narrowly to the source in the working copy so scripts, comments, unrelated markup and links survive. Support text, bold, italic, lists, headings, text size, text and background colors, and insertion of a rounded pill with editable text. Reorder blocks within their flow container. Move positioned slide objects within their positioning container. Provide keyboard move controls and undo/redo. Preview runs the current working revision in isolation. Prompt about unsaved edits when closing.

For text and background independently, offer named presets, a freeform color map, and exact six-digit hex entry. Preview the selected color on the element.

For local htmx fragments, record the originating resource and map an editable element back to its source before applying an edit. Label the target filename. Generated content with ambiguous ownership is view-only. Save writes to the selected working copy, detects external changes, and protects the last saved revision on failure. Reopen the entry file to verify persistence.

## Delivery and acceptance

Implement in coherent increments, beginning with desktop playback, followed by source-backed editing and fragment editing. Use an offline fixture whose entry is named Training Brief.htm, with nested assets, a sibling grant, media and bundled htmx. Verify native drop, playback and seeking, on-demand fragments, missing resources and isolation on the packaged desktop app. Verify edits, pills, color and size, flow and slide moves, undo, save/reopen, cancellation, and unchanged source files. Check existing PDF and mixed-drop behavior and browser static import. Follow the project version and release process for each delivered application increment. Exact toolbar placement and internal module boundaries are implementation choices.
