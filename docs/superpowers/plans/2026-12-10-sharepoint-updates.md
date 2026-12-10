# SharePoint updates implementation plan
Base 0.1.117, approved offline review in specs. Deliver 0.1.118.
- Authorize interactive Microsoft sign-in with tenant-specific public client configuration and delegated read access; verify success, cancel and denial without logging credentials.
- Address the admin-selected TAL folder through Graph; stage verified, bounded downloads and test response failures.
- Integrate both sources into the signed updater, migrate explicit folder selections and bind offers to the source. Test switched sources, catalog changes, checksum failure and native confirmation.
- Match Settings to the approved review. Verify working fallback, packaged source selection and installed version. Publish signed catalog locally and retain existing windows. Record any TAL prerequisites not available for live validation.

Delivered 0.1.118 locally. 54 backend/auth/transport tests and 79 UI checks passed. The genuine signed release was streamed and verified through a simulated Graph transport. Installed UI verified source persistence, setup guidance and local update checking. Two previous processes survived. Live authenticated TAL acceptance awaits IT deployment of the four settings and a permitted account.
