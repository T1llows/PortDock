import { RotateCcw, Check } from "lucide-react";
import { useMemo, type CSSProperties } from "react";
import type { AppearanceSettings } from "../types";
import {
  PRIMARY_PALETTE,
  SECONDARY_PALETTE,
  type PaletteColor,
} from "../theme/palette";
import { THEME_PRESETS } from "../theme/presets";
import {
  DEFAULT_APPEARANCE,
  isHexColor,
  readPresetColors,
} from "../theme/theme";

interface AppearancePanelProps {
  appearance: AppearanceSettings;
  onChange: (next: AppearanceSettings) => void;
}

interface ColorSettingProps {
  label: string;
  hint: string;
  value: string;
  palette: PaletteColor[];
  isCustom: boolean;
  onPick: (hex: string) => void;
  onClear: () => void;
}

function ColorSetting({
  label,
  hint,
  value,
  palette,
  isCustom,
  onPick,
  onClear,
}: ColorSettingProps) {
  return (
    <div className="color-setting">
      <div className="color-setting-head">
        <span>
          {label} <small className="field-hint">— {hint}</small>
        </span>
        <span>
          <code>{value.toUpperCase()}</code>
          {isCustom && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={onClear}
              title="Volver al color del tema"
            >
              <RotateCcw size={12} />
              Del tema
            </button>
          )}
        </span>
      </div>

      <div className="swatch-row">
        {palette.map((color) => (
          <button
            key={color.hex}
            type="button"
            className={`swatch-btn ${value === color.hex ? "selected" : ""}`}
            style={{ "--swatch-color": color.hex } as CSSProperties}
            title={color.name}
            aria-label={`${label}: ${color.name}`}
            aria-pressed={value === color.hex}
            onClick={() => onPick(color.hex)}
          />
        ))}

        <label className="color-picker-wrap">
          <input
            type="color"
            value={value}
            onChange={(e) => onPick(e.target.value.toLowerCase())}
            aria-label={`${label}: selector libre de color`}
          />
          <span>Libre</span>
        </label>
      </div>
    </div>
  );
}

export function AppearancePanel({ appearance, onChange }: AppearancePanelProps) {
  const presetColors = useMemo(
    () => readPresetColors(appearance.presetId),
    [appearance.presetId],
  );

  const primary = isHexColor(appearance.primaryColor)
    ? appearance.primaryColor.toLowerCase()
    : presetColors.primary;
  const secondary = isHexColor(appearance.secondaryColor)
    ? appearance.secondaryColor.toLowerCase()
    : presetColors.secondary;

  const isDefault =
    appearance.presetId === DEFAULT_APPEARANCE.presetId &&
    !appearance.primaryColor &&
    !appearance.secondaryColor;

  return (
    <div className="settings-card">
      <h2>Apariencia</h2>
      <p className="settings-description">
        Personaliza toda la app en vivo. Los cambios se guardan
        automáticamente y se recuerdan al reiniciar.
      </p>

      <h3>Temas predefinidos</h3>
      <div className="appearance-grid" role="radiogroup" aria-label="Temas">
        {THEME_PRESETS.map((preset) => {
          const selected = appearance.presetId === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              role="radio"
              aria-checked={selected}
              data-theme={preset.id}
              className={`theme-card ${selected ? "selected" : ""}`}
              onClick={() =>
                onChange({
                  presetId: preset.id,
                  primaryColor: null,
                  secondaryColor: null,
                })
              }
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

      <h3>Colores de acento</h3>
      <ColorSetting
        label="Color principal"
        hint="botón primario, pestaña activa, progreso y selección"
        value={primary}
        palette={PRIMARY_PALETTE}
        isCustom={!!appearance.primaryColor}
        onPick={(hex) => onChange({ ...appearance, primaryColor: hex })}
        onClear={() => onChange({ ...appearance, primaryColor: null })}
      />
      <ColorSetting
        label="Color secundario"
        hint="detalles y elementos secundarios"
        value={secondary}
        palette={SECONDARY_PALETTE}
        isCustom={!!appearance.secondaryColor}
        onPick={(hex) => onChange({ ...appearance, secondaryColor: hex })}
        onClear={() => onChange({ ...appearance, secondaryColor: null })}
      />

      <div className="live-preview" aria-label="Vista previa en vivo">
        <button type="button" className="btn btn-primary btn-sm">
          Botón principal
        </button>
        <span className="badge badge-update">Nueva actualización</span>
        <span className="badge badge-latest">Más reciente</span>
        <div className="progress-track">
          <div
            className="progress-fill"
            style={{ "--progress": 0.62 } as CSSProperties}
          />
        </div>
      </div>

      <div className="settings-actions">
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => onChange({ ...DEFAULT_APPEARANCE })}
          disabled={isDefault}
        >
          <RotateCcw size={15} />
          Restablecer tema predeterminado
        </button>
      </div>
    </div>
  );
}
