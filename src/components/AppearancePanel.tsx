import { RotateCcw, Check } from "lucide-react";
import { useMemo, type CSSProperties } from "react";
import { useI18n, type TranslationKey } from "../i18n";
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

const PRESET_TAGLINE_KEYS: Record<string, TranslationKey> = {
  carbon: "theme.carbon.tagline",
  neon: "theme.neon.tagline",
  emerald: "theme.emerald.tagline",
  slate: "theme.slate.tagline",
};

const COLOR_NAME_KEYS: Record<string, TranslationKey> = {
  Índigo: "color.indigo",
  "Índigo claro": "color.indigoLight",
  Azul: "color.blue",
  Cian: "color.cyan",
  "Cian claro": "color.cyanLight",
  Esmeralda: "color.emerald",
  Menta: "color.mint",
  Coral: "color.coral",
  Ámbar: "color.amber",
  Violeta: "color.violet",
  Lavanda: "color.lavender",
  Rojo: "color.red",
  Turquesa: "color.teal",
  Lima: "color.lime",
  Salmón: "color.salmon",
  Gris: "color.gray",
};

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
  const { t } = useI18n();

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
              title={t("appearance.resetToThemeTitle")}
            >
              <RotateCcw size={12} />
              {t("appearance.resetToTheme")}
            </button>
          )}
        </span>
      </div>

      <div className="swatch-row">
        {palette.map((color) => {
          const nameKey = COLOR_NAME_KEYS[color.name];
          const colorLabel = nameKey ? t(nameKey) : color.name;
          return (
            <button
              key={color.hex}
              type="button"
              className={`swatch-btn ${value === color.hex ? "selected" : ""}`}
              style={{ "--swatch-color": color.hex } as CSSProperties}
              title={colorLabel}
              aria-label={`${label}: ${colorLabel}`}
              aria-pressed={value === color.hex}
              onClick={() => onPick(color.hex)}
            />
          );
        })}

        <label className="color-picker-wrap">
          <input
            type="color"
            value={value}
            onChange={(e) => onPick(e.target.value.toLowerCase())}
            aria-label={t("appearance.customPickerAria", { label })}
          />
          <span>{t("appearance.customPickerLabel")}</span>
        </label>
      </div>
    </div>
  );
}

export function AppearancePanel({ appearance, onChange }: AppearancePanelProps) {
  const { t } = useI18n();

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
      <h2>{t("appearance.title")}</h2>
      <p className="settings-description">{t("appearance.desc")}</p>

      <h3>{t("appearance.presetsTitle")}</h3>
      <div
        className="appearance-grid"
        role="radiogroup"
        aria-label={t("appearance.presetsAria")}
      >
        {THEME_PRESETS.map((preset) => {
          const selected = appearance.presetId === preset.id;
          const taglineKey = PRESET_TAGLINE_KEYS[preset.id];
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
                <span>{taglineKey ? t(taglineKey) : preset.tagline}</span>
              </div>
            </button>
          );
        })}
      </div>

      <h3>{t("appearance.accentsTitle")}</h3>
      <ColorSetting
        label={t("appearance.primaryLabel")}
        hint={t("appearance.primaryHint")}
        value={primary}
        palette={PRIMARY_PALETTE}
        isCustom={!!appearance.primaryColor}
        onPick={(hex) => onChange({ ...appearance, primaryColor: hex })}
        onClear={() => onChange({ ...appearance, primaryColor: null })}
      />
      <ColorSetting
        label={t("appearance.secondaryLabel")}
        hint={t("appearance.secondaryHint")}
        value={secondary}
        palette={SECONDARY_PALETTE}
        isCustom={!!appearance.secondaryColor}
        onPick={(hex) => onChange({ ...appearance, secondaryColor: hex })}
        onClear={() => onChange({ ...appearance, secondaryColor: null })}
      />

      <div
        className="live-preview"
        aria-label={t("appearance.livePreviewAria")}
      >
        <button type="button" className="btn btn-primary btn-sm">
          {t("appearance.previewPrimaryBtn")}
        </button>
        <span className="badge badge-update">
          {t("appearance.previewUpdateBadge")}
        </span>
        <span className="badge badge-latest">
          {t("appearance.previewLatestBadge")}
        </span>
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
          {t("appearance.resetDefault")}
        </button>
      </div>
    </div>
  );
}
