# Privacy Policy — PortDock

**Effective Date:** December 24, 2026

PortDock is an independent, open-source desktop application designed to discover, monitor, verify, download, extract, back up, and launch releases from GitHub, GitLab, Codeberg, self-hosted Gitea/Forgejo instances, Modrinth, Hangar, and (optionally) CurseForge.

## Data Collection

- **No telemetry or analytics:** PortDock does **not** collect, track, transmit, or sell personal data, usage statistics, crash dumps, or diagnostics.
- **No developer-operated servers:** PortDock has no backend servers, user accounts, or cloud services operated by its developer.

## Network Requests

PortDock only connects directly from your device to the third-party services you choose to use:

- **Tracked repositories & mod/plugin platforms:** Public APIs you explicitly add or follow (such as `api.github.com`, `gitlab.com`, `codeberg.org`, `api.modrinth.com`, `hangar.papermc.io`, `api.curseforge.com`, or your own self-hosted Gitea/Forgejo/GitLab instance) to check for releases, fetch release notes/READMEs, retrieve checksums, and download assets you select.
- **Online Explore / Search:** When you run a search in **Explore**, your search query is sent directly to the platforms you select, and project icons/thumbnails are loaded from those platforms' official CDNs.
- **Optional VirusTotal scanning (`api.virustotal.com`):** VirusTotal integration is 100% opt-in. Only when you explicitly configure your own VirusTotal API key and click **Scan** on a release asset does PortDock send that asset's public SHA-256 hash or direct download URL to VirusTotal's v3 API. PortDock does not automatically upload local files to VirusTotal.

All third-party platforms and APIs are governed by their own privacy policies.

## Local Storage, Integrity Checks & Credentials

- **100% local storage:** All configuration, language and theme preferences, tracked projects, cached release/scan metadata, and optional credentials (GitHub, GitLab, Codeberg, custom host tokens, CurseForge API key, and VirusTotal API key) are stored **exclusively locally** on your device inside the operating system's standard application data directory (`portdock_state.json`).
- **Strict credential isolation:** Optional tokens and API keys are sent **only** to their matching host API (for example, a VirusTotal API key is only sent to `api.virustotal.com`, and a GitHub token is only sent to `api.github.com`).
- **Local integrity verification:** Optional `SHA-256` and `SHA-512` checksum verification is computed entirely locally on your device.
- **Downloads:** Downloaded files are saved solely to the directories configured or selected by you (including optional custom or default mod/modpack directories).

## Your Control

You can remove any tracked project, clear saved tokens, API keys, or caches from **Settings**, or delete the local `portdock_state.json` file at any time. Uninstalling PortDock removes the application package.

## Third-Party Trademarks

PortDock is an independent open-source utility and is not affiliated with, endorsed by, or sponsored by GitHub, GitLab, Codeberg, Modrinth, PaperMC/Hangar, Overwolf/CurseForge, VirusTotal, or Mojang/Microsoft.

## Changes to This Policy

Any future updates to this privacy policy will be published with an updated effective date.

## Contact

For privacy questions or reports, please open an issue in the PortDock source repository.