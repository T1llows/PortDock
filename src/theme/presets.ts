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

export const DEFAULT_PRESET_ID = "vice-sunset";

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: "vice-sunset",
    name: "Vice Sunset",
    tagline: "Atardecer Vice Sunset, neón magenta y naranja",
  },
  {
    id: "midnight-cyan",
    name: "Midnight Cyan",
    tagline: "Azul medianoche con acentos cian eléctrico",
  },
  {
    id: "neon-emerald",
    name: "Neon Emerald",
    tagline: "Verde esmeralda neón sobre negro profundo",
  },
  {
    id: "minimal-dark",
    name: "Minimal Dark",
    tagline: "Sobrio, sin mayúsculas ni brillos exagerados",
  },
];
