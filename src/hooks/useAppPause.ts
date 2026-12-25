import { useEffect } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";

const PAUSED_CLASS = "app-paused";

/**
 * Activa `.app-paused` en <html> mientras la ventana no es visible
 * (oculta en la bandeja o minimizada). animations.css usa esa clase para
 * pausar todas las animaciones CSS y loops visuales.
 *
 * Fuentes de verdad combinadas:
 *  - `document.visibilityState === "hidden"`
 *  - evento `app-visibility` emitido por Rust al ocultar/mostrar la ventana
 *  - eventos de ventana de Tauri (`onResized` → `isMinimized`)
 */
export function useAppPause(): void {
  useEffect(() => {
    const root = document.documentElement;
    let hiddenByBackend = false;
    let minimized = false;

    const apply = () => {
      const paused =
        document.visibilityState === "hidden" || hiddenByBackend || minimized;
      root.classList.toggle(PAUSED_CLASS, paused);
    };

    apply();
    document.addEventListener("visibilitychange", apply);

    const unlisteners: Array<() => void> = [];
    let disposed = false;
    const track = (promise: Promise<() => void>) => {
      promise
        .then((fn) => {
          if (disposed) fn();
          else unlisteners.push(fn);
        })
        .catch(() => {
          // Not running inside Tauri (e.g. plain browser preview).
        });
    };

    track(
      listen<boolean>("app-visibility", (event) => {
        hiddenByBackend = !event.payload;
        if (event.payload) minimized = false;
        apply();
      }),
    );

    try {
      const appWindow = getCurrentWindow();
      let resizeTimer: number | undefined;
      track(
        appWindow.onResized(() => {
          window.clearTimeout(resizeTimer);
          resizeTimer = window.setTimeout(() => {
            appWindow
              .isMinimized()
              .then((value) => {
                minimized = value;
                apply();
              })
              .catch(() => undefined);
          }, 120);
        }),
      );
    } catch {
      // Window API unavailable outside Tauri.
    }

    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", apply);
      unlisteners.forEach((fn) => fn());
      root.classList.remove(PAUSED_CLASS);
    };
  }, []);
}
