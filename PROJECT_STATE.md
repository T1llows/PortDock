# PortDock — Project State (Fase 1)

Aplicación de escritorio en **Rust + Tauri v2** para monitorear y descargar Releases de repositorios con arquitectura modular basada en el trait `ReleaseProvider`.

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
│   │   └── SettingsView.tsx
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

### Structs y enums agnósticos de plataforma

- `ProviderKind`: `GitHub` (serializado como `"github"`). Extensible para `GitLab`, `Codeberg`/`Gitea`, etc.
- `RepoRef { owner, repo }`: coordenadas normalizadas parseadas con `parse_repo_input` (acepta `owner/repo`, URL completa, `.git`, `/releases/...`).
- `AssetInfo { id, name, size, downloadUrl, contentType, downloadCount }`
- `ReleaseInfo { id, tagName, name, body, htmlUrl, publishedAt, prerelease, draft, assets }`
- `ReadmeInfo { content, htmlUrl }`
- `FetchReleasesResult`:
  - `Modified { releases: Vec<ReleaseInfo>, etag: Option<String> }`
  - `NotModified` (cuando el proveedor devuelve `304 Not Modified`)
- `ProviderError`: `Http`, `RateLimited { reset_at }`, `Unauthorized`, `NotFound`, `ApiError { status, message }`, `InvalidRepository`, `UnsupportedProvider`.
- `ProviderRegistry`: registro central que mapea `ProviderKind -> Arc<dyn ReleaseProvider>`.

### Implementación actual

- `GitHubProvider` (`src-tauri/src/providers/github.rs`):
  - Endpoint releases: `GET /repos/{owner}/{repo}/releases`
  - Endpoint readme: `GET /repos/{owner}/{repo}/readme` (`Accept: application/vnd.github.raw+json`)
  - Cabeceras `ETag` / `If-None-Match` para evitar consumir rate limit en respuestas `304 Not Modified`.
  - Soporte opcional de `Authorization: Bearer <PAT>`.
  - Detección de `401 Unauthorized`, `403` con `x-ratelimit-remaining: 0` (incluye `x-ratelimit-reset`) y `404 Not Found`.

## 3. Comandos Tauri registrados (`src-tauri/src/commands.rs`)

| Comando | Parámetros | Retorno | Descripción |
| --- | --- | --- | --- |
| `list_repositories` | — | `Vec<TrackedRepo>` | Lista los repositorios guardados localmente. |
| `add_repository` | `input: String`, `alias?: String`, `provider?: String` | `TrackedRepo` | Parsea `owner/repo` o URL completa, valida el proveedor y persiste el repo. |
| `remove_repository` | `id: String` | `()` | Elimina un repositorio de la lista local. |
| `check_repo_updates` | `id: String` | `CheckUpdateResponse` | Consulta releases usando `ETag`/`If-None-Match` y actualiza caché local. |
| `check_all_updates` | — | `Vec<CheckAllItem>` | Consulta actualizaciones para todos los repositorios registrados. |
| `set_installed_version` | `id: String`, `version?: String` | `TrackedRepo` | Marca/desmarca la versión instalada y recalcula `hasUpdate`. |
| `fetch_repo_readme` | `id: String` | `Option<ReadmeInfo>` | Obtiene el README raw del repositorio vía `ReleaseProvider`. |
| `get_settings` | — | `AppSettings` | Obtiene los ajustes locales (incluyendo PAT opcional). |
| `save_settings` | `settings: AppSettings` | `AppSettings` | Guarda los ajustes en el directorio de datos de la app. |
| `get_data_dir_path` | — | `String` | Devuelve la ruta absoluta del directorio local de datos. |

## 4. Persistencia local (`src-tauri/src/storage.rs`)

- Ubicación: `<app_data_dir>/portdock_state.json` (resuelto en tiempo de ejecución por Tauri `app.path().app_data_dir()`; nunca dentro del repositorio Git).
- Escritura atómica mediante archivo temporal `.tmp` + `rename`.
- Estructura JSON:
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
        "cachedReleases": []
      }
    ],
    "settings": {
      "githubToken": null
    }
  }
  ```

## 5. Verificación Fase 1

- `cargo fmt --check`: ✅ OK
- `cargo check`: ✅ OK
- `cargo clippy --all-targets -- -D warnings`: ✅ OK
- `cargo test`: ✅ 4 passed, 0 failed (`parse_repo_input`)
- `npm.cmd run build` (`tsc --noEmit && vite build`): ✅ OK
- `npm.cmd run tauri dev`: Verificado (compilación de Vite + Rust/Tauri dev)

> **Nota de entorno Windows:** En este equipo, Visual Studio 18 BuildTools (MSVC `14.52.37025` + Windows SDK `10.0.26100.0`) requiere ejecutar `vcvars64.bat` en entornos donde el descubrimiento COM de `vswhere` está restringido, y PowerShell usa `npm.cmd`/`npx.cmd` debido a la ExecutionPolicy local.

## 6. Pendientes — Fase 2

- Descarga nativa de assets desde Rust con barra de progreso, cancelación y selección de carpeta destino.
- Verificación opcional de checksums (`SHA-256`) si la release incluye archivos `.sha256` o digests.
- Pestaña/vista de README renderizado en el panel principal usando `fetch_repo_readme`.
- Nuevos proveedores implementando `ReleaseProvider`: `GitLabProvider` y `GiteaProvider` (Codeberg).
- Edición de alias y gestión de carpetas locales de instalación por repositorio.
- Notificaciones de escritorio cuando se detecten nuevas releases.
- (Fase 4) Rediseño visual con tema inspirado en GTA 6.
