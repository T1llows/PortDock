import type { TranslationSchema } from "./types";

export const en: TranslationSchema = {
  // Common
  "common.cancel": "Cancel",
  "common.close": "Close",
  "common.save": "Save",
  "common.saving": "Saving...",
  "common.retry": "Retry",
  "common.browse": "Browse...",
  "common.clear": "Clear",
  "common.back": "Back",
  "common.continue": "Continue",
  "common.getStarted": "Get started",

  // Sidebar
  "sidebar.pendingUpdatesOne": "1 update available",
  "sidebar.pendingUpdatesMany": "{count} updates available",
  "sidebar.searchPlaceholder": "Search repository...",
  "sidebar.searchAria": "Search repository",
  "sidebar.addRepo": "Add repository",
  "sidebar.checkAllTitle": "Check all for updates",
  "sidebar.reposAria": "Tracked repositories",
  "sidebar.emptyNoRepos": "No tracked repositories yet.",
  "sidebar.emptyNoMatches": "No matches found.",
  "sidebar.updatePending": "Update available",
  "sidebar.upToDate": "Up to date",
  "sidebar.uninstalled": "Not installed",
  "sidebar.settings": "Settings",

  // Welcome panel
  "welcome.title": "Welcome to PortDock",
  "welcome.description":
    "Track, download, and manage open-source releases from GitHub, GitLab, Codeberg, and Gitea/Forgejo with ETag caching.",
  "welcome.addFirstRepo": "+ Add your first repository",

  // Status bar
  "statusBar.trackedOne": "repository tracked",
  "statusBar.trackedMany": "repositories tracked",
  "statusBar.withUpdateOne": "with update available",
  "statusBar.withUpdateMany": "with updates available",

  // App alerts & toasts
  "app.initError": "Failed to initialize local PortDock data.",
  "app.updateToastTitle": "Update available",
  "app.updateToastBody": "{alias} {version} is now available.",
  "app.removeRepoError": "Could not remove repository.",
  "app.checkNotModified":
    "Up to date (304 Not Modified — ETag cache preserved rate limit).",
  "app.checkUpdatedOne": "Updated: 1 release fetched.",
  "app.checkUpdatedMany": "Updated: {count} releases fetched.",
  "app.checkError": "Failed to check for updates.",
  "app.checkAllError": "Could not refresh repositories.",
  "app.setInstalledError": "Could not update installed version.",
  "app.downloadStarting": "Starting download...",
  "app.downloadBackupNote": " Backup saved to {path}.",
  "app.downloadInstalledExtracted":
    "Installed {version} to {path} (ZIP extracted).{backup}",
  "app.downloadInstalledSaved": "Saved {version} to {path}.{backup}",
  "app.downloadCompleteTitle": "Download complete",
  "app.downloadCompleteBody": "{alias} {version} is ready.",
  "app.downloadErrorDefault": "Download or installation failed.",
  "app.downloadFailedTitle": "Download failed",
  "app.checkInstallDirError": "Could not check the installation folder.",
  "app.cancelDownloadError": "Could not cancel the download.",
  "app.openFolderError": "Could not open folder.",
  "app.launchPortError": "Could not launch executable.",
  "app.saveThemeErrorTitle": "Could not save theme",
  "app.saveOnboardingErrorTitle": "Could not save theme selection",
  "app.saveLanguageErrorTitle": "Could not save language",

  // Backend / network error mapping
  "error.internalLocked": "Internal state is busy. Please try again.",
  "error.repoNotFound": "Repository not found.",
  "error.downloadCancelled": "Download cancelled.",
  "error.msixAutostart":
    "In the Microsoft Store (MSIX) version, launch at startup is managed in Windows Settings → Apps → Startup.",
  "error.rateLimited":
    "API rate limit reached. Try again later or add a token in Settings.",
  "error.unauthorized":
    "Unauthorized (401). Check your access token in Settings.",
  "error.notFound": "Resource not found (404).",
  "error.permission":
    "Permission denied while accessing the file or folder.",
  "error.extract": "Could not extract the .zip archive.",
  "error.network": "Network error. Check your connection and try again.",
  "error.vtInvalidApiKey":
    "Invalid VirusTotal API key. Check your key in Settings.",
  "error.vtInvalidInput": "The file URL or hash is invalid.",

  // Onboarding (2 steps)
  "onboarding.stepLabel": "{step} / 2",
  "onboarding.languageTitle": "Elige tu idioma / Choose your language",
  "onboarding.languageIntro":
    "Choose your interface language. You can change it anytime in Settings.",
  "onboarding.languageHint":
    "Applies immediately across the app and the system tray.",
  "onboarding.langEsName": "Español",
  "onboarding.langEsSub": "Interfaz y notificaciones en español",
  "onboarding.langEnName": "English",
  "onboarding.langEnSub": "Interface and notifications in English",
  "onboarding.themeTitle": "Choose your theme",
  "onboarding.themeIntro":
    "Pick a visual style to start with. Clicking a card previews it live before you confirm.",
  "onboarding.themeGroupAria": "Available themes",
  "onboarding.themeHintBefore":
    "You can switch themes or customize accent colors anytime in ",
  "onboarding.themeHintStrong": "Settings → Appearance",

  // Add / Edit Repo Modal
  "repoModal.editTitle": "Edit repository",
  "repoModal.addTitle": "Add repository",
  "repoModal.closeAria": "Close modal",
  "repoModal.provider": "Provider",
  "repoModal.providerHint":
    "Paste a full repository URL below to auto-detect the provider and host.",
  "repoModal.providerGiteaCustom": "Gitea / Forgejo (Custom host)",
  "repoModal.providerGitlabCustom": "GitLab (Custom host)",
  "repoModal.baseUrl": "Server base URL",
  "repoModal.baseUrlPlaceholder": "https://git.example.com",
  "repoModal.repoLabelPrefix": "Repository (",
  "repoModal.repoLabelSuffix": " or full URL)",
  "repoModal.placeholderGitlab":
    "e.g. group/project or https://gitlab.com/group/project",
  "repoModal.placeholderCodeberg":
    "e.g. owner/repo or https://codeberg.org/owner/repo",
  "repoModal.placeholderGiteaCustom":
    "e.g. owner/repo or https://git.example.com/owner/repo",
  "repoModal.placeholderGithub":
    "e.g. tauri-apps/tauri or https://github.com/owner/repo",
  "repoModal.aliasLabel": "Display name (optional)",
  "repoModal.aliasPlaceholder": "e.g. My project",
  "repoModal.errorMissingInput":
    "Enter 'owner/repo' or the full repository URL.",
  "repoModal.errorMissingBaseUrl":
    "Enter the server base URL (e.g. https://git.example.com).",
  "repoModal.errorUpdate": "Could not update repository.",
  "repoModal.errorAdd": "Could not add repository.",
  "repoModal.submitUpdating": "Saving...",
  "repoModal.submitAdding": "Adding...",
  "repoModal.submitUpdate": "Save changes",
  "repoModal.submitAdd": "Add repository",

  // Repo Detail
  "detail.newUpdate": "Update available",
  "detail.openWeb": "Open in web",
  "detail.editRepo": "Edit repository",
  "detail.openFolder": "Open folder",
  "detail.openFolderDefaultTitle": "Open installation folder",
  "detail.launchPort": "Launch",
  "detail.launchExecTitle": "Launch {path}",
  "detail.launchPickTitle": "Select executable and launch",
  "detail.changeExecutable": "Change main executable",
  "detail.checking": "Checking...",
  "detail.checkUpdates": "Check updates",
  "detail.removeRepo": "Remove repository",
  "detail.installedVersion": "Installed version",
  "detail.notDefined": "Not set",
  "detail.latestVersion": "Latest version",
  "detail.notChecked": "Not checked",
  "detail.lastChecked": "Last checked",
  "detail.stage.downloading": "Downloading",
  "detail.stage.verifying": "Verifying",
  "detail.stage.checksumMismatch": "Checksum mismatch",
  "detail.stage.backingUp": "Backing up",
  "detail.stage.extracting": "Extracting",
  "detail.stage.completed": "Complete",
  "detail.stage.cancelled": "Cancelled",
  "detail.stage.error": "Error",
  "detail.verifyingSha256": "Verifying SHA-256...",
  "detail.tabsAria": "Repository sections",
  "detail.tabRelease": "Latest release & downloads",
  "detail.tabReadme": "README",
  "detail.tabHistory": "Release history",
  "detail.noPublishedReleases":
    "No published releases for this repository yet.",
  "detail.noCachedReleasesBefore":
    "No cached releases yet. Click ",
  "detail.noCachedReleasesAfter": " to fetch from the API.",
  "detail.viewingOlderVersion": "Viewing older release:",
  "detail.backToLatest": "Back to latest ({version})",
  "detail.badgeLatest": "Latest",
  "detail.badgePrerelease": "Pre-release",
  "detail.badgeDraft": "Draft",
  "detail.badgeInstalled": "Installed",
  "detail.published": "Published {date}",
  "detail.removeInstalled": "Unmark installed",
  "detail.markAsInstalled": "Mark as installed",
  "detail.viewOnProvider": "View on {provider}",
  "detail.downloadsTitle": "Downloads ({count})",
  "detail.noAssets": "No downloadable assets attached to this release.",
  "detail.releaseNotesTitle": "Release notes",
  "detail.noReleaseNotes": "No release notes provided.",
  "detail.readmeUpdated": "Updated {date}",
  "detail.openOnProvider": "Open on {provider}",
  "detail.updatingReadme": "Refreshing...",
  "detail.refreshReadme": "Refresh README",
  "detail.readmeFromCache": "Loaded from local cache.",
  "detail.readmeLoadError": "Could not fetch the repository README.",
  "detail.readmeNotModified": "Up to date (304 Not Modified — ETag cache).",
  "detail.readmeRefreshed": "README updated and cached locally.",
  "detail.readmeMissingShort": "This repository has no README.",
  "detail.readmeRefreshError": "Could not refresh the README.",
  "detail.readmeLoading": "Loading README...",
  "detail.readmeMissingLong":
    "No README file found for this repository.",
  "detail.readmeUnavailable": "Could not load the README right now.",
  "detail.historyEmptyChecked": "No releases found in history.",
  "detail.historyEmptyUncheckedBefore": "No cached releases yet. Click ",
  "detail.historyEmptyUncheckedAfter": " to load release history.",
  "detail.assetsCountOne": "1 file",
  "detail.assetsCountMany": "{count} files",
  "detail.viewNotesAndDownloads": "View notes & downloads",
  "detail.installedBadgeTitle": "Marked as the installed version",
  "detail.markInstalled": "Mark as installed",
  "detail.openReleaseOnProvider": "Open release on {provider}",

  // VirusTotal / AssetRow
  "asset.downloadsAbbrev": "{count} dl",
  "asset.scanModeHash": "SHA-256 hash",
  "asset.scanModeUrl": "URL",
  "asset.vtScanning": "Scanning VirusTotal...",
  "asset.vtCleanPill": "0/{total} engines · Clean",
  "asset.vtCleanTitle": "Scanned via {mode}{cached}. Click for details.",
  "asset.vtCachedNote": " (24h cache)",
  "asset.vtSuspiciousPill": "{count}/{total} flagged · Suspicious",
  "asset.vtSuspiciousTitle": "Scanned via {mode}. Click for details.",
  "asset.vtMaliciousPill": "{count}/{total} flagged",
  "asset.vtPendingPill": "Queued",
  "asset.vtScanBtnHash": "Scan on VirusTotal via SHA-256 hash",
  "asset.vtScanBtnUrl": "Scan on VirusTotal via URL",
  "asset.vtScanBtnMissing": "Add a VirusTotal API key to scan",
  "asset.vtRescan": "Rescan",
  "asset.vtScan": "Scan",
  "asset.download": "Download",
  "asset.vtMissingKeyMsg":
    "Add your free VirusTotal API key in Settings to scan files before downloading.",
  "asset.goToSettings": "Open Settings",
  "asset.openInVt": "Open in VirusTotal",
  "asset.dismissAria": "Dismiss notice",
  "asset.vtDetailMethod": "Method: ",
  "asset.vtDetailCounts":
    " · Malicious: {malicious}, suspicious: {suspicious}, harmless: {harmless}, undetected: {undetected}",
  "asset.vtDetailCache": " · 24h cache",
  "asset.vtViewReport": "View report",
  "asset.vtHideDetailAria": "Hide details",
  "asset.vtMaliciousSummaryOne":
    "VirusTotal reported 1 malicious detection ({mode}).",
  "asset.vtMaliciousSummaryMany":
    "VirusTotal reported {count} malicious detections ({mode}).",
  "asset.vtSuspiciousSummaryOne":
    "VirusTotal flagged 1 engine as suspicious ({mode}).",
  "asset.vtSuspiciousSummaryMany":
    "VirusTotal flagged {count} engines as suspicious ({mode}).",
  "asset.vtConfirmMaliciousOne":
    "1 VirusTotal engine flagged this file. Download anyway?",
  "asset.vtConfirmMaliciousMany":
    "{count} VirusTotal engines flagged this file. Download anyway?",
  "asset.vtDownloadAnyway": "Download anyway",
  "asset.vtPendingDesc":
    "Scan is still queued on VirusTotal. Retry shortly or open the report in your browser.",
  "asset.vtOpenReport": "Open report",
  "asset.vtOpenWeb": "Open in web",
  "asset.vtRateLimitFallback":
    "VirusTotal free API rate limit (4 req/min) reached. Wait a few seconds and retry.",
  "asset.vtErrorFallback": "VirusTotal scan failed.",
  "asset.shaVerified": "SHA-256 verified",
  "asset.shaVerifiedTitle": "Integrity verified · SHA-256: {hash}",
  "asset.shaUnavailable": "No checksum",
  "asset.shaUnavailableTitle": "Release provides no checksum · Computed SHA-256: {hash}",

  // SHA-256 mismatch modal
  "checksum.mismatchTitle": "SHA-256 verification failed",
  "checksum.mismatchSubtitle":
    "The computed hash of the downloaded file does not match the expected checksum published in this release. Auto-extraction has been paused for your safety.",
  "checksum.mismatchFileLabel": "Downloaded file",
  "checksum.mismatchExpectedLabel": "Expected SHA-256 (release)",
  "checksum.mismatchActualLabel": "Computed SHA-256 (file)",
  "checksum.mismatchWarningNote":
    "This may indicate a corrupted download or a tampered file. Deleting it and trying again is recommended.",
  "checksum.deleteFile": "Delete file",
  "checksum.deletingFile": "Deleting...",
  "checksum.continueAnyway": "Continue anyway",
  "checksum.continuing": "Continuing...",
  "checksum.deletedToastTitle": "File deleted",
  "checksum.deletedToastBody": "Removed {asset} because its SHA-256 did not match.",
  "checksum.discardError": "Could not delete the temporary file.",

  // Download Setup Modal
  "downloadSetup.title": "Download setup",
  "downloadSetup.introBefore": "Before downloading ",
  "downloadSetup.introMid": " from ",
  "downloadSetup.introAfter":
    ", choose your install directory and .zip handling. You can change this anytime in ",
  "downloadSetup.introStrong": "Settings → Downloads",
  "downloadSetup.baseDirLabel": "Base install folder",
  "downloadSetup.resetDefaultDir": "Restore default folder",
  "downloadSetup.customDirHint": "This repository uses a custom folder: ",
  "downloadSetup.saveToHintBefore": "Will be saved to ",
  "downloadSetup.saveToHintAfter": " → subfolder ",
  "downloadSetup.autoExtractTitle": "Extract .zip automatically",
  "downloadSetup.autoExtractDesc":
    "When disabled, downloaded archives are kept in the repository subfolder without extracting.",
  "downloadSetup.deleteZipTitle": "Delete temporary .zip after extraction",
  "downloadSetup.deleteZipDesc":
    "Removes the archive once extraction finishes successfully.",
  "downloadSetup.rememberPrefs": "Remember these preferences for future downloads",
  "downloadSetup.pickDirError": "Could not open folder picker.",
  "downloadSetup.saveError": "Could not save download preferences.",
  "downloadSetup.confirm": "Save & download",

  // Install Conflict Modal
  "conflict.title": "Existing installation found",
  "conflict.introBefore": "An installed copy of ",
  "conflict.introBeforeInstall": " already exists. Choose how to install ",
  "conflict.replaceTitle": "Replace existing version",
  "conflict.replaceDesc":
    "Overwrites files in place while leaving untouched files intact.",
  "conflict.backupTitle": "Back up and clean install",
  "conflict.backupDescBefore": "Moves the previous version to ",
  "conflict.backupDescAfter": " and extracts the new release into a clean folder.",

  // Select Executable Modal
  "exec.title": "Main executable — {alias}",
  "exec.introBefore": "Choose the executable launched when clicking ",
  "exec.introStrong": "Launch",
  "exec.introAfter": ". PortDock will remember your choice.",
  "exec.browseFile": "Browse file...",
  "exec.loading": "Scanning folder for executables...",
  "exec.emptyBefore": "No executables detected automatically. Use ",
  "exec.emptyStrong": "Browse file...",
  "exec.emptyAfter": " to choose one manually.",
  "exec.listError": "Could not scan folder for executables.",
  "exec.pickError": "Could not open file picker.",
  "exec.missingSelection": "Select an executable.",
  "exec.saveError": "Could not save executable.",
  "exec.saveAndLaunch": "Save & launch",
  "exec.saveExecutable": "Save executable",

  // Toast
  "toast.closeAria": "Dismiss notification",

  // Settings
  "settings.title": "Settings",
  "settings.subtitle":
    "Language, appearance, downloads, credentials, and local storage.",
  "settings.languageTitle": "Language",
  "settings.languageDesc":
    "Applies instantly across the UI, system tray menu, and native notifications.",
  "settings.languageAria": "Application language",
  "settings.languageSavedToast": "Language updated",
  "settings.languageErrorToast": "Could not save language",
  "settings.savedToast": "Settings saved",
  "settings.saveErrorToast": "Could not save settings",
  "settings.trayTitle": "Background & tray",
  "settings.trayDesc":
    "Keep PortDock running lightly in the system tray and receive native notifications when a new release ships.",
  "settings.closeToTrayTitle": "Close to tray",
  "settings.closeToTrayDesc":
    "Hide PortDock to the tray instead of quitting when closing the window.",
  "settings.minimizeToTrayTitle": "Minimize to tray",
  "settings.minimizeToTrayDesc":
    "Hide the window from the taskbar into the tray when minimized.",
  "settings.bgCheckTitle": "Background update checks",
  "settings.bgCheckDesc":
    "Lightweight ETag polling (304 responses do not count toward rate limits).",
  "settings.intervalTitle": "Check interval",
  "settings.intervalDesc": "How often the background worker checks for releases.",
  "settings.intervalMinutes": "Every {count} min",
  "settings.intervalHour": "Every hour",
  "settings.intervalHours": "Every {count} hours",
  "settings.intervalDay": "Once a day",
  "settings.notificationsTitle": "Desktop notifications",
  "settings.notificationsDesc":
    "Show a native notification when a new release is detected.",
  "settings.autostartTitle": "Launch at startup",
  "settings.autostartDesc":
    "Start PortDock on sign-in, minimized straight to the tray.",
  "settings.autostartEnabled": "Launch at startup enabled",
  "settings.autostartDisabled": "Launch at startup disabled",
  "settings.autostartEnabledHint": "PortDock will start minimized to the tray.",
  "settings.autostartError": "Could not update startup setting",
  "settings.downloadsTitle": "Downloads & installation",
  "settings.downloadsDescBefore":
    "Default directory where downloaded releases are extracted. Each repository is stored under ",
  "settings.downloadsDescMid":
    ". Leave empty to use the default path: ",
  "settings.baseDirLabel": "Base install folder",
  "settings.resetDefaultDir": "Restore default folder",
  "settings.autoExtractTitle": "Extract .zip automatically",
  "settings.autoExtractDesc":
    "When disabled, archives are saved to the repository folder without extracting.",
  "settings.deleteZipTitle": "Delete temporary .zip after extraction",
  "settings.deleteZipDesc":
    "Removes the archive after a successful extraction.",
  "settings.askBeforeDownloadTitle": "Ask before every download",
  "settings.askBeforeDownloadDesc":
    "Show the quick download setup modal next time you download an asset.",
  "settings.customDirsTitle": "Custom folders per repository",
  "settings.customDirsDesc":
    "Optional: override the destination folder (e.g. another drive) for a specific repository.",
  "settings.customDirsEmpty":
    "Add a repository to configure a custom install folder.",
  "settings.customDirBadge": "Custom",
  "settings.useBaseDir": "Use base folder",
  "settings.restoreBaseDirAria": "Restore base folder for {alias}",
  "settings.customDirSaved": "Custom folder saved",
  "settings.customDirError": "Could not save custom folder",
  "settings.customDirRestored": "Restored to base folder",
  "settings.customDirRestoreError": "Could not restore folder",
  "settings.pickDirError": "Could not open folder picker.",
  "settings.tokensTitle": "Access tokens (optional)",
  "settings.tokensDesc":
    "Tokens are stored locally on this device only and help avoid rate limits or access private repositories.",
  "settings.tokensGithubLabel": "GitHub",
  "settings.tokensGithubPlaceholder": "ghp_... or github_pat_...",
  "settings.tokensGitlabLabel": "GitLab",
  "settings.tokensGitlabPlaceholder": "glpat-...",
  "settings.tokensCodebergLabel": "Codeberg",
  "settings.tokensCodebergPlaceholder": "Codeberg token...",
  "settings.tokensShowAria": "Show {name} token",
  "settings.tokensHideAria": "Hide {name} token",
  "settings.tokensSavedToast": "{name} token saved",
  "settings.tokensClearedToast": "{name} token removed",
  "settings.tokensSaveError": "Could not save {name} token",
  "settings.tokensClearError": "Could not remove {name} token",
  "settings.customHostsTitle": "Custom hosts",
  "settings.customHostsDesc":
    "Attach tokens to self-hosted Gitea, Forgejo, or GitLab instances by domain (without protocol or trailing slash).",
  "settings.customHostsDomainLabel": "Domain",
  "settings.customHostsDomainPlaceholder": "git.example.org",
  "settings.customHostsTokenLabel": "Token",
  "settings.customHostsTokenPlaceholder": "Access token...",
  "settings.customHostsAddBtn": "Add",
  "settings.customHostsEmpty": "No custom hosts configured yet.",
  "settings.customHostsRemoveAria": "Remove token for {host}",
  "settings.customHostsInvalidDomain":
    "Enter a valid domain (e.g. git.example.org).",
  "settings.customHostsEmptyToken": "Enter an access token.",
  "settings.customHostsAddedToast": "Token saved for {host}",
  "settings.customHostsRemovedToast": "Removed {host}",
  "settings.customHostsSaveError": "Could not save custom host",
  "settings.hideToken": "Hide token",
  "settings.showToken": "Show token",
  "settings.saveSettings": "Save settings",
  "settings.clearToken": "Clear token",
  "settings.savedLocalFeedback":
    "Settings saved locally outside the repository.",
  "settings.saveSettingsError": "Could not save settings.",
  "settings.tokenClearedFeedback": "Token removed.",
  "settings.tokenClearError": "Could not remove token.",
  "settings.vtTitle": "Security (VirusTotal)",
  "settings.vtDescBefore":
    "Optional. Scan an asset before downloading via VirusTotal API v3 (on demand only). The free tier allows ",
  "settings.vtDescLimit": "4 scans/min and 500/day",
  "settings.vtDescMid":
    "; results are cached locally for 24h. Your key stays on this device and is only sent to VirusTotal in the ",
  "settings.vtGetFreeKey": "Get free API key",
  "settings.vtKeyLabel": "VirusTotal API key",
  "settings.vtKeyPlaceholder": "Paste your VirusTotal API key...",
  "settings.hideKey": "Hide API key",
  "settings.showKey": "Show API key",
  "settings.vtSavedToast": "VirusTotal API key saved",
  "settings.vtClearedToast": "VirusTotal API key removed",
  "settings.vtSaveError": "Could not save VirusTotal API key",
  "settings.vtClearError": "Could not remove VirusTotal API key",
  "settings.sha256Title": "Download integrity (SHA-256)",
  "settings.verifySha256Title": "Verify SHA-256 checksum on download",
  "settings.verifySha256Desc":
    "Automatically validates API digests or SHA256SUMS / .sha256 files when the release includes them. Pauses extraction on mismatch so you can decide.",
  "settings.dataDirTitle": "Local data directory",
  "settings.dataDirDescBefore": "Your state file ",
  "settings.dataDirDescAfter":
    " is stored in the OS application data directory (never inside the Git repository).",
  "settings.resolvingPath": "Resolving path...",

  // Settings redesign (categories, search, saved badge, about, cache)
  "settings.cat.general": "General",
  "settings.cat.appearance": "Appearance",
  "settings.cat.background": "Background",
  "settings.cat.security": "Security",
  "settings.cat.about": "About",
  "settings.navAria": "Settings categories",
  "settings.searchPlaceholder": "Search settings...",
  "settings.searchAria": "Search settings",
  "settings.searchClearAria": "Clear search",
  "settings.searchResultsOne": "1 matching setting",
  "settings.searchResultsMany": "{count} matching settings",
  "settings.searchEmpty": "No settings found for \"{query}\".",
  "settings.searchClearBtn": "Clear search",
  "settings.searchJumpHint": "Jump to category",
  "settings.savedBadge": "Saved",
  "settings.closeAria": "Close settings",
  "settings.closeLabel": "Close",
  "settings.saveBaseDir": "Save path",
  "settings.onboardingTitle": "Welcome wizard",
  "settings.onboardingDesc":
    "Reopen the initial setup wizard to reconfigure PortDock's language and theme.",
  "settings.onboardingReopenBtn": "Open wizard",
  "settings.trayGroupTitle": "System tray",
  "settings.updatesGroupTitle": "Automatic checks & notifications",
  "settings.vtCacheTitle": "Local scan cache",
  "settings.vtCacheDesc":
    "Scan results are cached locally for 24 hours to preserve your free quota.",
  "settings.vtClearCacheBtn": "Clear cache",
  "settings.vtCacheClearedOne": "Cache cleared (1 entry removed)",
  "settings.vtCacheClearedMany": "Cache cleared ({count} entries removed)",
  "settings.vtCacheAlreadyEmpty": "Scan cache is already empty",
  "settings.vtCacheClearError": "Could not clear VirusTotal cache",
  "settings.aboutTitle": "PortDock",
  "settings.aboutDescription":
    "Open-source desktop release manager to monitor, download, extract, back up, and launch releases from GitHub, GitLab, Codeberg, and Gitea/Forgejo.",
  "settings.aboutVersionLabel": "Version",
  "settings.aboutOpenConfigDir": "Open folder",
  "settings.aboutOpenConfigDirError": "Could not open configuration folder",
  "settings.aboutPrivacyTitle": "Privacy policy",
  "settings.aboutPrivacyDesc":
    "No telemetry, no accounts, and no developer servers. Your credentials and repositories stay exclusively on this device.",
  "settings.aboutPrivacyLink": "Read policy",
  "settings.kw.language": "language idioma spanish english español locale",
  "settings.kw.downloads":
    "downloads descargas folder carpeta path ruta zip extract backup custom override",
  "settings.kw.onboarding":
    "welcome wizard onboarding setup asistente bienvenida language theme",
  "settings.kw.appearance":
    "appearance apariencia theme tema color colors preset carbon neon emerald slate accent",
  "settings.kw.tray":
    "tray bandeja background segundo plano close minimize autostart startup system",
  "settings.kw.updates":
    "updates actualizaciones interval intervalo etag 304 notifications notificaciones alerts",
  "settings.kw.virustotal":
    "virus virustotal security seguridad scan api key byok cache quota limit",
  "settings.kw.checksum":
    "sha256 sha-256 checksum hash integrity digest verification verify sha256sums security seguridad",
  "settings.kw.pat":
    "github gitlab codeberg gitea forgejo self-hosted host domain dominio token pat personal access token private rate limit 304 etag security seguridad",
  "settings.kw.about": "about acerca portdock version info",
  "settings.kw.dataDir":
    "config data directory folder carpeta json local state portdock_state.json open",
  "settings.kw.privacy":
    "privacy privacidad telemetry telemetria policy politica",

  // Appearance panel
  "appearance.title": "Appearance",
  "appearance.desc":
    "Customize the entire app live. Changes save automatically and persist across restarts.",
  "appearance.presetsTitle": "Theme presets",
  "appearance.presetsAria": "Themes",
  "appearance.accentsTitle": "Accent colors",
  "appearance.primaryLabel": "Primary color",
  "appearance.primaryHint": "primary button, active tab, progress, and selection",
  "appearance.secondaryLabel": "Secondary color",
  "appearance.secondaryHint": "details and secondary accents",
  "appearance.resetToThemeTitle": "Reset to theme color",
  "appearance.resetToTheme": "Theme default",
  "appearance.customPickerAria": "{label}: custom color picker",
  "appearance.customPickerLabel": "Custom",
  "appearance.livePreviewAria": "Live preview",
  "appearance.previewPrimaryBtn": "Primary button",
  "appearance.previewUpdateBadge": "Update available",
  "appearance.previewLatestBadge": "Latest",
  "appearance.resetDefault": "Reset to default theme",

  // Theme taglines
  "theme.carbon.tagline": "Neutral graphite with indigo accent",
  "theme.neon.tagline": "Subtle sunset: coral and amber on charcoal",
  "theme.emerald.tagline": "Neutral charcoal with emerald green",
  "theme.slate.tagline": "Cool blue-gray with cyan accent",

  // Palette color names
  "color.indigo": "Indigo",
  "color.indigoLight": "Light Indigo",
  "color.blue": "Blue",
  "color.cyan": "Cyan",
  "color.cyanLight": "Light Cyan",
  "color.emerald": "Emerald",
  "color.mint": "Mint",
  "color.coral": "Coral",
  "color.amber": "Amber",
  "color.violet": "Violet",
  "color.lavender": "Lavender",
  "color.red": "Red",
  "color.teal": "Teal",
  "color.lime": "Lime",
  "color.salmon": "Salmon",
  "color.gray": "Gray",
};
