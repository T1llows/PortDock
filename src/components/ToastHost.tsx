import { CheckCircle2, Info, Rocket, X, XCircle } from "lucide-react";
import type { CSSProperties } from "react";
import type { Toast, ToastKind } from "../hooks/useToasts";
import { useI18n } from "../i18n";

interface ToastHostProps {
  toasts: Toast[];
  onDismiss: (id: number) => void;
}

function ToastIcon({ kind }: { kind: ToastKind }) {
  switch (kind) {
    case "success":
      return <CheckCircle2 size={18} />;
    case "error":
      return <XCircle size={18} />;
    case "update":
      return <Rocket size={18} />;
    case "info":
      return <Info size={18} />;
  }
}

export function ToastHost({ toasts, onDismiss }: ToastHostProps) {
  const { t } = useI18n();

  return (
    <div className="toast-host" aria-live="polite" aria-atomic="false">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`toast toast-${toast.kind} ${toast.leaving ? "is-leaving" : ""}`}
          role={toast.kind === "error" ? "alert" : "status"}
          style={{ "--toast-duration": `${toast.durationMs}ms` } as CSSProperties}
        >
          <span className="toast-icon">
            <ToastIcon kind={toast.kind} />
          </span>
          <div className="toast-body">
            <span className="toast-title">{toast.title}</span>
            {toast.message && (
              <span className="toast-message">{toast.message}</span>
            )}
          </div>
          <button
            type="button"
            className="toast-close"
            onClick={() => onDismiss(toast.id)}
            aria-label={t("toast.closeAria")}
          >
            <X size={14} />
          </button>
          <span className="toast-timer" aria-hidden="true" />
        </div>
      ))}
    </div>
  );
}
