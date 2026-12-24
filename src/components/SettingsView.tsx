import { useEffect, useState, type FormEvent } from "react";
import { Eye, EyeOff, Folder, Save, Trash2 } from "lucide-react";
import type { AppSettings } from "../types";

interface SettingsViewProps {
  settings: AppSettings;
  dataDirPath: string;
  onSave: (settings: AppSettings) => Promise<void>;
}

export function SettingsView({
  settings,
  dataDirPath,
  onSave,
}: SettingsViewProps) {
  const [token, setToken] = useState(settings.githubToken ?? "");
  const [showToken, setShowToken] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setToken(settings.githubToken ?? "");
  }, [settings.githubToken]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    setError(null);
    try {
      await onSave({ githubToken: token.trim() || null });
      setFeedback("Ajustes guardados localmente fuera del repositorio.");
    } catch (err) {
      setError(typeof err === "string" ? err : "No se pudieron guardar los ajustes.");
    } finally {
      setSaving(false);
    }
  }

  async function handleClear() {
    setToken("");
    setSaving(true);
    setFeedback(null);
    setError(null);
    try {
      await onSave({ githubToken: null });
      setFeedback("Token eliminado.");
    } catch (err) {
      setError(typeof err === "string" ? err : "No se pudo eliminar el token.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="detail-panel">
      <header className="detail-header">
        <div>
          <h1>Ajustes</h1>
          <p className="detail-slug">
            Configuración de credenciales y persistencia local.
          </p>
        </div>
      </header>

      <form onSubmit={handleSubmit} className="settings-card">
        <h2>GitHub Personal Access Token (PAT)</h2>
        <p className="settings-description">
          Opcional. Aumenta el límite de peticiones de 60/hora a 5.000/hora y permite
          consultar releases de repositorios privados. Las respuestas{" "}
          <code>304 Not Modified</code> con ETag no consumen rate limit.
        </p>

        <label className="field">
          <span>Token (se guarda solo en tu equipo)</span>
          <div className="token-input-row">
            <input
              type={showToken ? "text" : "password"}
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="ghp_... o github_pat_..."
              autoComplete="off"
            />
            <button
              type="button"
              className="btn btn-secondary btn-icon"
              onClick={() => setShowToken((prev) => !prev)}
              aria-label={showToken ? "Ocultar token" : "Mostrar token"}
            >
              {showToken ? <EyeOff size={15} /> : <Eye size={15} />}
            </button>
          </div>
        </label>

        {feedback && <p className="alert alert-info">{feedback}</p>}
        {error && <p className="alert alert-error">{error}</p>}

        <div className="settings-actions">
          <button type="submit" className="btn btn-primary" disabled={saving}>
            <Save size={15} />
            {saving ? "Guardando..." : "Guardar ajustes"}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={handleClear}
            disabled={saving || !token}
          >
            <Trash2 size={15} />
            Limpiar token
          </button>
        </div>
      </form>

      <div className="settings-card">
        <h2>Directorio de datos local</h2>
        <p className="settings-description">
          El archivo <code>portdock_state.json</code> se almacena en el directorio de
          datos de la aplicación del sistema operativo (nunca dentro del repositorio Git).
        </p>
        <div className="path-box">
          <Folder size={15} />
          <code>{dataDirPath || "Resolviendo ruta..."}</code>
        </div>
      </div>
    </section>
  );
}
