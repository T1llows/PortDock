import { useCallback, useRef, useState } from "react";
import { cssDurationMs } from "../theme/theme";

/**
 * Permite reproducir la animación de salida (`.is-closing`) antes de desmontar.
 * La duración se lee de `--dur-base` en theme.css.
 */
export function useExitTransition(onClosed: () => void) {
  const [closing, setClosing] = useState(false);
  const closingRef = useRef(false);

  const requestClose = useCallback(
    (afterExit?: () => void) => {
      if (closingRef.current) return;
      closingRef.current = true;
      setClosing(true);
      window.setTimeout(
        () => (afterExit ?? onClosed)(),
        cssDurationMs("--dur-base", 240),
      );
    },
    [onClosed],
  );

  return { closing, requestClose };
}
