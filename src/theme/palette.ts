/**
 * Paletas curadas para los botones rápidos de color (Ajustes → Apariencia).
 * Son DATOS que el usuario puede elegir; edítalas libremente.
 */
export interface PaletteColor {
  name: string;
  hex: string;
}

export const PRIMARY_PALETTE: PaletteColor[] = [
  { name: "Magenta neón", hex: "#ff2e93" },
  { name: "Naranja atardecer", hex: "#ff8c42" },
  { name: "Cian eléctrico", hex: "#00e5ff" },
  { name: "Esmeralda neón", hex: "#19f59a" },
  { name: "Índigo", hex: "#7c8cff" },
  { name: "Violeta", hex: "#b26bff" },
  { name: "Rojo coral", hex: "#ff4d5e" },
  { name: "Amarillo sol", hex: "#ffd23f" },
  { name: "Azul real", hex: "#4d7cff" },
  { name: "Rosa chicle", hex: "#ff6ec7" },
];

export const SECONDARY_PALETTE: PaletteColor[] = [
  { name: "Naranja atardecer", hex: "#ff8c42" },
  { name: "Amarillo sol", hex: "#ffd23f" },
  { name: "Cian eléctrico", hex: "#00e5ff" },
  { name: "Lima", hex: "#b6f23a" },
  { name: "Lavanda", hex: "#a78bfa" },
  { name: "Magenta neón", hex: "#ff2e93" },
  { name: "Azul real", hex: "#4d7cff" },
  { name: "Menta", hex: "#2ee59d" },
  { name: "Salmón", hex: "#ff7b7b" },
  { name: "Turquesa", hex: "#22d3ee" },
];
