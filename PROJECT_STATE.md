# PortDock — Project State (Fase 6)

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
│   │   ├── portdock-icon.svg   # logo maestro vectorial en UI (barra lateral / bienvenida)
│   │   └── backgrounds/        # ← fondos personalizados (README.md + .gitkeep)
│   ├── components/
│   │   ├── Sidebar.tsx
│   │   ├── AddRepoModal.tsx
│   │   ├── RepoDetail.tsx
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
| `check_repo_updates` | `id: String` | `CheckUpdateResponse` | Consulta releases usando `ETag`/`If-None-Match` y actualiza caché local. |
| `check_all_updates` | — | `Vec<CheckAllItem>` | Consulta actualizaciones para todos los repositorios registrados. |
| `set_installed_version` | `id: String`, `version?: String` | `TrackedRepo` | Marca/desmarca la versión instalada y recalcula `hasUpdate`. |
| `fetch_repo_readme` | `id: String`, `forceRefresh?: bool` | `ReadmeResponse` | Obtiene el README vía `ReleaseProvider` usando caché local y `ETag`/`If-None-Match`. |
| `open_external_url` | `url: String` | `()` | Valida protocolo `http://`/`https://` y abre la URL en el navegador externo del SO. |
| `get_settings` | — | `AppSettings` | Obtiene todos los ajustes locales (PAT, carpeta, bandeja, chequeo, apariencia). |
| `save_settings` | `settings: AppSettings` | `AppSettings` | Guarda los ajustes (intervalo acotado a 5–1440 min; **conserva** la apariencia ya guardada y despierta al chequeador). |
| `save_appearance` | `appearance: AppearanceSettings` | `AppearanceSettings` | Guarda preset + colores (sanitiza id `[a-z0-9-]` y colores `#RRGGBB`). |
| `get_autostart` / `set_autostart` | — / `enabled: bool` | `bool` | Consulta/cambia el inicio con el sistema (plugin `autostart`, el SO es la fuente de verdad). |
| `run_background_check_now` | — | `()` | Ejecuta un ciclo de chequeo como el de la bandeja. |
| `get_data_dir_path` | — | `String` | Devuelve la ruta absoluta del directorio local de datos. |
| `get_default_install_dir` | — | `String` | Resuelve la carpeta base por defecto `<Desktop>/PortDock_Ports`. |
| `check_existing_installation` | `repoId: String` | `ExistingInstallInfo` | Verifica si la carpeta de instalación del port ya tiene archivos. |
| `download_and_install_asset` | `downloadId`, `repoId`, `releaseTag`, `assetName`, `downloadUrl`, `assetSize`, `strategy` | `DownloadResult` | Descarga en streaming, opcionalmente respalda, extrae `.zip` y actualiza el estado. |
| `cancel_download` | `downloadId: String` | `()` | Señaliza cancelación para una descarga activa. |
| `open_repo_folder` | `id: String` | `String` | Crea (si no existe) y abre la carpeta del port en el explorador del SO. |
| `list_repo_executables` | `id: String` | `Vec<String>` | Escanea la carpeta del port (profundidad 3) buscando ejecutables candidatos. |
| `set_repo_custom_install_dir` | `id: String`, `customInstallDir?: String` | `TrackedRepo` | Define o limpia una carpeta de destino específica (override) para un repositorio. |
| `set_repo_executable` | `id: String`, `executablePath?: String` | `TrackedRepo` | Guarda o limpia la ruta del ejecutable principal recordado. |
| `launch_repo_port` | `id: String` | `()` | Ejecuta el port recordado con `current_dir` en su carpeta padre. |
| `pick_directory` | `initialDir?: String` | `Option<String>` | Abre diálogo nativo para seleccionar carpeta (`rfd`). |
| `pick_executable_file` | `initialDir?: String` | `Option<String>` | Abre diálogo nativo para seleccionar ejecutable (`rfd`). |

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
      "githubToken": null,
      "baseInstallDir": null,
      "autoExtractZip": true,
      "deleteZipAfterExtract": true,
      "themeOnboardingCompleted": false,
      "downloadSetupCompleted": false,
      "closeToTray": true,
      "minimizeToTray": false,
      "backgroundCheckEnabled": true,
      "checkIntervalMinutes": 60,
      "notificationsEnabled": true,
      "appearance": {
        "presetId": "neon-sunset",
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
| Tokens | `src/styles/theme.css` | **Único** lugar con colores, fondos, degradados, glassmorphism, bordes, tipografías, duraciones y `--app-bg-image` / `--app-bg-overlay-opacity`. Comentado por secciones (A tokens compartidos/derivados · B presets · C imagen de fondo). |
| Layout/componentes | `src/styles/app.css` | Solo `var(--token)`; sin colores literales. |
| Animaciones | `src/styles/animations.css` | Keyframes, transiciones (solo `transform`/`opacity`), `prefers-reduced-motion` y `.app-paused`. |
| Lógica de tema | `src/theme/*.ts` | Registro de presets, paletas rápidas y `applyAppearance()`. |

- **Cómo funciona el tema en vivo:** `<html data-theme="<preset>">` selecciona el bloque `[data-theme]` de `theme.css`; los colores personalizados se escriben como estilo inline (`--color-primary`, `--color-secondary`, `--color-on-primary` calculado por contraste). Todo lo derivado (degradados, glows, bordes activos, barras, badges, Markdown) usa `color-mix()` sobre esas variables y cambia al instante.
- **Presets:** `neon-sunset` (por defecto: fondo `#0B0A16`, magenta `#FF2E93`, naranja `#FF8C42`, cian `#00E5FF`), `midnight-cyan`, `neon-emerald`, `minimal-dark`.
- **Persistencia:** `settings.appearance` (`save_appearance`, con debounce de 350 ms) + copia en `localStorage` solo para pintar el tema antes del primer render.
- **Animaciones (solo `transform` + `opacity`):** cambio de port (panel `slide-in-right`, indicador activo con `scaleY`, items escalonados), pestañas (subrayado `scaleX` + entrada), botones/tarjetas (capas `::before`/`::after` con `opacity`; sin animar `box-shadow` ni colores), progreso de descarga (`scaleX` + shimmer + estado "completado" con *pop*), modales (`useExitTransition` → clase `.is-closing`) y toasts (`ToastHost`).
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
| Crear/modificar una animación | `src/styles/animations.css` (solo `transform`/`opacity`) |
| Cambiar estructura o espaciados de un componente | `src/styles/app.css` (usar siempre `var(--token)`) |
| Cambiar fuente de títulos | `--font-display*` en `theme.css` |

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

## 13. Pendientes — Próximas fases

- Verificación opcional de checksums (`SHA-256`) si la release incluye archivos `.sha256` o digests.
- Tokens opcionales por proveedor/host (hoy el PAT en Ajustes aplica solo a GitHub).
- Selector de imagen de fondo desde Ajustes (hoy se configura en `theme.css`).