# Training Diary

A minimalist, mobile-first **Training Diary PWA** designed for calm note-taking after group training sessions, private lessons, and permanent fencing movement study—set in **Avenir** throughout, with offline-first caching and Private GitHub Gist cross-device sync.

**Live App:** [https://angrypndas.github.io/training-diary/](https://angrypndas.github.io/training-diary/)

## Features

- **Diary & Permanent Movements Tabs** — Keep chronological session entries in **Diary** and evergreen technique/footwork/bladework references in **Movements**.
- **Pinning Across Both Tabs** — Pin key entries or core fencing movements to the top of either tab (from cards, the composer, or inside the reader).
- **Session & Focus Filters** — Filter Diary entries by **All / Group / Private** and **All Types / Fencing Feedback / Thoughts**, or filter Movements by **All / Pinned**.
- **Rich Text Formatting & Insert Table** — Format notes with headings, **bold**, *italic*, underline, bullet lists, numbered lists, checklists, blockquotes, live **Write / Preview**, and an interactive **Insert Table** builder.
- **Instant Search** — Full-text search across titles, notes, tables, dates, and categories with match highlighting (`/` shortcut on desktop).
- **Compact vs. Full-Text Reading Mode** — Switch between scannable 2-line previews and full formatted inline reading.
- **Distraction-Free Reader** — Full-screen editorial reader with **Newer / Older** (or **Previous / Next**) navigation, keyboard arrow keys (`←` / `→`), and horizontal touch swipe support.
- **Light / Dark Mode** — **Warm Paper** (`#F7F4EE`) and **Warm Charcoal** (`#171614`) palettes set in **Avenir** throughout.
- **Offline PWA** — Service Worker precaches the app shell and icons for seamless offline journaling and home-screen installation on iOS & Android.
- **Private GitHub Gist Sync** — Cross-device synchronization using a secret Gist (`training-diary-data.json`) under your own GitHub account, with auto-discovery, auto-creation, and tombstone-aware Last-Write-Wins merging.

## Cross-Device Sync Setup

1. Tap the **Cloud** icon in the top bar.
2. Generate a Classic GitHub Personal Access Token with **only the `gist` scope** (and **No expiration** if preferred).
3. Paste the token and tap **Connect & Sync**.
   - If a secret Gist containing `training-diary-data.json` already exists on your account, Training Diary automatically discovers and merges it.
   - Otherwise, it automatically creates a new private Gist for you.
4. Connect on your phone, tablet, or laptop to keep diary entries, permanent movements, pins, and tables synced everywhere.
