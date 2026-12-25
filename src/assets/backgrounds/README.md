# Fondos personalizados

Coloca aquí tus imágenes de fondo (`.jpg`, `.png`, `.webp`, `.avif`).

## Cómo usar una imagen

1. Copia el archivo en esta carpeta, por ejemplo `vice-city-night.jpg`.
2. Abre [`src/styles/theme.css`](../../styles/theme.css) y, en la **sección C**, descomenta/edita:

   ```css
   :root {
     --app-bg-image: url("../assets/backgrounds/vice-city-night.jpg");
     --app-bg-overlay-opacity: 0.8; /* 0 = imagen nítida · 1 = solo color de fondo */
   }
   ```

3. Ajusta `--app-bg-overlay-opacity` hasta lograr buena legibilidad del texto
   (recomendado entre `0.7` y `0.9`).

Variables opcionales: `--app-bg-size` (`cover` / `contain`) y `--app-bg-position`.

## Un fondo distinto por tema

Define la variable dentro del bloque del preset en vez de `:root`:

```css
[data-theme="midnight-cyan"] {
  --app-bg-image: url("../assets/backgrounds/city-blue.jpg");
}
```

> Consejo: usa imágenes oscuras y de ≤ 1 MB (1920×1080) para mantener la app liviana.
