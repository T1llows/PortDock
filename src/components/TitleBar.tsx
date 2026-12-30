import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import portdockLogo from "../assets/portdock-icon.svg";
import { useI18n } from "../i18n";

interface TitleBarProps {
  breadcrumb: string;
  isHome: boolean;
  onOpenHome: () => void;
}

export function TitleBar({ breadcrumb, isHome, onOpenHome }: TitleBarProps) {
  const { t } = useI18n();
  const [isMaximized, setIsMaximized] = useState(false);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | null = null;
    let resizeTimer: number | undefined;

    try {
      const appWindow = getCurrentWindow();

      const syncMaximized = () => {
        appWindow
          .isMaximized()
          .then((maximized) => {
            if (!disposed) {
              setIsMaximized(maximized);
            }
          })
          .catch(() => undefined);
      };

      syncMaximized();

      appWindow
        .onResized(() => {
          window.clearTimeout(resizeTimer);
          resizeTimer = window.setTimeout(syncMaximized, 40);
        })
        .then((fn) => {
          if (disposed) {
            fn();
          } else {
            unlisten = fn;
          }
        })
        .catch(() => undefined);
    } catch {
      // Window API unavailable outside Tauri.
    }

    return () => {
      disposed = true;
      window.clearTimeout(resizeTimer);
      if (unlisten) {
        unlisten();
      }
    };
  }, []);

  const handleMinimize = () => {
    try {
      void getCurrentWindow().minimize();
    } catch {
      // Ignore outside Tauri.
    }
  };

  const handleToggleMaximize = () => {
    try {
      void getCurrentWindow().toggleMaximize();
    } catch {
      // Ignore outside Tauri.
    }
  };

  const handleClose = () => {
    try {
      void getCurrentWindow().close();
    } catch {
      // Ignore outside Tauri.
    }
  };

  const maximizeLabel = isMaximized
    ? t("titlebar.restore")
    : t("titlebar.maximize");

  return (
    <header className="titlebar" data-tauri-drag-region>
      <div className="titlebar-left" data-tauri-drag-region>
        <button
          type="button"
          className={`titlebar-brand ${isHome ? "active" : ""}`}
          onClick={onOpenHome}
          title={t("sidebar.homeTitle")}
          aria-label={t("sidebar.homeAria")}
          aria-current={isHome ? "page" : undefined}
        >
          <img
            src={portdockLogo}
            alt=""
            className="titlebar-brand-logo"
            width={16}
            height={16}
            aria-hidden="true"
          />
          <span className="titlebar-brand-name">PortDock</span>
        </button>
      </div>

      <div className="titlebar-center" aria-hidden="true">
        <span className="titlebar-crumb-root">PortDock</span>
        <span className="titlebar-crumb-sep">/</span>
        <span className="titlebar-crumb-current">{breadcrumb}</span>
      </div>

      <div className="titlebar-controls">
        <button
          type="button"
          className="titlebar-btn"
          onClick={handleMinimize}
          title={t("titlebar.minimize")}
          aria-label={t("titlebar.minimize")}
        >
          <svg
            width="10"
            height="10"
            viewBox="0 0 10 10"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M1 5h8"
              stroke="currentColor"
              strokeWidth="1.2"
              strokeLinecap="square"
            />
          </svg>
        </button>

        <button
          type="button"
          className="titlebar-btn"
          onClick={handleToggleMaximize}
          title={maximizeLabel}
          aria-label={maximizeLabel}
        >
          {isMaximized ? (
            <svg
              width="10"
              height="10"
              viewBox="0 0 10 10"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M3 3V1.5h5.5V7H7"
                stroke="currentColor"
                strokeWidth="1.1"
                strokeLinejoin="miter"
              />
              <rect
                x="1.5"
                y="3"
                width="5.5"
                height="5.5"
                stroke="currentColor"
                strokeWidth="1.1"
              />
            </svg>
          ) : (
            <svg
              width="10"
              height="10"
              viewBox="0 0 10 10"
              fill="none"
              aria-hidden="true"
            >
              <rect
                x="1.5"
                y="1.5"
                width="7"
                height="7"
                stroke="currentColor"
                strokeWidth="1.1"
              />
            </svg>
          )}
        </button>

        <button
          type="button"
          className="titlebar-btn titlebar-btn-close"
          onClick={handleClose}
          title={t("titlebar.close")}
          aria-label={t("titlebar.close")}
        >
          <svg
            width="10"
            height="10"
            viewBox="0 0 10 10"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M1.5 1.5l7 7M8.5 1.5l-7 7"
              stroke="currentColor"
              strokeWidth="1.2"
              strokeLinecap="square"
            />
          </svg>
        </button>
      </div>
    </header>
  );
}
