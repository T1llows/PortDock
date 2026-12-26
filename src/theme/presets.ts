/**
 * Registro de temas predefinidos.
 *
 * Los COLORES viven en src/styles/theme.css (bloques `[data-theme="<id>"]`).
 * Aquí solo se registra el id y el texto que ve el usuario en Ajustes → Apariencia.
 *
 * Para añadir un tema nuevo:
 *   1. Copia un bloque `[data-theme="..."]` en src/styles/theme.css con un id nuevo.
 *   2. Añade una entrada a THEME_PRESETS con ese mismo id.
 */
export interface ThemePreset {
  id: string;
  name: string;
  tagline: string;
}

export const DEFAULT_PRESET_ID = "carbon";

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: "carbon",
    name: "Carbon",
    tagline: "Grafito neutro con acento índigo",
  },
  {
    id: "neon",
    name: "Neon",
    tagline: "Atardecer sobrio: coral y ámbar sobre carbón",
  },
  {
    id: "emerald",
    name: "Emerald",
    tagline: "Carbón neutro con verde esmeralda",
  },
  {
    id: "slate",
    name: "Slate",
    tagline: "Gris azulado frío con acento cian",
  },
];

/**
 * Ids de temas anteriores → tema equivalente actual.
 * Permite que las preferencias guardadas por versiones previas sigan funcionando.
 */
export const LEGACY_PRESET_IDS: Record<string, string> = {
  "neon-sunset": "neon",
  "midnight-cyan": "slate",
  "neon-emerald": "emerald",
  "minimal-dark": "carbon",
};
