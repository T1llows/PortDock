/**
 * Paletas curadas para los botones rápidos de color (Ajustes → Apariencia).
 * Son DATOS que el usuario puede elegir; edítalas libremente.
 */
export interface PaletteColor {
  name: string;
  hex: string;
}

export const PRIMARY_PALETTE: PaletteColor[] = [
  { name: "Índigo", hex: "#5e6ad2" },
  { name: "Azul", hex: "#3b82f6" },
  { name: "Cian", hex: "#38bdf8" },
  { name: "Esmeralda", hex: "#1bd96a" },
  { name: "Coral", hex: "#e5487b" },
  { name: "Ámbar", hex: "#f59e0b" },
  { name: "Violeta", hex: "#8b5cf6" },
  { name: "Rojo", hex: "#ef4444" },
  { name: "Turquesa", hex: "#14b8a6" },
  { name: "Gris", hex: "#8b8d98" },
];

export const SECONDARY_PALETTE: PaletteColor[] = [
  { name: "Índigo claro", hex: "#8e96e8" },
  { name: "Ámbar", hex: "#f59e0b" },
  { name: "Cian claro", hex: "#7dd3fc" },
  { name: "Menta", hex: "#5be3a0" },
  { name: "Lavanda", hex: "#a78bfa" },
  { name: "Coral", hex: "#e5487b" },
  { name: "Azul", hex: "#3b82f6" },
  { name: "Lima", hex: "#a3e635" },
  { name: "Salmón", hex: "#f0a58a" },
  { name: "Gris", hex: "#8b8d98" },
];
