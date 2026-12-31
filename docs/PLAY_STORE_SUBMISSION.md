# Google Play Store Submission Checklist — SRN

This guide prepares **SRN — Web Audio Player** (`com.srn.musicplayer`) for Google Play Console upload so users can install SRN via Play Store without Android sideloading warnings (`Unrecognized app / Install unknown apps`).

## Important Pre-Submission Review Note

> Before paying the $25 Play Console fee, note that Google Play reviews apps that stream audio from third-party/unofficial sources (such as YouTube Music, Piped/Invidious, or JioSaavn). Play Review may ask for proof of licensing or streaming rights for third-party catalogs. If you only want private distribution for yourself/friends without commercial licensing, check Play Store policy first or consider hosting SRN as an HTTPS PWA.

---

## 1. Ready-Made Build Artifacts (GitHub Actions)

Every push to `main` runs `.github/workflows/build-apk.yml` and produces:
- **`SRN-release-aab`** — signed Android App Bundle (`app-release.aab`) for Google Play Console (30-day artifact retention)
- **`SRN-release-apk`** — signed release APK
- **`SRN-debug-apk`** — debug APK

Current Play-readiness settings:
- Package name / Application ID: `com.srn.musicplayer`
- `minSdkVersion`: `26` (Android 8.0+)
- `compileSdkVersion` / `targetSdkVersion`: `37`
- `versionCode`: auto-incremented via `github.run_number`
- Transport security: HTTPS-only (`usesCleartextTraffic="false"`, `allowMixedContent: false`, `MIXED_CONTENT_NEVER_ALLOW`)
- Signing: persistent release keystore via GitHub Actions Secrets (`ANDROID_KEYSTORE_*`)

---

## 2. Host Your Privacy Policy URL

`public/privacy-policy.html` is included in this repository (and copied into `dist/privacy-policy.html` on build).
Before submitting on Play Console, host it on a public HTTPS URL (for example via GitHub Pages or your web host):
- Example after deploying `dist/`: `https://<your-domain>/privacy-policy.html`
- Or enable **GitHub Pages** on your repo or host `public/privacy-policy.html` on a public HTTPS URL.

---

## 3. Store Listing Text (Copy-Paste Ready)

**App name (max 30 chars):**
```text
SRN - Audio Player
```

**Short description (max 80 chars):**
```text
Modern audio player with 10-band EQ, synced lyrics, smart queue & offline play.
```

**Full description (max 4,000 chars):**
```text
SRN is a sleek, glass-styled audio player designed for distraction-free listening on Android.

Key Features:
• Adaptive Audio Engine: 10-band equalizer presets, spatial wide mode, loudness normalization, and smooth Automix crossfades.
• Smart Queue & Discovery: Keeps your queue anchored to the song you started, avoids duplicate uploads, and learns from your skips and favorites on-device.
• Synced Lyrics & Sharing: Real-time LRC lyrics panel with lyric card sharing and support for local .lrc files.
• Offline & Local Library: Import local audio files from your device, organize playlists and folders, and cache tracks for offline playback.
• Background Playback & Controls: Persistent media notification, lock-screen controls, sleep timer, and home screen widget.
• Privacy-First Storage: Your playlists, stats, and preferences stay locally on your device, with optional end-to-end encrypted account vault backup. No ads or tracking SDKs.
```

**Category:** Music & Audio
**Contact email:** `harshitsaharan09@gmail.com`

---

## 4. Play Console Form Answers (Reference)

Verify every answer accurately against your deployed build before submitting:

- **Ads:** No, my app does not contain ads.
- **App access:** All core features work without mandatory login (local profile setup only).
- **Content rating (IARC):** Utility / Music player (note user-searched online music may contain explicit lyrics depending on songs chosen by the user).
- **Data Safety:**
  - **Ads / Analytics SDKs:** None.
  - **App activity / Listening history:** Stored locally on-device by default. If optional encrypted cloud vault backup is enabled, only AES-256-GCM ciphertext is transmitted over HTTPS.
  - **Email address (optional):** Used on-device to derive a PBKDF2-SHA-256 locator hash if the user enables synced account vault backup.
  - **Encryption in transit:** Yes (HTTPS-only enforced via `usesCleartextTraffic="false"`).
  - **Data deletion:** Users can clear local data / delete profiles inside the app or email the developer for optional cloud vault deletion. (Play Console also asks for a public web deletion-request URL if cloud accounts exist — you can link to the Privacy Policy section `#7` or a dedicated form.)
- **Foreground service declaration (`FOREGROUND_SERVICE_MEDIA_PLAYBACK`):**
  - Justification: Continuous audio playback with screen off and lock-screen/notification transport controls (`SrnMediaService`).
- **Media permissions (`READ_MEDIA_AUDIO`):**
  - Justification: Allows users to import and play local audio files stored on their device.

---

## 5. Required Graphic Assets to Prepare

Play Console requires these images before rollout:
- **App Icon:** `512 × 512` PNG (32-bit, no alpha transparency)
- **Feature Graphic:** `1024 × 500` PNG or JPG
- **Phone Screenshots:** At least 2 (recommended 4–6) screenshots (16:9 or 9:16, e.g., Home, Now Playing, Synced Lyrics, Queue, Equalizer)

---

## 6. Step-by-Step Upload (Internal Testing — Fastest Warning-Free Sharing)

1. Open the latest successful workflow run under **GitHub → Actions → Build SRN - Web Audio Player APK**.
2. Download the **`SRN-release-aab`** artifact and unzip it to get **`app-release.aab`**.
3. Sign in to **Google Play Console** → **Create app** (`SRN - Audio Player`, App, Free).
4. Complete the **App content** tasks (Privacy policy URL, Ads, App access, Content rating, Target audience, Data safety, Foreground service declaration).
5. Go to **Testing → Internal testing → Create new release**.
6. Enroll in **Play App Signing** (recommended: upload your existing release key or let Play manage app signing while using the GitHub Actions key as the upload key).
7. Upload **`app-release.aab`**, add release notes, and roll out the release.
8. Add testers' email addresses (or copy the **Internal testing link** / **Internal App Sharing** link) and share it — testers install straight from Play Store with **no sideloading/unknown-app warning**.
