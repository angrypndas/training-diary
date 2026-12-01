# Training Diary

A minimalist, mobile-first **Training Diary PWA** designed for calm note-taking after group training sessions and private lessons—built with zero dependencies, offline-first caching, and Private GitHub Gist cross-device sync.

**Live App:** [https://angrypndas.github.io/training-diary/](https://angrypndas.github.io/training-diary/)

## Features

- **Group Training vs. Private Lesson** — Quick segmented toggle with distinct earthy visual badges.
- **Date & Free-Form Notes** — Frictionless diary composer with date picker, word counter, and `⌘/Ctrl + Enter` save shortcut.
- **All / Group / Private Filters** — Instant category filtering with live entry counts.
- **Instant Search** — Full-text search across notes, dates, and session types with match highlighting (`/` shortcut on desktop).
- **Compact vs. Full-Text Reading Mode** — Switch between scannable 2-line previews and full inline reading.
- **Distraction-Free Reader** — Full-screen editorial reader with **Newer / Older** navigation, keyboard arrow keys (`←` / `→`), and horizontal touch swipe support.
- **Light / Dark Mode** — **Warm Paper** (`#F7F4EE`) and **Warm Charcoal** (`#171614`) palettes with subtle surface grain and synchronized browser status bar color.
- **Aa Typography Switcher** — Choose between **Newsreader** (editorial serif), **Plus Jakarta Sans** (modern sans), and **JetBrains Mono** (logbook mono).
- **Offline PWA** — Service Worker precaches the app shell, icons, and fonts for seamless offline journaling and home-screen installation on iOS & Android.
- **Private GitHub Gist Sync** — Cross-device synchronization using a secret Gist (`training-diary-data.json`) under your own GitHub account, with auto-discovery, auto-creation, and tombstone-aware Last-Write-Wins merging.

## Cross-Device Sync Setup

1. Tap the **Cloud** icon in the top bar.
2. Generate a GitHub Personal Access Token with the **`gist`** scope.
3. Paste the token and tap **Connect & Sync**.
   - If a secret Gist containing `training-diary-data.json` already exists on your account, Training Diary automatically discovers and merges it.
   - Otherwise, it automatically creates a new private Gist for you.
4. Repeat with the same token on your phone, tablet, or laptop to keep entries synced everywhere.

Your token is stored strictly in your browser's `localStorage` and communicates only with `https://api.github.com`.

## Install as a Home-Screen App

- **iOS (Safari):** Open the app URL → tap **Share** → **Add to Home Screen**.
- **Android (Chrome):** Open the app URL → tap **Menu (⋮)** → **Install app** / **Add to Home screen**.
