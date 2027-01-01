# Privacy Policy — PortDock

**Effective Date:** January 1, 2027  
**Applies to:** PortDock v0.4.0 (Windows & Android)

PortDock is an independent, open-source application for tracking, verifying, downloading, extracting, backing up, and managing releases and mods from GitHub, GitLab, Codeberg, self-hosted Gitea/Forgejo instances, Modrinth, Hangar, and (optionally) CurseForge.

## No Tracking or Developer Servers

- **No mandatory accounts:** PortDock requires no sign-up or login and works 100% locally and offline without connecting any account.
- **No telemetry, analytics, or ads:** PortDock does **not** collect, track, transmit, or sell personal data, usage statistics, crash reports, or diagnostics, and contains no advertising.
- **No developer-operated servers:** There are no backend servers operated by the developer. Every network request goes directly from your device to the third-party services you choose to use.

## Local Storage (`portdock_state.json`)

All configuration and state are stored exclusively on your device in the operating system's standard application data directory inside `portdock_state.json` (plus a separate local cache file for VirusTotal results):

- Tracked repositories, aliases, display order, and release/mod filter preferences.
- UI preferences (language, theme, polling interval, and folder configuration).
- Optional user-supplied personal access tokens and API keys (**GitHub**, **GitLab**, **Codeberg**, **CurseForge**, custom **Gitea / Forgejo / GitLab** hosts, and **VirusTotal**).
- A **24-hour local VirusTotal scan cache**.
- Only if you explicitly opt in to cloud sync: your local **GitHub OAuth sync session** (token, account profile, `gist_id`, `auto_sync`, and last sync timestamp).

Optional tokens and API keys are sent only to their matching host API (for example, a VirusTotal API key is sent only to `api.virustotal.com` via `x-apikey`, and a GitHub token is sent only to `api.github.com`). Tokens are redacted in application debug output.

## Optional Cross-Device Cloud Sync (GitHub OAuth Device Flow + Private Gist)

Cross-device synchronization between Windows and Android is **100% optional** and disabled unless you choose to connect a GitHub account.

- **Authentication:** Uses **GitHub OAuth Device Flow** directly with GitHub (`gist` and `read:user` scopes). PortDock reads only basic profile information (`login`, `name`, `avatar_url`) to display your connected account in the UI.
- **What is synced:** Only portable repository metadata is stored in a single **private GitHub Gist** (`portdock_sync.json`) owned by your own GitHub account: schema version, timestamps, canonical repository keys, provider, repository URL, optional custom host, alias, display order, mod/loader/channel filters, project type, and deletion timestamps (tombstones).
- **What is never synced or uploaded:** Local filesystem paths (`downloadDir`, `baseInstallDir`, `customInstallDir`, `minecraftModsDir`, `minecraftModpacksDir`, `installPath`, `executablePath`), installed versions or filenames, release/README caches, personal access tokens, custom host tokens, VirusTotal API keys, and the VirusTotal cache.
- **How to disconnect and remove cloud data:** You can disconnect your account at any time in **Settings > Account & Sync**, which clears the local sync token and metadata without deleting your tracked local repositories. To permanently remove cloud data or revoke access, delete the private Gist (`portdock_sync.json`) and revoke the PortDock OAuth App in your GitHub account settings.

## Third-Party Network Requests

PortDock only sends direct requests from your device to services you configure or interact with:

- **Tracked repositories & mod/plugin platforms:** **GitHub** (`api.github.com`), **GitLab** (`gitlab.com`), **Codeberg** (`codeberg.org`), self-hosted **Gitea / Forgejo / GitLab** instances, **Modrinth** (`api.modrinth.com`), **Hangar** (`hangar.papermc.io`), and **CurseForge** (`api.curseforge.com`, BYOK) — for checking releases (using conditional `ETag` / `If-None-Match` caching), fetching release notes and READMEs, retrieving checksums, and downloading assets you select.
- **Online Explore / Search:** Queries are sent directly to the providers you select, and project icons or thumbnails are loaded from those platforms' official CDNs.
- **Optional VirusTotal API v3 (`api.virustotal.com`, BYOK):** Only when you supply your own VirusTotal API key and explicitly trigger a scan on an asset does PortDock send that asset's public SHA-256 hash or direct download URL with the `x-apikey` header. PortDock never automatically uploads local files to VirusTotal.

All third-party services and APIs are governed by their own privacy policies.

## Integrity & Device Storage

- **Local checksum verification:** Streaming **SHA-256** and **SHA-512** checksum verification runs entirely on-device against API-provided digests or sidecar checksum files.
- **Windows:** Accesses only its standard application data directory and the download, extraction, backup, or mod folders you explicitly select or configure.
- **Android:** Saves downloaded files to the public `Download/PortDock` directory via standard Android storage / `MediaStore` APIs and keeps configuration inside private app storage. PortDock does not request or access contacts, camera, microphone, location, or unrelated files.

## Your Control

You can remove any tracked project, clear saved tokens, API keys, or caches from **Settings**, or delete `portdock_state.json` directly at any time. Uninstalling PortDock removes the application package.

## Third-Party Trademarks

PortDock is an independent open-source utility and is not affiliated with, endorsed by, or sponsored by GitHub, GitLab, Codeberg, Modrinth, PaperMC/Hangar, Overwolf/CurseForge, VirusTotal, or Mojang/Microsoft.

## Changes to This Policy

Any future updates to this privacy policy will be published in this repository with an updated effective date.

## Contact

For privacy questions or reports, please open an issue at [https://github.com/T1llows/PortDock](https://github.com/T1llows/PortDock).
