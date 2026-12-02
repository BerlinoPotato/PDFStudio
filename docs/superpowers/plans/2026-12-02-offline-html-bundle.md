# Offline HTML bundle playback and version label

13:28 Bangkok start. Next checkpoint by 13:55. Reproduce with the supplied Line508 v12 file using a disposable copy. Keep all test data on the device.

- Verify the version duplication against 0.1.104, then retain the workspace footer as the only app version in embedded HTML reader, editor and preview.
- Trace the real document's loading sequence and test offline rendering and an interaction. Retain document isolation and existing local resource restrictions.
- Bump the version once per coherent change set. Verify metadata, rebuild the affected standalone and installer, and test the updated installed app. Preserve open sessions.

The 0.1.104 Windows reader reproduced the navigation failure and logged a content security policy block for a blob script. The separate duplicate-label probe failed on that release. Version 0.1.105 removed the nested reader/editor labels; both native regression runs passed. Version 0.1.106 adds script compatibility for the entry document of this bundle format. Native tests confirmed the original restrictions still apply to ordinary HTML. The copied prototype advanced from its introduction to the next screen on the candidate, and its original hash remained unchanged. Final packaging and installation are pending.
