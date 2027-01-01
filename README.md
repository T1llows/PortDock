<div align="center">
  <img src="src/assets/portdock-icon.svg" alt="PortDock Logo" width="72" height="72" />
  <h1>PortDock</h1>
  <p><strong>A lightweight, local-first cross-platform release and mod manager for Windows and Android.</strong></p>

  <p>
    <img src="https://img.shields.io/badge/Version-0.4.0-2b2d31" alt="Version 0.4.0" />
    <img src="https://img.shields.io/badge/Rust-2021-orange?logo=rust&amp;logoColor=white" alt="Rust 2021" />
    <img src="https://img.shields.io/badge/Tauri-v2-24C8DB?logo=tauri&amp;logoColor=white" alt="Tauri v2" />
    <img src="https://img.shields.io/badge/React-18-61DAFB?logo=react&amp;logoColor=black" alt="React 18" />
    <img src="https://img.shields.io/badge/TypeScript-5.7-3178C6?logo=typescript&amp;logoColor=white" alt="TypeScript 5.7" />
    <img src="https://img.shields.io/badge/Platforms-Windows%20%7C%20Android-0078D6" alt="Windows and Android" />
    <img src="https://img.shields.io/badge/License-MIT-green" alt="License MIT" />
  </p>

  <p>
    <a href="https://apps.microsoft.com/detail/9P95XQBNQGJB">
      <img src="https://img.shields.io/badge/Get%20it%20from-Microsoft%20Store-0067B8?style=for-the-badge&amp;logo=microsoft&amp;logoColor=white" alt="Get PortDock from Microsoft Store" />
    </a>
  </p>
</div>

---

## Overview

**PortDock** is an open-source release and mod manager built with **Rust**, **Tauri v2**, **React 18**, and **TypeScript** for **Windows** and **Android**. Track software releases and Minecraft mods from a single interface, search across multiple platforms, verify download integrity locally, compare release notes side by side, and optionally sync your repository list between desktop and mobile using a private GitHub Gist.

PortDock is local-first by default: zero telemetry, no mandatory accounts, and no developer-operated backend servers.

## Screenshots

| Welcome | Add Repository | Release Details & Downloads |
| :---: | :---: | :---: |
| ![Welcome](docs/screenshots/welcome.png) | ![Add Repository](docs/screenshots/add-repo.png) | ![Release Details & Downloads](docs/screenshots/repo-detail.png) |

## Features

### Cross-Platform: Windows & Android
- **Windows desktop:** Custom frameless `TitleBar`, localized System Tray, periodic background checks, native OS notifications, single-instance enforcement, optional autostart (`--minimized`), and MSIX / NSIS / MSI packaging.
- **Android mobile:** Native responsive UI with bottom navigation, compact top bar, landscape layout support, adaptive icon, automatic `.apk` asset prioritization, and direct downloads to `Download/PortDock` via standard Android storage / `MediaStore` APIs.
- Automatic CSS animation suspension when hidden or backgrounded to minimize CPU and GPU usage.

### Optional Cross-Device Cloud Sync
- Opt-in **GitHub OAuth Device Flow** (`gist` and `read:user` scopes) syncing your library between Windows and Android via a single **private GitHub Gist** (`portdock_sync.json`) owned by your own account.
- Syncs only portable repository metadata (provider, URL, custom host, alias, display order, mod/loader/channel filters, and deletion timestamps).
- **Never** uploads local paths, installed versions, personal access tokens, custom host tokens, VirusTotal API keys, or scan caches.
- Quick conditional cloud sync icon button in the Repositories toolbar (shown only when a sync account is connected).
- Works 100% locally and offline without connecting an account.

### Multi-Platform Tracking & Discovery
- Unified `ReleaseProvider` backend supporting **GitHub**, **GitLab** (cloud and self-hosted), **Codeberg**, self-hosted **Gitea / Forgejo**, **Modrinth**, **Hangar**, and optional **CurseForge** (BYOK).
- Automatic URL parsing to detect provider, host, owner, and repository.
- Built-in **Explore** view with parallel multi-provider search, response caching, and client-side sorting (**relevance**, **updated**, **popularity**, **downloads**, and **name**).
- Minecraft-specific release filtering by loader, game version, and release channel, plus no-extract protection for `.jar`, `.mrpack`, and `.apk` packages.
- Conditional `ETag` / `If-None-Match` caching so `304 Not Modified` responses do not consume API rate limits.

### Release Management & UX
- Drag-and-drop reordering on desktop and dedicated touch reorder mode with quick status filters (**All**, **Updates**, **Up to date**) on mobile.
- Built-in **Release Comparator** to diff release notes locally between any two versions.
- Collapsible **Available Updates** card on **Home** (collapsed by default) to keep the dashboard compact.
- Asynchronous streaming downloads with live progress, speed metrics, and cancellation.
- Safe `.zip` extraction with Zip-Slip protection, redundant root-folder flattening, and conflict handling (**Replace** or **Backup & Clean Install**).
- Integrated 3-tab project view (**Latest Release & Downloads**, **README** with sanitized GFM rendering, and **Release History**).
- Bilingual **English / Spanish** interface, 2-column searchable **Settings**, theme presets (`Carbon`, `Neon`, `Emerald`, `Slate`), and live accent color customization.

### Security & Privacy
- Local streaming **SHA-256** and **SHA-512** checksum verification against API digests or sidecar checksum files, with a mismatch warning modal before installation.
- Optional **VirusTotal API v3** pre-download asset scanning (BYOK) with hash-first lookup, URL fallback, and a 24-hour local cache.
- Local-first JSON persistence (`portdock_state.json`) with per-provider/custom-host token isolation and redaction in debug logs.
- Zero telemetry, zero analytics, and zero developer servers. See [PRIVACY.md](PRIVACY.md).

## Download & Install

### Microsoft Store (Windows)
Install PortDock on Windows with automatic updates and clean MSIX packaging:

- [PortDock on Microsoft Store](https://apps.microsoft.com/detail/9P95XQBNQGJB)

### GitHub Releases (Windows & Android)
Download standalone release artifacts from the repository's Releases page:
- **Windows:** `.exe` (NSIS setup installer) and `.msi` (Windows Installer package)
- **Android:** signed `arm64-v8a` `.apk` (`PortDock_0.4.0_arm64.apk`)

### Build from Source

#### Prerequisites
- [Node.js](https://nodejs.org/) v20+
- [Rust](https://www.rust-lang.org/tools/install) (stable toolchain)
- **Windows:** Visual Studio Build Tools (C++ workload) and WebView2 Runtime
- **Android:** JDK 17, Android SDK (`compileSdk 36`, `targetSdk 35`), Android NDK, and Rust target `aarch64-linux-android`

#### Development
```bash
npm install
npm run tauri dev
```

#### Production Builds
```bash
# Windows installers (.msi / -setup.exe)
npm run tauri build

# Signed Android arm64 APK (outputs to dist-android/)
npm run build:apk

# Microsoft Store MSIX package (requires winapp CLI)
npm run pack:msix
```

## Tech Stack

- **Backend:** Rust (2021), Tauri v2, Tokio, `reqwest` (`rustls-tls`), `sha2`, `zip`, `serde`, `thiserror`, `chrono` (plus desktop-only `rfd`, `tray-icon`, `autostart`, `single-instance`)
- **Frontend:** React 18, TypeScript 5.7, Vite 6, `lucide-react`, `react-markdown`, `remark-gfm`, `rehype-raw`, `rehype-sanitize`
- **Mobile:** Tauri v2 Android + Kotlin helper (`MediaStore` downloads to `Download/PortDock`)
- **Packaging:** Windows NSIS / MSI, Microsoft Store MSIX (`winapp` CLI), and signed Android `arm64-v8a` APK

## Architecture

```text
PortDock/
├── src/                        # React + TypeScript frontend
│   ├── api/tauri.ts            # Typed Tauri IPC wrappers
│   ├── components/             # TitleBar, MobileTopBar, MobileBottomNav, Sidebar,
│   │                           # HomeView, ExploreView, RepoDetail, AssetRow,
│   │                           # ReleaseCompareModal, MarkdownViewer, SettingsView, Modals
│   ├── hooks/                  # usePlatform, useAppPause, useExitTransition, useToasts
│   ├── i18n/                   # English and Spanish dictionaries & error localization
│   ├── styles/                 # theme.css, app.css, animations.css, mobile.css
│   ├── theme/                  # Theme presets, palettes & live CSS variable engine
│   ├── types/                  # Shared frontend TypeScript definitions
│   └── utils/                  # Provider parsing, grouping & release diff helpers
├── src-tauri/                  # Rust + Tauri v2 backend
│   ├── src/
│   │   ├── providers/          # ReleaseProvider trait (github, gitea, gitlab,
│   │   │                       # modrinth, hangar, curseforge)
│   │   ├── sync.rs             # Optional GitHub Device Flow & private Gist sync
│   │   ├── search.rs           # Parallel online search, sorting & response cache
│   │   ├── checksum.rs         # Streaming SHA-256 / SHA-512 verification
│   │   ├── virustotal.rs       # Optional VirusTotal API v3 client & 24h local cache
│   │   ├── downloader.rs       # Streaming downloader with Android MediaStore support
│   │   ├── archive.rs          # Safe ZIP extraction, no-extract rules & backup manager
│   │   ├── background.rs       # Desktop tray, periodic ETag checks & notifications
│   │   ├── storage.rs          # Atomic JSON persistence (portdock_state.json)
│   │   └── commands.rs         # Tauri command handlers
│   └── gen/android/            # Android native project & PublicDownloads Kotlin helper
├── docs/screenshots/           # README screenshots
├── msix/                       # Microsoft Store Package.appxmanifest template
└── scripts/                    # build-android.ps1 and pack-msix.ps1
```

## Privacy

PortDock collects no personal data or telemetry. All network requests go directly from your device to the services you configure. Connecting a GitHub account for cross-device sync is completely optional and uses only a private Gist in your own account. Read the full policy in [PRIVACY.md](PRIVACY.md).

## License

This project is licensed under the **MIT License** — see the [LICENSE](LICENSE) file for details.
