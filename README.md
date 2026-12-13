# SwipeSweep

**100% client-side photo triage, compression, and cloud backup PWA.**  
No backend, no database, no analytics, no telemetry. Photos stay on your device in IndexedDB until you explicitly upload kept shots to your own cloud drive.

## Features
- **Import & IndexedDB Persistence:** Supports JPEG, PNG, WebP, AVIF, and HEIC (`createImageBitmap` native decode first, `heic-to` fallback), generates 400px thumbnails, calls `navigator.storage.persist()`, and saves thumbnails-only on iOS Safari.
- **60 fps Swipe Triage:** Drag left to mark for deletion, right to keep (`±8deg` tilt, rose/emerald tint overlays, keyboard arrows, 20-step Undo stack, next-2 full-res preloading).
- **Virtualized Review Grid:** Two-column Keep / Delete review with un-swipe support built to handle 500+ photos smoothly.
- **Web Worker Compression Pool:** Up to 4 workers (`Math.min(hardwareConcurrency, 4)`), serial decode per worker, max 2 `ImageBitmap` objects in memory at once, `bitmap.close()` in `finally`, WebP preference with JPEG fallback and PNG transparency preservation, EXIF strip toggle, orientation preservation, and animated before/after size comparison.
- **Cloud Backup (OAuth 2.0 PKCE):** Direct browser uploads to `SwipeSweep/YYYY-MM-DD/` on Google Drive (`15 GB` free), OneDrive (`5 GB` free), or Dropbox (`2 GB` free) with free-limit status badges, concurrency 3, `Retry-After` handling on HTTP 429, and automatic offline pause/resume.
- **Manual Deletion Checklist:** Copyable filename list, platform deletion steps, and downloadable `.txt` checklist.

## Local Development

```bash
npm install
npm run dev
```

Run tests, linting, and production build:

```bash
npm test
npm run lint
npm run build
```

## OAuth 2.0 PKCE Setup (No Client Secrets Required)

Create a `.env.local` file (never commit secrets) or enter your Client IDs directly inside the Upload screen's **OAuth Client ID Settings (PKCE)** drawer:

```env
VITE_GOOGLE_CLIENT_ID=your-google-oauth-client-id.apps.googleusercontent.com
VITE_GOOGLE_API_KEY=your-google-api-key-for-shared-folder-picker
VITE_DROPBOX_CLIENT_ID=your-dropbox-app-key
VITE_ONEDRIVE_CLIENT_ID=your-microsoft-entra-application-client-id
```

Set the redirect URI in every provider to your exact app origin (e.g., `http://localhost:5173` for local dev and `https://your-site.pages.dev` for production):

### 1. Google Drive (`drive.file` + optional Shared Folder Picker)
1. Open [Google Cloud Console](https://console.cloud.google.com/) → **APIs & Services → Library** and enable **Google Drive API**.
2. *(Optional, for **Pick Shared Folder**)* Also enable **Google Picker API**, then go to **Credentials → Create Credentials → API key**, restrict it by HTTP referrer (`http://localhost:5173/*`, `https://your-site.pages.dev/*`, `https://docs.google.com/*`), and set `VITE_GOOGLE_API_KEY`.
3. Configure **OAuth consent screen** (External or Internal) and add scope `https://www.googleapis.com/auth/drive.file`.
4. Create **Credentials → OAuth client ID → Web application**.
5. Add your app origin under **Authorized JavaScript origins** and **Authorized redirect URIs**.
6. Copy the Client ID into `VITE_GOOGLE_CLIENT_ID`.

### 2. Dropbox (`files.content.write`, `files.content.read`, optional `sharing.write`, `sharing.read`)
1. Open [Dropbox App Console](https://www.dropbox.com/developers/apps) → **Create app** (**Scoped access**, **Full Dropbox** if you want shared folders & member permissions, or **App folder** for private backup only).
2. Under **Permissions**, enable `files.content.write` and `files.content.read` (and `sharing.write` + `sharing.read` for shared folder collaboration).
3. Under **Settings → OAuth 2 → Redirect URIs**, add your app origin (`http://localhost:5173`, `https://your-site.pages.dev`).
4. Copy the **App key** (do **not** use the App secret — SwipeSweep uses PKCE) into `VITE_DROPBOX_CLIENT_ID`.

### 3. OneDrive (`Files.ReadWrite.AppFolder`)
1. Open [Microsoft Entra Admin Center](https://entra.microsoft.com/) → **App registrations → New registration**.
2. Set supported account types to **Accounts in any organizational directory and personal Microsoft accounts**.
3. Under **Authentication → Add a platform → Single-page application (SPA)**, add your app origin as a Redirect URI.
4. Under **API permissions**, add Microsoft Graph delegated permission `Files.ReadWrite.AppFolder`.
5. Copy the **Application (client) ID** into `VITE_ONEDRIVE_CLIENT_ID`.

## Deploying to Cloudflare Pages

1. Push the repository to GitHub/GitLab (or deploy directly via Wrangler).
2. In **Cloudflare Dashboard → Workers & Pages → Create → Pages → Connect to Git**:
   - **Framework preset:** `Vite`
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
3. Under **Settings → Environment variables** (Production & Preview), add `VITE_GOOGLE_CLIENT_ID`, `VITE_DROPBOX_CLIENT_ID`, and `VITE_ONEDRIVE_CLIENT_ID`.
4. Add your `https://<project>.pages.dev` origin (and custom domain, if any) to each provider's OAuth redirect URIs.
5. Note: SwipeSweep uses client-side state only, so no server routes, KV namespaces, or Cloudflare Functions are required.
