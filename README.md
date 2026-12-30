<div align="center">
  <img src="src/assets/portdock-icon.svg" alt="PortDock Logo" width="72" height="72" />
  <h1>PortDock</h1>
  <p><strong>A lightweight, local-first desktop release and mod manager for GitHub, GitLab, Codeberg, self-hosted Gitea/Forgejo, Modrinth, Hangar, and CurseForge.</strong></p>

  <p>
    <img src="https://img.shields.io/badge/Version-0.3.0-2b2d31" alt="Version 0.3.0" />
    <img src="https://img.shields.io/badge/Rust-2021-orange?logo=rust&amp;logoColor=white" alt="Rust 2021" />
    <img src="https://img.shields.io/badge/Tauri-v2-24C8DB?logo=tauri&amp;logoColor=white" alt="Tauri v2" />
    <img src="https://img.shields.io/badge/React-18-61DAFB?logo=react&amp;logoColor=black" alt="React 18" />
    <img src="https://img.shields.io/badge/TypeScript-5.7-3178C6?logo=typescript&amp;logoColor=white" alt="TypeScript 5.7" />
    <img src="https://img.shields.io/badge/Platform-Windows%2010%2F11-0078D6?logo=windows&amp;logoColor=white" alt="Windows 10/11" />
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

**PortDock** is a native Windows desktop utility built with **Rust** and **Tauri v2** for tracking software releases and Minecraft mods from a single interface. It lets you discover projects, monitor updates with conditional HTTP caching (`ETag` / `If-None-Match`), verify download integrity locally, extract archives safely with conflict backups, read sanitized documentation, and launch installed files directly.

All data stays locally on your machine with zero telemetry, no accounts, and no developer-operated backend servers.

## Screenshots

| Welcome | Add Repository | Release Details & Downloads |
| :---: | :---: | :---: |
| ![Welcome](docs/screenshots/welcome.png) | ![Add Repository](docs/screenshots/add-repo.png) | ![Release Details & Downloads](docs/screenshots/repo-detail.png) |

## Features

### Multi-Platform Release & Mod Tracking
- Unified `ReleaseProvider` backend supporting **GitHub**, **GitLab** (cloud and self-hosted), **Codeberg**, self-hosted **Gitea / Forgejo**, **Modrinth**, **Hangar**, and optional **CurseForge** (bring-your-own API key).
- Automatic URL parsing that detects provider, host, owner, and repository.
- Minecraft-specific release filtering by loader, game version, and release channel.
- Built-in no-extract protection for `.jar` and `.mrpack` archives, paired with smart destination folder routing.
- Conditional `ETag` / `If-None-Match` caching so `304 Not Modified` responses do not consume API rate limits.

### Explore & Online Search
- Built-in **Explore** view querying **GitHub**, **Modrinth**, **Hangar**, and **CurseForge** in parallel with in-memory response caching.
- Client-side sorting across **relevance**, **updated**, **popularity**, **downloads**, and **name** (ascending/descending).
- One-click addition from search results directly into your tracked library.

### Security & Integrity
- Streaming local **SHA-256** and **SHA-512** checksum verification against API-provided digests or sidecar checksum files, with a mismatch warning dialog before proceeding.
- Optional **VirusTotal API v3** pre-download asset scanning (BYOK) using a 24-hour local cache and hash-first lookup with URL scan fallback.
- Per-provider and custom-host personal access token configuration stored locally and redacted in debug logs.

### Native Desktop Experience
- Built with **Tauri v2**, **Rust**, **React 18**, and **TypeScript** with a custom frameless `TitleBar`.
- Minimalist **Home** dashboard and a collapsible, platform-grouped **Sidebar**.
- 2-column categorized, searchable **Settings** view with configurable polling intervals, theme presets (`Carbon`, `Neon`, `Emerald`, `Slate`), and live accent customization.
- Bilingual **English / Spanish** interface with a localized Windows **System Tray**, periodic background checks, native OS notifications, single-instance enforcement, and optional autostart (`--minimized`).
- Automatic CSS animation suspension when minimized to keep background CPU and GPU usage minimal.
- Asynchronous streaming downloads with live progress, speed metrics, and cancellation.
- Safe `.zip` extraction with Zip-Slip protection, redundant root-folder flattening, and conflict resolution (**Replace** or **Backup & Clean Install**).
- Contextual launch actions for installed executables and target folders.
- Integrated 3-tab project view (**Latest Release & Downloads**, **README** with sanitized GitHub Flavored Markdown rendering, and **Release History**).

### Privacy & License
- Local-first JSON persistence (`portdock_state.json`) in the OS app data directory.
- Zero telemetry, zero analytics, and zero account requirements. See [PRIVACY.md](PRIVACY.md).
- Released under the **MIT License**. See [LICENSE](LICENSE).

## Download & Installation

### Microsoft Store (Recommended on Windows)
Install PortDock directly from the Microsoft Store for automatic updates and clean packaging:

- [PortDock on Microsoft Store](https://apps.microsoft.com/detail/9P95XQBNQGJB)

### GitHub Releases
Download standalone Windows installers from the repository's Releases page:
- `.exe` (NSIS setup installer)
- `.msi` (Windows Installer package)

### Build from Source

#### Prerequisites
- [Node.js](https://nodejs.org/) v20+
- [Rust](https://www.rust-lang.org/tools/install) (stable toolchain)
- **Windows:** Visual Studio Build Tools (C++ workload) and WebView2 Runtime

#### Development
```bash
npm install
npm run tauri dev
```

#### Production Build
```bash
# Build native Windows installers (.msi / -setup.exe)
npm run tauri build

# Package MSIX for Microsoft Store (requires winapp CLI)
npm run pack:msix
```

## Tech Stack

- **Backend:** Rust (2021), Tauri v2, Tokio, `reqwest` (`rustls-tls`), `sha2`, `zip`, `rfd`, `serde`, `thiserror`, `chrono`
- **Frontend:** React 18, TypeScript 5.7, Vite 6, `lucide-react`, `react-markdown`, `remark-gfm`, `rehype-raw`, `rehype-sanitize`
- **Packaging:** Windows NSIS / MSI installers and Microsoft Store MSIX (`winapp` CLI)

## Architecture

```text
PortDock/
├── src/                        # React + TypeScript frontend
│   ├── api/tauri.ts            # Typed Tauri IPC wrappers
│   ├── components/             # TitleBar, Sidebar, HomeView, ExploreView, RepoDetail,
│   │                           # AssetRow, MarkdownViewer, SettingsView, Modals
│   ├── hooks/                  # useAppPause, useExitTransition, useToasts
│   ├── i18n/                   # English and Spanish dictionaries & error localization
│   ├── styles/                 # Modular CSS tokens (theme.css, app.css, animations.css)
│   ├── theme/                  # Theme presets, palettes & live CSS variable engine
│   ├── types/                  # Shared frontend TypeScript definitions
│   └── utils/                  # Provider parsing and label helpers
├── src-tauri/                  # Rust + Tauri v2 backend
│   └── src/
│       ├── providers/          # ReleaseProvider trait (github, gitea, gitlab,
│       │                       # modrinth, hangar, curseforge)
│       ├── search.rs           # Parallel online search, sorting & response cache
│       ├── checksum.rs         # Streaming SHA-256 / SHA-512 verification
│       ├── virustotal.rs       # Optional VirusTotal API v3 client & 24h local cache
│       ├── downloader.rs       # Streaming downloader with progress events & cancellation
│       ├── archive.rs          # Safe ZIP extraction, no-extract rules & backup manager
│       ├── background.rs       # Localized system tray, periodic ETag checks & notifications
│       ├── storage.rs          # Atomic JSON persistence (portdock_state.json)
│       └── commands.rs         # Tauri command handlers
├── docs/screenshots/           # README screenshots
├── msix/                       # Microsoft Store Package.appxmanifest template
└── scripts/pack-msix.ps1       # Automated MSIX validation & packaging script
```

## Privacy

PortDock collects no personal data or telemetry. All network requests go directly from your device to the repository hosts (and optionally VirusTotal) that you configure. Read the full policy in [PRIVACY.md](PRIVACY.md).

## License

This project is licensed under the **MIT License** — see the [LICENSE](LICENSE) file for details.
