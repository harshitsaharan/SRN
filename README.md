# SRN — Web Audio Player

A modern, cross-platform music player for Web, PWA, and Android built with React, TypeScript, Web Audio DSP, and Capacitor.

## Features

- **Adaptive Audio Engine**: Multi-band equalizer presets, spatial audio enhancement, loudness normalization, and smooth track transitions.
- **Smart Queue & Discovery**: Context-aware playback queues, personalized mixes, rewind stats, and synced lyrics support.
- **Offline & Local Library**: Import local audio and `.lrc` lyrics files, manage playlists, and cache tracks for offline listening.
- **Cross-Platform Experience**: Responsive Liquid & Frosted Glass UI for desktop/mobile browsers, installable PWA, and native Android playback controls.

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS
- **Audio & Storage**: Web Audio API, IndexedDB, LocalStorage
- **Mobile**: Capacitor (Android)

## Getting Started

### Prerequisites

- Node.js 20+ and npm

### Installation & Development

```bash
npm install
npm run dev
```

The development server runs at `http://localhost:3000`.

### Available Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the local Vite development server |
| `npm run build` | Type-check and build production assets to `dist/` |
| `npm run preview` | Preview the production build locally |
| `npm run lint` | Run TypeScript type checking (`tsc --noEmit`) |
| `npm test` | Run the unit test suite |

## Android Build

```bash
npm run build
npx cap sync android
```

Open the `android/` directory in Android Studio or build using the Gradle wrapper inside `android/` to generate an APK.
