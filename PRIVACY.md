# Privacy Policy — PortDock

**Effective Date:** December 24, 2026

PortDock is an open-source desktop application designed to monitor, download, extract, back up, and launch releases from GitHub, GitLab, Codeberg, and self-hosted Gitea/Forgejo repositories.

## Data Collection

- **No telemetry or analytics:** PortDock does **not** collect, track, transmit, or sell personal data, usage statistics, crash dumps, or diagnostics.
- **No developer-operated servers:** PortDock has no backend servers, user accounts, or cloud services operated by its developer.

## Network Requests

PortDock only connects over the network to:

- The repository hosting APIs you explicitly add (such as `api.github.com`, `gitlab.com`, `codeberg.org`, or your own self-hosted Gitea/Forgejo/GitLab instance) to check for releases, fetch release notes/READMEs, and download release assets you choose.

These third-party hosts are governed by their own privacy policies.

## Local Storage & Access Tokens

- All configuration, tracked repositories, cached release metadata, and optional Personal Access Tokens are stored **exclusively locally** on your device inside the operating system's standard application data directory (`portdock_state.json`).
- Optional access tokens are sent **only** to their matching host API (for example, a GitHub Personal Access Token is only sent to `github.com` / `api.github.com` and never to external hosts).
- Downloaded files are saved solely to the directory selected by you.

## Your Control

You can remove any repository, clear saved access tokens from **Settings**, or delete the local `portdock_state.json` file at any time. Uninstalling PortDock removes the application package.

## Changes to This Policy

Any future updates to this privacy policy will be published in this repository with an updated effective date.

## Contact

For privacy questions or reports, please open an issue in the PortDock source repository.
