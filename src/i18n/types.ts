export type Language = "es" | "en";

export const DEFAULT_LANGUAGE: Language = "es";

export type TranslationParams = Record<string, string | number>;

export interface TranslationSchema {
  // Common
  "common.cancel": string;
  "common.close": string;
  "common.save": string;
  "common.saving": string;
  "common.retry": string;
  "common.browse": string;
  "common.clear": string;
  "common.back": string;
  "common.continue": string;
  "common.getStarted": string;

  // Sidebar
  "sidebar.pendingUpdatesOne": string;
  "sidebar.pendingUpdatesMany": string;
  "sidebar.searchPlaceholder": string;
  "sidebar.searchAria": string;
  "sidebar.addRepo": string;
  "sidebar.checkAllTitle": string;
  "sidebar.reposAria": string;
  "sidebar.emptyNoRepos": string;
  "sidebar.emptyNoMatches": string;
  "sidebar.updatePending": string;
  "sidebar.upToDate": string;
  "sidebar.uninstalled": string;
  "sidebar.settings": string;

  // Welcome panel
  "welcome.title": string;
  "welcome.description": string;
  "welcome.addFirstRepo": string;

  // Status bar
  "statusBar.trackedOne": string;
  "statusBar.trackedMany": string;
  "statusBar.withUpdateOne": string;
  "statusBar.withUpdateMany": string;

  // App alerts & toasts
  "app.initError": string;
  "app.updateToastTitle": string;
  "app.updateToastBody": string;
  "app.removeRepoError": string;
  "app.checkNotModified": string;
  "app.checkUpdatedOne": string;
  "app.checkUpdatedMany": string;
  "app.checkError": string;
  "app.checkAllError": string;
  "app.setInstalledError": string;
  "app.downloadStarting": string;
  "app.downloadBackupNote": string;
  "app.downloadInstalledExtracted": string;
  "app.downloadInstalledSaved": string;
  "app.downloadCompleteTitle": string;
  "app.downloadCompleteBody": string;
  "app.downloadErrorDefault": string;
  "app.downloadFailedTitle": string;
  "app.checkInstallDirError": string;
  "app.cancelDownloadError": string;
  "app.openFolderError": string;
  "app.launchPortError": string;
  "app.saveThemeErrorTitle": string;
  "app.saveOnboardingErrorTitle": string;
  "app.saveLanguageErrorTitle": string;

  // Backend / network error mapping
  "error.internalLocked": string;
  "error.repoNotFound": string;
  "error.downloadCancelled": string;
  "error.msixAutostart": string;
  "error.rateLimited": string;
  "error.unauthorized": string;
  "error.notFound": string;
  "error.permission": string;
  "error.extract": string;
  "error.network": string;
  "error.vtInvalidApiKey": string;
  "error.vtInvalidInput": string;

  // Onboarding (2 steps)
  "onboarding.stepLabel": string;
  "onboarding.languageTitle": string;
  "onboarding.languageIntro": string;
  "onboarding.languageHint": string;
  "onboarding.langEsName": string;
  "onboarding.langEsSub": string;
  "onboarding.langEnName": string;
  "onboarding.langEnSub": string;
  "onboarding.themeTitle": string;
  "onboarding.themeIntro": string;
  "onboarding.themeGroupAria": string;
  "onboarding.themeHintBefore": string;
  "onboarding.themeHintStrong": string;

  // Add / Edit Repo Modal
  "repoModal.editTitle": string;
  "repoModal.addTitle": string;
  "repoModal.closeAria": string;
  "repoModal.provider": string;
  "repoModal.providerHint": string;
  "repoModal.providerGiteaCustom": string;
  "repoModal.providerGitlabCustom": string;
  "repoModal.baseUrl": string;
  "repoModal.baseUrlPlaceholder": string;
  "repoModal.repoLabelPrefix": string;
  "repoModal.repoLabelSuffix": string;
  "repoModal.placeholderGitlab": string;
  "repoModal.placeholderCodeberg": string;
  "repoModal.placeholderGiteaCustom": string;
  "repoModal.placeholderGithub": string;
  "repoModal.aliasLabel": string;
  "repoModal.aliasPlaceholder": string;
  "repoModal.errorMissingInput": string;
  "repoModal.errorMissingBaseUrl": string;
  "repoModal.errorUpdate": string;
  "repoModal.errorAdd": string;
  "repoModal.submitUpdating": string;
  "repoModal.submitAdding": string;
  "repoModal.submitUpdate": string;
  "repoModal.submitAdd": string;

  // Repo Detail
  "detail.newUpdate": string;
  "detail.openWeb": string;
  "detail.editRepo": string;
  "detail.openFolder": string;
  "detail.openFolderDefaultTitle": string;
  "detail.launchPort": string;
  "detail.launchExecTitle": string;
  "detail.launchPickTitle": string;
  "detail.changeExecutable": string;
  "detail.checking": string;
  "detail.checkUpdates": string;
  "detail.removeRepo": string;
  "detail.installedVersion": string;
  "detail.notDefined": string;
  "detail.latestVersion": string;
  "detail.notChecked": string;
  "detail.lastChecked": string;
  "detail.stage.downloading": string;
  "detail.stage.backingUp": string;
  "detail.stage.extracting": string;
  "detail.stage.completed": string;
  "detail.stage.cancelled": string;
  "detail.stage.error": string;
  "detail.tabsAria": string;
  "detail.tabRelease": string;
  "detail.tabReadme": string;
  "detail.tabHistory": string;
  "detail.noPublishedReleases": string;
  "detail.noCachedReleasesBefore": string;
  "detail.noCachedReleasesAfter": string;
  "detail.viewingOlderVersion": string;
  "detail.backToLatest": string;
  "detail.badgeLatest": string;
  "detail.badgePrerelease": string;
  "detail.badgeDraft": string;
  "detail.badgeInstalled": string;
  "detail.published": string;
  "detail.removeInstalled": string;
  "detail.markAsInstalled": string;
  "detail.viewOnProvider": string;
  "detail.downloadsTitle": string;
  "detail.noAssets": string;
  "detail.releaseNotesTitle": string;
  "detail.noReleaseNotes": string;
  "detail.readmeUpdated": string;
  "detail.openOnProvider": string;
  "detail.updatingReadme": string;
  "detail.refreshReadme": string;
  "detail.readmeFromCache": string;
  "detail.readmeLoadError": string;
  "detail.readmeNotModified": string;
  "detail.readmeRefreshed": string;
  "detail.readmeMissingShort": string;
  "detail.readmeRefreshError": string;
  "detail.readmeLoading": string;
  "detail.readmeMissingLong": string;
  "detail.readmeUnavailable": string;
  "detail.historyEmptyChecked": string;
  "detail.historyEmptyUncheckedBefore": string;
  "detail.historyEmptyUncheckedAfter": string;
  "detail.assetsCountOne": string;
  "detail.assetsCountMany": string;
  "detail.viewNotesAndDownloads": string;
  "detail.installedBadgeTitle": string;
  "detail.markInstalled": string;
  "detail.openReleaseOnProvider": string;

  // VirusTotal / AssetRow
  "asset.downloadsAbbrev": string;
  "asset.scanModeHash": string;
  "asset.scanModeUrl": string;
  "asset.vtScanning": string;
  "asset.vtCleanPill": string;
  "asset.vtCleanTitle": string;
  "asset.vtCachedNote": string;
  "asset.vtSuspiciousPill": string;
  "asset.vtSuspiciousTitle": string;
  "asset.vtMaliciousPill": string;
  "asset.vtPendingPill": string;
  "asset.vtScanBtnHash": string;
  "asset.vtScanBtnUrl": string;
  "asset.vtScanBtnMissing": string;
  "asset.vtRescan": string;
  "asset.vtScan": string;
  "asset.download": string;
  "asset.vtMissingKeyMsg": string;
  "asset.goToSettings": string;
  "asset.openInVt": string;
  "asset.dismissAria": string;
  "asset.vtDetailMethod": string;
  "asset.vtDetailCounts": string;
  "asset.vtDetailCache": string;
  "asset.vtViewReport": string;
  "asset.vtHideDetailAria": string;
  "asset.vtMaliciousSummaryOne": string;
  "asset.vtMaliciousSummaryMany": string;
  "asset.vtSuspiciousSummaryOne": string;
  "asset.vtSuspiciousSummaryMany": string;
  "asset.vtConfirmMaliciousOne": string;
  "asset.vtConfirmMaliciousMany": string;
  "asset.vtDownloadAnyway": string;
  "asset.vtPendingDesc": string;
  "asset.vtOpenReport": string;
  "asset.vtOpenWeb": string;
  "asset.vtRateLimitFallback": string;
  "asset.vtErrorFallback": string;

  // Download Setup Modal
  "downloadSetup.title": string;
  "downloadSetup.introBefore": string;
  "downloadSetup.introMid": string;
  "downloadSetup.introAfter": string;
  "downloadSetup.introStrong": string;
  "downloadSetup.baseDirLabel": string;
  "downloadSetup.resetDefaultDir": string;
  "downloadSetup.customDirHint": string;
  "downloadSetup.saveToHintBefore": string;
  "downloadSetup.saveToHintAfter": string;
  "downloadSetup.autoExtractTitle": string;
  "downloadSetup.autoExtractDesc": string;
  "downloadSetup.deleteZipTitle": string;
  "downloadSetup.deleteZipDesc": string;
  "downloadSetup.rememberPrefs": string;
  "downloadSetup.pickDirError": string;
  "downloadSetup.saveError": string;
  "downloadSetup.confirm": string;

  // Install Conflict Modal
  "conflict.title": string;
  "conflict.introBefore": string;
  "conflict.introBeforeInstall": string;
  "conflict.replaceTitle": string;
  "conflict.replaceDesc": string;
  "conflict.backupTitle": string;
  "conflict.backupDescBefore": string;
  "conflict.backupDescAfter": string;

  // Select Executable Modal
  "exec.title": string;
  "exec.introBefore": string;
  "exec.introStrong": string;
  "exec.introAfter": string;
  "exec.browseFile": string;
  "exec.loading": string;
  "exec.emptyBefore": string;
  "exec.emptyStrong": string;
  "exec.emptyAfter": string;
  "exec.listError": string;
  "exec.pickError": string;
  "exec.missingSelection": string;
  "exec.saveError": string;
  "exec.saveAndLaunch": string;
  "exec.saveExecutable": string;

  // Toast
  "toast.closeAria": string;

  // Settings
  "settings.title": string;
  "settings.subtitle": string;
  "settings.languageTitle": string;
  "settings.languageDesc": string;
  "settings.languageAria": string;
  "settings.languageSavedToast": string;
  "settings.languageErrorToast": string;
  "settings.savedToast": string;
  "settings.saveErrorToast": string;
  "settings.trayTitle": string;
  "settings.trayDesc": string;
  "settings.closeToTrayTitle": string;
  "settings.closeToTrayDesc": string;
  "settings.minimizeToTrayTitle": string;
  "settings.minimizeToTrayDesc": string;
  "settings.bgCheckTitle": string;
  "settings.bgCheckDesc": string;
  "settings.intervalTitle": string;
  "settings.intervalDesc": string;
  "settings.intervalMinutes": string;
  "settings.intervalHour": string;
  "settings.intervalHours": string;
  "settings.intervalDay": string;
  "settings.notificationsTitle": string;
  "settings.notificationsDesc": string;
  "settings.autostartTitle": string;
  "settings.autostartDesc": string;
  "settings.autostartEnabled": string;
  "settings.autostartDisabled": string;
  "settings.autostartEnabledHint": string;
  "settings.autostartError": string;
  "settings.downloadsTitle": string;
  "settings.downloadsDescBefore": string;
  "settings.downloadsDescMid": string;
  "settings.baseDirLabel": string;
  "settings.resetDefaultDir": string;
  "settings.autoExtractTitle": string;
  "settings.autoExtractDesc": string;
  "settings.deleteZipTitle": string;
  "settings.deleteZipDesc": string;
  "settings.askBeforeDownloadTitle": string;
  "settings.askBeforeDownloadDesc": string;
  "settings.customDirsTitle": string;
  "settings.customDirsDesc": string;
  "settings.customDirsEmpty": string;
  "settings.customDirBadge": string;
  "settings.useBaseDir": string;
  "settings.restoreBaseDirAria": string;
  "settings.customDirSaved": string;
  "settings.customDirError": string;
  "settings.customDirRestored": string;
  "settings.customDirRestoreError": string;
  "settings.pickDirError": string;
  "settings.patTitle": string;
  "settings.patDescBefore": string;
  "settings.patDescAfter": string;
  "settings.patLabel": string;
  "settings.patPlaceholder": string;
  "settings.hideToken": string;
  "settings.showToken": string;
  "settings.saveSettings": string;
  "settings.clearToken": string;
  "settings.savedLocalFeedback": string;
  "settings.saveSettingsError": string;
  "settings.tokenClearedFeedback": string;
  "settings.tokenClearError": string;
  "settings.vtTitle": string;
  "settings.vtDescBefore": string;
  "settings.vtDescLimit": string;
  "settings.vtDescMid": string;
  "settings.vtGetFreeKey": string;
  "settings.vtKeyLabel": string;
  "settings.vtKeyPlaceholder": string;
  "settings.hideKey": string;
  "settings.showKey": string;
  "settings.vtSavedToast": string;
  "settings.vtClearedToast": string;
  "settings.vtSaveError": string;
  "settings.vtClearError": string;
  "settings.dataDirTitle": string;
  "settings.dataDirDescBefore": string;
  "settings.dataDirDescAfter": string;
  "settings.resolvingPath": string;

  // Appearance panel
  "appearance.title": string;
  "appearance.desc": string;
  "appearance.presetsTitle": string;
  "appearance.presetsAria": string;
  "appearance.accentsTitle": string;
  "appearance.primaryLabel": string;
  "appearance.primaryHint": string;
  "appearance.secondaryLabel": string;
  "appearance.secondaryHint": string;
  "appearance.resetToThemeTitle": string;
  "appearance.resetToTheme": string;
  "appearance.customPickerAria": string;
  "appearance.customPickerLabel": string;
  "appearance.livePreviewAria": string;
  "appearance.previewPrimaryBtn": string;
  "appearance.previewUpdateBadge": string;
  "appearance.previewLatestBadge": string;
  "appearance.resetDefault": string;

  // Theme taglines
  "theme.carbon.tagline": string;
  "theme.neon.tagline": string;
  "theme.emerald.tagline": string;
  "theme.slate.tagline": string;

  // Palette color names
  "color.indigo": string;
  "color.indigoLight": string;
  "color.blue": string;
  "color.cyan": string;
  "color.cyanLight": string;
  "color.emerald": string;
  "color.mint": string;
  "color.coral": string;
  "color.amber": string;
  "color.violet": string;
  "color.lavender": string;
  "color.red": string;
  "color.teal": string;
  "color.lime": string;
  "color.salmon": string;
  "color.gray": string;
}

export type TranslationKey = keyof TranslationSchema;
