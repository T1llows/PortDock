# Privacy Policy — PortDock

**Effective Date:** January 1, 2027  
**Applies to:** PortDock v0.4.0 (Windows & Android)

PortDock is an independent, open-source application designed to discover, monitor, verify, download, extract, back up, and launch releases from GitHub, GitLab, Codeberg, self-hosted Gitea/Forgejo instances, Modrinth, Hangar, and (optionally) CurseForge.

## Data Collection

- **No telemetry, analytics, or ads:** PortDock does **not** collect, track, transmit, or sell personal data, usage statistics, crash dumps, or diagnostics, and contains no advertising.
- **No developer-operated servers:** PortDock has no backend servers operated by its developer. Using an account is **completely optional** — PortDock works 100% locally and offline without connecting any account.

## Network Requests

PortDock only makes direct network requests from your device to the third-party services you choose to use:

- **Tracked repositories & mod/plugin platforms:** Requests go directly to the APIs you configure or follow — **GitHub** (`api.github.com`), **GitLab** (`gitlab.com`), **Codeberg** (`codeberg.org`), self-hosted **Gitea / Forgejo / GitLab** instances, **Modrinth** (`api.modrinth.com`), **Hangar** (`hangar.papermc.io`), and **CurseForge** (`api.curseforge.com`, using your own API key) — to check for releases (using conditional `ETag` / `If-None-Match` caching), fetch release notes and READMEs, retrieve checksums, and download assets you select.
- **Online Explore / Search:** When you run a search in **Explore**, your query is sent directly to the providers you select, and project icons or thumbnails are loaded from those platforms' official CDNs.
- **Optional VirusTotal scanning (`api.virustotal.com`):** VirusTotal integration is completely opt-in. Only when you provide your own VirusTotal API key and explicitly trigger a scan on a release asset does PortDock send that asset's public SHA-256 hash or direct download URL to VirusTotal API v3 using the `x-apikey` header. PortDock never automatically uploads local files to VirusTotal.
- **Optional GitHub Cloud Sync (`github.com` / `api.github.com`):** Cross-device sync between Windows and Android is completely opt-in and uses GitHub OAuth Device Flow (`scope=gist read:user`). When you explicitly connect your GitHub account:
  - PortDock creates or updates a single **private** GitHub Gist (`portdock_sync.json`) inside **your own** GitHub account.
  - Only portable repository metadata is synced: schema version, timestamps, canonical repository keys, provider, repository URL, optional custom host, alias, display order, mod/loader/channel filters, project type, and deletion tombstones.
  - PortDock **never** uploads local folders or paths (`downloadDir`, `baseInstallDir`, `customInstallDir`, `minecraftModsDir`, `minecraftModpacksDir`, `installPath`, `executablePath`), installed versions or file names, release/README caches, personal access tokens, custom host tokens, VirusTotal API keys, or the VirusTotal cache.
  - Your OAuth sync token is stored locally on your device inside `portdock_state.json`, redacted in debug output, and only sent to `api.github.com`.
  - Disconnecting your account clears the local sync token and metadata without deleting your tracked local repositories. You can also revoke the OAuth app or delete the private Gist directly in your GitHub account settings at any time.

All third-party services and APIs are governed by their own privacy policies.

## Local Storage, Security & Filesystem Access

- **Local-only storage (`portdock_state.json`):** Tracked repositories, UI preferences (such as language, theme, and polling interval), optional personal access tokens and API keys (**GitHub**, **GitLab**, **Codeberg**, **CurseForge**, custom **Gitea / Forgejo / GitLab** hosts, and **VirusTotal**), and the **24-hour local VirusTotal scan cache** are stored exclusively on your device in the operating system's standard application data directory.
- **Strict credential isolation:** Optional tokens and API keys are sent only to their matching host API (for example, a VirusTotal API key is sent only to `api.virustotal.com` via `x-apikey`, and a GitHub token is sent only to `api.github.com`). Tokens are redacted in application debug output.
- **Local checksum verification:** Streaming **SHA-256** and **SHA-512** integrity checks are performed entirely on-device against API-provided digests or sidecar checksum files.
- **Scoped filesystem access:** PortDock only accesses its application data directory and the download, extraction, backup, or mod folders you explicitly select or configure.

## Your Control

You can remove any tracked project, clear saved tokens, API keys, or caches from **Settings**, or delete `portdock_state.json` directly at any time. Uninstalling PortDock removes the application package.

## Third-Party Trademarks

PortDock is an independent open-source utility and is not affiliated with, endorsed by, or sponsored by GitHub, GitLab, Codeberg, Modrinth, PaperMC/Hangar, Overwolf/CurseForge, VirusTotal, or Mojang/Microsoft.

## Changes to This Policy

Any future updates to this privacy policy will be published in this repository with an updated effective date.

## Contact

For privacy questions or reports, please open an issue at [https://github.com/T1llows/PortDock](https://github.com/T1llows/PortDock).
