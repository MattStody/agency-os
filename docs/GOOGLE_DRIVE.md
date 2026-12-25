# Google Drive setup (Client files)

Boldly OS reads and writes client folders in a **Shared Drive** as a **service account**: a robot
Google identity that belongs to Boldly's Google Cloud project, not to a person. Nothing depends on
anyone's personal Drive, and clients never need a Google account.

About 15 minutes, once.

## 1. Google Cloud: project, API, service account

1. Go to <https://console.cloud.google.com/> signed in with your Boldly Workspace account. Use the
   project you made for Google sign-in, or create one (e.g. "Boldly OS").
2. **APIs & Services → Library →** search **Google Drive API → Enable**.
3. **IAM & Admin → Service Accounts → Create service account.** Name it `boldly-os`. Skip the
   optional role and user steps. Copy its email (`boldly-os@<project>.iam.gserviceaccount.com`).
4. Open it → **Keys → Add key → Create new key → JSON.** A `.json` file downloads. Treat it like a
   password: don't email it or commit it, and delete the download once step 3 below is done.

If creating the key is blocked ("Service account key creation is disabled"), a Workspace admin
needs to relax the `iam.disableServiceAccountKeyCreation` organisation policy for this project.

## 2. Shared Drive

1. In Google Drive, create a Shared Drive, e.g. **Boldly clients** (or use an existing one).
2. **Manage members →** add the service account email as **Content manager**.
3. Inside it, one folder per client (e.g. `Harbourline Dental Group`). The app adds three subfolders
   when you link it: **Shared with client**, **From client**, **Approved**. Anything else in the client
   folder stays internal.

Workspace admins: if the Shared Drive blocks members outside the domain, allow it for this Shared
Drive. Service accounts count as external.

## 3. Vercel

Base64 the key so it fits in one line:

```bash
base64 -w0 boldly-os-key.json
```

(macOS: `base64 -i boldly-os-key.json`.) In Vercel → Project → Settings → Environment Variables, add
`GOOGLE_SERVICE_ACCOUNT_KEY` with that value for Production (and Preview if you want it there), then
redeploy.

## 4. Link each client

Boldly OS → client → **Settings → Google Drive** → paste the folder's link from the address bar →
**Link folder**. The client's **Files** page now shows their folders.

## How it behaves

- Clients see **Shared with client** (as "Shared with you"), **Approved**, and **From client** (as
  "Your uploads", where they can upload, up to 100 MB a file). Staff see the whole folder.
- Downloads are copied into private storage and served with a 10-minute link. Google Docs, Sheets
  and Slides download as PDF.
- When a client approves a clip or a Meta ad variant, the final file is copied into **Approved**.
  Failures are retried by the daily cron job.
- **Add from Drive** (Clip approvals and the Meta ad editor) pulls an image or video from the client
  folder straight into the approval (up to 200 MB; bigger files: download and upload directly).
- Unlinking a client in Settings never deletes anything in Drive.

## Local development

Set `DRIVE_DRIVER=memory` in `.env.local` to get a demo Drive tree (Harbourline and Escarpment are
linked by `npm run db:reset`, Northvale isn't). It resets when the server restarts. Uploads land in it
for the life of the server process.
