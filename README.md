<div align="center">
  <img src="src/assets/portdock-icon.svg" alt="PortDock Logo" width="72" height="72" />
  <h1>PortDock</h1>
  <p><strong>A lightweight, native desktop release manager for GitHub, GitLab, Codeberg, and self-hosted Gitea/Forgejo repositories.</strong></p>

  <p>
    <img src="https://img.shields.io/badge/Rust-2021-orange?logo=rust&amp;logoColor=white" alt="Rust" />
    <img src="https://img.shields.io/badge/Tauri-v2-24C8DB?logo=tauri&amp;logoColor=white" alt="Tauri v2" />
    <img src="https://img.shields.io/badge/React-18-61DAFB?logo=react&amp;logoColor=black" alt="React 18" />
    <img src="https://img.shields.io/badge/TypeScript-5.7-3178C6?logo=typescript&amp;logoColor=white" alt="TypeScript" />
    <img src="https://img.shields.io/badge/Platform-Windows%2010%2F11-0078D6?logo=windows&amp;logoColor=white" alt="Windows" />
    <img src="https://img.shields.io/badge/Microsoft%20Store-Coming%20Soon-2b2d31?logo=microsoft&amp;logoColor=white" alt="Microsoft Store" />
    <img src="https://img.shields.io/badge/License-MIT-green" alt="License MIT" />
  </p>
</div>

---

## Overview

**PortDock** is a fast, privacy-first desktop utility built with **Rust** and **Tauri v2** that lets you track software releases, read documentation, download assets in streaming mode, extract archives safely, manage version backups, and launch installed executables from a single clean interface.

Instead of polling blindly or relying on heavy browser runtimes, PortDock uses conditional HTTP requests (`ETag` / `If-None-Match`) to stay within API rate limits and pauses UI animations automatically when minimized to the System Tray.

## Screenshots

| Welcome | Add Repository | Release Details & Downloads |
| :---: | :---: | :---: |
| ![Welcome](docs/screenshots/welcome.png) | ![Add Repository](docs/screenshots/add-repo.png) | ![Release Details & Downloads](docs/screenshots/repo-detail.png) |

## Features

- **Multi-Provider Architecture (`ReleaseProvider`):**
  - Native support for **GitHub**, **GitLab** (cloud & self-hosted), **Codeberg**, and self-hosted **Gitea / Forgejo** instances.
  - Smart URL parser that automatically detects the provider, host, owner, and repository.
  - Conditional `ETag` / `If-None-Match` caching (`304 Not Modified` responses do not consume rate limits).
- **Streaming Downloads, Safe Extraction & Backups:**
  - Asynchronous streaming downloads (`reqwest` + `futures-util`) with live progress, speed metrics, and instant cancellation.
  - Optional automatic `.zip` extraction with **Zip-Slip protection** and redundant root-folder flattening.
  - Conflict resolution dialog offering **Replace** or **Backup & Clean Install**, plus custom per-repository destination folders and executable launching.
- **Integrated Documentation Viewer:**
  - Clean 3-tab layout per repository: **Latest Release & Downloads**, **README** (cached locally with `ETag`), and **Release History**.
  - Sanitized GitHub Flavored Markdown rendering (`react-markdown`, `remark-gfm`, `rehype-sanitize`) with relative image URL resolution.
- **Optional VirusTotal API v3 Scanning (BYOK):**
  - Pre-download asset security checks using your own free VirusTotal API key (24-hour local cache, hash-first lookup with URL scan fallback).
- **Lightweight System Tray Mode:**
  - Minimize or close to tray, configurable background polling intervals, native OS notifications for new releases, single-instance enforcement, and optional autostart (`--minimized`).
  - Automatic `.app-paused` CSS suspension when hidden to keep background CPU/GPU usage near zero.
- **Modular Native Desktop UI:**
  - Restraint-focused dark interface built on pure CSS design tokens (`Carbon`, `Neon`, `Emerald`, `Slate` presets + live custom accent pickers) and first-run onboarding.
- **100% Local & Privacy-First:**
  - Zero telemetry, zero accounts, and zero developer servers. All state and optional tokens stay locally on your device (`portdock_state.json`). See [PRIVACY.md](PRIVACY.md).

## Tech Stack

- **Backend:** Rust (2021), Tauri v2, Tokio, `reqwest` (`rustls-tls`), `zip`, `rfd`, `serde`, `thiserror`, `chrono`
- **Frontend:** React 18, TypeScript 5.7, Vite 6, `lucide-react`, `react-markdown`, `remark-gfm`, `rehype-sanitize`
- **Packaging:** Windows NSIS / MSI installers and Microsoft Store MSIX (`winapp` CLI)

## Architecture

```text
PortDock/
├── src/                        # React + TypeScript frontend
│   ├── api/tauri.ts            # Typed Tauri IPC wrappers
│   ├── components/             # Sidebar, RepoDetail, AssetRow, MarkdownViewer, Settings, Modals
│   ├── hooks/                  # useAppPause, useExitTransition, useToasts
│   ├── styles/                 # Modular CSS tokens (theme.css, app.css, animations.css)
│   └── theme/                  # Theme presets, palettes & live CSS variable engine
├── src-tauri/                  # Rust + Tauri v2 backend
│   └── src/
│       ├── providers/          # ReleaseProvider trait (github.rs, gitea.rs, gitlab.rs)
│       ├── downloader.rs       # Streaming downloader with progress events & cancellation
│       ├── archive.rs          # Safe ZIP extraction & backup manager
│       ├── background.rs       # System tray, periodic ETag checker & native notifications
│       ├── virustotal.rs       # Optional VirusTotal API v3 client & 24h local cache
│       ├── storage.rs          # Atomic JSON persistence in OS app data directory
│       └── commands.rs         # Tauri command handlers
├── msix/                       # Microsoft Store Package.appxmanifest template
└── scripts/pack-msix.ps1       # Automated MSIX validation & packaging script
```

## Building from Source

### Prerequisites

- [Node.js](https://nodejs.org/) (v20+)
- [Rust](https://www.rust-lang.org/tools/install) (stable toolchain)
- **Windows:** Visual Studio Build Tools (C++ workload) & WebView2 Runtime

### Development

```bash
npm install
npm run tauri dev
```

### Production Build

```bash
# Build native installers (.msi / -setup.exe)
npm run tauri build

# Package MSIX for Microsoft Store (requires winapp CLI)
npm run pack:msix
```

## Privacy

PortDock collects no personal data or telemetry. All network requests go directly from your device to the repository hosts (and optionally VirusTotal) that you configure. Read the full policy in [PRIVACY.md](PRIVACY.md).

## License

This project is licensed under the **MIT License** — see the [LICENSE](LICENSE) file for details.
