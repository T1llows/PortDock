import { ArrowLeft, Plus, RefreshCw } from "lucide-react";
import portdockLogo from "../assets/portdock-icon.svg";
import { useI18n } from "../i18n";

interface MobileTopBarProps {
  title: string;
  section?: string | null;
  showBack?: boolean;
  onBack?: () => void;
  showRefresh?: boolean;
  isRefreshing?: boolean;
  onRefresh?: () => void;
  showAdd?: boolean;
  onAdd?: () => void;
}

export function MobileTopBar({
  title,
  section = null,
  showBack = false,
  onBack,
  showRefresh = false,
  isRefreshing = false,
  onRefresh,
  showAdd = false,
  onAdd,
}: MobileTopBarProps) {
  const { t } = useI18n();

  return (
    <header className={`mobile-topbar${showBack ? " is-detail" : ""}`}>
      <div className="mobile-topbar-left">
        {showBack && onBack ? (
          <>
            <button
              type="button"
              className="mobile-topbar-btn"
              onClick={onBack}
              aria-label={t("mobile.topBar.backAria")}
            >
              <ArrowLeft size={20} aria-hidden="true" />
            </button>
            <h1 className="mobile-topbar-title">{title}</h1>
          </>
        ) : (
          <>
            <img
              src={portdockLogo}
              alt=""
              width={22}
              height={22}
              className="mobile-topbar-logo"
              aria-hidden="true"
            />
            <h1 className="mobile-topbar-brand-heading">
              <span className="mobile-topbar-brand">PortDock</span>
              {section && (
                <>
                  <span className="mobile-topbar-sep" aria-hidden="true">
                    /
                  </span>
                  <span className="mobile-topbar-section">{section}</span>
                </>
              )}
            </h1>
          </>
        )}
      </div>

      <div className="mobile-topbar-actions">
        {showRefresh && onRefresh && (
          <button
            type="button"
            className="mobile-topbar-btn"
            onClick={onRefresh}
            disabled={isRefreshing}
            aria-label={t("mobile.topBar.refreshAria")}
          >
            <RefreshCw
              size={18}
              className={isRefreshing ? "spin" : ""}
              aria-hidden="true"
            />
          </button>
        )}
        {showAdd && onAdd && (
          <button
            type="button"
            className="mobile-topbar-btn"
            onClick={onAdd}
            aria-label={t("mobile.topBar.addAria")}
          >
            <Plus size={20} aria-hidden="true" />
          </button>
        )}
      </div>
    </header>
  );
}
