# PortDock — Project State (Fase 2)

Aplicación de escritorio en **Rust + Tauri v2** para monitorear, descargar, descomprimir, respaldar y ejecutar Releases de repositorios con arquitectura modular basada en el trait `ReleaseProvider`.

## 1. Estructura de carpetas

```text
PortDock/
├── .gitignore
├── index.html
├── package.json
├── tsconfig.json
├── tsconfig.node.json
├── vite.config.ts
├── PROJECT_STATE.md
├── src/
│   ├── main.tsx
│   ├── App.tsx
│   ├── api/
│   │   └── tauri.ts
│   ├── components/
│   │   ├── Sidebar.tsx
│   │   ├── AddRepoModal.tsx
│   │   ├── RepoDetail.tsx
│   │   ├── SettingsView.tsx
│   │   ├── InstallConflictModal.tsx
│   │   └── SelectExecutableModal.tsx
│   ├── styles/
│   │   └── app.css
│   └── types/
│       └── index.ts
└── src-tauri/
    ├── Cargo.toml
    ├── Cargo.lock
    ├── build.rs
    ├── tauri.conf.json
    ├── capabilities/
    │   └── default.json
    ├── icons/
    └── src/
        ├── main.rs
        ├── lib.rs
        ├── commands.rs
        ├── storage.rs
        ├── archive.rs
        ├── downloader.rs
        └── providers/
            ├── mod.rs
            └── github.rs
```

## 2. Arquitectura `ReleaseProvider` (`src-tauri/src/providers/`)

### Trait `ReleaseProvider`

```rust
#[async_trait]
pub trait ReleaseProvider: Send + Sync {
    fn kind(&self) -> ProviderKind;

    async fn fetch_releases(
        &self,
        owner: &str,
        repo: &str,
        etag: Option<&str>,
        token: Option<&str>,
    ) -> Result<FetchReleasesResult, ProviderError>;

    async fn fetch_readme(
        &self,
        owner: &str,
        repo: &str,
        token: Option<&str>,
    ) -> Result<Option<ReadmeInfo>, ProviderError>;
}
```

### Implementación actual

- `GitHubProvider` (`src-tauri/src/providers/github.rs`):
  - Endpoint releases: `GET /repos/{owner}/{repo}/releases`
  - Endpoint readme: `GET /repos/{owner}/{repo}/readme` (`Accept: application/vnd.github.raw+json`)
  - Cabeceras `ETag` / `If-None-Match` para evitar consumir rate limit en respuestas `304 Not Modified`.
  - Soporte opcional de `Authorization: Bearer <PAT>`.
  - Detección de `401 Unauthorized`, `403` con `x-ratelimit-remaining: 0` (incluye `x-ratelimit-reset`) y `404 Not Found`.

## 3. Descargas, descompresión automática y backups (Fase 2)

- **Streaming downloader (`src-tauri/src/downloader.rs`)**:
  - Descarga asíncrona en streaming con `reqwest` + `futures_util::StreamExt` hacia `<base_install_dir>/_downloads/`.
  - Emite el evento Tauri `download-progress` con `downloadId`, `repoId`, `releaseTag`, `assetName`, `stage` (`downloading`, `backingUp`, `extracting`, `completed`, `cancelled`, `error`), `downloadedBytes`, `totalBytes`, `percentage`, `speedBytesPerSec` y `message`.
  - Cancelación en tiempo real mediante `AtomicBool` registrado por `download_id` en `AppState::active_downloads`.
  - Carpeta base por defecto: `<Desktop>/GTA6_Ports/` (editable en Ajustes con selector nativo vía `rfd`).
- **Archivo y backups (`src-tauri/src/archive.rs`)**:
  - Descompresión automática de archivos `.zip` usando el crate `zip` dentro de `tokio::task::spawn_blocking` (sin bloquear la UI).
  - `detect_redundant_root_dir`: detecta si el `.zip` trae una única carpeta raíz redundante (ignorando `__MACOSX` y `.DS_Store`) y evita el anidamiento `Port1/Port1/`. También rechaza `..` / `.` como raíz (protección Zip Slip).
  - Opción en Ajustes `deleteZipAfterExtract` (activada por defecto: `true`) para borrar el `.zip` temporal tras extraer correctamente.
  - Si ya existe una instalación previa en la carpeta del port, el frontend muestra `InstallConflictModal` con 2 opciones:
    - **Reemplazar versión anterior** (`replace`).
    - **Guardar backup e instalación limpia** (`backup`): mueve la versión anterior a `<base_install_dir>/_backups/<repo>_<version>_<YYYYMMDD_HHMMSS>/` (con fallback copia + borrado entre volúmenes) y extrae la nueva en una carpeta limpia.

## 4. Comandos Tauri registrados (`src-tauri/src/commands.rs`)

| Comando | Parámetros | Retorno | Descripción |
| --- | --- | --- | --- |
| `list_repositories` | — | `Vec<TrackedRepo>` | Lista los repositorios guardados localmente. |
| `add_repository` | `input: String`, `alias?: String`, `provider?: String` | `TrackedRepo` | Parsea `owner/repo` o URL completa, valida el proveedor y persiste el repo. |
| `remove_repository` | `id: String` | `()` | Elimina un repositorio de la lista local. |
| `check_repo_updates` | `id: String` | `CheckUpdateResponse` | Consulta releases usando `ETag`/`If-None-Match` y actualiza caché local. |
| `check_all_updates` | — | `Vec<CheckAllItem>` | Consulta actualizaciones para todos los repositorios registrados. |
| `set_installed_version` | `id: String`, `version?: String` | `TrackedRepo` | Marca/desmarca la versión instalada y recalcula `hasUpdate`. |
| `fetch_repo_readme` | `id: String` | `Option<ReadmeInfo>` | Obtiene el README raw del repositorio vía `ReleaseProvider`. |
| `get_settings` | — | `AppSettings` | Obtiene los ajustes locales (PAT, carpeta base, borrar ZIP). |
| `save_settings` | `settings: AppSettings` | `AppSettings` | Guarda los ajustes en el directorio de datos de la app. |
| `get_data_dir_path` | — | `String` | Devuelve la ruta absoluta del directorio local de datos. |
| `get_default_install_dir` | — | `String` | Resuelve la carpeta base por defecto `<Desktop>/GTA6_Ports`. |
| `check_existing_installation` | `repoId: String` | `ExistingInstallInfo` | Verifica si la carpeta de instalación del port ya tiene archivos. |
| `download_and_install_asset` | `downloadId`, `repoId`, `releaseTag`, `assetName`, `downloadUrl`, `assetSize`, `strategy` | `DownloadResult` | Descarga en streaming, opcionalmente respalda, extrae `.zip` y actualiza el estado. |
| `cancel_download` | `downloadId: String` | `()` | Señaliza cancelación para una descarga activa. |
| `open_repo_folder` | `id: String` | `String` | Crea (si no existe) y abre la carpeta del port en el explorador del SO. |
| `list_repo_executables` | `id: String` | `Vec<String>` | Escanea la carpeta del port (profundidad 3) buscando ejecutables candidatos. |
| `set_repo_executable` | `id: String`, `executablePath?: String` | `TrackedRepo` | Guarda o limpia la ruta del ejecutable principal recordado. |
| `launch_repo_port` | `id: String` | `()` | Ejecuta el port recordado con `current_dir` en su carpeta padre. |
| `pick_directory` | `initialDir?: String` | `Option<String>` | Abre diálogo nativo para seleccionar carpeta (`rfd`). |
| `pick_executable_file` | `initialDir?: String` | `Option<String>` | Abre diálogo nativo para seleccionar ejecutable (`rfd`). |

## 5. Persistencia local (`src-tauri/src/storage.rs`)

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
        "owner": "owner",
        "repo": "repo",
        "etag": "W/\"...\"",
        "installedVersion": "v1.0.0",
        "latestVersion": "v1.1.0",
        "hasUpdate": true,
        "lastCheckedAt": "2026-12-24T03:00:00Z",
        "cachedReleases": [],
        "installPath": "C:\\Users\\...\\Desktop\\GTA6_Ports\\repo",
        "executablePath": "C:\\Users\\...\\Desktop\\GTA6_Ports\\repo\\game.exe"
      }
    ],
    "settings": {
      "githubToken": null,
      "baseInstallDir": null,
      "deleteZipAfterExtract": true
    }
  }
  ```

## 6. Verificación Fase 2

- `cargo fmt --check`: ✅ OK
- `cargo clippy --all-targets -- -D warnings`: ✅ OK
- `cargo test`: ✅ 13 passed, 0 failed (`providers::tests` — 5 tests; `archive::tests` — 8 tests incluyendo Zip Slip y flattening de carpeta raíz redundante)
- `cargo check`: ✅ OK
- `npm.cmd run build` (`tsc --noEmit && vite build`): ✅ OK

> **Nota de entorno Windows:** Visual Studio 18 BuildTools (`vcvars64.bat`) se usa para proveer `cl.exe`/`link.exe` al compilar crates nativos (`ring`, `zip`, `rfd`) y PowerShell usa `npm.cmd`/`npx.cmd` debido a la ExecutionPolicy local.

## 7. Pendientes — Próximas fases

- Verificación opcional de checksums (`SHA-256`) si la release incluye archivos `.sha256` o digests.
- Pestaña/vista de README renderizado en el panel principal usando `fetch_repo_readme`.
- Nuevos proveedores implementando `ReleaseProvider`: `GitLabProvider` y `GiteaProvider` (Codeberg).
- Edición de alias desde la UI.
- Notificaciones de escritorio cuando se detecten nuevas releases.
- (Fase 4) Rediseño visual con tema inspirado en GTA 6.
