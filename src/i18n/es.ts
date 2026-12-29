import type { TranslationSchema } from "./types";

export const es: TranslationSchema = {
  // Common
  "common.cancel": "Cancelar",
  "common.close": "Cerrar",
  "common.save": "Guardar",
  "common.saving": "Guardando...",
  "common.retry": "Reintentar",
  "common.browse": "Examinar...",
  "common.clear": "Limpiar",
  "common.back": "Atrás",
  "common.continue": "Continuar",
  "common.getStarted": "Comenzar",

  // Sidebar
  "sidebar.pendingUpdatesOne": "1 actualización pendiente",
  "sidebar.pendingUpdatesMany": "{count} actualizaciones pendientes",
  "sidebar.searchPlaceholder": "Buscar repositorio...",
  "sidebar.searchAria": "Buscar repositorio",
  "sidebar.viewSwitchToFlat": "Agrupado por plataforma · Cambiar a lista simple",
  "sidebar.viewSwitchToGrouped": "Lista simple · Agrupar por plataforma",
  "sidebar.viewToggleAria": "Alternar vista agrupada por plataforma",
  "sidebar.groupCountAriaOne": "1 elemento en {platform}",
  "sidebar.groupCountAriaMany": "{count} elementos en {platform}",
  "sidebar.groupHasUpdatesOne": "1 actualización pendiente en {platform}",
  "sidebar.groupHasUpdatesMany": "{count} actualizaciones pendientes en {platform}",
  "sidebar.addRepo": "Agregar repositorio",
  "sidebar.explore": "Explorar",
  "sidebar.checkAllTitle": "Buscar actualizaciones en todos",
  "sidebar.reposAria": "Repositorios seguidos",
  "sidebar.emptyNoRepos": "Todavía no sigues ningún repositorio.",
  "sidebar.emptyNoMatches": "No hay coincidencias para tu búsqueda.",
  "sidebar.updatePending": "Actualización pendiente",
  "sidebar.upToDate": "Al día",
  "sidebar.uninstalled": "Sin instalar",
  "sidebar.settings": "Ajustes",

  // Welcome panel
  "welcome.title": "Bienvenido a PortDock",
  "welcome.description":
    "Monitorea, descarga y gestiona releases open-source desde GitHub, GitLab, Codeberg y Gitea/Forgejo con caché ETag.",
  "welcome.addFirstRepo": "+ Agregar tu primer repositorio",

  // Status bar
  "statusBar.trackedOne": "repositorio en seguimiento",
  "statusBar.trackedMany": "repositorios en seguimiento",
  "statusBar.withUpdateOne": "con actualización disponible",
  "statusBar.withUpdateMany": "con actualizaciones disponibles",

  // App alerts & toasts
  "app.initError": "Error al inicializar los datos locales de PortDock.",
  "app.updateToastTitle": "Nueva actualización",
  "app.updateToastBody": "{alias} {version} ya está disponible.",
  "app.removeRepoError": "No se pudo eliminar el repositorio.",
  "app.checkNotModified":
    "Sin cambios (304 Not Modified — ETag caché sin consumir rate limit).",
  "app.checkUpdatedOne": "Actualizado: 1 release obtenida.",
  "app.checkUpdatedMany": "Actualizado: {count} releases obtenidas.",
  "app.checkError": "Error al consultar actualizaciones.",
  "app.checkAllError": "No se pudieron actualizar los repositorios.",
  "app.setInstalledError": "No se pudo actualizar la versión instalada.",
  "app.downloadStarting": "Iniciando descarga...",
  "app.downloadBackupNote": " Backup guardado en {path}.",
  "app.downloadInstalledExtracted":
    "Instalado {version} en {path} (ZIP descomprimido).{backup}",
  "app.downloadInstalledSaved": "Guardado {version} en {path}.{backup}",
  "app.downloadCompleteTitle": "Descarga completada",
  "app.downloadCompleteBody": "{alias} {version} instalado correctamente.",
  "app.downloadErrorDefault": "Error durante la descarga o instalación.",
  "app.downloadFailedTitle": "Falló la descarga",
  "app.checkInstallDirError": "No se pudo verificar la carpeta de instalación.",
  "app.cancelDownloadError": "No se pudo cancelar la descarga.",
  "app.openFolderError": "No se pudo abrir la carpeta.",
  "app.openFileError": "No se pudo abrir el archivo con la aplicación predeterminada.",
  "app.launchPortError": "No se pudo ejecutar el port.",
  "app.saveThemeErrorTitle": "No se pudo guardar el tema",
  "app.saveOnboardingErrorTitle": "No se pudo guardar la selección de tema",
  "app.saveLanguageErrorTitle": "No se pudo guardar el idioma",

  // Backend / network error mapping
  "error.internalLocked": "Estado interno bloqueado. Inténtalo de nuevo.",
  "error.repoNotFound": "Repositorio no encontrado.",
  "error.downloadCancelled": "Descarga cancelada.",
  "error.msixAutostart":
    "En la versión de Microsoft Store (MSIX), el inicio con Windows se gestiona desde Configuración de Windows → Aplicaciones → Inicio.",
  "error.rateLimited":
    "Límite de peticiones alcanzado. Inténtalo de nuevo en unos minutos o añade un token en Ajustes.",
  "error.unauthorized":
    "No autorizado (401). Verifica tu token en Ajustes.",
  "error.notFound": "Recurso no encontrado (404).",
  "error.permission":
    "Permiso denegado al acceder al archivo o carpeta.",
  "error.extract": "No se pudo descomprimir el archivo .zip.",
  "error.network": "Error de red. Revisa tu conexión e inténtalo de nuevo.",
  "error.vtInvalidApiKey":
    "API key de VirusTotal inválida. Revisa tu clave en Ajustes.",
  "error.vtInvalidInput": "La URL o el hash del archivo no son válidos.",
  "error.missingCurseForgeKey":
    "Configura tu API key de CurseForge en Ajustes → Seguridad para consultar este proyecto.",

  // Onboarding (2 steps)
  "onboarding.stepLabel": "{step} / 2",
  "onboarding.languageTitle": "Elige tu idioma / Choose your language",
  "onboarding.languageIntro":
    "Selecciona el idioma de la interfaz. Puedes cambiarlo cuando quieras en Ajustes.",
  "onboarding.languageHint":
    "El idioma se aplica al instante en toda la aplicación y en la bandeja del sistema.",
  "onboarding.langEsName": "Español",
  "onboarding.langEsSub": "Interfaz y notificaciones en español",
  "onboarding.langEnName": "English",
  "onboarding.langEnSub": "Interface and notifications in English",
  "onboarding.themeTitle": "Elige tu tema",
  "onboarding.themeIntro":
    "Selecciona el estilo visual que prefieras. Al hacer clic en una tarjeta, la app cambia en vivo antes de confirmar.",
  "onboarding.themeGroupAria": "Temas disponibles",
  "onboarding.themeHintBefore":
    "Siempre podrás cambiar el tema o personalizar los colores en ",
  "onboarding.themeHintStrong": "Ajustes → Apariencia",

  // Add / Edit Repo Modal
  "repoModal.editTitle": "Editar repositorio",
  "repoModal.addTitle": "Agregar repositorio",
  "repoModal.closeAria": "Cerrar modal",
  "repoModal.provider": "Proveedor",
  "repoModal.providerHint":
    "Si pegas una URL completa abajo (GitHub, GitLab, Codeberg, Modrinth, Hangar o CurseForge), detectaremos el proveedor automáticamente.",
  "repoModal.providerModrinth": "Modrinth (Minecraft)",
  "repoModal.providerHangar": "Hangar · PaperMC (Minecraft)",
  "repoModal.providerCurseforge": "CurseForge (Minecraft)",
  "repoModal.providerGiteaCustom": "Gitea / Forgejo (Host personalizado)",
  "repoModal.providerGitlabCustom": "GitLab (Host personalizado)",
  "repoModal.baseUrl": "URL base del servidor",
  "repoModal.baseUrlPlaceholder": "https://git.ejemplo.com",
  "repoModal.repoLabelPrefix": "Repositorio (",
  "repoModal.repoLabelSuffix": " o URL completa)",
  "repoModal.repoLabelMinecraft": "Proyecto de Minecraft (URL completa, slug o ID)",
  "repoModal.placeholderGitlab":
    "Ej: grupo/proyecto o https://gitlab.com/grupo/proyecto",
  "repoModal.placeholderCodeberg":
    "Ej: owner/repo o https://codeberg.org/owner/repo",
  "repoModal.placeholderGiteaCustom":
    "Ej: owner/repo o https://mi-servidor.ejemplo/owner/repo",
  "repoModal.placeholderGithub":
    "Ej: tauri-apps/tauri o https://github.com/owner/repo",
  "repoModal.placeholderModrinth":
    "Ej: sodium o https://modrinth.com/mod/sodium",
  "repoModal.placeholderHangar":
    "Ej: PaperMC/Geyser o https://hangar.papermc.io/PaperMC/Geyser",
  "repoModal.placeholderCurseforge":
    "Ej: 238222 o https://www.curseforge.com/minecraft/mc-mods/jei",
  "repoModal.modFiltersTitle": "Filtros de compatibilidad",
  "repoModal.modFiltersOptional": "(opcionales)",
  "repoModal.modFiltersLoaderLabel": "Loader / Plataforma",
  "repoModal.modFiltersLoaderAll": "Todos",
  "repoModal.modFiltersMcVersionLabel": "Versión de Minecraft",
  "repoModal.modFiltersMcVersionPlaceholder": "Cualquiera (ej: 1.21.4)",
  "repoModal.modFiltersChannelLabel": "Canal de versiones",
  "repoModal.modFiltersChannelStable": "Solo estables (Release)",
  "repoModal.modFiltersChannelAll": "Incluir Beta / Alpha",
  "repoModal.customInstallDirLabel": "Carpeta destino personalizada (opcional)",
  "repoModal.customInstallDirHint":
    "Úsala si guardas este mod en una instancia aparte (ej. Prism Launcher). Si está vacío se usa la carpeta de Minecraft configurada en Ajustes.",
  "repoModal.customInstallDirReset": "Usar carpeta automática",
  "repoModal.aliasLabel": "Alias corto (opcional)",
  "repoModal.aliasPlaceholder": "Ej: Mi proyecto",
  "repoModal.errorMissingInput":
    "Ingresa 'owner/repo' o la URL completa del repositorio.",
  "repoModal.errorMissingBaseUrl":
    "Ingresa la URL base del servidor (ej: https://git.ejemplo.com).",
  "repoModal.errorUpdate": "No se pudo actualizar el repositorio.",
  "repoModal.errorAdd": "No se pudo agregar el repositorio.",
  "repoModal.submitUpdating": "Guardando...",
  "repoModal.submitAdding": "Agregando...",
  "repoModal.submitUpdate": "Guardar cambios",
  "repoModal.submitAdd": "Agregar y consultar",
  "repoModal.searchOnlineCta": "¿No tienes la URL? Buscar online →",

  // Repo Detail
  "detail.newUpdate": "Nueva actualización",
  "detail.openWeb": "Abrir en web",
  "detail.editRepo": "Editar repositorio",
  "detail.openFolder": "Abrir carpeta",
  "detail.openFolderDefaultTitle": "Abrir carpeta de instalación",
  "detail.launchPort": "Ejecutar Port",
  "detail.launchExecTitle": "Ejecutar {path}",
  "detail.launchPickTitle": "Elegir ejecutable y lanzar port",
  "detail.changeExecutable": "Cambiar ejecutable principal",
  "detail.checking": "Consultando...",
  "detail.checkUpdates": "Buscar actualizaciones",
  "detail.removeRepo": "Eliminar repositorio",
  "detail.installedVersion": "Versión instalada",
  "detail.notDefined": "No definida",
  "detail.latestVersion": "Última versión",
  "detail.notChecked": "Sin consultar",
  "detail.lastChecked": "Última comprobación",
  "detail.stage.downloading": "Descargando",
  "detail.stage.verifying": "Verificando",
  "detail.stage.checksumMismatch": "Checksum inválido",
  "detail.stage.backingUp": "Guardando backup",
  "detail.stage.extracting": "Descomprimiendo",
  "detail.stage.completed": "Completado",
  "detail.stage.cancelled": "Cancelado",
  "detail.stage.error": "Error",
  "detail.verifyingSha256": "Verificando SHA-256...",
  "detail.verifyingChecksum": "Verificando integridad...",
  "detail.modFilterBarAria": "Filtros rápidos de compatibilidad de Minecraft",
  "detail.modFilterLoaderAria": "Filtrar por loader o plataforma",
  "detail.modFilterVersionAria": "Filtrar por versión de Minecraft",
  "detail.modFilterAllLoaders": "Todos los loaders",
  "detail.modFilterAllVersions": "Cualquier versión MC",
  "detail.modFilterIncludeBeta": "Beta / Alpha",
  "detail.modFilterClear": "Limpiar",
  "detail.modFilterNoMatches":
    "Ninguna release coincide con los filtros de compatibilidad actuales.",
  "detail.modFilterCount": "{shown} / {total}",
  "detail.openWithLauncher": "Abrir con launcher",
  "detail.modpackReadyTitle": "Modpack listo para importar",
  "detail.modpackReadyDesc": "Guardado: {asset}",
  "detail.tabsAria": "Secciones del repositorio",
  "detail.tabRelease": "Release actual y descargas",
  "detail.tabReadme": "README",
  "detail.tabHistory": "Historial de releases",
  "detail.noPublishedReleases":
    "Este repositorio no tiene releases publicadas todavía.",
  "detail.noCachedReleasesBefore":
    "Aún no hay releases cacheadas para este repositorio. Pulsa ",
  "detail.noCachedReleasesAfter": " para consultar la API.",
  "detail.viewingOlderVersion": "Viendo una versión anterior:",
  "detail.backToLatest": "Volver a la más reciente ({version})",
  "detail.badgeLatest": "Más reciente",
  "detail.badgePrerelease": "Pre-release",
  "detail.badgeBeta": "Beta",
  "detail.badgeAlpha": "Alpha",
  "detail.badgeDraft": "Draft",
  "detail.badgeInstalled": "Instalada",
  "detail.published": "Publicado: {date}",
  "detail.removeInstalled": "Quitar instalada",
  "detail.markAsInstalled": "Marcar como instalada",
  "detail.viewOnProvider": "Ver en {provider}",
  "detail.downloadsTitle": "Descargas ({count})",
  "detail.noAssets": "Esta release no incluye archivos adjuntos descargables.",
  "detail.releaseNotesTitle": "Notas de la versión",
  "detail.noReleaseNotes": "Esta release no incluye notas de cambios.",
  "detail.readmeUpdated": "Actualizado: {date}",
  "detail.openOnProvider": "Abrir en {provider}",
  "detail.updatingReadme": "Actualizando...",
  "detail.refreshReadme": "Actualizar README",
  "detail.readmeFromCache": "Cargado desde caché local.",
  "detail.readmeLoadError": "No se pudo obtener el README del repositorio.",
  "detail.readmeNotModified": "Sin cambios (304 Not Modified — caché ETag).",
  "detail.readmeRefreshed": "README actualizado y guardado en caché local.",
  "detail.readmeMissingShort": "Este repositorio no tiene README.",
  "detail.readmeRefreshError":
    "No se pudo actualizar el README del repositorio.",
  "detail.readmeLoading": "Cargando README del repositorio...",
  "detail.readmeMissingLong":
    "Este repositorio no tiene un archivo README disponible.",
  "detail.readmeUnavailable": "No se pudo cargar el README en este momento.",
  "detail.historyEmptyChecked":
    "Este repositorio no tiene releases en su historial.",
  "detail.historyEmptyUncheckedBefore":
    "Aún no hay releases cacheadas. Pulsa ",
  "detail.historyEmptyUncheckedAfter": " para consultar el historial.",
  "detail.assetsCountOne": "1 archivo",
  "detail.assetsCountMany": "{count} archivos",
  "detail.viewNotesAndDownloads": "Ver notas y descargas",
  "detail.installedBadgeTitle": "Esta versión está marcada como instalada",
  "detail.markInstalled": "Marcar instalada",
  "detail.openReleaseOnProvider": "Abrir release en {provider}",

  // VirusTotal / AssetRow
  "asset.downloadsAbbrev": "{count} desc.",
  "asset.scanModeHash": "Hash SHA-256",
  "asset.scanModeUrl": "URL",
  "asset.vtScanning": "Consultando VirusTotal...",
  "asset.vtCleanPill": "0/{total} motores · Limpio",
  "asset.vtCleanTitle": "Analizado por {mode}{cached}. Clic para ver detalle.",
  "asset.vtCachedNote": " (caché 24 h)",
  "asset.vtSuspiciousPill": "{count}/{total} detecciones · Sospechoso",
  "asset.vtSuspiciousTitle": "Analizado por {mode}. Clic para ver detalle.",
  "asset.vtMaliciousPill": "{count}/{total} detecciones",
  "asset.vtPendingPill": "En cola",
  "asset.vtScanBtnHash": "Analizar en VirusTotal por hash SHA-256",
  "asset.vtScanBtnUrl": "Analizar en VirusTotal por URL",
  "asset.vtScanBtnMissing": "Configurar API key de VirusTotal para analizar",
  "asset.vtRescan": "Reanalizar",
  "asset.vtScan": "Analizar",
  "asset.download": "Descargar",
  "asset.openOnProvider": "Abrir en {provider}",
  "asset.externalOnlyTooltip":
    "El autor deshabilitó las descargas directas de terceros. Se abrirá en el navegador.",
  "asset.vtMissingKeyMsg":
    "Configura tu API key gratuita de VirusTotal en Ajustes para analizar este archivo antes de descargarlo.",
  "asset.goToSettings": "Ir a Ajustes",
  "asset.openInVt": "Abrir en VirusTotal",
  "asset.dismissAria": "Cerrar aviso",
  "asset.vtDetailMethod": "Método: ",
  "asset.vtDetailCounts":
    " · Maliciosos: {malicious}, sospechosos: {suspicious}, limpios: {harmless}, sin detectar: {undetected}",
  "asset.vtDetailCache": " · Caché 24 h",
  "asset.vtViewReport": "Ver reporte",
  "asset.vtHideDetailAria": "Ocultar detalle",
  "asset.vtMaliciousSummaryOne":
    "VirusTotal reportó 1 detección maliciosa ({mode}).",
  "asset.vtMaliciousSummaryMany":
    "VirusTotal reportó {count} detecciones maliciosas ({mode}).",
  "asset.vtSuspiciousSummaryOne":
    "VirusTotal marcó 1 motor como sospechoso ({mode}).",
  "asset.vtSuspiciousSummaryMany":
    "VirusTotal marcó {count} motores como sospechosos ({mode}).",
  "asset.vtConfirmMaliciousOne":
    "Este archivo tiene 1 detección en VirusTotal. ¿Seguro que quieres descargarlo?",
  "asset.vtConfirmMaliciousMany":
    "Este archivo tiene {count} detecciones en VirusTotal. ¿Seguro que quieres descargarlo?",
  "asset.vtDownloadAnyway": "Descargar igualmente",
  "asset.vtPendingDesc":
    "El análisis sigue en cola en VirusTotal. Puedes reintentar en unos segundos o abrir el reporte en el navegador.",
  "asset.vtOpenReport": "Abrir reporte",
  "asset.vtOpenWeb": "Abrir en web",
  "asset.vtRateLimitFallback":
    "Límite de la API gratuita de VirusTotal (4 req/min) alcanzado. Espera unos segundos.",
  "asset.vtErrorFallback": "No se pudo completar el análisis en VirusTotal.",
  "asset.shaVerified": "SHA-256 verificado",
  "asset.shaVerifiedTitle": "Integridad verificada · SHA-256: {hash}",
  "asset.sha512Verified": "SHA-512 verificado",
  "asset.sha512VerifiedTitle": "Integridad verificada · SHA-512: {hash}",
  "asset.shaUnavailable": "Sin checksum",
  "asset.shaUnavailableTitle": "La release no incluye checksum · SHA-256 calculado: {hash}",

  // SHA-256 mismatch modal
  "checksum.mismatchTitle": "La verificación SHA-256 falló",
  "checksum.mismatchSubtitle":
    "El hash calculado del archivo descargado no coincide con el checksum esperado de la release. La extracción automática se detuvo por seguridad.",
  "checksum.mismatchFileLabel": "Archivo descargado",
  "checksum.mismatchExpectedLabel": "SHA-256 esperado (release)",
  "checksum.mismatchActualLabel": "SHA-256 calculado (archivo)",
  "checksum.mismatchWarningNote":
    "Esto puede indicar una descarga corrupta o un archivo alterado. Se recomienda eliminarlo y volver a descargarlo.",
  "checksum.deleteFile": "Eliminar archivo",
  "checksum.deletingFile": "Eliminando...",
  "checksum.continueAnyway": "Continuar igualmente",
  "checksum.continuing": "Continuando...",
  "checksum.deletedToastTitle": "Archivo eliminado",
  "checksum.deletedToastBody": "Se eliminó {asset} porque su SHA-256 no coincidía.",
  "checksum.discardError": "No se pudo eliminar el archivo temporal.",

  // Download Setup Modal
  "downloadSetup.title": "Configurar descargas",
  "downloadSetup.introBefore": "Antes de descargar ",
  "downloadSetup.introMid": " de ",
  "downloadSetup.introAfter":
    ", elige dónde guardar tus ports y cómo gestionar los archivos .zip. Podrás cambiarlo cuando quieras en ",
  "downloadSetup.introStrong": "Ajustes → Descargas",
  "downloadSetup.baseDirLabel": "Carpeta base de guardado",
  "downloadSetup.resetDefaultDir": "Restaurar carpeta por defecto",
  "downloadSetup.customDirHint":
    "Este repositorio tiene una carpeta personalizada: ",
  "downloadSetup.targetDirLabel": "Carpeta destino para este proyecto",
  "downloadSetup.mcTargetDirHint":
    "Enrutamiento automático de Minecraft. Puedes elegir una carpeta propia si usas una instancia aparte (ej. Prism Launcher).",
  "downloadSetup.overrideRepoDirBtn": "Cambiar solo para este proyecto",
  "downloadSetup.resetRepoDirBtn": "Usar ruta automática",
  "downloadSetup.saveToHintBefore": "Se guardará en ",
  "downloadSetup.saveToHintAfter": " → subcarpeta ",
  "downloadSetup.autoExtractTitle": "Descomprimir .zip automáticamente",
  "downloadSetup.autoExtractDesc":
    "Si está desactivado, el archivo descargado solo se guarda en la subcarpeta del repositorio sin extraerlo.",
  "downloadSetup.deleteZipTitle": "Borrar el .zip tras descomprimir",
  "downloadSetup.deleteZipDesc":
    "Elimina el archivo comprimido temporal cuando la extracción termina correctamente.",
  "downloadSetup.rememberPrefs":
    "Recordar estas preferencias para futuras descargas",
  "downloadSetup.pickDirError": "No se pudo abrir el selector de carpeta.",
  "downloadSetup.saveError":
    "No se pudieron guardar las preferencias de descarga.",
  "downloadSetup.confirm": "Guardar y descargar",

  // Install Conflict Modal
  "conflict.title": "Instalación existente detectada",
  "conflict.introBefore": "Ya existe una versión instalada de ",
  "conflict.introBeforeInstall": " antes de instalar ",
  "conflict.replaceTitle": "Reemplazar versión anterior",
  "conflict.replaceDesc":
    "Sobrescribe los archivos en la carpeta actual manteniendo los que no se reemplacen.",
  "conflict.backupTitle": "Guardar backup e instalación limpia",
  "conflict.backupDescBefore": "Mueve la versión previa a ",
  "conflict.backupDescAfter": " y extrae la nueva en una carpeta limpia.",

  // Select Executable Modal
  "exec.title": "Ejecutable principal — {alias}",
  "exec.introBefore": "Elige el ejecutable que se lanzará al pulsar ",
  "exec.introStrong": "Ejecutar Port",
  "exec.introAfter": ". Se recordará para futuras ejecuciones.",
  "exec.browseFile": "Examinar archivo...",
  "exec.loading": "Buscando ejecutables en la carpeta...",
  "exec.emptyBefore": "No se detectaron ejecutables automáticamente. Usa ",
  "exec.emptyStrong": "Examinar archivo...",
  "exec.emptyAfter": " para seleccionarlo manualmente.",
  "exec.listError": "No se pudieron buscar ejecutables en la carpeta.",
  "exec.pickError": "No se pudo abrir el selector de archivos.",
  "exec.missingSelection": "Selecciona un ejecutable principal.",
  "exec.saveError": "No se pudo guardar el ejecutable.",
  "exec.saveAndLaunch": "Guardar y ejecutar",
  "exec.saveExecutable": "Guardar ejecutable",

  // Toast
  "toast.closeAria": "Cerrar notificación",

  // Settings
  "settings.title": "Ajustes",
  "settings.subtitle":
    "Configuración de idioma, apariencia, descargas, credenciales y persistencia local.",
  "settings.languageTitle": "Idioma",
  "settings.languageDesc":
    "Cambia el idioma de toda la interfaz, el menú de la bandeja del sistema y las notificaciones nativas al instante.",
  "settings.languageAria": "Idioma de la aplicación",
  "settings.languageSavedToast": "Idioma actualizado",
  "settings.languageErrorToast": "No se pudo guardar el idioma",
  "settings.savedToast": "Ajustes guardados",
  "settings.saveErrorToast": "No se pudieron guardar los ajustes",
  "settings.trayTitle": "Segundo plano y bandeja",
  "settings.trayDesc":
    "PortDock puede quedarse en la bandeja del sistema (iconos ocultos) usando solo el backend ligero de Rust, y avisarte con una notificación nativa cuando salga una nueva release.",
  "settings.closeToTrayTitle": "Cerrar a la bandeja",
  "settings.closeToTrayDesc":
    "Al cerrar la ventana, PortDock se oculta en la bandeja en lugar de salir.",
  "settings.minimizeToTrayTitle": "Minimizar a la bandeja",
  "settings.minimizeToTrayDesc":
    "Al minimizar, la ventana desaparece de la barra de tareas y queda en la bandeja.",
  "settings.bgCheckTitle": "Buscar actualizaciones en segundo plano",
  "settings.bgCheckDesc":
    "Chequeo liviano con ETag (las respuestas 304 no consumen rate limit).",
  "settings.intervalTitle": "Intervalo de comprobación",
  "settings.intervalDesc": "Cada cuánto consulta el backend en segundo plano.",
  "settings.intervalMinutes": "Cada {count} minutos",
  "settings.intervalHour": "Cada hora",
  "settings.intervalHours": "Cada {count} horas",
  "settings.intervalDay": "Una vez al día",
  "settings.notificationsTitle": "Notificaciones de escritorio",
  "settings.notificationsDesc":
    "Muestra una notificación nativa al detectar una nueva release.",
  "settings.autostartTitle": "Iniciar con el sistema",
  "settings.autostartDesc":
    "Arranca PortDock al iniciar sesión, directamente oculto en la bandeja.",
  "settings.autostartEnabled": "Inicio con el sistema activado",
  "settings.autostartDisabled": "Inicio con el sistema desactivado",
  "settings.autostartEnabledHint":
    "PortDock arrancará directo en la bandeja.",
  "settings.autostartError": "No se pudo cambiar el inicio con el sistema",
  "settings.downloadsTitle": "Descargas e instalación",
  "settings.downloadsDescBefore":
    "Carpeta base donde se extraerán los ports descargados. Cada repositorio se guarda en ",
  "settings.downloadsDescMid":
    ". Si dejas el campo vacío, se usa la ruta por defecto: ",
  "settings.baseDirLabel": "Carpeta base de instalación",
  "settings.resetDefaultDir": "Restaurar carpeta por defecto",
  "settings.autoExtractTitle": "Descomprimir .zip automáticamente",
  "settings.autoExtractDesc":
    "Si está desactivado, los archivos descargados se guardan en la subcarpeta del repositorio sin extraer.",
  "settings.deleteZipTitle": "Borrar el .zip temporal tras descomprimir",
  "settings.deleteZipDesc":
    "Elimina el archivo comprimido cuando la extracción termina correctamente.",
  "settings.askBeforeDownloadTitle": "Volver a preguntar antes de descargar",
  "settings.askBeforeDownloadDesc":
    "Muestra el diálogo de configuración rápida de descargas la próxima vez que descargues un asset.",
  "settings.customDirsTitle": "Carpetas personalizadas por repositorio",
  "settings.mcSectionTitle": "Minecraft",
  "settings.mcModsDirLabel": "Carpeta de mods de Minecraft",
  "settings.mcModsDirReset": "Restablecer carpeta de mods por defecto",
  "settings.mcModsDirSavedToast": "Carpeta de mods de Minecraft guardada",
  "settings.mcModsDirResetToast": "Carpeta de mods restablecida al valor por defecto",
  "settings.mcModpacksDirLabel": "Carpeta de modpacks",
  "settings.mcModpacksDirReset": "Restablecer carpeta de modpacks por defecto",
  "settings.mcModpacksDirHint":
    "Los modpacks (.mrpack / .zip) se guardan sin descomprimir, listos para importar en Prism Launcher, Modrinth App o similar. Los resource packs y shaders se guardan en carpetas hermanas de mods.",
  "settings.mcModpacksDirSavedToast": "Carpeta de modpacks guardada",
  "settings.mcModpacksDirResetToast": "Carpeta de modpacks restablecida al valor por defecto",
  "settings.customDirsDesc":
    "Opcional: define una carpeta de destino específica (por ejemplo en otro disco) para un repositorio puntual.",
  "settings.customDirsEmpty":
    "Añade un repositorio para configurar una carpeta de destino personalizada.",
  "settings.customDirBadge": "Personalizada",
  "settings.useBaseDir": "Usar carpeta base",
  "settings.restoreBaseDirAria": "Restaurar carpeta base para {alias}",
  "settings.customDirSaved": "Carpeta personalizada guardada",
  "settings.customDirError": "No se pudo guardar la carpeta personalizada",
  "settings.customDirRestored": "Carpeta restaurada al valor base",
  "settings.customDirRestoreError": "No se pudo restaurar la carpeta",
  "settings.pickDirError": "No se pudo abrir el selector de carpeta.",
  "settings.tokensTitle": "Tokens de acceso (opcionales)",
  "settings.tokensDesc":
    "Los tokens solo se guardan localmente en tu equipo y sirven para evitar rate-limits o acceder a repositorios privados.",
  "settings.tokensGithubLabel": "GitHub",
  "settings.tokensGithubPlaceholder": "ghp_... o github_pat_...",
  "settings.tokensGitlabLabel": "GitLab",
  "settings.tokensGitlabPlaceholder": "glpat-...",
  "settings.tokensCodebergLabel": "Codeberg",
  "settings.tokensCodebergPlaceholder": "Token de Codeberg...",
  "settings.tokensCurseforgeLabel": "CurseForge API Key",
  "settings.tokensCurseforgePlaceholder": "API key de CurseForge...",
  "settings.tokensCurseforgeHint":
    "Solo necesaria si quieres rastrear proyectos de CurseForge. Modrinth y Hangar funcionan sin clave.",
  "settings.tokensShowAria": "Mostrar token de {name}",
  "settings.tokensHideAria": "Ocultar token de {name}",
  "settings.tokensSavedToast": "Token de {name} guardado",
  "settings.tokensClearedToast": "Token de {name} eliminado",
  "settings.tokensSaveError": "No se pudo guardar el token de {name}",
  "settings.tokensClearError": "No se pudo eliminar el token de {name}",
  "settings.customHostsTitle": "Hosts personalizados",
  "settings.customHostsDesc":
    "Asocia tokens a instancias propias de Gitea, Forgejo o GitLab por dominio (sin protocolo ni barra final).",
  "settings.customHostsDomainLabel": "Dominio",
  "settings.customHostsDomainPlaceholder": "git.ejemplo.org",
  "settings.customHostsTokenLabel": "Token",
  "settings.customHostsTokenPlaceholder": "Token de acceso...",
  "settings.customHostsAddBtn": "Agregar",
  "settings.customHostsEmpty":
    "No hay hosts personalizados configurados todavía.",
  "settings.customHostsRemoveAria": "Eliminar token para {host}",
  "settings.customHostsInvalidDomain":
    "Introduce un dominio válido (ej. git.ejemplo.org).",
  "settings.customHostsEmptyToken": "Introduce un token de acceso.",
  "settings.customHostsAddedToast": "Token guardado para {host}",
  "settings.customHostsRemovedToast": "Host {host} eliminado",
  "settings.customHostsSaveError": "No se pudo guardar el host personalizado",
  "settings.hideToken": "Ocultar token",
  "settings.showToken": "Mostrar token",
  "settings.saveSettings": "Guardar ajustes",
  "settings.clearToken": "Limpiar token",
  "settings.savedLocalFeedback":
    "Ajustes guardados localmente fuera del repositorio.",
  "settings.saveSettingsError": "No se pudieron guardar los ajustes.",
  "settings.tokenClearedFeedback": "Token eliminado.",
  "settings.tokenClearError": "No se pudo eliminar el token.",
  "settings.vtTitle": "Seguridad (VirusTotal)",
  "settings.vtDescBefore":
    "Opcional. Permite analizar un archivo antes de descargarlo mediante la API v3 de VirusTotal (solo cuando lo solicitas). El plan gratuito permite ",
  "settings.vtDescLimit": "4 análisis/min y 500/día",
  "settings.vtDescMid":
    "; los resultados se cachean localmente 24 h. Tu clave se guarda únicamente en tu equipo y solo se envía a VirusTotal en el encabezado ",
  "settings.vtGetFreeKey": "Obtener API key gratuita",
  "settings.vtKeyLabel": "API Key de VirusTotal",
  "settings.vtKeyPlaceholder": "Pega tu API key de VirusTotal...",
  "settings.hideKey": "Ocultar API key",
  "settings.showKey": "Mostrar API key",
  "settings.vtSavedToast": "API key de VirusTotal guardada",
  "settings.vtClearedToast": "API key de VirusTotal eliminada",
  "settings.vtSaveError": "No se pudo guardar la API key de VirusTotal",
  "settings.vtClearError": "No se pudo eliminar la API key de VirusTotal",
  "settings.sha256Title": "Integridad de descargas (SHA-256)",
  "settings.verifySha256Title": "Verificar checksum SHA-256 al descargar",
  "settings.verifySha256Desc":
    "Valida automáticamente digests de la API o archivos SHA256SUMS / .sha256 cuando la release los incluye. Si no coinciden, detiene la extracción para que decidas.",
  "settings.dataDirTitle": "Directorio de datos local",
  "settings.dataDirDescBefore": "El archivo ",
  "settings.dataDirDescAfter":
    " se almacena en el directorio de datos de la aplicación del sistema operativo (nunca dentro del repositorio Git).",
  "settings.resolvingPath": "Resolviendo ruta...",

  // Settings redesign (categories, search, saved badge, about, cache)
  "settings.cat.general": "General",
  "settings.cat.appearance": "Apariencia",
  "settings.cat.background": "Segundo plano",
  "settings.cat.security": "Seguridad",
  "settings.cat.about": "Acerca de",
  "settings.navAria": "Categorías de ajustes",
  "settings.searchPlaceholder": "Buscar ajuste...",
  "settings.searchAria": "Buscar en los ajustes",
  "settings.searchClearAria": "Limpiar búsqueda",
  "settings.searchResultsOne": "1 resultado",
  "settings.searchResultsMany": "{count} resultados",
  "settings.searchEmpty": "No se encontraron ajustes para \"{query}\".",
  "settings.searchClearBtn": "Limpiar búsqueda",
  "settings.searchJumpHint": "Ir a la categoría",
  "settings.savedBadge": "Guardado",
  "settings.closeAria": "Cerrar ajustes",
  "settings.closeLabel": "Cerrar",
  "settings.saveBaseDir": "Guardar ruta",
  "settings.onboardingTitle": "Asistente de bienvenida",
  "settings.onboardingDesc":
    "Vuelve a abrir el asistente inicial para reconfigurar el idioma y el tema de PortDock.",
  "settings.onboardingReopenBtn": "Abrir asistente",
  "settings.trayGroupTitle": "Bandeja del sistema",
  "settings.updatesGroupTitle": "Comprobación automática y avisos",
  "settings.vtCacheTitle": "Caché local de análisis",
  "settings.vtCacheDesc":
    "Los resultados se guardan localmente durante 24 horas para evitar consumir tu cuota gratuita.",
  "settings.vtClearCacheBtn": "Limpiar caché",
  "settings.vtCacheClearedOne": "Caché limpiada (1 entrada eliminada)",
  "settings.vtCacheClearedMany": "Caché limpiada ({count} entradas eliminadas)",
  "settings.vtCacheAlreadyEmpty": "La caché de análisis ya estaba vacía",
  "settings.vtCacheClearError": "No se pudo limpiar la caché de VirusTotal",
  "settings.aboutTitle": "PortDock",
  "settings.aboutDescription":
    "Gestor de escritorio open-source para monitorear, descargar, descomprimir, respaldar y ejecutar releases de GitHub, GitLab, Codeberg y Gitea/Forgejo.",
  "settings.aboutVersionLabel": "Versión",
  "settings.aboutOpenConfigDir": "Abrir carpeta",
  "settings.aboutOpenConfigDirError":
    "No se pudo abrir la carpeta de configuración",
  "settings.aboutPrivacyTitle": "Política de privacidad",
  "settings.aboutPrivacyDesc":
    "Sin telemetría, sin cuentas y sin servidores propios. Tus credenciales y repositorios permanecen únicamente en este equipo.",
  "settings.aboutPrivacyLink": "Ver política",
  "settings.kw.language": "idioma language español english traduccion locale",
  "settings.kw.downloads":
    "descargas downloads carpeta folder ruta path zip extraer extract backup respaldo personalizado custom minecraft mods modpacks mrpack resourcepacks shaderpacks prism modrinth",
  "settings.kw.onboarding":
    "asistente bienvenida wizard onboarding configuracion inicial idioma tema",
  "settings.kw.appearance":
    "apariencia appearance tema theme color colores preset carbon neon emerald slate acento accent",
  "settings.kw.tray":
    "bandeja tray segundo plano background cerrar minimizar inicio automatico autostart startup sistema",
  "settings.kw.updates":
    "actualizaciones updates intervalo interval etag 304 notificaciones notifications avisos alertas",
  "settings.kw.virustotal":
    "virus virustotal seguridad security scan analizar api key byok cache caché cuota limite",
  "settings.kw.checksum":
    "sha256 sha-256 checksum hash integridad digest verificacion verify sha256sums seguridad security",
  "settings.kw.pat":
    "github gitlab codeberg gitea forgejo curseforge modrinth hangar minecraft api key self-hosted host dominio domain token pat personal access token privacidad privado rate limit 304 etag seguridad security",
  "settings.kw.about":
    "acerca about portdock version versión informacion info",
  "settings.kw.dataDir":
    "carpeta datos config configuracion json local estado portdock_state.json abrir",
  "settings.kw.privacy":
    "privacidad privacy telemetria telemetry datos politica policy",

  // Appearance panel
  "appearance.title": "Apariencia",
  "appearance.desc":
    "Personaliza toda la app en vivo. Los cambios se guardan automáticamente y se recuerdan al reiniciar.",
  "appearance.presetsTitle": "Temas predefinidos",
  "appearance.presetsAria": "Temas",
  "appearance.accentsTitle": "Colores de acento",
  "appearance.primaryLabel": "Color principal",
  "appearance.primaryHint":
    "botón primario, pestaña activa, progreso y selección",
  "appearance.secondaryLabel": "Color secundario",
  "appearance.secondaryHint": "detalles y elementos secundarios",
  "appearance.resetToThemeTitle": "Volver al color del tema",
  "appearance.resetToTheme": "Del tema",
  "appearance.customPickerAria": "{label}: selector libre de color",
  "appearance.customPickerLabel": "Libre",
  "appearance.livePreviewAria": "Vista previa en vivo",
  "appearance.previewPrimaryBtn": "Botón principal",
  "appearance.previewUpdateBadge": "Nueva actualización",
  "appearance.previewLatestBadge": "Más reciente",
  "appearance.resetDefault": "Restablecer tema predeterminado",

  // Theme taglines
  "theme.carbon.tagline": "Grafito neutro con acento índigo",
  "theme.neon.tagline": "Atardecer sobrio: coral y ámbar sobre carbón",
  "theme.emerald.tagline": "Carbón neutro con verde esmeralda",
  "theme.slate.tagline": "Gris azulado frío con acento cian",

  // Palette color names
  "color.indigo": "Índigo",
  "color.indigoLight": "Índigo claro",
  "color.blue": "Azul",
  "color.cyan": "Cian",
  "color.cyanLight": "Cian claro",
  "color.emerald": "Esmeralda",
  "color.mint": "Menta",
  "color.coral": "Coral",
  "color.amber": "Ámbar",
  "color.violet": "Violeta",
  "color.lavender": "Lavanda",
  "color.red": "Rojo",
  "color.teal": "Turquesa",
  "color.lime": "Lima",
  "color.salmon": "Salmón",
  "color.gray": "Gris",

  // Explore / online search
  "explore.title": "Explorar",
  "explore.subtitle":
    "Busca repositorios y mods/plugins directamente en GitHub, Modrinth, Hangar y CurseForge.",
  "explore.searchPlaceholder": "Buscar repositorios, mods, shaders o plugins...",
  "explore.searchAria": "Buscar proyectos online",
  "explore.clearSearchAria": "Limpiar búsqueda",
  "explore.searchBtn": "Buscar",
  "explore.searchingBtn": "Buscando...",
  "explore.providersLabel": "Fuentes",
  "explore.noProviderHint":
    "Activa al menos una fuente para ejecutar la búsqueda.",
  "explore.curseforgeKeyMissing":
    "CurseForge requiere una API key opcional para buscar. Las demás fuentes seguirán funcionando con normalidad.",
  "explore.openSecuritySettings": "Ir a Ajustes → Seguridad",
  "explore.mcTypeLabel": "Tipo",
  "explore.mcTypeAll": "Todos",
  "explore.mcTypeMod": "Mods",
  "explore.mcTypeModpack": "Modpacks",
  "explore.mcTypeShader": "Shaders",
  "explore.mcTypeResourcepack": "Resource Packs",
  "explore.mcTypePlugin": "Plugins",
  "explore.idleTitle": "Busca tu próximo port o mod",
  "explore.idleDesc":
    "Escribe un nombre y presiona Enter o Buscar. Las peticiones se ejecutan solo al confirmar para cuidar los límites de cada API.",
  "explore.emptyTitle": "Sin resultados",
  "explore.emptyDesc":
    "No se encontraron coincidencias para \"{query}\" con las fuentes y filtros actuales.",
  "explore.partialErrorsTitle": "Algunas fuentes no respondieron",
  "explore.resultsCountOne": "1 resultado",
  "explore.resultsCountMany": "{count} resultados",
  "explore.byAuthor": "por {author}",
  "explore.starsTitle": "Estrellas",
  "explore.downloadsTitle": "Descargas",
  "explore.openWeb": "Abrir en la web",
  "explore.addBtn": "+ Agregar",
  "explore.addingBtn": "Agregando...",
  "explore.trackedBtn": "✓ Seguido",
  "explore.addedToastTitle": "Proyecto agregado a PortDock",
  "explore.addErrorTitle": "No se pudo agregar el proyecto",
  "explore.searchError": "No se pudo completar la búsqueda online.",
};
