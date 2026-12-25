import { useCallback, useEffect, useRef, useState } from "react";
import { cssDurationMs } from "../theme/theme";

export type ToastKind = "success" | "error" | "info" | "update";

export interface Toast {
  id: number;
  kind: ToastKind;
  title: string;
  message?: string;
  durationMs: number;
  leaving: boolean;
}

export interface ToastInput {
  kind: ToastKind;
  title: string;
  message?: string;
  durationMs?: number;
}

const MAX_TOASTS = 4;

export function useToasts() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);
  const timers = useRef<Map<number, number>>(new Map());

  const remove = useCallback((id: number) => {
    const timer = timers.current.get(id);
    if (timer !== undefined) window.clearTimeout(timer);
    timers.current.delete(id);
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const dismiss = useCallback(
    (id: number) => {
      setToasts((prev) =>
        prev.map((t) => (t.id === id ? { ...t, leaving: true } : t)),
      );
      window.setTimeout(() => remove(id), cssDurationMs("--dur-base", 240));
    },
    [remove],
  );

  const push = useCallback(
    (input: ToastInput) => {
      const id = nextId.current++;
      const durationMs = input.durationMs ?? 5000;
      setToasts((prev) =>
        [...prev, { ...input, id, durationMs, leaving: false }].slice(
          -MAX_TOASTS,
        ),
      );
      timers.current.set(
        id,
        window.setTimeout(() => dismiss(id), durationMs),
      );
      return id;
    },
    [dismiss],
  );

  useEffect(() => {
    const active = timers.current;
    return () => {
      active.forEach((timer) => window.clearTimeout(timer));
      active.clear();
    };
  }, []);

  return { toasts, push, dismiss };
}
