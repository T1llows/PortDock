import type { AppearanceSettings } from "../types";
import {
  DEFAULT_PRESET_ID,
  LEGACY_PRESET_IDS,
  THEME_PRESETS,
} from "./presets";

/**
 * Motor de temas: traduce `AppearanceSettings` a atributos/variables CSS sobre <html>.
 * No contiene estilos: los valores reales están en src/styles/theme.css.
 */

const CACHE_KEY = "portdock.appearance";

export const DEFAULT_APPEARANCE: AppearanceSettings = {
  presetId: DEFAULT_PRESET_ID,
  primaryColor: null,
  secondaryColor: null,
};

const HEX_RE = /^#[0-9a-fA-F]{6}$/;

export function isHexColor(value: string | null | undefined): value is string {
  return typeof value === "string" && HEX_RE.test(value);
}

function relativeLuminance(hex: string): number {
  const channel = (offset: number) => {
    const v = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** Elige tinta oscura o clara (tokens de theme.css) para el texto sobre un color. */
function inkFor(hex: string): string {
  return relativeLuminance(hex) > 0.179
    ? "var(--color-ink)"
    : "var(--color-paper)";
}

export function normalizeAppearance(
  value: Partial<AppearanceSettings> | null | undefined,
): AppearanceSettings {
  const rawId = value?.presetId ? LEGACY_PRESET_IDS[value.presetId] ?? value.presetId : null;
  const presetId =
    rawId && THEME_PRESETS.some((p) => p.id === rawId)
      ? rawId
      : DEFAULT_PRESET_ID;
  return {
    presetId,
    primaryColor: isHexColor(value?.primaryColor) ? value.primaryColor : null,
    secondaryColor: isHexColor(value?.secondaryColor)
      ? value.secondaryColor
      : null,
  };
}

/** Aplica el tema al instante (solo cambia variables CSS; sin re-render de React). */
export function applyAppearance(appearance: AppearanceSettings): void {
  const root = document.documentElement;
  const normalized = normalizeAppearance(appearance);

  root.setAttribute("data-theme", normalized.presetId);

  if (normalized.primaryColor) {
    root.style.setProperty("--color-primary", normalized.primaryColor);
    root.style.setProperty(
      "--color-on-primary",
      inkFor(normalized.primaryColor),
    );
  } else {
    root.style.removeProperty("--color-primary");
    root.style.removeProperty("--color-on-primary");
  }

  if (normalized.secondaryColor) {
    root.style.setProperty("--color-secondary", normalized.secondaryColor);
  } else {
    root.style.removeProperty("--color-secondary");
  }

  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(normalized));
  } catch {
    // Storage may be unavailable; the Rust settings remain the source of truth.
  }
}

/** Aplica el último tema conocido antes del primer render (evita parpadeos). */
export function applyCachedAppearance(): void {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (raw) {
      applyAppearance(normalizeAppearance(JSON.parse(raw)));
    }
  } catch {
    // Ignore corrupt cache.
  }
}

/** Lee los colores base de un preset (sin overrides) desde theme.css. */
export function readPresetColors(presetId: string): {
  primary: string;
  secondary: string;
} {
  const probe = document.createElement("div");
  probe.setAttribute("data-theme", presetId);
  probe.style.display = "none";
  document.body.appendChild(probe);
  const styles = getComputedStyle(probe);
  const primary = styles.getPropertyValue("--color-primary").trim();
  const secondary = styles.getPropertyValue("--color-secondary").trim();
  probe.remove();
  return {
    primary: isHexColor(primary) ? primary.toLowerCase() : "#ffffff",
    secondary: isHexColor(secondary) ? secondary.toLowerCase() : "#ffffff",
  };
}

/** Duración (ms) de un token `--dur-*` de theme.css; 0 si se prefiere reducir el movimiento. */
export function cssDurationMs(token: string, fallback: number): number {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    return 0;
  }
  const raw = getComputedStyle(document.documentElement)
    .getPropertyValue(token)
    .trim();
  const value = parseFloat(raw);
  if (Number.isNaN(value)) return fallback;
  return raw.endsWith("ms") ? value : value * 1000;
}
