import { Compass, FolderGit2, Home, Settings } from "lucide-react";
import { useI18n } from "../i18n";

export type MobileTab = "home" | "projects" | "explore" | "settings";

interface MobileBottomNavProps {
  activeTab: MobileTab;
  pendingUpdatesCount: number;
  onSelectTab: (tab: MobileTab) => void;
}

export function MobileBottomNav({
  activeTab,
  pendingUpdatesCount,
  onSelectTab,
}: MobileBottomNavProps) {
  const { t } = useI18n();

  const items: Array<{
    id: MobileTab;
    label: string;
    icon: typeof Home;
    showDot?: boolean;
  }> = [
    { id: "home", label: t("mobile.nav.home"), icon: Home },
    {
      id: "projects",
      label: t("mobile.nav.projects"),
      icon: FolderGit2,
      showDot: pendingUpdatesCount > 0,
    },
    { id: "explore", label: t("mobile.nav.explore"), icon: Compass },
    { id: "settings", label: t("mobile.nav.settings"), icon: Settings },
  ];

  return (
    <nav className="mobile-bottom-nav" aria-label={t("mobile.nav.aria")}>
      {items.map((item) => {
        const Icon = item.icon;
        const isActive = activeTab === item.id;
        return (
          <button
            key={item.id}
            type="button"
            className={`mobile-nav-item ${isActive ? "active" : ""}`}
            onClick={() => onSelectTab(item.id)}
            aria-current={isActive ? "page" : undefined}
          >
            <span className="mobile-nav-pill">
              <Icon size={20} aria-hidden="true" />
              {item.showDot && (
                <span className="mobile-nav-dot" aria-hidden="true" />
              )}
            </span>
            <span className="mobile-nav-label">{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
