# PortDock — Project State (Fase 7)

Aplicación de escritorio en **Rust + Tauri v2** para monitorear, descargar, descomprimir, respaldar y ejecutar Releases de repositorios con arquitectura modular basada en el trait `ReleaseProvider`.

## 1. Estructura de carpetas

```text
PortDock/
├── .gitignore
├── index.html
├── public/
│   └── favicon.svg             # favicon vectorial de PortDock
├── package.json
├── tsconfig.json
├── tsconfig.node.json
├── vite.config.ts
├── PROJECT_STATE.md
├── src/
│   ├── main.tsx
│   ├── App.tsx
│   ├── vite-env.d.ts           # tipos Vite para imports de assets (.svg, etc.)
│   ├── api/
│   │   └── tauri.ts
│   ├── assets/
│   │   ├── portdock-icon.svg   # logo maestro monocromático (barra lateral / bienvenida)
│   │   └── backgrounds/        # ← fondos personalizados (README.md + .gitkeep)
│   ├── components/
│   │   ├── Sidebar.tsx
│   │   ├── AddRepoModal.tsx
│   │   ├── ExploreView.tsx      # vista Explorar / búsqueda online multi-proveedor
│   │   ├── RepoDetail.tsx
│   │   ├── AssetRow.tsx         # fila de asset con VirusTotal y badge SHA-256
│   │   ├── ChecksumMismatchModal.tsx # alerta si falla la verificación SHA-256
│   │   ├── MarkdownViewer.tsx
│   │   ├── SettingsView.tsx
│   │   ├── AppearancePanel.tsx   # Ajustes → Apariencia (temas + colores en vivo)
│   │   ├── ToastHost.tsx
│   │   ├── ThemeOnboardingModal.tsx # Selector de tema en la primera apertura
│   │   ├── DownloadSetupModal.tsx   # Configuración rápida en la primera descarga
│   │   ├── InstallConflictModal.tsx
│   │   └── SelectExecutableModal.tsx
│   ├── hooks/
│   │   ├── useAppPause.ts        # clase `.app-paused` al ocultarse la ventana
│   │   ├── useExitTransition.ts  # animación de salida de modales
│   │   └── useToasts.ts
│   ├── styles/
│   │   ├── theme.css             # design tokens + presets (ÚNICO sitio con colores)
│   │   ├── app.css               # layout y componentes (solo var(--token))
│   │   └── animations.css        # keyframes, transiciones, reduced-motion, pausa
│   ├── theme/
│   │   ├── presets.ts            # registro de ids/nombres de temas
│   │   ├── palette.ts            # paletas rápidas de color
│   │   └── theme.ts              # aplica el tema (data-theme + variables inline)
│   ├── types/
│   │   └── index.ts
│   └── utils/
│       └── providers.ts          # helpers multi-proveedor, parseo de URL y rutas Markdown
└── src-tauri/
    ├── Cargo.toml
    ├── Cargo.lock
    ├── build.rs
    ├── tauri.conf.json
    ├── capabilities/
    │   └── default.json
    ├── icons/                  # portdock-icon.svg, app-icon.png (1024x1024), icon.ico, icon.icns, PNGs nativos
    └── src/
        ├── main.rs
        ├── lib.rs
        ├── background.rs
        ├── commands.rs
        ├── storage.rs
        ├── sync.rs              # sincronización opcional GitHub Device Flow + Gist privado
        ├── checksum.rs          # resolución y comparación SHA-256 en descargas
        ├── search.rs            # búsqueda online paralela multi-proveedor + caché TTL en memoria
        ├── virustotal.rs        # análisis opcional VirusTotal API v3 + caché 24h
        ├── archive.rs
        ├── downloader.rs
        └── providers/
            ├── mod.rs
            ├── github.rs
            ├── gitea.rs
            └── gitlab.rs
```

## 2. Arquitectura `ReleaseProvider` (`src-tauri/src/providers/`)

### Trait `ReleaseProvider`

```rust
#[async_trait]
pub trait ReleaseProvider: Send + Sync {
    fn kind(&self) -> ProviderKind;

    async fn fetch_releases(
        &self,
        base_url: &str,
        owner: &str,
        repo: &str,
        etag: Option<&str>,
        token: Option<&str>,
    ) -> Result<FetchReleasesResult, ProviderError>;

    async fn fetch_readme(
        &self,
        base_url: &str,
        owner: &str,
        repo: &str,
        etag: Option<&str>,
        token: Option<&str>,
    ) -> Result<FetchReadmeResult, ProviderError>;
}
```

### Implementaciones actuales

- `GitHubProvider` (`src-tauri/src/providers/github.rs`):
  - Endpoint releases: `GET /repos/{owner}/{repo}/releases`
  - Endpoint readme: `GET /repos/{owner}/{repo}/readme` (`Accept: application/vnd.github+json`), decodificando `base64` y conservando `html_url`, `download_url`, `path` y `ETag`.
  - Cabeceras `ETag` / `If-None-Match` para evitar consumir rate limit en respuestas `304 Not Modified` (tanto en releases como en README).
  - Soporte opcional de `Authorization: Bearer <PAT>` (solo se envía a `GitHub`, nunca a hosts externos).
  - Detección de `401 Unauthorized`, `403` con `x-ratelimit-remaining: 0` (incluye `x-ratelimit-reset`) y `404 Not Found`.
- `GiteaProvider` (`src-tauri/src/providers/gitea.rs`):
  - Compatible con **Codeberg** (`https://codeberg.org`) y cualquier servidor **Gitea / Forgejo** mediante `base_url`.
  - Endpoint releases: `GET {base_url}/api/v1/repos/{owner}/{repo}/releases` (con `ETag`/`If-None-Match` y mapeo de `assets` a `AssetInfo`).
  - Endpoint readme: `GET {base_url}/api/v1/repos/{owner}/{repo}/contents/README.md` con fallback case-insensitive listando `/contents`, resolviendo imágenes relativas contra `{base_url}/{owner}/{repo}/raw/branch/{default_branch}/...`.
- `GitLabProvider` (`src-tauri/src/providers/gitlab.rs`):
  - Compatible con **GitLab.com** y cualquier instancia **GitLab self-hosted** mediante `base_url`.
  - Endpoint releases: `GET {base_url}/api/v4/projects/{owner%2Frepo}/releases` mapeando `assets.links` (priorizando `direct_asset_url`) y fallback a `assets.sources` cuando no hay links.
  - Endpoint readme: consulta metadatos del proyecto (`default_branch`, `readme_url`) y descarga el README vía `/api/v4/projects/{owner%2Frepo}/repository/files/{path}?ref={branch}`, resolviendo imágenes relativas contra `{base_url}/{owner}/{repo}/-/raw/{branch}/...`.
- **Parseador de URLs (`parse_repo_input`)**: extrae automáticamente `provider`, `base_url`, `owner` y `repo` (incluyendo subgrupos en GitLab), detectando `github.com` → GitHub, `codeberg.org` → Gitea/Forgejo, `gitlab.com` → GitLab y otros dominios → Gitea/Forgejo por defecto (permitiendo cambiar manualmente a GitLab).

## 3. Descargas, descompresión automática y backups (Fase 2)

- **Streaming downloader (`src-tauri/src/downloader.rs`)**:
  - Descarga asíncrona en streaming con `reqwest` + `futures_util::StreamExt` hacia `<base_install_dir>/_downloads/`.
  - Emite el evento Tauri `download-progress` con `downloadId`, `repoId`, `releaseTag`, `assetName`, `stage` (`downloading`, `backingUp`, `extracting`, `completed`, `cancelled`, `error`), `downloadedBytes`, `totalBytes`, `percentage`, `speedBytesPerSec` y `message`.
  - Cancelación en tiempo real mediante `AtomicBool` registrado por `download_id` en `AppState::active_downloads`.
  - Carpeta base por defecto: `<Desktop>/PortDock_Ports/` (editable en Ajustes con selector nativo vía `rfd`).
- **Archivo y backups (`src-tauri/src/archive.rs`)**:
  - Descompresión automática de archivos `.zip` usando el crate `zip` dentro de `tokio::task::spawn_blocking` (sin bloquear la UI).
  - `detect_redundant_root_dir`: detecta si el `.zip` trae una única carpeta raíz redundante (ignorando `__MACOSX` y `.DS_Store`) y evita el anidamiento `Port1/Port1/`. También rechaza `..` / `.` como raíz (protección Zip Slip).
  - Opción en Ajustes `autoExtractZip` (activada por defecto: `true`) para decidir si los `.zip` se extraen automáticamente o solo se guardan en la subcarpeta del repositorio sin descomprimir.
  - Opción en Ajustes `deleteZipAfterExtract` (activada por defecto: `true`) para borrar el `.zip` temporal tras extraer correctamente (solo activa si `autoExtractZip` está habilitado).
  - Carpeta de destino personalizada opcional por repositorio (`customInstallDir` en `TrackedRepo`) que sobreescribe la carpeta base.
  - Si ya existe una instalación previa en la carpeta del port, el frontend muestra `InstallConflictModal` con 2 opciones:
    - **Reemplazar versión anterior** (`replace`).
    - **Guardar backup e instalación limpia** (`backup`): mueve la versión anterior a `<base_install_dir>/_backups/<repo>_<version>_<YYYYMMDD_HHMMSS>/` (con fallback copia + borrado entre volúmenes) y extrae la nueva en una carpeta limpia.

## 4. Documentación integrada del port (Fase 3)

- **Panel principal en 3 pestañas (`src/components/RepoDetail.tsx`)**:
  1. **Release actual y descargas:** muestra la versión más reciente (o la seleccionada desde el historial, con botón para volver a la más reciente), notas completas renderizadas en GitHub Flavored Markdown y la sección de descargas.
  2. **README:** carga automática desde caché local con `fetch_repo_readme`, botón para refrescar con validación `ETag`, enlace externo a GitHub y manejo de repositorios sin README.
  3. **Historial de releases:** listado cronológico de versiones con badges (`Más reciente`, `Instalada`, `Pre-release`, `Draft`), vista previa corta y acción **Ver notas y descargas** que carga esa release en la primera pestaña.
- **Renderizado GFM seguro (`src/components/MarkdownViewer.tsx`)**:
  - Basado en `react-markdown`, `remark-gfm`, `rehype-raw` y `rehype-sanitize`.
  - Resuelve rutas relativas de imágenes hacia `raw.githubusercontent.com` usando la rama/ruta real del `download_url` del README (o el tag de la release).
  - Resuelve enlaces relativos hacia GitHub y abre todos los enlaces externos `http://`/`https://` en el navegador del sistema mediante el comando Tauri `open_external_url`.
- **Caché local del README (`src-tauri/src/storage.rs`, `src-tauri/src/commands.rs`)**:
  - Nuevos campos con `#[serde(default)]` en `TrackedRepo`: `cachedReadme`, `readmeEtag`, `readmeMissing` y `readmeFetchedAt` (100% compatible con `portdock_state.json` de Fases 1 y 2).

## 5. Comandos Tauri registrados (`src-tauri/src/commands.rs`)

| Comando | Parámetros | Retorno | Descripción |
| --- | --- | --- | --- |
| `list_repositories` | — | `Vec<TrackedRepo>` | Lista los repositorios guardados localmente. |
| `add_repository` | `input: String`, `alias?: String`, `provider?: String`, `baseUrl?: String` | `TrackedRepo` | Parsea `owner/repo` o URL completa, detecta/valida proveedor y `baseUrl`, y persiste el repo. |
| `update_repository` | `id: String`, `input: String`, `alias?: String`, `provider?: String`, `baseUrl?: String` | `TrackedRepo` | Edita alias, proveedor, `baseUrl` o `owner/repo`; limpia caché si cambian las coordenadas. |
| `remove_repository` | `id: String` | `()` | Elimina un repositorio de la lista local. |
| `reorder_repositories` | `orderedIds: Vec<String>` | `Vec<TrackedRepo>` | Reordena `repositories` de forma atómica respetando `orderedIds` y preservando al final cualquier ID omitido. |
| `check_repo_updates` | `id: String` | `CheckUpdateResponse` | Consulta releases usando `ETag`/`If-None-Match` y actualiza caché local. |
| `check_all_updates` | — | `Vec<CheckAllItem>` | Consulta actualizaciones para todos los repositorios registrados. |
| `set_installed_version` | `id: String`, `version?: String` | `TrackedRepo` | Marca/desmarca la versión instalada y recalcula `hasUpdate`. |
| `fetch_repo_readme` | `id: String`, `forceRefresh?: bool` | `ReadmeResponse` | Obtiene el README vía `ReleaseProvider` usando caché local y `ETag`/`If-None-Match`. |
| `open_external_url` | `url: String` | `()` | Valida protocolo `http://`/`https://` y abre la URL en el navegador externo del SO. |
| `search_online_projects` | `query`, `providers`, `mcProjectType?`, `limitPerProvider?` | `OnlineSearchResponse` | Busca proyectos/mods en paralelo en GitHub, Modrinth, Hangar, CurseForge, GitLab y Codeberg con caché en memoria (2.5 min). |
| `scan_asset_virustotal` | `downloadUrl: String`, `sha256?: String` | `VirusTotalScanResult` | Analiza un asset en VirusTotal API v3 (caché 24 h, cascada hash → URL → análisis + polling) con errores tipados `VirusTotalError`. |
| `get_settings` | — | `AppSettings` | Obtiene todos los ajustes locales (PAT, VirusTotal key, carpeta, bandeja, chequeo, apariencia). |
| `save_settings` | `settings: AppSettings` | `AppSettings` | Guarda los ajustes (intervalo acotado a 5–1440 min; **conserva** la apariencia ya guardada y despierta al chequeador). |
| `save_appearance` | `appearance: AppearanceSettings` | `AppearanceSettings` | Guarda preset + colores (sanitiza id `[a-z0-9-]` y colores `#RRGGBB`). |
| `get_autostart` / `set_autostart` | — / `enabled: bool` | `bool` | Consulta/cambia el inicio con el sistema (plugin `autostart`, el SO es la fuente de verdad). |
| `run_background_check_now` | — | `()` | Ejecuta un ciclo de chequeo como el de la bandeja. |
| `get_data_dir_path` | — | `String` | Devuelve la ruta absoluta del directorio local de datos. |
| `get_default_install_dir` | — | `String` | Resuelve la carpeta base por defecto `<Desktop>/PortDock_Ports`. |
| `check_existing_installation` | `repoId: String` | `ExistingInstallInfo` | Verifica si la carpeta de instalación del port ya tiene archivos. |
| `download_and_install_asset` | `downloadId`, `repoId`, `releaseTag`, `assetName`, `downloadUrl`, `assetSize`, `strategy` | `DownloadResult` | Descarga en streaming con hash `SHA-256` opcional, pausa si hay `Mismatch`, respalda, extrae `.zip` y actualiza el estado. |
| `confirm_pending_download` | `downloadId: String` | `DownloadResult` | Continúa la instalación/extracción de una descarga pausada por `Mismatch` bajo riesgo del usuario. |
| `discard_pending_download` | `downloadId: String` | `()` | Descarta una descarga pausada por `Mismatch` y elimina el archivo temporal. |
| `cancel_download` | `downloadId: String` | `()` | Señaliza cancelación para una descarga activa. |
| `open_repo_folder` | `id: String` | `String` | Crea (si no existe) y abre la carpeta del port en el explorador del SO. |
| `list_repo_executables` | `id: String` | `Vec<String>` | Escanea la carpeta del port (profundidad 3) buscando ejecutables candidatos. |
| `set_repo_custom_install_dir` | `id: String`, `customInstallDir?: String` | `TrackedRepo` | Define o limpia una carpeta de destino específica (override) para un repositorio. |
| `set_repo_executable` | `id: String`, `executablePath?: String` | `TrackedRepo` | Guarda o limpia la ruta del ejecutable principal recordado. |
| `launch_repo_port` | `id: String` | `()` | Ejecuta el port recordado con `current_dir` en su carpeta padre. |
| `pick_directory` | `initialDir?: String` | `Option<String>` | Abre diálogo nativo para seleccionar carpeta (`rfd`). |
| `pick_executable_file` | `initialDir?: String` | `Option<String>` | Abre diálogo nativo para seleccionar ejecutable (`rfd`). |
| `sync_start_device_login` | — | `DeviceLoginStart` | Inicia GitHub OAuth Device Flow (`scope=gist read:user`) y devuelve `device_code`, `user_code`, `verification_uri`, `expires_in` e `interval`. |
| `sync_poll_device_login` | `deviceCode: String`, `interval?: number` | `SyncAccountProfile` | Consulta el token OAuth (manejando `authorization_pending`, `slow_down`, `expired_token`, `access_denied`), obtiene `/user`, guarda sesión local y devuelve perfil sanitizado. |
| `sync_disconnect` | — | `SyncStatus` | Limpia token, perfil, `gist_id`, `auto_sync` y `last_synced_at` sin borrar repositorios locales. |
| `sync_get_status` | — | `SyncStatus` | Devuelve estado conectado, perfil (`login`, `name`, `avatar_url`), `auto_sync`, `last_synced_at` y `gist_id` (sin exponer token). |
| `sync_set_auto_sync` | `enabled: bool` | `SyncStatus` | Activa/desactiva la sincronización automática en segundo plano. |
| `sync_now` | — | `SyncNowResult` | Busca o crea el Gist privado `portdock_sync.json`, realiza merge bidireccional por clave canónica/timestamps y sube el payload portable. |

## 6. Persistencia local (`src-tauri/src/storage.rs`)

- Ubicación: `<app_data_dir>/portdock_state.json` (resuelto en tiempo de ejecución por Tauri `app.path().app_data_dir()`; nunca dentro del repositorio Git).
- Escritura atómica mediante archivo temporal `.tmp` + `rename`.
- Estructura JSON (compatible hacia atrás con Fase 1 mediante `#[serde(default)]`):
  ```json
  {
    "repositories": [
      {
        "id": "uuid",
        "alias": "Port 1",
        "provider": "github",
        "baseUrl": "https://github.com",
        "owner": "owner",
        "repo": "repo",
        "etag": "W/\"...\"",
        "installedVersion": "v1.0.0",
        "latestVersion": "v1.1.0",
        "hasUpdate": true,
        "lastCheckedAt": "2026-12-24T03:00:00Z",
        "cachedReleases": [],
        "cachedReadme": {
          "content": "# Port...",
          "htmlUrl": "https://github.com/owner/repo/blob/main/README.md",
          "downloadUrl": "https://raw.githubusercontent.com/owner/repo/main/README.md",
          "path": "README.md",
          "etag": "W/\"...\"",
          "fetchedAt": "2026-12-24T04:00:00Z"
        },
        "readmeEtag": "W/\"...\"",
        "readmeMissing": false,
        "readmeFetchedAt": "2026-12-24T04:00:00Z",
        "installPath": "C:\\Users\\...\\Desktop\\PortDock_Ports\\repo",
        "customInstallDir": null,
        "executablePath": "C:\\Users\\...\\Desktop\\PortDock_Ports\\repo\\game.exe"
      }
    ],
    "settings": {
      "providerTokens": {
        "github": null,
        "gitlab": null,
        "codeberg": null
      },
      "customHostTokens": {},
      "virustotalApiKey": null,
      "baseInstallDir": null,
      "autoExtractZip": true,
      "deleteZipAfterExtract": true,
      "verifySha256": true,
      "themeOnboardingCompleted": false,
      "downloadSetupCompleted": false,
      "closeToTray": true,
      "minimizeToTray": false,
      "backgroundCheckEnabled": true,
      "checkIntervalMinutes": 60,
      "notificationsEnabled": true,
      "appearance": {
        "presetId": "carbon",
        "primaryColor": null,
        "secondaryColor": null
      }
    }
  }
  ```

## 7. Fase 4 — Segundo plano liviano (`src-tauri/src/background.rs`)

- **Bandeja del sistema** (`tauri` feature `tray-icon`): icono con menú **Abrir ventana**, **Buscar actualizaciones ahora** y **Salir por completo** (`app.exit(0)`). Clic izquierdo = abrir ventana.
- **Cerrar / minimizar a la bandeja** (Ajustes → *Segundo plano y bandeja*): `closeToTray` (por defecto `true`) intercepta `CloseRequested` (`prevent_close` + `hide`); `minimizeToTray` (por defecto `false`) oculta al minimizar. `RunEvent::ExitRequested` sin código se cancela para que el backend de Rust siga vivo; `exit(0)` sí cierra.
- **Chequeo periódico** (`spawn_background_checker`): `tokio::time::interval` (intervalo configurable 5–1440 min, por defecto 60) que reutiliza `check_single_repo` → mismos `ETag`/`If-None-Match` guardados (un `304` no consume rate limit). El intervalo y el interruptor se releen al instante al guardar ajustes (`AppState::settings_changed: Notify` + `tokio::select!`). Solo se anuncia una release **realmente nueva** (cambia `latestVersion` y `hasUpdate`).
- **Notificación nativa** (`tauri-plugin-notification`, enviada desde Rust) + eventos `update-found` y `repos-refreshed` hacia la UI (toast "NUEVA ACTUALIZACIÓN" y recarga de la lista).
- **Iniciar con el sistema** (`tauri-plugin-autostart`): interruptor en Ajustes; la entrada lanza `portdock --minimized` y la ventana se queda oculta en la bandeja. La ventana se crea `visible: false` (sin parpadeo blanco) y Rust la muestra salvo con `--minimized`.
- Rust emite `app-visibility` (`bool`) al mostrar/ocultar la ventana.

- **Instancia única (`tauri-plugin-single-instance`):** registrado al inicio del builder en `src-tauri/src/lib.rs` (bajo `#[cfg(desktop)]`). Si PortDock ya está abierto o en la bandeja del sistema, abrir el ejecutable de nuevo no crea un segundo proceso duplicado, sino que llama a `background::show_main_window` para mostrar y enfocar la ventana existente.

## 8. Fase 5 — Onboarding y control de descargas

- **Selector de tema en la primera apertura (`ThemeOnboardingModal.tsx`):** flag persistente `themeOnboardingCompleted` (por defecto `false`). Muestra las tarjetas de `THEME_PRESETS` usando las variables de `theme.css`; al hacer clic en una tarjeta la app cambia de tema en vivo, y al pulsar **Continuar** guarda el tema y marca `themeOnboardingCompleted: true`.
- **Configuración rápida en la primera descarga (`DownloadSetupModal.tsx`):** flag persistente `downloadSetupCompleted` (por defecto `false`). Al descargar por primera vez permite elegir carpeta base (selector nativo `rfd`), descompresión automática de `.zip` (`autoExtractZip`), borrado del `.zip` tras extraer (`deleteZipAfterExtract`, visible solo si `autoExtractZip` está activo) y opción **"Recordar estas preferencias"** (`downloadSetupCompleted: true`). Al confirmar guarda y continúa automáticamente con la descarga.
- **Control total en Ajustes → Descargas (`SettingsView.tsx`):** las mismas opciones son editables en cualquier momento mediante interruptores, incluyendo **"Volver a preguntar antes de descargar"** y una sección de **Carpetas personalizadas por repositorio** (`customInstallDir`) para guardar ports puntuales en otro disco.

## 9. Fase 4 — Arquitectura visual modular

| Capa | Archivo | Responsabilidad |
| --- | --- | --- |
| Tokens | `src/styles/theme.css` | **Único** lugar con colores, superficies, bordes, radios, tipografías, duraciones y `--app-bg-image` / `--app-bg-overlay-opacity`. Sin degradados ni glassmorphism. Comentado por secciones (A tokens compartidos/derivados · B presets · C imagen de fondo). |
| Layout/componentes | `src/styles/app.css` | Solo `var(--token)`; sin colores literales. |
| Animaciones | `src/styles/animations.css` | Keyframes sutiles, transiciones de 120–180 ms con `cubic-bezier(0.2, 0, 0, 1)`, `prefers-reduced-motion` y `.app-paused`. |
| Lógica de tema | `src/theme/*.ts` | Registro de presets, paletas rápidas y `applyAppearance()`. |

- **Cómo funciona el tema en vivo:** `<html data-theme="<preset>">` selecciona el bloque `[data-theme]` de `theme.css`; los colores personalizados se escriben como estilo inline (`--color-primary`, `--color-secondary`, `--color-on-primary` calculado por contraste). Todo lo derivado (hover, estados suaves, bordes activos, badges, Markdown) usa `color-mix()` sobre esas variables y cambia al instante.
- **Presets (rediseño de escritorio nativo):** `carbon` (por defecto: grafito `#0D0E11`/`#13151A`/`#191C22`, acento `#5E6AD2`), `neon` (carbón cálido, coral `#E5487B` + ámbar `#F59E0B`), `emerald` (carbón neutro, `#1BD96A`), `slate` (gris azulado frío de alto contraste, cian `#38BDF8`). Ids antiguos (`neon-sunset`, `midnight-cyan`, `neon-emerald`, `minimal-dark`) se migran en `normalizeAppearance()` vía `LEGACY_PRESET_IDS` (`src/theme/presets.ts`) a `neon`, `slate`, `emerald` y `carbon`.
- **Sistema visual:** 3 niveles de superficie sólidos (sidebar `--bg-sidebar` < base `--bg-app` < tarjetas `--bg-surface` < modales `--bg-elevated`) separados por bordes de 1px; regla 90/10 (acento solo en botón primario, pestaña activa, progreso y selección); semánticos sobrios (verde = al día, ámbar = actualización, rojo = destructivo); radios 6/8/10px; tipografía `Inter`/`Segoe UI Variable` a 13px y `JetBrains Mono`/`Cascadia Code`/`Consolas` con `tabular-nums` para versiones, tamaños, velocidades y porcentajes; barra lateral de 248px, barra de estado inferior y un único botón primario por vista. Blur solo en el fondo de los modales (`--overlay-blur`).
- **Persistencia:** `settings.appearance` (`save_appearance`, con debounce de 350 ms) + copia en `localStorage` solo para pintar el tema antes del primer render.
- **Animaciones sutiles (120–180 ms, `cubic-bezier(0.2, 0, 0, 1)`):** hover/selección con transición de color de fondo/borde/texto, pestañas con subrayado de acento (`opacity`), progreso de descarga (`scaleX`, sin shimmer), modales (`useExitTransition` → clase `.is-closing`, fundido + 6px) y toasts (`ToastHost`). Sin rebotes, pulsos, halos ni *pop*.
- **Pausa en segundo plano:** `useAppPause` pone `.app-paused` en `<html>` cuando `document.visibilityState === 'hidden'`, llega `app-visibility=false` desde Rust o `getCurrentWindow().isMinimized()`; la regla `.app-paused *` fija `animation-play-state: paused` y desactiva transiciones hasta volver a mostrar la app.
- **Reduced motion:** `@media (prefers-reduced-motion: reduce)` reduce animaciones/transiciones a ~0 ms y los spinners pasan a un parpadeo suave de `opacity`.

### Guía rápida: ¿qué archivo edito?

| Quiero… | Archivo |
| --- | --- |
| **Añadir un tema** | 1) Copia un bloque `[data-theme="..."]` de `src/styles/theme.css` (sección B) con un id nuevo y define **todo** su set de tokens. 2) Registra `{ id, name, tagline }` en `src/theme/presets.ts`. |
| **Cambiar un color de un tema existente** | Su bloque `[data-theme="..."]` en `src/styles/theme.css`. |
| **Poner una imagen de fondo** | Copia la imagen en `src/assets/backgrounds/` y activa `--app-bg-image: url("../assets/backgrounds/mi-fondo.jpg")` en la sección C de `theme.css` (o dentro de un preset para un fondo por tema). Regula la legibilidad con `--app-bg-overlay-opacity`. Ver `src/assets/backgrounds/README.md`. |
| Cambiar la paleta de botones rápidos | `src/theme/palette.ts` |
| Ajustar velocidades / curvas | `--dur-*` y `--ease-*` en `theme.css` |
| Crear/modificar una animación | `src/styles/animations.css` (mantener 120–180 ms y la curva `--ease-out`) |
| Cambiar estructura o espaciados de un componente | `src/styles/app.css` (usar siempre `var(--token)`) |
| Cambiar fuente de títulos | `--font-display*` en `theme.css` |
| Regenerar el ícono | Edita `src/assets/portdock-icon.svg`, exporta `src-tauri/icons/app-icon.png` (1024×1024) y ejecuta `npm.cmd run tauri icon src-tauri/icons/app-icon.png`; actualiza el comentario con fecha de `src-tauri/build.rs` para que Cargo reincruste el `.ico` en el `.exe`. |

## 10. Compilar el ejecutable optimizado

```powershell
npm run tauri build
```

(En PowerShell con ExecutionPolicy restringida: `npm.cmd run tauri build`; requiere `vcvars64.bat` de Visual Studio BuildTools para `cl.exe`/`link.exe`.) Los instaladores quedan en `src-tauri/target/release/bundle/`.
## 11. Verificación Fase 6

- `cargo fmt -- --check`: ✅ OK
- `cargo clippy --all-targets -- -D warnings`: ✅ OK
- `cargo check`: ✅ OK
- `cargo test`: ✅ 32 passed, 0 failed (incluye tests de parseo de URLs multi-host, `GiteaProvider`, `GitLabProvider`, `percent_encode_path_segment` y compatibilidad hacia atrás de `baseUrl`)
- **Identidad visual PortDock:** reemplazado el ícono legado "V" por el nuevo SVG vectorial `src-tauri/icons/portdock-icon.svg` (`P` + flecha de descarga sobre fondo redondeado `#0B0A16` con gradiente unificado `#FF2E93 → #FF8C42 → #00E5FF`), renderizado a `app-icon.png` (`1024x1024`) y regenerados todos los íconos nativos de Tauri (`icon.ico`, `icon.icns`, PNGs, Appx, iOS, Android) con `npx.cmd tauri icon`. Integrado también en `public/favicon.svg`, `index.html`, `Sidebar.tsx` y la pantalla de bienvenida de `App.tsx`.
- `npm.cmd run build` (`tsc --noEmit && vite build`): ✅ OK
- `npm.cmd run tauri dev`: ✅ compila y arranca `portdock.exe` sin errores ni panics en el log. La comprobación visual final (ícono nítido en ventana, barra de tareas, System Tray e interfaz; además de agregar/editar repos de GitHub, Codeberg/Gitea y GitLab) debe hacerse manualmente en el escritorio.

> **Nota de entorno Windows:** Visual Studio 18 BuildTools (`vcvars64.bat`) se usa para proveer `cl.exe`/`link.exe` al compilar crates nativos (`ring`, `zip`, `rfd`, `tray-icon`) y PowerShell usa `npm.cmd`/`npx.cmd` debido a la ExecutionPolicy local.

## 12. Auditoría Microsoft Store / MSIX

- **Limpieza de marcas y copy genérico:** renombrado el tema por defecto `vice-sunset` → `neon-sunset` (`src/theme/presets.ts`, `src/styles/theme.css`, `src-tauri/src/storage.rs`), actualizados `src/assets/backgrounds/README.md` (`neon-city-night.jpg`), `src-tauri/src/archive.rs` (`sample-port`), el placeholder de alias en `AddRepoModal.tsx` (`"Ej: Mi proyecto"`) y el texto de bienvenida en `App.tsx` (gestor open-source para GitHub, GitLab, Codeberg y Gitea/Forgejo). Sin menciones restantes a `GTA`/`Vice`/`ViceDock`.
- **Endurecimiento MSIX / WACK:**
  - `src-tauri/src/main.rs` mantiene `#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]`.
  - `src-tauri/src/lib.rs` resuelve `app_data_dir()` con fallback a `app_local_data_dir()` sin `expect()`.
  - `src-tauri/src/downloader.rs` evita cualquier fallback a `PathBuf::from(".")` (usa `app_local_data_dir()` / `temp_dir()`) y unifica `User-Agent` con `env!("CARGO_PKG_VERSION")`.
  - Proveedores (`github.rs`, `gitea.rs`, `gitlab.rs`) reemplazan `expect()` por `unwrap_or_default()` al construir el cliente `reqwest`.
  - `src-tauri/src/background.rs` cancela descargas activas y elimina el icono de la bandeja (`remove_tray_by_id`) antes de `app.exit(0)`.
  - `src-tauri/src/commands.rs` detecta ejecución empaquetada mediante `GetCurrentPackageFullName` y protege `get_autostart`/`set_autostart` en MSIX para delegar el inicio automático a `windows.startupTask`.
- **Privacidad y metadatos:** creado [`PRIVACY.md`](PRIVACY.md) en inglés y completados `publisher`, `category`, `shortDescription` y `longDescription` en `src-tauri/tauri.conf.json` (y `description` en `src-tauri/Cargo.toml`).
- **Empaquetado MSIX (`winapp` CLI):**
  - Plantilla [`msix/Package.appxmanifest`](msix/Package.appxmanifest) con versión `0.1.0.0`, capacidades `internetClient` y `runFullTrust`, `windows.startupTask` y placeholders (`YOUR_PACKAGE_NAME`, `YOUR_PUBLISHER_CN`, `YOUR_PUBLISHER_DISPLAY_NAME`).
  - Script [`scripts/pack-msix.ps1`](scripts/pack-msix.ps1) (npm script `pack:msix`) que valida las dimensiones exactas de los PNG requeridos en `src-tauri/icons/`, verifica placeholders, comprueba `winapp`, compila con `tauri build -- --no-bundle` y empaqueta el `.msix` en `dist-msix/` (añadido a `.gitignore`).
  - `winapp` CLI no está instalado actualmente en el equipo (`winget install microsoft.winappcli`).
- **Verificación:**
  - `cargo fmt -- --check`: ✅ OK
  - `cargo clippy --all-targets -- -D warnings`: ✅ OK
  - `cargo test`: ✅ 33 passed, 0 failed (incluye `empty_dir_loads_default_store_without_panic`)
  - `cargo check`: ✅ OK
  - `npm.cmd run build`: ✅ OK
  - `scripts/pack-msix.ps1 -SkipBuild -AllowPlaceholders`: ✅ los 9 íconos MSIX validados con dimensiones exactas (se detiene en `winapp` como se espera).

## 13. Rediseño visual "escritorio nativo" (Fase 7)

- **Objetivo:** eliminar la estética genérica de IA (gradientes en texto, halos neón, glassmorphism, blobs de fondo, botones pill) y acercar la UI a Modrinth App / Linear / Raycast. Sin cambios en comandos Tauri, descargas, backups, onboarding ni ajustes.
- **`src/styles/theme.css`:** reescrito sin degradados ni glows; nuevos presets `carbon` (por defecto), `neon`, `emerald`, `slate`; tokens de superficie, bordes `rgba(255,255,255,0.07)`, radios y tipografías (UI + mono).
- **`src/styles/app.css`:** layout compacto (sidebar 248px, controles de 30px, texto 13px), tarjetas sólidas, badges rectangulares, scrollbars finas, switches de 32×18, Markdown estilo documentación de GitHub (tablas, bloques de código enmarcados, encabezados con separador).
- **`src/styles/animations.css`:** transiciones de 120–180 ms, sin shimmer/ping/breathe/pop; se mantienen `.app-paused` y `prefers-reduced-motion`.
- **Frontend:** `Sidebar.tsx` (botón *Agregar* secundario, punto verde/ámbar de estado, versiones en mono, proveedor en la fila de versión), `RepoDetail.tsx` (único primario: *Ejecutar Port*; *Buscar actualizaciones*, *Descargar* y *Ver notas y descargas* pasan a secundario), `App.tsx` (barra de estado inferior con repositorios en seguimiento / con actualización), `AppearancePanel.tsx` (textos de ayuda), `theme/presets.ts` (`DEFAULT_PRESET_ID = "carbon"` + migración de ids antiguos), `theme/palette.ts` (paletas sobrias). El selector libre de color principal/secundario queda intacto.
- **Rust (solo datos):** `DEFAULT_THEME_PRESET` = `"carbon"` en `src-tauri/src/storage.rs` (y sus tests); `backgroundColor` de la ventana `#13151A` en `tauri.conf.json`.
- **Ícono monocromático:** tile redondeado sólido `#141519` con borde 1px `rgba(255,255,255,0.12)` y monograma "P" `#F4F4F5`, sin degradados. SVG en `src/assets/portdock-icon.svg`, `src-tauri/icons/portdock-icon.svg` y `public/favicon.svg`; PNG maestro `src-tauri/icons/app-icon.png` (1024×1024) y todos los íconos nativos (`.ico`, `.icns`, PNGs, Appx, iOS, Android, bandeja) regenerados con `npm.cmd run tauri icon src-tauri/icons/app-icon.png`. `src-tauri/build.rs` actualizado (comentario con fecha 2026-12-24) para forzar la reincrustación del ícono en el `.exe`.
- **Verificación Fase 7:** `npm.cmd run build` (`tsc --noEmit && vite build`) ✅ OK, `cargo fmt -- --check` ✅ OK, `cargo check --all-targets` ✅ OK, `cargo test` ✅ 33 passed / 0 failed. Consistencia CSS/SVG/JSON validada (sin variables huérfanas, sin hex ni gradientes fuera de `theme.css`, llaves balanceadas y los 3 SVG idénticos). `.appearance-grid` fijado en `2×2` tanto en el modal de bienvenida como en Ajustes → Apariencia. Pendiente de revisión visual manual en escritorio.

### Pulidos menores de UI (post-Fase 7)

- **Modal "Agregar repositorio" (`src/components/AddRepoModal.tsx`, `src/styles/app.css`):** eliminados los backticks literales de `` `owner/repo` `` y reemplazados por `<code className="inline-code">owner/repo</code>` estilizado con tokens existentes de `theme.css` (`--md-code-bg`, `--md-code-text`, `--border`, `--radius-badge`).
- **Tarjetas del Sidebar (`src/components/Sidebar.tsx`, `src/styles/app.css`):** etiqueta del proveedor (`.repo-provider-meta`) movida a la fila superior junto al alias y al punto de estado (`flex-shrink: 0`, `max-width: 50%`, ellipsis); `.repo-alias` con `flex: 1; min-width: 0`. En `.repo-meta`, `"Sin instalar"` usa `.uninstalled` (`flex-shrink: 0; white-space: nowrap`) y las versiones (`.version-tag` / `.version-tag.latest`) usan `min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap` con `title` para evitar saltos de línea o cortes del proveedor con tags largos (ej. `v2026.914.233613`).
- **Tab "Historial de releases" (`src/components/RepoDetail.tsx`, `src/styles/app.css`):** si el tag coincide con `installedVersion`, muestra un badge no clickeable **✓ Instalada** (`.badge-installed-active`) con color de acento (`--color-primary-soft`, `--color-primary-text`, `--border-active`); si no coincide, muestra el botón ghost **Marcar instalada** sin el ícono de check.
- **Verificación:** `npm.cmd run build` ✅ OK (`4.77s`), `cargo check --manifest-path src-tauri/Cargo.toml` (con `vcvars64.bat` de VS 18 BuildTools) ✅ OK (`11.76s`).

## 14. Módulo opcional de análisis de seguridad con VirusTotal API v3

- **Backend en Rust (`src-tauri/src/virustotal.rs`, `storage.rs`, `commands.rs`, `lib.rs`):**
  - `virustotal_api_key: Option<String>` añadido en `AppSettings` (`#[serde(default)]`) y normalizado en `save_settings`. Se persiste localmente en `%APPDATA%` (`portdock_state.json`) y solo se envía en el header `x-apikey` hacia `https://www.virustotal.com/api/v3/`.
  - `digest: Option<String>` añadido en `AssetInfo` (`src-tauri/src/providers/mod.rs`) con `#[serde(default)]`; mapeado desde la API de GitHub Releases (`github.rs`), y `None` en `gitea.rs` y `gitlab.rs`.
  - Caché local de **24 h** (`VirusTotalCache`) en memoria y persistida en `<app_data_dir>/virustotal_cache.json` (escritura atómica `.tmp` + `rename`, TTL `24 * 60 * 60` s, no cachea resultados `pending`).
  - Flujo en cascada en `scan_asset_virustotal(download_url, sha256?)`:
    1. Si existe `sha256` válido (acepta prefijo `sha256:` opcional): `GET /api/v3/files/{sha256}` → `scan_mode: "file_hash"`.
    2. Si no hay hash o devuelve `404`: `GET /api/v3/urls/{url_id}` (`base64url` sin padding `=`) → `scan_mode: "url"`.
    3. Si devuelve `404`: `POST /api/v3/urls` (`application/x-www-form-urlencoded`) y hasta **4 polls** espaciados `4.5 s` a `GET /api/v3/analyses/{id}` (si sigue en cola devuelve `status: "pending"` con `permalink`).
  - Errores tipados `VirusTotalError` (`#[serde(tag = "code", content = "message")]`): `MissingApiKey`, `InvalidApiKey` (`401`/`403`), `RateLimited` (`429`), `InvalidInput`, `Network`, `ApiError`.
  - Retorno `VirusTotalScanResult`: `{ status: "clean" | "suspicious" | "malicious" | "pending", scan_mode: "file_hash" | "url", malicious, suspicious, harmless, undetected, total_engines, permalink, cached, last_analysis_date? }`.
- **Frontend — Ajustes (`src/components/SettingsView.tsx`):**
  - Sección compacta **Seguridad (VirusTotal)** con input `password` + mostrar/ocultar, botones **Guardar** y **Limpiar**, explicación del límite gratuito (**4 análisis/min, 500/día**), caché 24 h, almacenamiento local y enlace externo directo a `https://www.virustotal.com/gui/my-apikey`.
- **Frontend — Assets y animaciones (`src/components/AssetRow.tsx`, `RepoDetail.tsx`, `src/types/index.ts`, `src/api/tauri.ts`):**
  - Botón discreto **Analizar** (icono de escudo) junto a **Descargar** en la pestaña *Release actual y descargas* (aplica también a releases abiertas desde *Historial de releases*).
  - Estado `scanByAsset` indexado por `downloadUrl` en `RepoDetail.tsx` (se reinicia al cambiar `repo.id`).
  - Estados inline sobrios: `missing_key` (acceso a Ajustes + **Abrir en VirusTotal**), `scanning` (barra superior de barrido `vt-scan-sweep` + escudo `vt-shield-pulse` + `"Consultando VirusTotal..."`), `clean` (`0/XX motores · Limpio` expandible con método y caché 24 h + **Ver reporte**), `suspicious` / `malicious` (pill ámbar/rojo con borde resaltado, enlace al reporte y confirmación rápida inline antes de descargar archivos maliciosos), `pending` / `rate_limited` / `error` (reintentar + abrir reporte/web).
- **Estilos (`src/styles/theme.css`, `animations.css`, `app.css`):**
  - Tokens semánticos derivados en `theme.css` (`--color-success-border`, `--color-warning-border`, `--color-danger-border` con `color-mix()`).
  - Keyframes `vt-scan-sweep` y `vt-shield-pulse` en `animations.css`, respetando `.app-paused` y `prefers-reduced-motion`. Sin colores hexadecimales literales fuera de `theme.css`.
- **Verificación:**
  - `npm.cmd run build` (`tsc --noEmit && vite build`): ✅ OK (`4.66s`)
  - `cargo fmt --manifest-path src-tauri/Cargo.toml -- --check`: ✅ OK
  - `cargo check --manifest-path src-tauri/Cargo.toml --all-targets`: ✅ OK
  - `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings`: ✅ OK
  - `cargo test --manifest-path src-tauri/Cargo.toml`: ✅ **39 passed, 0 failed** (incluye tests de `virustotal.rs`, `github.rs` con/sin `digest`, y `storage.rs`)
  - Búsqueda de colores hex literales en `app.css` y `animations.css`: ✅ 0 coincidencias
  - **Sin `git push`.** Pendiente de prueba manual con una API key real de VirusTotal en escritorio.

## 15. Internacionalización (i18n ES/EN) y onboarding en 2 pasos

- **Persistencia y backend Rust (`src-tauri/src/storage.rs`, `background.rs`, `commands.rs`, `lib.rs`):**
  - Nuevos campos en `AppSettings` con `#[serde(default)]` para compatibilidad con instalaciones previas: `language: Option<String>` (`"es"` | `"en"`) y `languageOnboardingCompleted: bool`.
  - Helpers `normalize_language(Option<&str>)` y `effective_language(Option<&str>)` (default `"es"`).
  - Nuevo comando Tauri `set_language(language: String) -> Result<String, String>` (registrado en `lib.rs`) que valida, persiste y llama a `background::update_tray_language`.
  - `save_settings` también normaliza `language`, persiste `languageOnboardingCompleted` y actualiza el menú del System Tray.
  - `background.rs`: `build_tray_menu(app, lang)` y `update_tray_language(app, lang)` reconstruyen dinámicamente el menú de la bandeja (`"Abrir PortDock"` / `"Buscar actualizaciones"` / `"Salir"` vs. `"Open PortDock"` / `"Check for updates"` / `"Quit"`). Las notificaciones nativas de `run_check_cycle` (nueva actualización y chequeo manual al día) usan el idioma activo.
- **Core i18n frontend (`src/i18n/`):**
  - `types.ts`: `Language = "es" | "en"`, `TranslationSchema` plano fuertemente tipado y `TranslationKey`.
  - `es.ts` y `en.ts`: diccionarios completos compartiendo exactamente `TranslationSchema` (fallo de compilación en TypeScript si falta una clave).
  - `index.tsx`: `I18nProvider`, `applyCachedLanguage()` (clave `localStorage` `"portdock:language"` para pintar sin parpadeo antes del primer render), sincronización de `document.documentElement.lang` y hook `useI18n()` con `t(key, params?)` (interpolación `{param}`), `formatDate()` (`Intl.DateTimeFormat` con `es-ES` / `en-US`), `formatBytes()` y `formatMb()`.
  - `src/main.tsx` invoca `applyCachedLanguage()` y envuelve `<App />` con `<I18nProvider>`.
- **Onboarding en 2 pasos (`src/components/ThemeOnboardingModal.tsx`, `src/styles/app.css`, `src/styles/animations.css`):**
  - Indicador sutil `1 / 2` y `2 / 2` con transición `onboarding-step-in` respetando `prefers-reduced-motion` y `.app-paused`.
  - **Paso 1 — Idioma:** título bilingüe (`"Elige tu idioma / Choose your language"`), tarjetas sobrias estilo Carbon (`Español` / `English`) con cambio instantáneo en toda la UI y botón **Continuar / Continue**.
  - **Paso 2 — Tema:** grid 2×2 existente (Carbon, Neon, Emerald, Slate) traducido al idioma elegido, botón **Atrás / Back** y botón **Comenzar / Get started** que guarda idioma, tema y ambos flags de onboarding.
- **Selector en Ajustes (`src/components/SettingsView.tsx`):**
  - Nueva tarjeta **Idioma / Language** con control segmentado (`Español` | `English`) que actualiza al instante la interfaz, `document.documentElement.lang`, `localStorage`, la persistencia Rust y el menú del System Tray.
- **Cobertura de traducción y auditoría i18n (`src/i18n/errors.ts`, `es.ts`, `en.ts`, `types.ts`):**
  - **Cero textos visibles hardcodeados** en `src/components/*.tsx` y `src/App.tsx` (incluyendo placeholders `repoModal.baseUrlPlaceholder` y `settings.patPlaceholder`).
  - **Mapeo de errores del backend (`src/i18n/errors.ts`):** `localizeBackendError` y `localizeVirusTotalError` traducen al idioma activo los errores devueltos desde Rust (`estado interno bloqueado`, `repositorio no encontrado`, `descarga cancelada`, inicio MSIX, `rate limit`/429, `401`, `404`, permisos denegados, errores de extracción `.zip`, red y códigos tipados `VirusTotalError`).
  - **Pluralización real (`*One` / `*Many`):** eliminados los patrones `(s)`/`(es)` en ambos idiomas (pendientes en sidebar, barra de estado, releases obtenidas, archivos en historial, detecciones y confirmaciones de VirusTotal).
  - **Terminología nativa ES/EN (Linear / Raycast / GitHub Desktop):** ajustes en `en.ts` como `Update available`, `Launch`, `Check updates`, `Latest release & downloads`, `Mark as installed`, `Installed`, `Download complete`, `{count} files`, `{count} dl`, `repository tracked` / `repositories tracked`, y `Flagged` en VirusTotal.
  - **Blindaje responsivo en `src/styles/app.css`:** añadidos `flex-wrap: wrap` y `min-width: 0` / `max-width: 100%` en `.detail-header`, `.detail-header-actions`, `.release-header`, `.release-actions`, `.asset-row-main`, `.asset-meta`, `.asset-vt-actions`, `.token-input-row`, `.settings-actions`, `.switch-row`, `.readme-actions`, `.modal-actions` y `white-space: nowrap` en `.badge`, para evitar desbordes horizontales y saltos de línea rotos en ventana mínima (`900×600`).
- **Verificación:**
  - Escaneo de atributos hardcodeados (`aria-label`, `placeholder`, `title`) en `src/`: ✅ 0 coincidencias
  - Búsqueda de hex literales en `src/styles/app.css` y `src/styles/animations.css`: ✅ 0 coincidencias
  - `npm.cmd run build` (`tsc --noEmit && vite build`): ✅ OK (`5.28s`)
  - `cargo check --manifest-path src-tauri/Cargo.toml --all-targets` (MSVC VS 18 BuildTools): ✅ OK (`12.22s`)
  - `cargo test --manifest-path src-tauri/Cargo.toml`: ✅ **40 passed, 0 failed** (sin cambios en Rust en esta pasada de auditoría)
  - **Sin `git push`.**

### Pulido de centrado en Ajustes

- **`.settings-view` (`src/styles/app.css`):** añadido `width: 100%`, `margin: 0 auto` y ajustado `max-width: 980px` (igual que `.detail-panel`) para centrar horizontalmente el panel de Ajustes al maximizar la ventana.

## 16. Verificación opcional de integridad SHA-256 (v0.3.0)

- **Backend en Rust (`src-tauri/src/checksum.rs`, `downloader.rs`, `storage.rs`, `commands.rs`, `lib.rs`):**
  - Añadido `sha2 = "0.11"` en `src-tauri/Cargo.toml` (ya presente en `Cargo.lock`) para calcular el hash `SHA-256` en streaming durante la escritura del archivo descargado (sin cargarlo en RAM).
  - Ajuste persistente `verify_sha256: bool` (`verifySha256` en JSON, `#[serde(default = "default_true")]`, activo por defecto).
  - **Resolución del hash esperado (en orden de prioridad):**
    1. Campo `digest` del `AssetInfo` (ej. `sha256:<64-hex>` en GitHub Releases).
    2. Búsqueda automática de hasta 5 assets compatibles (< 1 MB) de la misma release priorizando `<asset>.sha256`, `*sha256sum*`, `checksums.txt`/`sha256.txt` y otros `*.sha256`. Descarga en memoria con timeout de 15 s y parsea formatos GNU coreutils, BSD/OpenSSL, invertido y hash simple (solo para archivos por asset), emparejando nombre exacto o basename.
  - **Resultado tipado `ChecksumVerification`:** `Verified { sha256 }`, `Mismatch { expected, actual }`, `Unavailable { actual }` y `Skipped` (comparación case-insensitive).
  - **Pausa ante `Mismatch`:** detiene la copia/backup/extracción `.zip`, guarda `PendingChecksumInstall` en `AppState::pending_checksum_installs` y emite `DownloadStage::ChecksumMismatch` con ambos hashes. Nuevos comandos Tauri `confirm_pending_download` y `discard_pending_download`.
  - `DownloadOutcome::MismatchPaused` usa `Box<PendingChecksumInstall>` para mantener el tamaño del enum optimizado (`clippy::large-enum-variant`).
- **Frontend — Ajustes, descarga, modal e i18n:**
  - **Ajustes → Seguridad (`src/components/SettingsView.tsx`):** nueva tarjeta `#setting-checksum` con interruptor **"Verificar checksum SHA-256 al descargar"** indexado en el buscador interno.
  - **Flujo de descarga (`src/components/RepoDetail.tsx`, `AssetRow.tsx`, `App.tsx`, `src/styles/animations.css`, `app.css`):**
    - Estado `"Verificando SHA-256..."` con barrido sutil `.download-card.is-verifying` y `.sha-verify-pulse` (respeta `.app-paused` y `prefers-reduced-motion`).
    - Badge verde discreto `"SHA-256 verificado"` (tooltip con hash corto) en la tarjeta completada y en la fila del asset.
    - Sin error intrusivo cuando la release no incluye checksum (pill neutro `"Sin checksum"` en la tarjeta de descarga con tooltip del hash calculado).
    - Modal `ChecksumMismatchModal.tsx` comparando hash esperado vs. calculado en fuente monospace (`word-break: break-all`) con botones **"Eliminar archivo"** (recomendado) y **"Continuar igualmente"**.
  - **i18n (`src/i18n/types.ts`, `es.ts`, `en.ts`):** todas las claves nuevas traducidas en español e inglés respetando `TranslationSchema`.
- **Verificación:**
  - `cargo fmt --manifest-path src-tauri/Cargo.toml -- --check`: ✅ OK
  - `cargo check --manifest-path src-tauri/Cargo.toml --all-targets` (VS 18 BuildTools): ✅ OK
  - `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings`: ✅ OK
  - `cargo test --manifest-path src-tauri/Cargo.toml`: ✅ **46 passed, 0 failed** (incluye 5 nuevos tests de `checksum.rs` y validación de `verify_sha256` en `storage.rs`)
  - `npx.cmd tsc --noEmit && npm.cmd run build`: ✅ OK (`4.10s`)
  - Búsqueda de colores hex literales en `src/styles/app.css` y `src/styles/animations.css`: ✅ 0 coincidencias
  - **Sin `git push`.**

## 17. Tokens opcionales por proveedor y host personalizado

- **Backend en Rust (`src-tauri/src/storage.rs`, `providers/mod.rs`, `github.rs`, `gitlab.rs`, `gitea.rs`, `commands.rs`, `downloader.rs`, `checksum.rs`):**
  - Nuevo struct `ProviderTokens` (`github`, `gitlab`, `codeberg`) y mapa `custom_host_tokens: HashMap<String, String>` en `AppSettings` (con `#[serde(default)]`).
  - **Retrocompatibilidad y migración automática:** el campo heredado `github_token` se mantiene con `#[serde(default, skip_serializing)]`; al cargar `portdock_state.json` (o al guardar en `save_settings`), `normalize_and_migrate_tokens()` migra `githubToken` hacia `provider_tokens.github` cuando este está vacío, normaliza las claves de `custom_host_tokens` con `normalize_host` (sin protocolo, `www.`, path ni barra final, en minúsculas) y no vuelve a serializar `githubToken`.
  - **Sin fugas en logs ni errores:** `fmt::Debug` personalizado en `ProviderTokens` y `AppSettings` redacta todos los secretos como `"[REDACTED]"` (solo expone los nombres de dominio en `custom_host_tokens`, nunca los tokens).
  - **Resolución automática de token y header (`auth_header_for_provider` + `url_matches_repo_host`):**
    - GitHub (`github.com` / `api.github.com`) → `Authorization: Bearer <token>`
    - GitLab (`gitlab.com` o self-hosted vía `custom_host_tokens`) → `PRIVATE-TOKEN: <token>`
    - Codeberg / Gitea / Forgejo (`codeberg.org` o self-hosted vía `custom_host_tokens`) → `Authorization: token <token>`
  - Los tokens integrados nunca se envían a hosts externos o de terceros; en descargas y lectura de archivos checksum (`.sha256` / `SHA256SUMS`) el header solo se adjunta si el host de la URL coincide con el host del repositorio.
  - `check_single_repo`, `fetch_repo_readme` y `download_and_install_asset` resuelven el token vía `AppSettings::resolve_token_for`.
- **Frontend — Ajustes → Seguridad e i18n (`src/components/SettingsView.tsx`, `src/types/index.ts`, `src/App.tsx`, `src/styles/app.css`, `src/i18n/types.ts`, `es.ts`, `en.ts`):**
  - Reemplazada la tarjeta única de PAT de GitHub por **"Tokens de acceso (opcionales)"** con filas independientes (input password, mostrar/ocultar, **Guardar** y **Limpiar**) para **GitHub**, **GitLab** y **Codeberg**.
  - Subsección compacta **"Hosts personalizados"** para agregar/listar/revelar/eliminar pares `dominio` + `token` (útil para instancias propias de Gitea, Forgejo o GitLab), con normalización y validación de dominio.
  - Nota breve aclarando que los tokens solo se guardan localmente y sirven para evitar rate-limits o acceder a repos privados.
  - Claves completas en `es.ts` y `en.ts` respetando `TranslationSchema` y estilos responsivos en `app.css` usando únicamente `var(--token)` (sin colores hex literales).

## 18. Proveedores de mods/plugins de Minecraft (Modrinth, Hangar y CurseForge)

- **Nuevos `ReleaseProvider` (`src-tauri/src/providers/`):**
  - **`ModrinthProvider` (`modrinth.rs`):** API pública v2 (`https://api.modrinth.com/v2/`) sin API key. Envía siempre `User-Agent: PortDock/0.3.0 (desktop-release-tracker)`. Acepta URLs de `modrinth.com/mod|plugin|shader|shaders|modpack|resourcepack|datapack|project/{slug}` o slug/ID directo. Obtiene la descripción Markdown (`GET /project/{slug}` con fallback a `description`) y versiones (`GET /project/{slug}/version`) con `channel`, `game_versions`, `loaders`, archivos primarios ordenados primero y hashes `sha512`/`sha1`.
  - **`HangarProvider` (`hangar.rs`):** API pública v1 de PaperMC (`https://hangar.papermc.io/api/v1/`) sin API key. Acepta URLs de `hangar.papermc.io/{author}/{slug}` o `author/slug`. Mapea versiones, changelogs, canales (`release`/`beta`/`alpha`), plataformas (`paper`, `velocity`, `waterfall`), versiones de MC y enlaces directos o `external_url` (`external_only: true`).
  - **`CurseForgeProvider` (`curseforge.rs` — BYOK opcional):** API v1 (`https://api.curseforge.com/v1/`). Usa la clave opcional `providerTokens.curseforge` enviada en header `x-api-key` (nunca se filtra a hosts externos; redactada en `Debug`). Si falta la clave, retorna el error tipado `ProviderError::MissingCurseForgeKey`. Acepta URLs de `curseforge.com/minecraft/{class}/{slug}`, `/projects/{id}` o Project ID numérico. Respeta el bloqueo de descargas de terceros: si `downloadUrl` es `null`, marca el asset como `externalOnly: true` apuntando a la página del archivo en CurseForge.
- **Metadatos de mods y filtros de compatibilidad (`providers/mod.rs`, `storage.rs`, `commands.rs`, `lib.rs`):**
  - Campos retrocompatibles (`#[serde(default)]`) en `ReleaseInfo` (`gameVersions`, `loaders`, `channel`) y `AssetInfo` (`externalOnly`).
  - Campos retrocompatibles en `TrackedRepo`: `preferredLoader`, `preferredGameVersion`, `includePrereleases` e `installedFileName`.
  - Nuevo comando Tauri `set_repo_mod_filters` (registrado en `lib.rs`) y función `find_latest_compatible_version` reutilizada en `check_single_repo` (incluyendo el chequeo en segundo plano / System Tray) para que solo se avisen actualizaciones compatibles con el loader, versión de Minecraft y canal elegidos (manteniendo el fallback heredado para repositorios de GitHub/GitLab/Gitea sin metadatos de mods).
  - `download_and_install_asset` rechaza descargas directas cuando un asset está marcado como `externalOnly`.
- **Manejo seguro de `.jar` / `.mrpack` y verificación `SHA-512` (`archive.rs`, `checksum.rs`, `downloader.rs`):**
  - `is_mod_package_asset` y `is_extractable_zip_asset` garantizan que los `.jar` y `.mrpack` **nunca** se descompriman automáticamente.
  - Para paquetes de mods, `backup`/`replace` opera únicamente sobre el archivo anterior de ese mismo mod (`installedFileName` / `move_file_to_backup`), preservando otros mods dentro de una carpeta `mods/` compartida.
  - `checksum.rs` y `downloader.rs` ahora calculan `SHA-256` y `SHA-512` en streaming en una sola pasada y validan digests `sha512:` (Modrinth) además de `sha256:` (GitHub/Hangar) y archivos de checksum.
- **Verificación:**
  - `cargo fmt --manifest-path src-tauri/Cargo.toml`: ✅ OK
  - `cargo check --manifest-path src-tauri/Cargo.toml --all-targets`: ✅ OK
  - `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings`: ✅ OK
  - `cargo test --manifest-path src-tauri/Cargo.toml`: ✅ **70 passed, 0 failed** (incluye tests de `modrinth`, `hangar`, `curseforge`, `parse_repo_input`, `storage`, `checksum` SHA-512, `archive::move_file_to_backup`, `downloader` y `find_latest_compatible_version`).
  - **Sin `git push`.**

### Integración Frontend — Modrinth, Hangar y CurseForge

- **Tipos, API y utilidades (`src/types/index.ts`, `src/api/tauri.ts`, `src/utils/providers.ts`, `src/i18n/errors.ts`):**
  - `ProviderKind` ampliado con `"modrinth" | "hangar" | "curseforge"`; `AssetInfo.externalOnly`; `ReleaseInfo` (`gameVersions`, `loaders`, `channel`); `TrackedRepo` (`preferredLoader`, `preferredGameVersion`, `includePrereleases`, `installedFileName`); `ProviderTokens.curseforge`; `ChecksumAlgorithm` (`"sha256" | "sha512"`) en `ChecksumVerification`.
  - Nuevo método `api.setRepoModFilters` conectado al comando Tauri `set_repo_mod_filters`.
  - `parsePastedRepoUrl` detecta automáticamente URLs de `modrinth.com`, `hangar.papermc.io` y `curseforge.com` (además de GitHub/GitLab/Codeberg/hosts personalizados).
  - Helpers `isMinecraftProvider`, `MC_LOADER_OPTIONS`, `MC_COMMON_VERSIONS`, `formatLoaderLabel`, `formatGameVersionsPill` y `releaseMatchesModFilters` (alineado con la lógica Rust).
  - Mapeo de `MissingCurseForgeKey` en `localizeBackendError`.
- **Modal "Agregar / Editar proyecto" (`src/components/AddRepoModal.tsx`, `src/App.tsx`):**
  - Selector de proveedor ampliado con **Modrinth**, **Hangar · PaperMC** y **CurseForge**.
  - Sección colapsable **Filtros de compatibilidad (opcionales)** visible solo para proveedores de Minecraft: selector de loader/plataforma, input con sugerencias (`<datalist>`) de versión de Minecraft y selector de canal (`Release` o incluir `Beta / Alpha`).
  - `App.tsx` aplica `api.setRepoModFilters` al crear/editar proyectos de Minecraft, inicializa `providerTokens.curseforge` y pasa `algorithm` a `ChecksumMismatchModal`.
- **Sidebar, Cabecera, Releases y Assets (`src/components/Sidebar.tsx`, `RepoDetail.tsx`, `AssetRow.tsx`, `ChecksumMismatchModal.tsx`):**
  - Badges de proveedor discretos estilo Carbon: Modrinth (verde sutil), CurseForge (ámbar sutil) y Hangar (azul sutil).
  - Barra compacta de filtros rápidos (`.mc-filter-bar`) sobre las pestañas de *Release* e *Historial* en proyectos de Minecraft, con contador, toggle de `Beta / Alpha`, botón de limpiar y transición suave `.anim-filter-update`.
  - Pills compactas en cada release: loader (`Fabric`, `NeoForge`, `Paper`, etc.), versión/rango de Minecraft (`MC 1.21.4` / `MC 1.20.1 – 1.21.4`) y canal (`Beta` / `Alpha`).
  - Assets con `externalOnly: true` (CurseForge) ocultan el escaneo de VirusTotal y muestran el botón **"Abrir en CurseForge"** con icono externo y tooltip explicativo.
  - Estado de integridad con soporte `"SHA-512 verificado"` / `"SHA-512 verified"` (y etiqueta `SHA-512` en `ChecksumMismatchModal` cuando corresponde).
- **Ajustes → Seguridad (`src/components/SettingsView.tsx`):**
  - Añadido el campo opcional **CurseForge API Key** dentro de la tarjeta **"Tokens de acceso (opcionales)"** (password con mostrar/ocultar, Guardar/Limpiar y nota breve aclarando que Modrinth y Hangar funcionan sin clave).
- **Estilos, animaciones e i18n (`src/styles/theme.css`, `app.css`, `animations.css`, `src/i18n/types.ts`, `es.ts`, `en.ts`):**
  - Nuevos tokens sobrios exclusivamente en `theme.css` (`--provider-modrinth`, `--provider-curseforge`, `--provider-hangar`, `--pill-mod-*`, `--badge-beta-*`, `--badge-alpha-*`).
  - Reglas responsivas con `flex-wrap: wrap`, `min-width: 0` y `white-space: nowrap` en badges, pills y barra de filtros; `0` colores hex literales en `app.css` y `animations.css`.
  - Transiciones fluidas (`anim-filter-update`, `mod-filters-body`) respetando `.app-paused` y `prefers-reduced-motion`.
  - Todas las claves nuevas traducidas en `es.ts` y `en.ts` cumpliendo `TranslationSchema`.
- **Verificación Frontend + Backend:**
  - `npx.cmd tsc --noEmit && npm.cmd run build`: ✅ OK (`4.89s`)
  - Colores hex literales en `src/styles/app.css` y `src/styles/animations.css`: ✅ 0 coincidencias
  - `cargo check --manifest-path src-tauri/Cargo.toml` (MSVC VS 18 BuildTools): ✅ OK (`13.77s`)
  - **Sin `git push`.**

### Enrutamiento inteligente de carpetas de destino para Minecraft

- **Backend en Rust (`src-tauri/src/storage.rs`, `providers/*.rs`, `downloader.rs`, `commands.rs`, `lib.rs`):**
  - Nuevos ajustes retrocompatibles (`#[serde(default)]`) en `AppSettings`: `minecraft_mods_dir: Option<String>` (default Windows `%APPDATA%\.minecraft\mods`) y `minecraft_modpacks_dir: Option<String>` (default `<carpeta_base_PortDock>\Modpacks`).
  - Nuevo campo `project_type: Option<String>` en `TrackedRepo` y `FetchReleasesResult::Modified`, poblado por `ModrinthProvider` (`project_type` con fallback a `GET /project/{slug}`), `CurseForgeProvider` (`classId` mapeado con `map_curseforge_class_id`) y `HangarProvider` (`"plugin"`).
  - Resolución automática en `resolve_repo_install_dir_for_asset`:
    1. Si existe `custom_install_dir`, siempre tiene prioridad.
    2. `mod` (o `.jar` de Modrinth/CurseForge) → `minecraft_mods_dir` (`%APPDATA%\.minecraft\mods`).
    3. `resourcepack` → carpeta hermana `resourcepacks` derivada del padre de `minecraft_mods_dir`.
    4. `shader` → carpeta hermana `shaderpacks` derivada del padre de `minecraft_mods_dir`.
    5. `modpack` (o `.mrpack`) → `minecraft_modpacks_dir` (`<base>/Modpacks`).
    6. `plugin` (Hangar) y apps normales → `<base>/<repo>/`.
  - Protección total contra extracción y borrado de archivos hermanos: `is_no_extract_minecraft_download` fuerza `preserve_sibling_files: true` y `skip_extract: true` para `.jar`, `.mrpack`, resource packs, shaders y modpacks.
  - `DownloadResult` y `DownloadProgressEvent` incluyen `saved_file_path` cuando no se extrae.
  - Nuevos comandos Tauri registrados en `lib.rs`: `get_default_minecraft_dirs`, `resolve_repo_download_dir` y `open_downloaded_file` (valida extensión permitida `.mrpack`/`.zip`/`.jar` antes de abrir con la app predeterminada del SO).
- **Frontend — Ajustes, modales, acción de modpack e i18n (`src/components/SettingsView.tsx`, `DownloadSetupModal.tsx`, `AddRepoModal.tsx`, `RepoDetail.tsx`, `App.tsx`, `src/styles/app.css`, `src/i18n/*`):**
  - Subsección **Minecraft** dentro de *Ajustes → General → Descargas e instalación* con selectores `Examinar...` / `Guardar` / `Restablecer` para **Carpeta de mods de Minecraft** y **Carpeta de modpacks**, más nota explicativa sobre `.mrpack`.
  - `DownloadSetupModal` muestra claramente la carpeta destino resuelta para proyectos de Minecraft y permite sobrescribir `customInstallDir` para ese proyecto específico (ej. instancia aparte de Prism Launcher).
  - `AddRepoModal` (al editar proyectos de Minecraft) incluye el campo opcional **Carpeta destino personalizada** con `Examinar...` y `Restablecer`.
  - Al finalizar la descarga de un modpack (`.mrpack`), se muestra un banner inline (`.modpack-ready-banner`) y botón en la tarjeta de descarga con **"Abrir con launcher"** (`open_downloaded_file`) y **"Abrir carpeta"**.
  - Todas las claves nuevas añadidas en `src/i18n/types.ts`, `es.ts` y `en.ts`.
- **Verificación:**
  - `cargo check --manifest-path src-tauri/Cargo.toml` (VS 18 BuildTools): ✅ OK (`5.09s`)
  - `cargo test --manifest-path src-tauri/Cargo.toml`: ✅ **73 passed, 0 failed** (incluye tests de `resolve_minecraft_sibling_dir`, `is_no_extract_minecraft_download` y `map_curseforge_class_id`)
  - `npx.cmd tsc --noEmit && npm.cmd run build`: ✅ OK (`4.20s`)
  - Colores hex literales en `src/styles/app.css` y `src/styles/animations.css`: ✅ 0 coincidencias
  - **Sin `git push`.**

## 19. Estado de mejoras completadas

- [x] Verificación opcional de integridad SHA-256 en descargas (Sección 16).
- [x] Tokens opcionales por proveedor y por host personalizado (Sección 17).
- [x] Proveedores Modrinth, Hangar (PaperMC) y CurseForge (BYOK opcional), filtros de compatibilidad, manejo seguro de `.jar`/`.mrpack` y verificación `SHA-512` (Sección 18).
- [x] Integración frontend completa para Modrinth, Hangar y CurseForge con diseño Carbon, filtros rápidos, `external_only`, `SHA-512`, BYOK CurseForge e i18n ES/EN (Sección 18).
- [x] Enrutamiento inteligente de carpetas para Minecraft (mods, resource packs, shaders, modpacks `.mrpack`) configurable en Ajustes y acción "Abrir con launcher" (Sección 18).
- [x] Motor de búsqueda online multi-proveedor en Rust (`src-tauri/src/search.rs`) con comando `search_online_projects`, ejecución paralela, timeouts y caché TTL en memoria (Sección 20).

## 20. Motor de búsqueda online multi-proveedor (`src-tauri/src/search.rs`)

- **Modelo unificado (`OnlineSearchResult` y `OnlineSearchResponse`):**
  - Campos comunes serializables: `provider`, `id`, `title`, `author`, `description` (espacios colapsados y truncado seguro por carácter UTF-8 a ≤ 200 caracteres), `url`, `icon_url`, `banner_url` (`featured_gallery` de Modrinth), `language` (lenguaje principal en GitHub), `popularity`, `popularity_kind` (`"stars"` | `"downloads"`), `project_type` (`"mod"`, `"modpack"`, `"shader"`, `"resourcepack"`, `"plugin"`, `"datapack"`, `"repo"`) y `loaders`.
  - Respuesta agregada `{ results, errors_by_provider }` para tolerar fallos parciales o timeouts sin abortar la búsqueda completa.
- **Comando Tauri `search_online_projects` (`src-tauri/src/commands.rs`, `src-tauri/src/lib.rs`):**
  - Ejecución en paralelo (`futures_util::future::join_all`) con timeout de **9 s** por proveedor y límite acotado (`1..=25`, por defecto `10`).
  - Proveedores soportados y endpoints oficiales:
    - **GitHub:** `GET https://api.github.com/search/repositories` (usa token `provider_tokens.github` si existe).
    - **Modrinth:** `GET https://api.modrinth.com/v2/search` (`User-Agent` de PortDock y `facets=[["project_type:{type}"]]` cuando se indica `mc_project_type`).
    - **Hangar:** `GET https://hangar.papermc.io/api/v1/projects`.
    - **CurseForge:** `GET https://api.curseforge.com/v1/mods/search?gameId=432` con `provider_tokens.curseforge` (si falta la key, reporta `"MissingCurseForgeKey"` solo en `errors_by_provider` sin afectar al resto).
    - **GitLab** y **Codeberg:** `GET https://gitlab.com/api/v4/projects` y `GET https://codeberg.org/api/v1/repos/search` (con tokens opcionales si están configurados).
  - Tokens extraídos en `SearchTokens` (redactados en `Debug`) sin mantener `MutexGuard` durante llamadas `async`.
- **Caché corto en memoria (`SearchCache`):**
  - TTL de **150 s** (2.5 minutos), capacidad máxima de 64 entradas y clave normalizada `(query, providers ordenados y deduplicados, mc_project_type, limit_per_provider)`.
  - Se limpia automáticamente en `save_settings` para reflejar cambios en los tokens al instante.
- **Verificación:**
  - `cargo fmt --manifest-path src-tauri/Cargo.toml`: ✅ OK
  - `cargo check --manifest-path src-tauri/Cargo.toml --all-targets` (VS 18 BuildTools): ✅ OK (0 warnings)
  - `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings`: 0 warnings en `search.rs`, `commands.rs` y `lib.rs` (persiste 1 aviso preexistente `clippy::needless_return` en `src/downloader.rs:214`, no modificado).
  - `cargo test --manifest-path src-tauri/Cargo.toml`: ✅ **82 passed, 0 failed** (incluye 9 tests nuevos en `search::tests` validando `banner_url` y `language`).
  - **Sin `git push`.**

### Vista Frontend "Explorar" (`src/components/ExploreView.tsx`)

- **Acceso y layout:** botón de navegación principal **Explorar** (`Compass`) en `Sidebar.tsx` (misma altura `min-height: 36px`, `border-radius`, gap limpio de `8px`, borde sutil en reposo y acento suave `--color-primary-soft` / `--border-active` al estar activo) y enlace *"¿No tienes la URL? Buscar online →"* en `AddRepoModal.tsx`. Contenedor centrado (`max-width: 980px; margin: 0 auto`) igual que Repositorios y Ajustes.
- **Controles de búsqueda y fuentes:**
  - Barra principal con icono, botón limpiar (`×`) y ejecución solo al presionar `Enter` o clic en **Buscar** (protege rate-limits).
  - Chips multi-select (`GitHub`, `Modrinth`, `Hangar`, `CurseForge`) persistidos en `localStorage` (`"portdock:explore-providers"`).
  - Aviso compacto inline cuando `CurseForge` está activo sin API key configurada, con acceso directo a *Ajustes → Seguridad* sin bloquear las demás fuentes.
  - Filtro rápido de tipo de contenido de Minecraft (`Todos`, `Mods`, `Modpacks`, `Shaders`, `Resource Packs`, `Plugins`) visible cuando `Modrinth` o `CurseForge` están seleccionados.
- **Resultados, miniaturas y "+ Agregar" nativo:**
  - 6 skeletons sobrios de carga mientras consulta las APIs y banner de errores parciales por proveedor.
  - Grid de tarjetas con animación escalonada `rise-in` (`--i`), `banner_url` compacto opcional (`loading="lazy"`, `object-fit: cover`), icono `44×44` con fallback de inicial si falla la carga, badge de proveedor, descripción limitada a 2 líneas, popularidad formateada (`★` / `↓` como `12.4k` / `1.2M`), pill de `language` (GitHub), hasta 3 pills de loader, enlace web externo (`↗`) y botón **"+ Agregar"** que reutiliza `api.addRepository` y cambia a **"✓ Seguido"** / **"✓ Tracked"** deshabilitado al quedar seguido.
- **CSP (`src-tauri/tauri.conf.json`):** `app.security.csp` verificado en `null`, permitiendo cargar miniaturas remotas (`cdn.modrinth.com`, `avatars.githubusercontent.com`, `media.forgecdn.net`, `hangarcdn.papermc.io`) sin afectar el resto de la app.
- **Estilos, animaciones e i18n:** `src/styles/app.css` y `src/styles/animations.css` usando solo `var(--token)` (0 colores hex literales), `flex-wrap: wrap` / `min-width: 0` / `white-space: nowrap`, y soporte completo de `.app-paused` y `prefers-reduced-motion`. Claves completas añadidas en `src/i18n/types.ts`, `src/i18n/es.ts` y `src/i18n/en.ts`.
- **Verificación Frontend:**
  - `npx.cmd tsc --noEmit && npm.cmd run build`: ✅ OK (`6.57s`)
  - Colores hex literales en `src/styles/app.css` y `src/styles/animations.css`: ✅ 0 coincidencias
  - `cargo check --manifest-path src-tauri/Cargo.toml --all-targets`: ✅ OK (`4.40s`)
  - `cargo test --manifest-path src-tauri/Cargo.toml`: ✅ **82 passed, 0 failed**
  - **Sin `git push`.**

## 21. Agrupación colapsable por plataforma en la Sidebar

- **Helpers de agrupación (`src/utils/providers.ts`):**
  - Añadidos `SidebarPlatformGroupId`, `SIDEBAR_PLATFORM_ORDER` (`github`, `gitlab`, `codeberg`, `gitea`, `modrinth`, `hangar`, `curseforge`), `getSidebarPlatformGroupId` y `groupReposByPlatform` (omite grupos vacíos y cuenta actualizaciones pendientes por grupo).
  - `getProviderDisplayInfo` expone ahora `isCustomHost` para distinguir instancias self-hosted de Gitea/Forgejo/GitLab.
- **Sidebar colapsable y toggle de vista (`src/components/Sidebar.tsx`):**
  - Agrupa los repositorios/mods por plataforma con cabecera compacta: chevron (`ChevronRight` con rotación suave `90°`), nombre con su tono discreto (verde en Modrinth, azul en Hangar, ámbar en CurseForge, neutro en GitHub/GitLab/Codeberg/Gitea/Forgejo), contador monoespaciado (`tabular-nums`) y punto ámbar (`update-dot`) cuando el grupo está colapsado y tiene actualizaciones pendientes.
  - **Persistencia en `localStorage`:** `"portdock:sidebar-grouped"` (activo por defecto) y `"portdock:sidebar-collapsed-groups"`.
  - **Buscador:** al escribir en la barra de búsqueda se expanden automáticamente los grupos con coincidencias y se ocultan los vacíos sin sobrescribir las preferencias colapsadas guardadas.
  - **Tarjetas más limpias:** en vista agrupada se omite la etiqueta de plataforma repetida y solo se conserva el dominio corto en hosts personalizados (`isCustomHost`). En vista de lista simple se mantiene el comportamiento original.
  - **Toggle discreto junto al buscador:** icono `ListTree` / `List` con tooltip y `aria-label` traducidos para alternar entre vista agrupada y lista simple.
- **Estilos, animaciones e i18n (`src/styles/app.css`, `src/styles/animations.css`, `src/i18n/types.ts`, `es.ts`, `en.ts`):**
  - Transición suave de acordeón con `grid-template-rows` + `margin-top` + `opacity` y rotación del chevron, respetando `.app-paused` y `prefers-reduced-motion`, más `tabIndex={-1}` y `aria-hidden` en ítems colapsados.
  - Blindaje contra desborde horizontal (`overflow-x: hidden`, `min-width: 0`, `ellipsis`) en la sidebar de `248px`.
  - Nuevas claves i18n (`sidebar.viewSwitchToFlat`, `sidebar.viewSwitchToGrouped`, `sidebar.viewToggleAria`, `sidebar.groupCountAriaOne/Many`, `sidebar.groupHasUpdatesOne/Many`) en `es.ts` y `en.ts`.
  - `0` colores hexadecimales literales en `app.css` y `animations.css` (solo `var(--token)`).
- **Verificación:**
  - `npx.cmd tsc --noEmit && npm.cmd run build`: ✅ OK (`4.96s`)
  - Colores hex literales en `src/styles/app.css` y `src/styles/animations.css`: ✅ 0 coincidencias
  - **Sin `git push`.**

## 22. Pantalla de Inicio (Home) minimalista

- **Navegación y arranque (`src/App.tsx`, `src/components/Sidebar.tsx`, `src-tauri/src/storage.rs`, `commands.rs`):**
  - **Cold start:** al abrir la app con `showHomeOnStart` activado (por defecto `true`), inicia en la vista `home` sin auto-seleccionar el primer repositorio. Si el usuario desactiva la opción en Ajustes, abre en el último repositorio reciente (o el primero si no hay historial).
  - **Logo interactivo:** la cabecera **PortDock** en la parte superior de la sidebar es ahora un botón (`.brand-btn`) con hover sutil y estado activo discreto para volver a **Inicio** en cualquier momento.
  - **System Tray:** restaurar la ventana desde segundo plano conserva la vista activa porque `bootstrap()` solo corre en montaje inicial.
  - **Proyectos recientes:** lista de hasta 8 IDs recientes persistida en `localStorage` (`"portdock:recent-repos"`), mostrando hasta 4 tarjetas en Inicio (y limpiando automáticamente los IDs al eliminar un repositorio).
  - **Ajuste persistente `showHomeOnStart` (`show_home_on_start` en Rust):** añadido en `AppSettings` con `#[serde(default = "default_true")]`, redactado/registrado en `fmt::Debug` y persistido en `save_settings`. Expuesto en *Ajustes → General* (`#setting-startup`) con switch **"Mostrar pantalla de inicio al abrir"** / **"Show Home screen on startup"**.
- **Vista `HomeView.tsx` (`src/components/HomeView.tsx`):**
  - Contenedor centrado (`max-width: 980px; margin: 0 auto`) con el lenguaje visual Carbon/Linear de PortDock.
  - **Cabecera tranquila:** icono monocromático `P` (`42×42`), título `PortDock`, una línea de estado general (`"Todo al día"` / `"Comprobando actualizaciones..."` / `"{count} actualizaciones disponibles"`) y fila de **3 acciones rápidas**: *Comprobar todo* (con spinner), *Explorar* y *+ Agregar repositorio*.
  - **3 tarjetas KPI compactas** (grid de 3 columnas que colapsa a 1 en pantallas `< 760px`): *Proyectos seguidos* (con desglose sutil de plataformas), *Actualizaciones* (acento ámbar si hay pendientes, check verde `"Al día"` si es `0`) y *Última comprobación* (tiempo relativo con `Intl.RelativeTimeFormat` y fecha completa en tooltip).
  - **Bloque principal inteligente:** si hay actualizaciones pendientes, muestra lista compacta (`Nombre`, badge de plataforma, `vActual → vNueva`) donde hacer clic abre directo el proyecto en su pestaña de descargas; si todo está al día, muestra estado calmado con icono de check verde.
  - **Accesos recientes:** fila/grid discreto de hasta 4 proyectos recientes (con fallback a los últimos revisados) para entrar en 1 clic. Con `0` repositorios conserva el estado de bienvenida existente con `+ Agregar tu primer repositorio` y `Explorar`.
- **Estilos, animaciones e i18n (`src/styles/app.css`, `src/styles/animations.css`, `src/i18n/types.ts`, `es.ts`, `en.ts`):**
  - Entrada suave `home-enter` (`fade` + `translateY(6px)`, `180ms`) y transiciones discretas de hover respetando `.app-paused` y `prefers-reduced-motion`.
  - Todas las claves nuevas (`sidebar.home*`, `welcome.explore`, `home.*`, `settings.startup*`, `settings.showHomeOnStart*`, `settings.kw.startup`) añadidas en `es.ts` y `en.ts` cumpliendo `TranslationSchema`.
  - `flex-wrap: wrap`, `min-width: 0` y truncado con ellipsis en nombres y versiones para evitar desbordes horizontales. `0` colores hex literales fuera de `theme.css`.
- **Verificación:**
  - `npx.cmd tsc --noEmit && npm.cmd run build`: ✅ OK (`5.25s`)
  - Colores hex literales en `src/styles/app.css` y `src/styles/animations.css`: ✅ 0 coincidencias
  - `cargo check --manifest-path src-tauri/Cargo.toml --all-targets` (MSVC VS 18 BuildTools): ✅ OK (`17.69s`)
  - `cargo test --manifest-path src-tauri/Cargo.toml`: ✅ **82 passed, 0 failed**
  - **Sin `git push`.**

### Fix: parseo defensivo en búsqueda online (`src-tauri/src/search.rs`)

- **Hangar (`parse_hangar_value`):** parseo con `serde_json::Value` verificando `response.status().is_success()` antes de leer el body y enviando `Accept: application/json` + `User-Agent: MOD_USER_AGENT`. Soporta `supportedPlatforms` tanto como **objeto/mapa** (`{ "PAPER": [...], "VELOCITY": [...] }`) como **array de strings**, `null` o ausente, además de tolerar campos `null`/faltantes en `result`, `name`, `namespace.owner`, `namespace.slug`, `description`, `avatarUrl`, `stats.downloads` y `stats.stars`.
- **GitHub, Modrinth y CurseForge:** todos los DTOs de búsqueda (`GitHubSearchResponse`/`GitHubRepoItem`/`GitHubOwner`, `ModrinthSearchResponse`/`ModrinthHit`, `CurseForgeSearchResponse`/`CurseForgeModItem`/etc.) actualizados a `#[serde(default)]` + `Option<...>` para tolerar `null` explícitos o campos ausentes sin errores de decodificación.
- **Verificación:** `cargo check --manifest-path src-tauri\Cargo.toml --all-targets` ✅ OK (`6.06s`, 0 warnings), `cargo test --manifest-path src-tauri\Cargo.toml --lib search::tests` ✅ **11 passed, 0 failed** (incluye tests para `supportedPlatforms` como objeto/array y campos `null` en los 4 proveedores). **Sin `git push`.**

### Ordenamiento completo en la vista Explorar (backend + frontend)

- **Backend Rust (`src-tauri/src/search.rs`, `src-tauri/src/commands.rs`):**
  - `OnlineSearchResult` extendido con `updated_at: Option<String>`, `downloads: Option<u64>` y `stars: Option<u64>` (`#[serde(default)]`) extraídos de forma 100% defensiva en todos los proveedores:
    - **GitHub:** `pushed_at` (fallback `updated_at`), `downloads: None`, `stars: stargazers_count`.
    - **Modrinth:** `date_modified`, `downloads`, `stars: follows`.
    - **Hangar:** `lastUpdated`, `stats.downloads`, `stats.stars` (vía `value_as_opt_u64`).
    - **CurseForge:** `dateModified`, `downloadCount`, `thumbsUpCount`.
    - **GitLab:** `last_activity_at`, `downloads: None`, `stars: star_count` (ahora `Option<u64>`).
    - **Codeberg:** `updated_at`, `downloads: None`, `stars: stars_count` (ahora `Option<u64>`).
  - `normalize_sort(Option<&str>)` añadido y propagado a `SearchCacheKey`, `execute_online_search`, `search_single_provider` y al comando Tauri `search_online_projects(..., sort: Option<String>)` para alinear el orden inicial con cada API (`updated`, `popularity`, `downloads`, `name`, manteniendo relevancia por defecto).
- **Frontend — Controles, ordenamiento instantáneo, metadatos y persistencia (`src/components/ExploreView.tsx`, `src/types/index.ts`, `src/api/tauri.ts`):**
  - Nuevos tipos `ExploreSortField` y `ExploreSortDirection` y campos opcionales `updated_at`/`downloads`/`stars` en `OnlineSearchResult`.
  - Barra `.explore-sort-row` junto a Fuentes/Tipo con selector **Ordenar por / Sort by** (`relevance`, `updated`, `popularity`, `downloads`, `name`) y botón toggle de dirección (`ArrowDown` con rotación suave `180deg`) y tooltips traducidos (`Mayor a menor` / `Menor a mayor`, `A → Z` / `Z → A`).
  - Reordenamiento **instantáneo en cliente** mediante `useMemo` sin volver a consultar las APIs (protegiendo rate-limits). Los elementos sin dato para el criterio elegido (`null`) quedan siempre al final independientemente de la dirección.
  - Persistencia en `localStorage` (`"portdock:explore-sort-field"` y `"portdock:explore-sort-dir"`).
  - Metadato discreto de fecha relativa de última actualización (`Intl.RelativeTimeFormat` con tooltip de fecha completa) en cada tarjeta de resultado, más pill de estrellas cuando se ordena por popularidad en proveedores basados en descargas.
- **Estilos, animaciones e i18n (`src/styles/app.css`, `src/styles/animations.css`, `src/i18n/types.ts`, `es.ts`, `en.ts`):**
  - Rotación suave de `.explore-sort-dir-icon` (`180deg`) y transición `anim-sort-update` al reordenar (respetando `.app-paused` y `prefers-reduced-motion`).
  - `flex-wrap: wrap`, `min-width: 0` y `white-space: nowrap` en los nuevos controles; `0` colores hex literales fuera de `theme.css`.
  - Claves `explore.sort*` y `explore.updated*` añadidas en `es.ts` y `en.ts` cumpliendo `TranslationSchema`.
- **Verificación:**
  - `cargo check --manifest-path src-tauri\Cargo.toml --all-targets` (VS 18 BuildTools): ✅ OK (`15.14s`, 0 warnings)
  - `cargo test --manifest-path src-tauri\Cargo.toml --lib search::tests`: ✅ **12 passed, 0 failed** (incluye `normalizes_sort_options`, extracción de `updated_at`/`downloads`/`stars` y cache key con `sort`)
  - `npx.cmd tsc --noEmit && npm.cmd run build`: ✅ OK (`4.60s`)
  - Colores hex literales en `src/styles/app.css` y `src/styles/animations.css`: ✅ 0 coincidencias
  - **Sin `git push`.**

## 23. Barra de título integrada personalizada (estilo Antigravity / Linear)

- **Configuración Tauri v2 (`src-tauri/tauri.conf.json`, `src-tauri/capabilities/default.json`):**
  - Ventana principal configurada con `"decorations": false`, `"resizable": true` y `"shadow": true` para eliminar la barra nativa blanca de Windows conservando bordes y sombra de Windows 11.
  - Permisos agregados en `capabilities/default.json`: `core:window:allow-start-dragging`, `core:window:allow-minimize`, `core:window:allow-toggle-maximize`, `core:window:allow-close` y `core:window:allow-is-maximized`.
- **Componente `TitleBar` (`src/components/TitleBar.tsx`):**
  - Barra fija de `36px` estilizada con los tokens dinámicos de `src/styles/theme.css` (`--bg-sidebar`, `--border`, `--text-*`, `--bg-hover`, `--color-danger`), adaptándose automáticamente a Carbon, Neon/Vice, Emerald, Slate o colores personalizados.
  - Zona arrastrable (`data-tauri-drag-region`) en el área libre con soporte nativo de doble clic para maximizar/restaurar.
  - **Izquierda:** botón compacto con icono monocromático `P` (`16×16`) + `PortDock` para volver a Inicio.
  - **Centro:** breadcrumb discreto `PortDock / <vista o repositorio>` con `text-overflow: ellipsis` y `pointer-events: none` para no bloquear el arrastre.
  - **Derecha:** controles SVG nítidos para Minimizar, Maximizar/Restaurar (icono dinámico sincronizado vía `isMaximized()` + `onResized`) y Cerrar (hover rojo suave). El botón Cerrar invoca `getCurrentWindow().close()` para seguir disparando `CloseRequested` en Rust y respetar la opción de minimizar al System Tray.
- **Layout, Sidebar e i18n (`src/App.tsx`, `src/components/Sidebar.tsx`, `src/styles/app.css`, `src/styles/animations.css`, `src/i18n/*`):**
  - Estructura raíz `.app-root` (`display: flex; flex-direction: column; height: 100vh; overflow: hidden;`) con `TitleBar` fija arriba y `.app-shell` (`flex: 1; min-height: 0;`) para evitar scroll externo.
  - Encabezado superior de `Sidebar.tsx` simplificado a un botón compacto **Inicio** (evitando duplicar el branding `PortDock` ya presente en la `TitleBar`).
  - Claves `titlebar.home`, `titlebar.minimize`, `titlebar.maximize`, `titlebar.restore` y `titlebar.close` añadidas en `es.ts` y `en.ts`.
  - Transiciones suaves en `.titlebar-brand`, `.titlebar-btn` y `.sidebar-home-btn` respetando `.app-paused` y `prefers-reduced-motion`.
- **Verificación:**
  - `npx.cmd tsc --noEmit && npm.cmd run build`: ✅ OK (`5.24s`)
  - `cargo check --manifest-path src-tauri\Cargo.toml --all-targets` (VS 18 BuildTools): ✅ OK (`20.30s`, 0 warnings)
  - Colores hex literales en `src/styles/app.css` y `src/styles/animations.css`: ✅ 0 coincidencias
  - **Sin `git push`.**


## 24. Botón de ejecución contextual y limpieza de textos heredados ("port/ports")

- **Cabecera contextual en `src/components/RepoDetail.tsx`:**
  - **Repositorios normales (GitHub, GitLab, Codeberg, Gitea):** botón primario actualizado de `"Ejecutar Port"` a **`"Ejecutar"`** (ES) / **`"Launch"`** (EN), conservando el selector de ejecutable (`SlidersHorizontal`) cuando ya hay uno configurado.
  - **Modpacks (`projectType === "modpack"` o `.mrpack`):** botón primario **`"Abrir modpack"`** (ES) / **`"Open modpack"`** (EN) que abre el archivo `.mrpack`/`.zip` descargado con el launcher asociado (`onOpenDownloadedFile`); si aún no se ha descargado, se muestra deshabilitado con tooltip explicativo. Resuelve la ruta desde `completedModpack`, `activeDownload.savedFilePath` o `repo.installPath` + `repo.installedFileName`.
  - **Mods (`.jar`), Shaders, Resource Packs, Datapacks y Plugins (Modrinth, CurseForge, Hangar):** oculta el botón de ejecutar y el selector de ejecutable, manteniendo el botón **"Abrir carpeta"** hacia su carpeta de destino.
- **Limpieza i18n (`src/i18n/types.ts`, `src/i18n/es.ts`, `src/i18n/en.ts`):**
  - Nuevas claves: `detail.openModpack`, `detail.openModpackTitle` y `detail.openModpackDisabledTitle`.
  - Reemplazadas las menciones genéricas a `"port"`/`"ports"` en ambos idiomas (conservando siempre el nombre **PortDock**):
    - `app.launchPortError`: `"No se pudo ejecutar la aplicación."`
    - `detail.launchPort`: `"Ejecutar"` (ES) / `"Launch"` (EN)
    - `detail.launchPickTitle`: `"Elegir ejecutable y ejecutar"`
    - `downloadSetup.introAfter`: `"…elige dónde guardar tus descargas…"`
    - `exec.introStrong`: `"Ejecutar"`
    - `settings.downloadsDescBefore`: `"Carpeta base donde se extraerán las descargas…"`
    - `explore.idleTitle`: `"Busca tu próxima app o mod"` (ES) / `"Find your next app or mod"` (EN)
- **Verificación:**
  - `npx.cmd tsc --noEmit && npm.cmd run build`: ✅ OK (`4.96s`)
  - Búsqueda de `\bport\b|\bports\b` en `src/i18n/es.ts` y `src/i18n/en.ts`: ✅ 0 coincidencias
  - **Sin `git push`.**

## 25. Reordenamiento vertical Drag & Drop en la Sidebar

- **Backend Rust (`src-tauri/src/commands.rs`, `src-tauri/src/lib.rs`):**
  - Nuevo comando Tauri `reorder_repositories(ordered_ids: Vec<String>) -> Result<Vec<TrackedRepo>, String>` registrado en `lib.rs` y expuesto en `src/api/tauri.ts` (`api.reorderRepositories`).
  - Helper puro `reorder_repo_list` que respeta el orden de `ordered_ids`, ignora duplicados/IDs desconocidos y preserva al final cualquier repositorio omitido en su orden original antes de guardar atómicamente en `portdock_state.json`.
  - 3 nuevos tests unitarios en `commands::tests` (`reorder_repo_list_handles_full_reorder`, `reorder_repo_list_preserves_omitted_ids_at_end`, `reorder_repo_list_ignores_duplicates_and_unknown_ids`).
- **Frontend — Pointer Events DnD (`src/components/Sidebar.tsx`, `src/App.tsx`):**
  - Arrastre vertical fluido con Pointer Events (sin ghost HTML5 del navegador), umbral de `5px` (`> 4px`) para no disparar el clic de selección al arrastrar, soporte de cancelación con `Escape` y auto-scroll suave cerca de los bordes de la lista.
  - En vista agrupada por plataforma reordena ítems dentro de su mismo grupo (preservando las posiciones relativas de los demás grupos en el store); en vista de lista simple reordena toda la lista.
  - Desactivado automáticamente mientras hay una búsqueda activa en el filtro de la sidebar.
  - Actualización optimista en `App.tsx` con rollback y toast de error si falla la persistencia en Rust.
- **Estilos, animaciones e i18n (`src/styles/app.css`, `src/styles/animations.css`, `src/i18n/*`):**
  - Icono sutil `GripVertical` al hacer hover/focus, cursor `grab` / `grabbing`, reducción de opacidad (`0.45`) en la tarjeta arrastrada y línea indicadora de `2px` (`var(--color-primary)`) arriba/abajo de la tarjeta destino.
  - Transiciones respetando `.app-paused` y `prefers-reduced-motion`; `0` colores hexadecimales literales fuera de `theme.css`.
  - Nuevas claves `sidebar.dragHandleTitle` y `app.reorderRepoError` en `es.ts` y `en.ts`.
- **Verificación:**
  - `cargo check --manifest-path src-tauri\Cargo.toml --all-targets` (VS 18 BuildTools): ✅ OK
  - `cargo test --manifest-path src-tauri\Cargo.toml --lib commands::tests`: ✅ **5 passed, 0 failed**
  - `npx.cmd tsc --noEmit && npm.cmd run build`: ✅ OK (`5.39s`)
  - Colores hex literales en `src/styles/app.css` y `src/styles/animations.css`: ✅ 0 coincidencias
  - **Sin `git push`.**

## 26. Comparador local de versiones / cambios

- **Motor local puro (`src/utils/releaseDiff.ts`):**
  - Módulo TypeScript sin dependencias externas ni llamadas de red.
  - Exporta `normalizeReleaseTag`, `sortReleasesChronological`, `pickDefaultCompareTags` y `compareReleases`.
  - Calcula el rango cronológico de releases intermedias, cantidad de versiones de salto, días transcurridos entre `publishedAt`, orden invertido (`isReversed`) y versión idéntica (`isSameVersion`).
  - Extrae ítems/bullets Markdown de los `body` (ignorando bloques de código cercados y comentarios HTML), limpia enlaces/ruido (`Full Changelog`, URLs solas, referencias de PR/commit), deduplica y clasifica con heurística bilingüe ES/EN en 4 categorías (`breaking`, `features`, `fixes`, `improvements`) respetando encabezados y prefijos tipo conventional commits.
  - Compara assets entre `fromTag` y `toTag` (nuevos, eliminados y variaciones de tamaño con emparejamiento exacto y normalizado sin versión) y diferencias de compatibilidad para Minecraft (`loaders` y `gameVersions`).
- **Modal `src/components/ReleaseCompareModal.tsx`:**
  - Estilo Carbon/Linear con `useExitTransition`, cierre con `Escape` o clic en el fondo, y solo iconos minimalistas de `lucide-react` (sin emojis).
  - Cabecera con selectores `Desde` / `Hasta`, botón para invertir orden y preselección automática (`Instalada → Más reciente` si aplica, si no `Penúltima → Más reciente`).
  - Resumen superior en pills (`X versiones · Y días`, `+N novedades`, `+M correcciones`, cambios importantes/mejoras), secciones sobrias solo para categorías con elementos (mostrando el tag de origen cuando el salto abarca varias versiones), sección compacta de cambios en archivos y compatibilidad, y toggle **"Ver notas originales"** con `MarkdownViewer`.
- **Integración discreta en `src/components/RepoDetail.tsx`:**
  - Botón inline **"Ver cambios"** (`GitCompareArrows`) junto al badge de actualización cuando `hasUpdate`, `installedVersion` y al menos 2 releases están disponibles.
  - Botón **"Comparar versiones"** en la barra superior de la pestaña **Historial de releases** (habilitado con ≥ 2 releases).
- **Estilos, animaciones e i18n (`src/styles/app.css`, `src/styles/animations.css`, `src/i18n/types.ts`, `es.ts`, `en.ts`):**
  - Nuevas claves `compare.*` en ES/EN con pluralización real (`*One` / `*Many`).
  - Solo tokens de `src/styles/theme.css` (`0` hex literales en `app.css` y `animations.css`), layout fluido con `flex-wrap: wrap` / `min-width: 0` / `overflow-wrap: anywhere` y respeto completo de `.app-paused` y `prefers-reduced-motion`.
- **Verificación:**
  - `npx.cmd tsc --noEmit && npm.cmd run build`: ✅ OK (`5.76s`)
  - Colores hex literales en `src/styles/app.css` y `src/styles/animations.css`: ✅ 0 coincidencias
  - **Sin `git push`.**

### Refinamiento de precisión y ruido en el comparador (`releaseDiff.ts`, `ReleaseCompareModal.tsx`)

- **Eliminación de boilerplate y secciones no-changelog (`src/utils/releaseDiff.ts`):**
  - `extractBaselineKeys` normaliza líneas y bullets del cuerpo base (`fromRelease` en orden normal / `toRelease` si está invertido) y excluye automáticamente cualquier ítem repetido en las releases nuevas.
  - Seguimiento de secciones ignoradas con jerarquía de encabezados (`ignoredSectionLevel` para `#`–`######` y sub-encabezados en negrita) que descarta donaciones/apoyo (`donate`, `donation`, `support`, `sponsor`, `funding`, `pix`, `ko-fi`, `patreon`, `paypal`, `apoy`, `donac`) —preservando encabezados de cambios como `Added Controller Support`— y secciones de instalación/links/créditos (`install`, `how to`, `usage`, `requirement`, `prerequisite`, `download`, `links`, `community`, `discord`, `credits`, `thanks`, `acknowledg`, `checksum`, `sha256`, `instruc`, `requisit`, `descarg`, `crédit`, `new contributors`).
  - Filtro de ruido por línea aplicado tanto al texto crudo (antes de quitar URLs) como al texto limpio: descarta `ko-fi.com`, `patreon.com`, `paypal`, `buymeacoffee`, `discord.gg`, `t.me/`, `opencollective`, `chave aleatória`, `\bpix\b`, etiquetas vacías terminadas en `:`, `Full Changelog:` y líneas con menos de **10** caracteres útiles.
- **Clasificación en 2 prioridades sin falsos positivos:**
  - Encabezados genéricos envoltorio (`What's Changed`, `Changelog`, `Release Notes`, etc.) devuelven `null` para evaluar la intención por línea.
  - **Prioridad 1:** encabezados claros del autor (`breaking`, `features`, `fixes`, `other`). Override explícito: si un bullet empieza por `fix` / `crash fix` / `corregido` / `arreglado`, siempre se clasifica en **Correcciones**.
  - **Prioridad 2:** intención estricta al inicio o contexto fuerte del texto (`fix` antes que `features` para evitar falsos positivos).
  - Categoría residual renombrada de `improvements` a **`other`** (**"Otros cambios"** / **"Other changes"**).
- **Límite colapsable y estilos (`src/components/ReleaseCompareModal.tsx`, `src/styles/app.css`, `src/styles/animations.css`, `src/i18n/*`):**
  - Cada categoría con más de **6 ítems** muestra los primeros 6 y un botón sutil **Ver X más** / **Mostrar menos** (reseteado al cambiar `fromTag` o `toTag`).
  - Nuevas claves i18n `compare.pillOtherOne/Many`, `compare.catOther`, `compare.showMore` y `compare.showLess` en ES/EN.
  - Clases `.compare-pill.is-other`, `.compare-section.is-other` y `.compare-expand-btn` usando solo `var(--token)` (`0` hex literales).
- **Verificación:**
  - Smoke tests con `esbuild` + `node`: ✅ OK (boilerplate, donaciones/sub-encabezados, `ko-fi`, `pix` vs `pixel`, `What's Changed`, `Added Controller Support`, `crash fix` override, etiquetas con `:`, `< 10` caracteres y categoría residual `other`).
  - `npx.cmd tsc --noEmit && npm.cmd run build`: ✅ OK (`4.59s`)
  - Colores hex literales en `src/styles/app.css` y `src/styles/animations.css`: ✅ 0 coincidencias
  - **Sin `git push`.**

## 27. Soporte multiplataforma Desktop + Android en el backend Rust (`src-tauri`)

- **Dependencias condicionales (`src-tauri/Cargo.toml`):**
  - `[dependencies]` base conserva el núcleo compatible con Android (`tauri` sin `tray-icon`, `tauri-plugin-notification`, `tauri-plugin-opener = "2"`, `reqwest` con `rustls-tls`, `tokio`, `serde`, `zip`, `sha2`, `async-trait`, `thiserror`, `uuid`, `chrono`).
  - Movidas a `[target.'cfg(not(any(target_os = "android", target_os = "ios")))'.dependencies]`: `tauri` con feature `tray-icon`, `tauri-plugin-autostart`, `tauri-plugin-single-instance` y `rfd`.
- **Aislamiento `#[cfg(desktop)]` y punto de entrada móvil (`src-tauri/src/lib.rs`, `src-tauri/src/background.rs`):**
  - `#[cfg_attr(mobile, tauri::mobile_entry_point)]` activo sobre `pub fn run()`.
  - Aislados bajo `#[cfg(desktop)]`: `tauri-plugin-single-instance`, `tauri-plugin-autostart`, `--minimized`, System Tray (`setup_tray`, `build_tray_menu`, `tray_labels`), `show_main_window` / `hide_main_window`, `handle_window_event` y la prevención de cierre en `RunEvent::ExitRequested`.
  - `update_tray_language` mantiene un stub no-op en `#[cfg(mobile)]`.
  - Registrado `tauri_plugin_opener::init()` y el nuevo comando `commands::get_platform_info`.
- **Comandos seguros en móvil y `get_platform_info` (`src-tauri/src/commands.rs`):**
  - Nuevo comando `get_platform_info() -> PlatformInfo` (`{ platform, isMobile }`).
  - `open_external_url` migrado a `tauri_plugin_opener::OpenerExt` (compatible con Windows y Android); `open_downloaded_file` acepta `.mrpack`, `.zip`, `.jar` y `.apk` (usando `open_path` en móvil y el explorador del SO en escritorio).
  - Comandos exclusivos de escritorio (`pick_directory`, `pick_executable_file`, `launch_repo_port`, `list_repo_executables`, `get_autostart`, `set_autostart`, `open_data_dir`, `open_repo_folder`) conservan su firma en `generate_handler!` y devuelven errores tipados claros o valores vacíos en `#[cfg(mobile)]`.
  - `is_running_in_msix`, `open_path_in_os_explorer`, `collect_executables` e `is_executable_candidate` aislados bajo `#[cfg(desktop)]` (evitando compilar bloques `#[cfg(unix)]` de escritorio en Android).
- **Rutas nativas y manejo de `.apk` en Android (`src-tauri/src/downloader.rs`):**
  - En `#[cfg(mobile)]`, `resolve_default_install_dir` usa `app.path().download_dir()` con fallback a `<app_data_dir>/downloads` (nunca `<Desktop>/PortDock_Ports`).
  - `resolve_default_minecraft_mods_dir` en móvil apunta a `<default_install_dir>/mods`.
  - Nuevos helpers `is_android_package_asset` e `is_no_extract_asset`: los archivos `.apk` (además de `.jar`, `.mrpack`, resource packs, shaders y modpacks) **nunca** se descomprimen como `.zip`, preservan archivos hermanos y devuelven `savedFilePath`.
  - Nuevo test unitario `never_treats_apk_as_extractable_zip`.
- **Verificación:**
  - `cargo check --manifest-path src-tauri/Cargo.toml --all-targets` (Windows MSVC VS 18 BuildTools): ✅ OK (0 warnings)
  - `cargo test --manifest-path src-tauri/Cargo.toml`: ✅ **89 passed, 0 failed**
  - `cargo check --manifest-path src-tauri/Cargo.toml --target aarch64-linux-android --lib` (NDK 30): ✅ OK (0 warnings)
  - **Sin `git commit` ni `git push`.**

## 28. Adaptación móvil nativa para Android (`src/`)

- **Detección de plataforma (`src/hooks/usePlatform.ts`, `src/types/index.ts`, `src/api/tauri.ts`, `index.html`):**
  - Añadido tipo `PlatformInfo` y método `api.getPlatformInfo()` conectado al comando Tauri `get_platform_info`.
  - Nuevo hook `usePlatform()` que combina `api.getPlatformInfo()` con fallback responsive `(max-width: 767.98px)` y User-Agent de Android, sincronizando `.platform-mobile` y `.platform-android` en `<html>`.
  - Actualizado `<meta name="viewport">` en `index.html` con `viewport-fit=cover` para soportar `env(safe-area-inset-top)` y `env(safe-area-inset-bottom)`.
- **Navegación nativa Android (`src/components/MobileTopBar.tsx`, `src/components/MobileBottomNav.tsx`, `src/App.tsx`):**
  - En modo móvil se oculta la `TitleBar` de Windows y la barra de estado inferior (`.status-bar`).
  - Nueva `MobileTopBar` compacta (`50px + env(safe-area-inset-top)`) con título de la vista, logo en Inicio, botón `← Atrás` en `RepoDetail` y acciones contextuales (`Refrescar` / `+ Agregar`).
  - Nueva `MobileBottomNav` fija inferior (`env(safe-area-inset-bottom)`) con 4 destinos (`Inicio`, `Proyectos` con punto ámbar si hay actualizaciones pendientes, `Explorar`, `Ajustes`).
  - En escritorio (`>= 768px`, `!isMobile`), `App.tsx` mantiene intacto el árbol JSX original.
- **Adaptación de componentes e i18n (`Sidebar.tsx`, `RepoDetail.tsx`, `AssetRow.tsx`, `SettingsView.tsx`, `DownloadSetupModal.tsx`, `AddRepoModal.tsx`, `src/i18n/*`):**
  - **Proyectos (`Sidebar.tsx`):** en modo `isMobileView` se muestra la lista agrupada por plataforma a ancho completo con buscador y toggle de vista, sin drag-and-drop de mouse (`GripVertical`) ni chrome de escritorio. Al abrir un repositorio entra con transición lateral `.mobile-detail-enter`.
  - **RepoDetail & AssetRow:** en Android/móvil se ocultan el botón *Ejecutar* (`.exe`), el selector de ejecutable y *Abrir carpeta*; los archivos `.apk` se ordenan primero de forma estable y muestran el badge discreto `APK` con resaltado usando únicamente tokens de `theme.css`, manteniendo VirusTotal, verificación SHA-256/512 y Comparar versiones 100% funcionales.
  - **Ajustes (`SettingsView.tsx`):** en móvil se ocultan la categoría *Segundo plano y bandeja del sistema* (incluyendo *Iniciar con Windows* sin consultar `api.getAutostart()`), el botón *Esc*, las carpetas de Minecraft PC, las carpetas personalizadas por repositorio y el botón *Abrir carpeta*. Se muestra la carpeta de descargas de Android y se mantienen intactos **Idioma**, **Apariencia (temas + colores)**, **VirusTotal**, **Verificación SHA-256/512**, **Tokens por proveedor** y **Acerca de**.
  - **Modales (`DownloadSetupModal.tsx`, `AddRepoModal.tsx`, `mobile.css`):** ocultados los selectores de carpeta de PC (`api.pickDirectory`) en móvil; todos los modales se presentan como **Bottom Sheets** anclados abajo con bordes redondeados superiores (`16px 16px 0 0`), tirador visual e insets seguros.
  - **Estilos modulares (`src/styles/mobile.css` importado en `src/main.tsx`):** todas las reglas encapsuladas bajo `.platform-mobile`, usando únicamente `var(--token)` de `theme.css` (`0` hex literales), áreas táctiles mínimas de `40–44px`, scroll horizontal suave sin barras visibles y soporte para `prefers-reduced-motion` y `.app-paused`.
  - **i18n (`src/i18n/types.ts`, `es.ts`, `en.ts`):** añadidas claves `mobile.nav.*`, `mobile.topBar.*`, `settings.androidDownloads*` y `asset.apkBadge*`.
- **Verificación:**
  - `npx.cmd tsc --noEmit && npm.cmd run build`: ✅ OK (`5.45s`, `1916` módulos transformados)
  - Búsqueda de colores hex literales en `src/styles/mobile.css`, `src/styles/app.css` y `src/styles/animations.css`: ✅ `0` coincidencias
  - `git diff --stat`: `src/styles/app.css` y `src/styles/animations.css` sin modificar (escritorio `>= 768px` intacto)
  - **Sin `git push`.**

## 29. Release `0.4.0` y configuración nativa + compilación APK Android (`arm64-v8a`)

- **Bump de versión a `0.4.0` (`0.4.0.0` en MSIX):**
  - `package.json` → `"version": "0.4.0"` + script `"build:apk"`.
  - `src-tauri/tauri.conf.json` → `"version": "0.4.0"`.
  - `src-tauri/Cargo.toml` → `version = "0.4.0"` (`src-tauri/Cargo.lock` actualizado).
  - `msix/Package.appxmanifest` → `Version="0.4.0.0"`.
  - `src-tauri/gen/android/app/tauri.properties` autogenerado con `tauri.android.versionName=0.4.0` y `tauri.android.versionCode=4000` (fallback `"0.4.0"` en `build.gradle.kts`).
- **Configuración nativa Android (`src-tauri/gen/android/app/`):**
  - **SDK (`build.gradle.kts`):** `targetSdk = 35` y `compileSdk = 36` (`platforms/android-36` y `build-tools/36.0.0` instalados automáticamente por Gradle). Se intentó primero `compileSdk = 35`, pero `:tauri-android`, `:tauri-plugin-notification` y `:tauri-plugin-opener` exigen `compileSdk >= 36` en AAR metadata.
  - **Tema oscuro Carbon sin destello blanco (`values/colors.xml`, `values/themes.xml`, `values-night/themes.xml`, `MainActivity.kt`):** padre `Theme.Material3.Dark.NoActionBar`, `windowBackground` / `colorBackground` / `navigationBarColor` en `#13151A`, `statusBarColor` en `#0D0E11`, `windowLightStatusBar`/`windowLightNavigationBar` en `false`, y `enableEdgeToEdge(SystemBarStyle.dark(...))` + `window.decorView.setBackgroundColor(...)` en `MainActivity.kt`.
  - **Iconos adaptativos PortDock:** copiados todos los assets monocromáticos `P` de `src-tauri/icons/android/` hacia `src-tauri/gen/android/app/src/main/res/` (todas las densidades `mipmap-*`, `mipmap-anydpi-v26/ic_launcher.xml`, `ic_launcher_round.xml` y `values/ic_launcher_background.xml` en `#141519`), reemplazado el fondo verde por defecto de `drawable/ic_launcher_background.xml` y activado `android:roundIcon="@mipmap/ic_launcher_round"` en el manifest.
  - **Permisos (`AndroidManifest.xml`):** declarados `android.permission.INTERNET` y `android.permission.POST_NOTIFICATIONS` (el APK final incluye además `RECEIVE_BOOT_COMPLETED` / `WAKE_LOCK` fusionados por el AAR de `tauri-plugin-notification` y `DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION` de AndroidX).
- **Script de compilación y `.gitignore`:**
  - Creado [`scripts/build-android.ps1`](scripts/build-android.ps1) (npm script `build:apk`), que valida/resuelve `JAVA_HOME`, `ANDROID_HOME`, `NDK_HOME`, el target `aarch64-linux-android` y carga automáticamente `vcvars64.bat` (MSVC) para los build scripts de Rust; compila el APK release, lo firma automáticamente con `apksigner` usando un keystore local fuera del repositorio (`$env:USERPROFILE\.portdock-keys\portdock-release.keystore`, editable con `$env:PORTDOCK_KEYSTORE_PASS`) y lo copia a `dist-android\PortDock_0.4.0_arm64.apk`.
  - Agregados a `.gitignore`: `dist-android/`, `src-tauri/gen/android/app/build/`, `src-tauri/gen/android/.gradle/`, `*.keystore`, `*.jks` y `keystore.properties`.
- **Verificación:**
  - `powershell -ExecutionPolicy Bypass -File scripts/build-android.ps1`: ✅ OK (`dist-android\PortDock_0.4.0_arm64.apk`, **17.51 MB**, firma verificada con `apksigner`).
  - `aapt2 dump badging`: ✅ `versionCode='4000'`, `versionName='0.4.0'`, `minSdkVersion='24'`, `targetSdkVersion='35'`, `compileSdkVersion='36'`, `native-code: 'arm64-v8a'`, permisos `INTERNET` y `POST_NOTIFICATIONS`.
  - `cargo check --manifest-path src-tauri\Cargo.toml --all-targets` (Windows MSVC VS 18 BuildTools): ✅ OK (`15.01s`, 0 warnings).
  - `git status --short`: ✅ sin `dist-android/`, keystores ni artefactos de build. **Sin `git push`.**

### Correcciones tras pruebas reales en Android (`v0.4.0`)

- **Espaciados verticales e inputs en móvil (`src/styles/mobile.css`):** todos los contenedores que pasan a `flex-direction: column` (`.settings-header`, `.setting-row`, `.settings-card`, `.detail-header`, `.release-card`, `.release-header`, `.asset-item`, `.asset-row-main`, `.token-input-row`, `.custom-host-add-row`, `.custom-host-row`, `.home-header`, `.download-card`) fuerzan `justify-content: flex-start; height: auto; min-height: 0;` y resetean sus hijos a `flex: 0 0 auto;` para eliminar huecos vacíos heredados de `flex: 1 1 ...` de escritorio. Inputs de formularios en columna fijados a `height: 42px; min-height: 42px; flex: none; width: 100%;`. Ocultado el `<h1>` duplicado dentro de `.settings-header` en móvil.
- **Desbordes de texto y pestañas (`src/styles/mobile.css`):** agregado `overflow-wrap: anywhere; word-break: break-word; max-width: 100%; min-width: 0;` en banners, alertas, tarjetas de descarga, `.modpack-ready-banner`, `.path-box`, `.custom-host-name`/`.custom-host-token` y toasts. `.detail-tabs` ajustado con `justify-content: flex-start; scroll-padding-inline: 12px;` y padding cómodo (`0 10px`). `0` colores hex literales en `mobile.css`; `app.css` y `animations.css` intactos.
- **Omitir `DownloadSetupModal` para archivos no-`.zip` (`src/App.tsx`):** añadido `isExtractableZipAssetName` para mostrar el modal de extracción `.zip` solo cuando el asset descargado sea realmente `.zip` (iniciando `.apk`, `.jar`, `.mrpack` y otros formatos directamente).
- **Descargas públicas en `Download/PortDock/` (`PublicDownloads.kt`, `proguard-rules.pro`, `Cargo.toml`, `downloader.rs`, `SettingsView.tsx`, `i18n/*`):** nuevo helper Kotlin `com.portdock.app.PublicDownloads` invocado vía JNI (`jni = "0.21"`, `ndk-context = "0.1"` bajo `#[target.'cfg(target_os = "android")']`) con regla ProGuard `-keep`. En Android 10+ guarda mediante `MediaStore.Downloads` (`RELATIVE_PATH = Download/PortDock`), en Android 7–9 copia al directorio público `Downloads/PortDock`, con fallback seguro a la carpeta privada de la app si falla. Ajustes e historial muestran la ruta amigable `Descargas/PortDock` / `Downloads/PortDock`.
- **Verificación:** `npx.cmd tsc --noEmit && npm.cmd run build` ✅ OK (`5.75s`), `cargo check --manifest-path src-tauri\Cargo.toml --all-targets` (Windows) ✅ OK (`18.66s`, 0 warnings), `scripts/build-android.ps1` ✅ OK (`dist-android\PortDock_0.4.0_arm64.apk`, **17.58 MB**, firma verificada con `apksigner`). **Sin `git push`.**

### Landscape, Adaptive Icon y etiquetas móviles (`v0.4.0`)

- **Soporte horizontal (`src/hooks/usePlatform.ts`, `src/styles/mobile.css`):** `isMobile` ahora incluye `uaIsAndroid` (`Boolean(nativeInfo?.isMobile) || uaIsAndroid || isNarrow`) para que Android mantenga `.platform-mobile` también al abrir o rotar en horizontal (`>= 768px`). Añadido `@media (orientation: landscape) and (max-height: 500px)` bajo `.platform-mobile` para compactar `MobileTopBar` (`44px`), `MobileBottomNav` (`44px`), padding de `.main-panel` y `.toast-host` respetando `env(safe-area-inset-left/right/top/bottom)`.
- **Adaptive Icon con proporción exacta (`src-tauri/gen/android/app/src/main/res/`):**
  - Nuevo vector [`drawable/ic_launcher_foreground.xml`](src-tauri/gen/android/app/src/main/res/drawable/ic_launcher_foreground.xml) generado desde el path exacto de `src/assets/portdock-icon.svg` en `#F4F4F5`, escalado al viewport visible de `72dp×72dp` dentro del lienzo `108dp×108dp` (zona segura de Android).
  - Eliminado el vector legado `drawable-v24/ic_launcher_foreground.xml` (robot de Android) y actualizados `mipmap-anydpi-v26/ic_launcher.xml` y `ic_launcher_round.xml` para usar `@drawable/ic_launcher_foreground` sobre `@color/ic_launcher_background` (`#141519`).
  - Regenerados todos los PNG `mipmap-{mdpi,hdpi,xhdpi,xxhdpi,xxxhdpi}/ic_launcher*.png` desde `src-tauri/icons/app-icon.png` con margen proporcional (`ic_launcher_foreground.png` al `72/108` y `ic_launcher_round.png` circular `#141519` al `86%`).
- **Etiquetas i18n (`src/i18n/es.ts`, `src/i18n/en.ts`):** `mobile.nav.projects` y `mobile.topBar.projectsTitle` actualizados a **`"Repositorios"`** (ES) y **`"Repos"`** (EN), manteniendo `white-space: nowrap` en la barra inferior.
- **Verificación:** `npx.cmd tsc --noEmit && npm.cmd run build` ✅ OK (`4.93s`), `0` colores hex literales en `src/styles/mobile.css`, `npm.cmd run build:apk` ✅ OK (`dist-android\PortDock_0.4.0_arm64.apk`, **17.54 MB**, firma verificada con `apksigner`). **Sin `git push`.**

### Pulidos finales de UI móvil en Android (`v0.4.0`)

- **Botones táctiles en Tokens y Hosts personalizados (`src/styles/mobile.css`):** corregido el override `height: auto; min-height: 0;` en `.token-input-row > *` y `.custom-host-add-row > *` que colapsaba los botones a ~20px apilados. Ahora todos los botones (`👁`, `Guardar`, `Limpiar`, `+ Agregar` y acciones de host guardado) tienen `min-height: 42px; height: 42px; padding: 0 14px;` en fila horizontal (`gap: 8px; align-items: center;`), con `👁` en `44×42px` (`flex: 0 0 44px`) y los botones de texto compartiendo el espacio (`flex: 1 1 0`) debajo de los inputs de ancho completo (`100%`, `42px`). En VirusTotal la clave y `👁` se mantienen en una sola fila con `Guardar` / `Limpiar` (`flex: 1 1 0`, `42px`) debajo. Sin cambios en escritorio (`>= 768px`).
- **Top App Bar móvil consistente (`src/components/MobileTopBar.tsx`, `src/App.tsx`, `src/styles/mobile.css`):** en las vistas principales (`Inicio`, `Repositorios`, `Explorar`, `Ajustes`) se muestra siempre a la izquierda el logo `P` + `PortDock` con `padding-inline: 16px`, seguido de `/` y la sección activa cuando no se está en Inicio (`[P] PortDock / Repositorios`, `[P] PortDock / Explorar`, `[P] PortDock / Ajustes`, y `[P] PortDock` en Inicio). En `RepoDetail` se mantiene el botón `←` con `padding-inline: 12px` y el nombre del repositorio con ellipsis. Actualizado también el padding en modo horizontal (`landscape`).
- **Verificación:** `npx.cmd tsc --noEmit && npm.cmd run build` ✅ OK (`6.29s`), `0` colores hex literales en `src/styles/mobile.css`, `src/styles/app.css` y `src/styles/animations.css` intactos, `npm.cmd run build:apk` ✅ OK (`dist-android\PortDock_0.4.0_arm64.apk`, **17.54 MB**, firma verificada con `apksigner`). **Sin `git push`.**

## 30. Backend de sincronización opcional entre dispositivos (Windows ↔ Android)

- **Alcance:** solo backend Rust, modelo de estado y comandos Tauri (`src/` sin modificar para UI todavía). PortDock sigue siendo 100% utilizable sin cuenta.
- **Modelo de estado (`src-tauri/src/storage.rs`):**
  - Añadido `updated_at: Option<String>` (`updatedAt`) en `TrackedRepo` con `#[serde(default)]`.
  - Nuevos structs `SyncAccountProfile` (`login`, `name`, `avatar_url`) y `SyncState` (`access_token`, `account`, `gist_id`, `auto_sync`, `last_synced_at`) con `fmt::Debug` redactando `access_token` como `"[REDACTED]"`.
  - Extendido `AppStore` con `sync: SyncState` y `deleted_repos: HashMap<String, String>` (tombstones `canonicalKey -> deletedAt`) fuera de `AppSettings` para que `get_settings`/`save_settings` nunca expongan ni sobrescriban el token OAuth.
- **Módulo multiplataforma (`src-tauri/src/sync.rs`):**
  - Sin dependencias exclusivas de escritorio (usa `reqwest` con `rustls-tls`, `serde`, `chrono`, `tokio`, `uuid`, `thiserror`).
  - **GitHub OAuth Device Flow:** `GITHUB_SYNC_CLIENT_ID = "Ov23lidoF0gbHHIMelqt"` (sin client secret), `start_device_login` (`scope=gist read:user`), `poll_device_login` (manejo de `authorization_pending`, `slow_down`, `expired_token`, `access_denied`, cancelación inmediata vía `DevicePollCancellation`) y lectura de perfil `GET /user`.
  - **Gist privado y frontera de privacidad estricta:** `public: false`, descripción `"PortDock Cloud Sync (do not delete)"`, archivo `"portdock_sync.json"`. Solo sincroniza `schemaVersion`, `updatedAt`, `repositories` (`canonicalKey`, `provider`, `url`, `customHost`, `alias`, `order`, `preferredLoader`, `preferredGameVersion`, `includePrereleases`, `projectType`, `updatedAt`) y `deletedRepos`. Excluye estrictamente `downloadDir`, `baseInstallDir`, `customInstallDir`, `minecraftModsDir`, `minecraftModpacksDir`, `installPath`, `installedVersion`, `installedFileName`, `executablePath`, `providerTokens`, `customHostTokens`, `virusTotalApiKey`, `vtCache`, cachés y tokens.
  - **Claves canónicas y merge bidireccional (`merge_sync_state`):** `<provider>:<normalized_repo>` (o `<provider>@<custom_host>:<normalized_repo>` para instancias self-hosted; en Modrinth normaliza `mod/slug` y `project/slug` al mismo `modrinth:slug`). Conserva todos los campos locales por dispositivo en repos existentes, aplica adiciones, cambios de alias/filtros/orden y eliminaciones con tombstones según timestamps (`updatedAt`/`deletedAt`), y recalcula `latestVersion`/`hasUpdate` si cambian los filtros de mods con caché local.
- **Comandos Tauri, tracking y segundo plano (`src-tauri/src/commands.rs`, `background.rs`, `lib.rs`):**
  - Registrados `sync_start_device_login`, `sync_poll_device_login`, `sync_disconnect`, `sync_get_status`, `sync_set_auto_sync` y `sync_now`.
  - `AppState` añade `sync_lock` (serializa sincronizaciones concurrentes) y `active_device_poll` (cancelación segura usando `same_handle`).
  - `add_repository`, `update_repository`, `remove_repository`, `reorder_repositories` y `set_repo_mod_filters` mantienen `updated_at` y tombstones `deleted_repos`.
  - `background::run_check_cycle` ejecuta `sync_now_internal` solo si está conectado y `auto_sync` está activo (no-op en caso contrario).
- **Verificación:**
  - `cargo fmt --manifest-path src-tauri/Cargo.toml -- --check`: ✅ OK
  - `cargo check --manifest-path src-tauri/Cargo.toml --all-targets` (Windows MSVC VS 18 BuildTools): ✅ OK (0 warnings)
  - `cargo check --manifest-path src-tauri/Cargo.toml --target aarch64-linux-android --lib` (NDK 30 API 24): ✅ OK (0 warnings)
  - `cargo test --manifest-path src-tauri/Cargo.toml`: ✅ **98 passed, 0 failed** (incluye 7 nuevos tests en `sync::tests` y 2 en `storage::tests`, verificando round-trip de URLs, frontera de privacidad con canarios, respuestas Device Flow, merge bidireccional, tombstones y resurrección).
  - `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings`: 0 warnings en `sync.rs`, `storage.rs`, `background.rs`, `lib.rs` y líneas nuevas de `commands.rs` (1 aviso preexistente `clippy::manual_flatten` en `src/commands.rs:404`, no modificado).
  - **Sin modificar `src/` y sin `git push`.**

## 31. Interfaz frontend, i18n ES/EN, auto-sync y privacidad para GitHub Cloud Sync

- **Tipos, API y errores (`src/types/index.ts`, `src/api/tauri.ts`, `src/i18n/errors.ts`):**
  - Añadidos `SyncAccountProfile`, `DeviceLoginStart`, `SyncStatus` y `SyncNowResult` (alineados con los DTOs Rust de `sync.rs`).
  - Añadidos `api.syncStartDeviceLogin`, `api.syncPollDeviceLogin`, `api.syncDisconnect`, `api.syncGetStatus`, `api.syncSetAutoSync` y `api.syncNow`.
  - Mapeo de errores de sincronización (`expired_token`, `access_denied`, cancelación, no conectado, 401/sesión revocada y esquema no soportado) en `localizeBackendError`.
- **Ajustes → Cuenta y sincronización (`src/components/SettingsView.tsx`):**
  - Nueva categoría `"account"` (`Cloud` de `lucide-react`) indexada en el buscador interno con palabras clave ES/EN.
  - Badge discreto **"Opcional"** / **"Optional"** y nota clara de privacidad explicando que PortDock funciona 100% local/offline sin cuenta y que solo se guarda la lista portable de repositorios en un Gist privado de la cuenta de GitHub del usuario (nunca carpetas locales ni claves API).
  - **Estado desconectado:** botón `"Conectar cuenta de GitHub"` / `"Connect GitHub account"`, tarjeta inline de Device Flow con código `user_code` en monospace grande (`22px`, `letter-spacing: 0.14em`), botón de copia de un clic (con fallback para WebView), botón `"Abrir github.com/login/device"` vía `api.openExternalUrl` (Windows y Android), spinner `Loader2` durante polling, botón **Cancelar** (llama `sync_disconnect` sin mostrar error falso) y alerta clara con **Reintentar** ante expiración o denegación.
  - **Estado conectado:** tarjeta compacta con avatar de GitHub (fallback `User` si falla carga), `@username` (+ nombre si difiere), última sincronización formateada (`formatDate` o `"Nunca"`/`"Never"`), botón **"Sincronizar ahora"** / **"Sync now"** (estado de carga + toasts), interruptor **"Sincronizar automáticamente al abrir y al editar repos"** / **"Auto-sync on startup and repo changes"** y botón **"Desconectar cuenta"** / **"Disconnect"**.
- **Auto-sync no bloqueante (`src/App.tsx`):**
  - `bootstrap()` carga `api.syncGetStatus().catch(() => null)`; si está conectado y `auto_sync` está activo, dispara `runSyncNow({ silent: true })` sin bloquear el arranque ni mostrar modales/toasts intrusivos si no hay conexión.
  - `scheduleAutoSync()` (debounce de `2.5 s`) se ejecuta tras agregar (`handleAddRepo`, `handleAddFromExplore`), editar (`handleEditRepo`), eliminar (`handleRemoveRepo`) y reordenar (`handleReorderRepos`) repositorios, protegiendo contra llamadas solapadas (`syncInFlightRef`).
- **Estilos, i18n ES/EN y política de privacidad (`src/styles/app.css`, `src/styles/mobile.css`, `src/i18n/*`, `PRIVACY.md`):**
  - Claves completas ES/EN en `src/i18n/types.ts`, `es.ts` y `en.ts` respetando `TranslationSchema`, **0 emojis** (solo iconos `lucide-react`).
  - Solo tokens `var(--token)` de `src/styles/theme.css` (`0` hex literales). Controles táctiles `>= 42px` y layout responsivo en Android (vertical y horizontal).
  - [`PRIVACY.md`](PRIVACY.md) actualizado a `v0.4.0` (Windows & Android) documentando el carácter opt-in de GitHub Cloud Sync, el Gist privado `portdock_sync.json`, los campos excluidos y cómo desconectar/revocar.
- **Verificación:**
  - `npm.cmd run build` (`tsc --noEmit && vite build`): ✅ OK.
  - Colores hex literales en `src/styles/app.css` y `src/styles/mobile.css`: ✅ `0` coincidencias.
  - **Sin `git push`.**

### Pulido de UI móvil Android y reordenamiento táctil (`v0.4.0`)

- **Inicio móvil (`src/components/HomeView.tsx`, `src/App.tsx`, `src/styles/mobile.css`):**
  - Las 3 tarjetas KPI (`Seguidos`, `Updates`, `Revisado`) pasan de pila vertical a **fila horizontal de 3 columnas** (`grid-template-columns: repeat(3, minmax(0, 1fr))`, `gap: 8px`) tanto en vertical como en horizontal.
  - Padding, tipografía y valores compactos en móvil (`5`, `4`, `22 h`) con `isMobile` prop para no alterar el escritorio (`>= 768px`), acercando la lista de actualizaciones disponibles sobre el pliegue.
  - Espaciados verticales del encabezado y botones de acción rápida más ajustados en móvil.
- **Repositorios móvil (`src/components/Sidebar.tsx`, `src/styles/mobile.css`):**
  - Encabezado móvil consistente con Explorar (`Repositorios` / `Repositories` + subtítulo de 1 línea con total seguido y actualizaciones pendientes).
  - Fila horizontal de pills táctiles de filtro debajo del buscador: `Todos`, `Actualizaciones` (acento ámbar cuando `> 0`) y `Al día` con contadores en monospace.
  - Tarjetas mejoradas (`.mobile-repo-card`) con nombre, slug `owner/repo`, diff de versión (`v3.1.1 → v3.3.0`), pill de estado (`Actualización` ámbar / `Al día` verde sobrio) e icono `ChevronRight` de `lucide-react` (`min-height: 62px`).
  - Grupos por plataforma expandidos por defecto en móvil cuando el total de repositorios es `<= 12` (salvo que el usuario los colapse manualmente).
- **Reordenamiento táctil en móvil (`src/components/Sidebar.tsx`, `src/styles/mobile.css`):**
  - Botón compacto `Reordenar` / `Reorder` (`ArrowUpDown`) junto al toggle de agrupación; se deshabilita y sale del modo automáticamente si hay búsqueda o filtro de estado activo.
  - Banner superior sutil `Modo reordenar activo` con botón `Listo` / `Done`.
  - Cada tarjeta reemplaza pill/chevron por botones táctiles `38×38px` **Subir** (`ChevronUp`) y **Bajar** (`ChevronDown`), deshabilitados en los límites y persistiendo inmediatamente vía `onReorderRepos` (`reorder_repositories`). Sin interferir con el scroll vertical táctil.
- **Ajustes móvil (`src/styles/mobile.css`):**
  - Restaurado el título principal `Ajustes` / `Settings` (`20px`, `font-weight: 600`) con la misma tipografía que `Explorar` y `Repositorios`.
  - `.settings-header-meta` sacado del flujo vertical (`position: absolute`) en móvil para eliminar el hueco en blanco sobre la línea divisoria antes del buscador.
- **i18n ES/EN (`src/i18n/types.ts`, `es.ts`, `en.ts`):**
  - Añadidas claves `home.kpi*Compact` y `mobile.repos.*` en ambos idiomas; **0 emojis** (solo iconos `lucide-react`).
- **Verificación:**
  - `npm.cmd run build` (`tsc --noEmit && vite build`): ✅ OK (`4.13s`).
  - Colores hex literales en `src/styles/mobile.css`: ✅ `0` coincidencias.
  - **Sin `git push`.**

### Polling resiliente de GitHub Device Flow en Android (`v0.4.0`)

- **Causa raíz:** al abrir el navegador externo para `github.com/login/device`, Android suspende/aborta sockets TCP en segundo plano y el polling continuo de un solo `reqwest::Client` fallaba inmediatamente con error de red transitorio.
- **Backend Rust (`src-tauri/src/sync.rs`, `commands.rs`, `lib.rs`):**
  - Nuevo DTO `DeviceLoginCheckResult` (`authorized`, `pending`, `slow_down`, `expired`, `denied`, `retry`) que separa estados reales de OAuth de fallos de red transitorios.
  - Nueva función `check_device_login_once` y comando Tauri `sync_check_device_login(device_code, interval?)` registrado en `lib.rs`: crea un `Client` HTTP fresco en cada comprobación (nunca reutiliza sockets suspendidos), mantiene cabeceras explícitas `Accept: application/json` y `User-Agent: PortDock/<version>`, trata `429` como `slow_down`, `5xx`/errores de red como `retry`, reintenta `fetch_github_user` hasta 3 veces con cliente fresco tras autorización para no desperdiciar el token, y registra el motivo real con `eprintln!`.
  - `poll_device_login` actualizado para reutilizar `check_device_login_once` y tolerar hasta 5 fallos transitorios seguidos.
- **Frontend (`src/types/index.ts`, `src/api/tauri.ts`, `src/components/SettingsView.tsx`, `src/i18n/*`):**
  - El polling ahora se controla desde el frontend llamando a `api.syncCheckDeviceLogin` cada `interval` segundos (sumando `+5s` en `slow_down`).
  - Se pausa automáticamente cuando `document.visibilityState !== "visible"` y dispara una comprobación inmediata (con retardo de `400ms` para que Android restablezca la red) en `visibilitychange` (visible) y `window` `focus`.
  - Tolera errores de red transitorios (`status === "retry"`) sin abortar el flujo en segundo plano, con límite de 5 fallos consecutivos solo en primer plano.
  - Nuevo botón secundario **"Ya autoricé, comprobar ahora"** / **"I've authorized, check now"** (`sync.checkNowBtn` / `sync.checkingNowBtn`) dentro de la tarjeta de Device Flow.
- **Verificación:**
  - `cargo check --manifest-path src-tauri\Cargo.toml --all-targets` (Windows MSVC VS 18 BuildTools): ✅ OK (`15.03s`, 0 warnings).
  - `npm.cmd run build` (`tsc --noEmit && vite build`): ✅ OK (`4.11s`).
  - **Sin `git push`.**

### Botón condicional de Cloud Sync en Repositorios y "Actualizaciones disponibles" colapsable en Inicio (`v0.4.0`)

- **Botón condicional de sincronización en Repositorios (`src/components/Sidebar.tsx`, `src/App.tsx`, `src/styles/app.css`, `src/styles/mobile.css`):**
  - Nuevas props opcionales `syncConnected`, `isSyncing` y `onSyncNow` en `Sidebar`, conectadas en escritorio y móvil desde `App.tsx`.
  - Solo se renderiza cuando `syncStatus.connected === true`: en **móvil** como botón compacto táctil (`42×42px`) junto a búsqueda/agrupación/reordenamiento, y en **escritorio** en `.sidebar-header-right` junto al contador de pendientes (`26×26px`).
  - Muestra icono `Cloud` (`lucide-react`) en reposo y `RefreshCw` girando (`.spin`) mientras sincroniza. Al pulsarlo ejecuta `runSyncNow({ silent: false })` (`sync_now`), refresca siempre la lista de repositorios (`api.listRepositories()`) al completar en sincronización manual y muestra toast de confirmación o error.
  - Cuando no hay cuenta conectada, no se renderiza ningún elemento adicional.
- **Sección "Actualizaciones disponibles" colapsable en Inicio (`src/components/HomeView.tsx`, `src/styles/app.css`, `src/styles/animations.css`, `src/styles/mobile.css`):**
  - Inicia **colapsada por defecto** (`updatesExpanded = false`), mostrando únicamente la cabecera compacta con título, contador y flecha `ChevronRight` / `ChevronDown` (`lucide-react`).
  - Cabecera implementada como `<button>` accesible con `aria-expanded`, `aria-controls="home-updates-panel"`, `:focus-visible`, `min-height: 44px` en escritorio y `48px` en móvil.
  - Animación suave `grid-template-rows` + `opacity` (`.home-section-body`) respetando `.app-paused` y `prefers-reduced-motion`, con `tabIndex={-1}` en filas ocultas al estar colapsado.
- **i18n ES/EN (`src/i18n/types.ts`, `es.ts`, `en.ts`):**
  - Añadidas claves `sidebar.syncNowTitle`, `sidebar.syncNowBusy`, `home.updatesToggleExpandAria` y `home.updatesToggleCollapseAria`. Sin emojis (solo iconos `lucide-react`).
- **Verificación:**
  - `npm.cmd run build` (`tsc --noEmit && vite build`): ✅ OK (`4.38s`).
  - Colores hex literales en `src/styles/app.css`, `src/styles/mobile.css` y `src/styles/animations.css`: ✅ `0` coincidencias.
  - **Sin `git push`.**
