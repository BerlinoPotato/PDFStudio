# Configure the TAL SharePoint release folder

PDF Studio reads two files from the configured release folder using the signed-in user's delegated Microsoft Graph `Files.Read` permission. Publish the signed `stable-release.json` and the matching installer in that folder. Give release consumers read access and restrict publishing to release maintainers.

## Register PDF Studio for desktop sign-in

In Microsoft Entra, register PDF Studio for accounts in the TAL organizational directory. Under **Authentication**, add the **Mobile and desktop applications** platform with the custom redirect URI `http://localhost`. The system browser returns to MSAL's temporary loopback listener on the user's device. Add the Microsoft Graph delegated permission `Files.Read` and complete consent according to TAL policy. Record the Application (client) ID and Directory (tenant) ID for deployment. [Microsoft desktop registration instructions](https://learn.microsoft.com/en-us/entra/identity-platform/scenario-desktop-app-registration) · [MSAL Python interactive sign-in](https://learn.microsoft.com/en-us/entra/msal/python/getting-started/acquiring-tokens)

## Resolve the existing sharing link once

A TAL administrator with access to the folder can resolve its IDs in an approved Microsoft Graph administrative session. Microsoft's sharing-link lookup requires delegated `Files.ReadWrite` for that administrative tool. PDF Studio uses `Files.Read` with the resulting IDs. [Microsoft Graph sharing-link lookup](https://learn.microsoft.com/en-us/graph/api/shares-get?view=graph-rest-1.0) · [Download file contents](https://learn.microsoft.com/en-us/graph/api/driveitem-get-content?view=graph-rest-1.0)

1. In PowerShell, paste the original TAL folder link when prompted. Copy the resulting request into your approved Graph tool. Treat the generated request as private because it contains a reversible encoding of the link.

   ```powershell
   $folderLink = Read-Host 'TAL release folder sharing link'
   $encoded = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($folderLink))
   $shareId = 'u!' + $encoded.TrimEnd('=').Replace('/','_').Replace('+','-')
   "GET https://graph.microsoft.com/v1.0/shares/$shareId/driveItem"
   ```

2. Verify the returned item has a `folder` property and its `webUrl` identifies the intended TAL SharePoint release folder. Record `parentReference.driveId` and the folder's own `id`.
3. Under `HKEY_CURRENT_USER\Software\PDFStudio`, deploy these string values for the Windows user. The corresponding environment variables take precedence.

   | Registry string | Environment variable | Value |
   | --- | --- | --- |
   | EntraTenantId | PDFSTUDIO_ENTRA_TENANT_ID | TAL Entra tenant GUID |
   | EntraClientId | PDFSTUDIO_ENTRA_CLIENT_ID | Registered PDF Studio public client application GUID |
   | SharePointDriveId | PDFSTUDIO_SHAREPOINT_DRIVE_ID | Folder's parentReference.driveId |
   | SharePointFolderId | PDFSTUDIO_SHAREPOINT_FOLDER_ID | Folder's id |

4. With a user who has read access, open PDF Studio, select the SharePoint release source in Settings, sign in and check for updates. Confirm the expected signed release or current-version result. When deploying environment variables, relaunch PDF Studio to pick up the new process environment.

