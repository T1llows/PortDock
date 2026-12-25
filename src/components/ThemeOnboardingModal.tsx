import { useState } from "react";
import { Check, Sparkles } from "lucide-react";
import { useExitTransition } from "../hooks/useExitTransition";
import { THEME_PRESETS } from "../theme/presets";

interface ThemeOnboardingModalProps {
  selectedPresetId: string;
  onSelectPreset: (presetId: string) => void;
  onConfirm: () => Promise<void> | void;
}

export function ThemeOnboardingModal({
  selectedPresetId,
  onSelectPreset,
  onConfirm,
}: ThemeOnboardingModalProps) {
  const [saving, setSaving] = useState(false);
  const { closing, requestClose } = useExitTransition(() => {});

  async function handleConfirm() {
    if (saving) return;
    setSaving(true);
    try {
      await onConfirm();
      requestClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className={`modal-backdrop ${closing ? "is-closing" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="theme-onboarding-title"
    >
      <div className="modal modal-onboarding">
        <div className="modal-header">
          <div className="onboarding-title-row">
            <Sparkles size={20} className="onboarding-icon" aria-hidden="true" />
            <h2 id="theme-onboarding-title">Bienvenido a PortDock</h2>
          </div>
        </div>

        <p className="onboarding-intro">
          Elige el estilo visual que prefieras para empezar. Al hacer clic en
          una tarjeta, la app cambia en vivo para que veas cómo luce antes de
          confirmar.
        </p>

        <div
          className="appearance-grid"
          role="radiogroup"
          aria-label="Temas disponibles"
        >
          {THEME_PRESETS.map((preset) => {
            const selected = selectedPresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                role="radio"
                aria-checked={selected}
                data-theme={preset.id}
                className={`theme-card ${selected ? "selected" : ""}`}
                onClick={() => onSelectPreset(preset.id)}
              >
                <span className="theme-check" aria-hidden="true">
                  <Check size={13} strokeWidth={3} />
                </span>
                <div className="theme-card-preview" aria-hidden="true">
                  <div className="theme-preview-side">
                    <span />
                    <span />
                    <span />
                  </div>
                  <div className="theme-preview-main">
                    <div className="theme-preview-bar" />
                    <div className="theme-preview-chips">
                      <span />
                      <span />
                      <span />
                    </div>
                  </div>
                </div>
                <div className="theme-card-info">
                  <strong>{preset.name}</strong>
                  <span>{preset.tagline}</span>
                </div>
              </button>
            );
          })}
        </div>

        <div className="onboarding-footer">
          <p className="onboarding-hint">
            Siempre podrás cambiar el tema o personalizar los colores en{" "}
            <strong>Ajustes → Apariencia</strong>.
          </p>
          <button
            type="button"
            className="btn btn-primary"
            disabled={saving}
            onClick={() => void handleConfirm()}
          >
            {saving ? "Guardando..." : "Continuar"}
          </button>
        </div>
      </div>
    </div>
  );
}
