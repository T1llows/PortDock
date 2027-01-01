import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { getVersion } from "@tauri-apps/api/app";
import {
  ArrowRight,
  Bell,
  Check,
  Cloud,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Folder,
  FolderOpen,
  Globe,
  Home,
  Info,
  KeyRound,
  Loader2,
  LogIn,
  LogOut,
  Palette,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Shield,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  User,
  X,
} from "lucide-react";
import packageJson from "../../package.json";
import portdockLogo from "../assets/portdock-icon.svg";
import { api } from "../api/tauri";
import { useI18n, type Language, type TranslationKey } from "../i18n";
import { localizeBackendError } from "../i18n/errors";
import type {
  AppearanceSettings,
  AppSettings,
  DefaultMinecraftDirs,
  DeviceLoginStart,
  SyncStatus,
  TrackedRepo,
} from "../types";
import { AppearancePanel } from "./AppearancePanel";

export type SettingsCategory =
  | "general"
  | "account"
  | "appearance"
  | "background"
  | "security"
  | "about";

interface SettingsViewProps {
  settings: AppSettings;
  repositories: TrackedRepo[];
  dataDirPath: string;
  defaultInstallDir: string;
  defaultMinecraftDirs: DefaultMinecraftDirs;
  syncStatus: SyncStatus | null;
  isSyncing: boolean;
  initialCategory?: SettingsCategory;
  isMobile?: boolean;
  onClose: () => void;
  onReopenOnboarding: () => void;
  onSave: (settings: AppSettings) => Promise<void>;
  onLanguageChange: (language: Language) => void;
  onRepoUpdated: (repo: TrackedRepo) => void;
  onAppearanceChange: (appearance: AppearanceSettings) => void;
  onSyncStatusChange: (status: SyncStatus) => void;
  onSyncNow: () => Promise<void>;
  onNotify: (kind: "success" | "error", title: string, message?: string) => void;
}

const INTERVAL_OPTIONS = [5, 15, 30, 60, 120, 360, 720, 1440];
const PRIVACY_POLICY_URL =
  "https://gist.github.com/T1llows/ce2b25ae37a3715a04090c77c7d8ca31";
const VIRUSTOTAL_API_KEY_URL = "https://www.virustotal.com/gui/my-apikey";

type BuiltinTokenProvider = "github" | "gitlab" | "codeberg" | "curseforge";

const PROVIDER_TOKEN_ROWS: Array<{
  key: BuiltinTokenProvider;
  labelKey: TranslationKey;
  placeholderKey: TranslationKey;
  hintKey?: TranslationKey;
}> = [
  {
    key: "github",
    labelKey: "settings.tokensGithubLabel",
    placeholderKey: "settings.tokensGithubPlaceholder",
  },
  {
    key: "gitlab",
    labelKey: "settings.tokensGitlabLabel",
    placeholderKey: "settings.tokensGitlabPlaceholder",
  },
  {
    key: "codeberg",
    labelKey: "settings.tokensCodebergLabel",
    placeholderKey: "settings.tokensCodebergPlaceholder",
  },
  {
    key: "curseforge",
    labelKey: "settings.tokensCurseforgeLabel",
    placeholderKey: "settings.tokensCurseforgePlaceholder",
    hintKey: "settings.tokensCurseforgeHint",
  },
];

function normalizeCustomHost(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let withoutScheme = trimmed;
  const schemeIdx = trimmed.indexOf("://");
  if (schemeIdx !== -1) {
    const scheme = trimmed.slice(0, schemeIdx).toLowerCase();
    if (scheme !== "http" && scheme !== "https") return null;
    withoutScheme = trimmed.slice(schemeIdx + 3);
  }

  const hostPart = withoutScheme.split(/[/?#]/)[0]?.replace(/\/+$/, "") ?? "";
  const noWww = hostPart.toLowerCase().startsWith("www.")
    ? hostPart.slice(4)
    : hostPart;
  const lower = noWww.toLowerCase();

  if (
    !lower ||
    lower.startsWith(".") ||
    lower.endsWith(".") ||
    /\s/.test(lower) ||
    lower.includes("@") ||
    !/[a-z0-9]/.test(lower)
  ) {
    return null;
  }
  return lower;
}

const CATEGORIES: Array<{
  id: SettingsCategory;
  labelKey: TranslationKey;
  icon: typeof SlidersHorizontal;
}> = [
  { id: "general", labelKey: "settings.cat.general", icon: SlidersHorizontal },
  { id: "account", labelKey: "settings.cat.account", icon: Cloud },
  { id: "appearance", labelKey: "settings.cat.appearance", icon: Palette },
  { id: "background", labelKey: "settings.cat.background", icon: Bell },
  { id: "security", labelKey: "settings.cat.security", icon: Shield },
  { id: "about", labelKey: "settings.cat.about", icon: Info },
];

interface SearchEntry {
  id: string;
  category: SettingsCategory;
  targetId: string;
  title: string;
  description: string;
  keywords: string;
}

interface SwitchRowProps {
  title: string;
  description: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}

function SwitchRow({
  title,
  description,
  checked,
  disabled,
  onChange,
}: SwitchRowProps) {
  return (
    <label className={`switch-row ${disabled ? "is-disabled" : ""}`}>
      <span className="switch-text">
        <strong>{title}</strong>
        <small>{description}</small>
      </span>
      <span className="switch">
        <input
          type="checkbox"
          role="switch"
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span className="switch-track" aria-hidden="true" />
        <span className="switch-thumb" aria-hidden="true" />
      </span>
    </label>
  );
}

export function SettingsView({
  settings,
  repositories,
  dataDirPath,
  defaultInstallDir,
  defaultMinecraftDirs,
  syncStatus,
  isSyncing,
  initialCategory = "general",
  isMobile = false,
  onClose,
  onReopenOnboarding,
  onSave,
  onLanguageChange,
  onRepoUpdated,
  onAppearanceChange,
  onSyncStatusChange,
  onSyncNow,
  onNotify,
}: SettingsViewProps) {
  const { language, t, formatDate } = useI18n();
  const [activeCategory, setActiveCategory] =
    useState<SettingsCategory>(initialCategory);
  const [searchQuery, setSearchQuery] = useState("");
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [pendingScrollId, setPendingScrollId] = useState<string | null>(null);

  const [providerDrafts, setProviderDrafts] = useState<
    Record<BuiltinTokenProvider, string>
  >({
    github: settings.providerTokens?.github ?? "",
    gitlab: settings.providerTokens?.gitlab ?? "",
    codeberg: settings.providerTokens?.codeberg ?? "",
    curseforge: settings.providerTokens?.curseforge ?? "",
  });
  const [showProviderToken, setShowProviderToken] = useState<
    Record<BuiltinTokenProvider, boolean>
  >({
    github: false,
    gitlab: false,
    codeberg: false,
    curseforge: false,
  });
  const [savingProviderToken, setSavingProviderToken] =
    useState<BuiltinTokenProvider | null>(null);

  const [newCustomHost, setNewCustomHost] = useState("");
  const [newCustomToken, setNewCustomToken] = useState("");
  const [showNewCustomToken, setShowNewCustomToken] = useState(false);
  const [revealedCustomHosts, setRevealedCustomHosts] = useState<
    Record<string, boolean>
  >({});
  const [savingCustomHost, setSavingCustomHost] = useState(false);
  const [customHostError, setCustomHostError] = useState<string | null>(null);

  const [vtApiKey, setVtApiKey] = useState(settings.virustotalApiKey ?? "");
  const [baseInstallDir, setBaseInstallDir] = useState(
    settings.baseInstallDir ?? "",
  );
  const [mcModsDir, setMcModsDir] = useState(settings.minecraftModsDir ?? "");
  const [mcModpacksDir, setMcModpacksDir] = useState(
    settings.minecraftModpacksDir ?? "",
  );
  const [showVtKey, setShowVtKey] = useState(false);
  const [savingBaseDir, setSavingBaseDir] = useState(false);
  const [savingMcModsDir, setSavingMcModsDir] = useState(false);
  const [savingMcModpacksDir, setSavingMcModpacksDir] = useState(false);
  const [vtSaving, setVtSaving] = useState(false);
  const [vtClearingCache, setVtClearingCache] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [autostart, setAutostart] = useState(false);
  const [autostartBusy, setAutostartBusy] = useState(false);
  const [appVersion, setAppVersion] = useState(packageJson.version);

  const [deviceLogin, setDeviceLogin] = useState<DeviceLoginStart | null>(null);
  const [startingDeviceLogin, setStartingDeviceLogin] = useState(false);
  const [pollingDeviceLogin, setPollingDeviceLogin] = useState(false);
  const [checkingDeviceNow, setCheckingDeviceNow] = useState(false);
  const [syncFlowError, setSyncFlowError] = useState<string | null>(null);
  const [codeCopied, setCodeCopied] = useState(false);
  const [syncAutoBusy, setSyncAutoBusy] = useState(false);
  const [disconnectBusy, setDisconnectBusy] = useState(false);
  const [avatarLoadError, setAvatarLoadError] = useState(false);
  const copiedTimerRef = useRef<number | undefined>(undefined);
  const pollCancelledRef = useRef(false);
  const pollAttemptRef = useRef(0);
  const pollTimerRef = useRef<number | undefined>(undefined);
  const pollResumeTimerRef = useRef<number | undefined>(undefined);
  const pollInFlightRef = useRef(false);
  const pollIntervalSecsRef = useRef(5);
  const pollTransientFailuresRef = useRef(0);
  const pollDeadlineRef = useRef(0);
  const runDeviceCheckRef = useRef<((manual?: boolean) => Promise<void>) | null>(
    null,
  );
  const mountedRef = useRef(true);

  const [savedVisible, setSavedVisible] = useState(false);
  const savedTimerRef = useRef<number | undefined>(undefined);
  const highlightTimerRef = useRef<number | undefined>(undefined);
  const appearanceBadgeTimerRef = useRef<number | undefined>(undefined);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const navListRef = useRef<HTMLDivElement | null>(null);

  const showSavedBadge = useCallback(() => {
    setSavedVisible(true);
    window.clearTimeout(savedTimerRef.current);
    savedTimerRef.current = window.setTimeout(() => {
      setSavedVisible(false);
    }, 2200);
  }, []);

  useEffect(() => {
    setActiveCategory(initialCategory);
  }, [initialCategory]);

  const visibleCategories = useMemo(
    () =>
      isMobile
        ? CATEGORIES.filter((cat) => cat.id !== "background")
        : CATEGORIES,
    [isMobile],
  );

  useEffect(() => {
    if (isMobile && activeCategory === "background") {
      setActiveCategory("general");
    }
  }, [isMobile, activeCategory]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      window.clearTimeout(savedTimerRef.current);
      window.clearTimeout(highlightTimerRef.current);
      window.clearTimeout(appearanceBadgeTimerRef.current);
      window.clearTimeout(copiedTimerRef.current);
      window.clearTimeout(pollTimerRef.current);
      window.clearTimeout(pollResumeTimerRef.current);
    };
  }, []);

  useEffect(() => {
    setAvatarLoadError(false);
  }, [syncStatus?.account?.avatar_url]);

  // Only resync the form drafts when these specific fields change, so live
  // appearance updates never discard unsaved edits.
  useEffect(() => {
    setProviderDrafts({
      github: settings.providerTokens?.github ?? "",
      gitlab: settings.providerTokens?.gitlab ?? "",
      codeberg: settings.providerTokens?.codeberg ?? "",
      curseforge: settings.providerTokens?.curseforge ?? "",
    });
  }, [
    settings.providerTokens?.github,
    settings.providerTokens?.gitlab,
    settings.providerTokens?.codeberg,
    settings.providerTokens?.curseforge,
  ]);

  useEffect(() => {
    setBaseInstallDir(settings.baseInstallDir ?? "");
  }, [settings.baseInstallDir]);

  useEffect(() => {
    setMcModsDir(settings.minecraftModsDir ?? "");
  }, [settings.minecraftModsDir]);

  useEffect(() => {
    setMcModpacksDir(settings.minecraftModpacksDir ?? "");
  }, [settings.minecraftModpacksDir]);

  useEffect(() => {
    setVtApiKey(settings.virustotalApiKey ?? "");
  }, [settings.virustotalApiKey]);

  useEffect(() => {
    if (isMobile) return;
    api
      .getAutostart()
      .then(setAutostart)
      .catch(() => setAutostart(false));
  }, [isMobile]);

  useEffect(() => {
    getVersion()
      .then((ver) => {
        if (ver) setAppVersion(ver);
      })
      .catch(() => {
        // Keep package.json version fallback when running outside Tauri runtime.
      });
  }, []);

  // Scroll & briefly highlight a card after jumping from search results.
  useEffect(() => {
    if (!pendingScrollId || searchQuery.trim()) return;
    const targetId = pendingScrollId;
    setPendingScrollId(null);
    window.requestAnimationFrame(() => {
      const el = document.getElementById(targetId);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "nearest" });
        setHighlightedId(targetId);
        window.clearTimeout(highlightTimerRef.current);
        highlightTimerRef.current = window.setTimeout(() => {
          setHighlightedId(null);
        }, 1200);
      }
    });
  }, [activeCategory, pendingScrollId, searchQuery]);

  // Keyboard shortcuts: Esc closes (or clears search first), Ctrl+F / '/' focuses search.
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (document.querySelector(".modal-backdrop")) return;

      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      if (e.key === "Escape") {
        if (searchQuery.trim()) {
          e.preventDefault();
          setSearchQuery("");
          searchInputRef.current?.focus();
        } else {
          e.preventDefault();
          onClose();
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }

      if (e.key === "/" && !isEditable) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, searchQuery]);

  function handleNavKeyDown(e: ReactKeyboardEvent<HTMLDivElement>) {
    const keys = ["ArrowDown", "ArrowUp", "ArrowRight", "ArrowLeft"];
    if (!keys.includes(e.key)) return;

    const buttons = Array.from(
      navListRef.current?.querySelectorAll<HTMLButtonElement>("button") ?? [],
    );
    const currentIndex = buttons.indexOf(
      document.activeElement as HTMLButtonElement,
    );
    if (currentIndex === -1) return;

    e.preventDefault();
    const delta = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : -1;
    const nextIndex = (currentIndex + delta + buttons.length) % buttons.length;
    const nextBtn = buttons[nextIndex];
    nextBtn.focus();
    setActiveCategory(visibleCategories[nextIndex].id);
    if (searchQuery.trim()) setSearchQuery("");
  }

  function formatInterval(minutes: number): string {
    if (minutes < 60) return t("settings.intervalMinutes", { count: minutes });
    if (minutes === 60) return t("settings.intervalHour");
    if (minutes % 60 === 0 && minutes < 1440) {
      return t("settings.intervalHours", { count: minutes / 60 });
    }
    if (minutes === 1440) return t("settings.intervalDay");
    return t("settings.intervalMinutes", { count: minutes });
  }

  const searchIndex = useMemo<SearchEntry[]>(() => {
    const entries: SearchEntry[] = [
      {
        id: "language",
        category: "general",
        targetId: "setting-language",
        title: t("settings.languageTitle"),
        description: t("settings.languageDesc"),
        keywords: t("settings.kw.language"),
      },
      {
        id: "startup",
        category: "general",
        targetId: "setting-startup",
        title: t("settings.showHomeOnStartTitle"),
        description: t("settings.showHomeOnStartDesc"),
        keywords: t("settings.kw.startup"),
      },
      {
        id: "downloads",
        category: "general",
        targetId: "setting-downloads",
        title: t("settings.downloadsTitle"),
        description: t("settings.autoExtractTitle"),
        keywords: t("settings.kw.downloads"),
      },
      {
        id: "onboarding",
        category: "general",
        targetId: "setting-onboarding",
        title: t("settings.onboardingTitle"),
        description: t("settings.onboardingDesc"),
        keywords: t("settings.kw.onboarding"),
      },
      {
        id: "account-sync",
        category: "account",
        targetId: "setting-account-sync",
        title: t("sync.title"),
        description: t("sync.desc"),
        keywords: t("settings.kw.account"),
      },
      {
        id: "appearance",
        category: "appearance",
        targetId: "setting-appearance",
        title: t("appearance.title"),
        description: t("appearance.desc"),
        keywords: t("settings.kw.appearance"),
      },
      {
        id: "tray",
        category: "background",
        targetId: "setting-tray",
        title: t("settings.trayGroupTitle"),
        description: t("settings.closeToTrayTitle"),
        keywords: t("settings.kw.tray"),
      },
      {
        id: "updates",
        category: "background",
        targetId: "setting-updates",
        title: t("settings.updatesGroupTitle"),
        description: t("settings.bgCheckDesc"),
        keywords: t("settings.kw.updates"),
      },
      {
        id: "checksum",
        category: "security",
        targetId: "setting-checksum",
        title: t("settings.verifySha256Title"),
        description: t("settings.verifySha256Desc"),
        keywords: t("settings.kw.checksum"),
      },
      {
        id: "virustotal",
        category: "security",
        targetId: "setting-virustotal",
        title: t("settings.vtTitle"),
        description: t("settings.vtCacheTitle"),
        keywords: t("settings.kw.virustotal"),
      },
      {
        id: "pat",
        category: "security",
        targetId: "setting-pat",
        title: t("settings.tokensTitle"),
        description: t("settings.tokensDesc"),
        keywords: t("settings.kw.pat"),
      },
      {
        id: "about",
        category: "about",
        targetId: "setting-about",
        title: t("settings.aboutTitle"),
        description: `${t("settings.aboutVersionLabel")} ${appVersion}`,
        keywords: t("settings.kw.about"),
      },
      {
        id: "data-dir",
        category: "about",
        targetId: "setting-data-dir",
        title: t("settings.dataDirTitle"),
        description: t("settings.aboutOpenConfigDir"),
        keywords: t("settings.kw.dataDir"),
      },
      {
        id: "privacy",
        category: "about",
        targetId: "setting-privacy",
        title: t("settings.aboutPrivacyTitle"),
        description: t("settings.aboutPrivacyDesc"),
        keywords: t("settings.kw.privacy"),
      },
    ];
    return isMobile
      ? entries.filter((entry) => entry.category !== "background")
      : entries;
  }, [appVersion, isMobile, t]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const matchingEntries = useMemo(() => {
    if (!normalizedQuery) return [];
    const tokens = normalizedQuery.split(/\s+/).filter(Boolean);
    return searchIndex.filter((entry) => {
      const haystack =
        `${entry.title} ${entry.description} ${entry.keywords} ${t(
          CATEGORIES.find((c) => c.id === entry.category)?.labelKey ??
            "settings.cat.general",
        )}`.toLowerCase();
      return tokens.every((tok) => haystack.includes(tok));
    });
  }, [normalizedQuery, searchIndex, t]);

  const matchesByCategory = useMemo(() => {
    const counts: Partial<Record<SettingsCategory, number>> = {};
    for (const entry of matchingEntries) {
      counts[entry.category] = (counts[entry.category] ?? 0) + 1;
    }
    return counts;
  }, [matchingEntries]);

  function handleSelectCategory(category: SettingsCategory) {
    setActiveCategory(category);
    if (normalizedQuery) {
      setSearchQuery("");
    }
  }

  function handleJumpToResult(entry: SearchEntry) {
    setActiveCategory(entry.category);
    setSearchQuery("");
    setPendingScrollId(entry.targetId);
  }

  async function patchSettings(patch: Partial<AppSettings>) {
    try {
      await onSave({ ...settings, ...patch });
      showSavedBadge();
    } catch (err) {
      onNotify(
        "error",
        t("settings.saveErrorToast"),
        typeof err === "string" ? err : undefined,
      );
    }
  }

  function handleLanguageSelect(nextLang: Language) {
    if (language === nextLang) return;
    onLanguageChange(nextLang);
    showSavedBadge();
  }

  function handleAppearanceUpdate(next: AppearanceSettings) {
    onAppearanceChange(next);
    window.clearTimeout(appearanceBadgeTimerRef.current);
    appearanceBadgeTimerRef.current = window.setTimeout(() => {
      showSavedBadge();
    }, 400);
  }

  async function handleAutostart(enabled: boolean) {
    setAutostartBusy(true);
    try {
      const actual = await api.setAutostart(enabled);
      setAutostart(actual);
      showSavedBadge();
      onNotify(
        "success",
        actual ? t("settings.autostartEnabled") : t("settings.autostartDisabled"),
        actual ? t("settings.autostartEnabledHint") : undefined,
      );
    } catch (err) {
      onNotify(
        "error",
        t("settings.autostartError"),
        localizeBackendError(err, t, "settings.autostartError"),
      );
    } finally {
      setAutostartBusy(false);
    }
  }

  async function handleBrowseBaseDir() {
    setError(null);
    try {
      const picked = await api.pickDirectory(
        baseInstallDir.trim() || defaultInstallDir,
      );
      if (picked) {
        setBaseInstallDir(picked);
        await patchSettings({ baseInstallDir: picked });
      }
    } catch (err) {
      setError(typeof err === "string" ? err : t("settings.pickDirError"));
    }
  }

  async function handleSaveBaseDir() {
    setSavingBaseDir(true);
    setError(null);
    try {
      await onSave({
        ...settings,
        baseInstallDir: baseInstallDir.trim() || null,
      });
      showSavedBadge();
    } catch (err) {
      setError(typeof err === "string" ? err : t("settings.saveSettingsError"));
    } finally {
      setSavingBaseDir(false);
    }
  }

  async function handleResetBaseDir() {
    setBaseInstallDir("");
    await patchSettings({ baseInstallDir: null });
  }

  async function handleBrowseMcModsDir() {
    try {
      const picked = await api.pickDirectory(
        mcModsDir.trim() || defaultMinecraftDirs.modsDir || undefined,
      );
      if (picked) setMcModsDir(picked);
    } catch (err) {
      onNotify(
        "error",
        t("settings.pickDirError"),
        typeof err === "string" ? err : undefined,
      );
    }
  }

  async function handleSaveMcModsDir() {
    setSavingMcModsDir(true);
    try {
      await onSave({
        ...settings,
        minecraftModsDir: mcModsDir.trim() || null,
      });
      showSavedBadge();
      onNotify("success", t("settings.mcModsDirSavedToast"));
    } catch (err) {
      onNotify(
        "error",
        t("settings.saveSettingsError"),
        typeof err === "string" ? err : undefined,
      );
    } finally {
      setSavingMcModsDir(false);
    }
  }

  async function handleResetMcModsDir() {
    setMcModsDir("");
    await patchSettings({ minecraftModsDir: null });
    onNotify("success", t("settings.mcModsDirResetToast"));
  }

  async function handleBrowseMcModpacksDir() {
    try {
      const picked = await api.pickDirectory(
        mcModpacksDir.trim() || defaultMinecraftDirs.modpacksDir || undefined,
      );
      if (picked) setMcModpacksDir(picked);
    } catch (err) {
      onNotify(
        "error",
        t("settings.pickDirError"),
        typeof err === "string" ? err : undefined,
      );
    }
  }

  async function handleSaveMcModpacksDir() {
    setSavingMcModpacksDir(true);
    try {
      await onSave({
        ...settings,
        minecraftModpacksDir: mcModpacksDir.trim() || null,
      });
      showSavedBadge();
      onNotify("success", t("settings.mcModpacksDirSavedToast"));
    } catch (err) {
      onNotify(
        "error",
        t("settings.saveSettingsError"),
        typeof err === "string" ? err : undefined,
      );
    } finally {
      setSavingMcModpacksDir(false);
    }
  }

  async function handleResetMcModpacksDir() {
    setMcModpacksDir("");
    await patchSettings({ minecraftModpacksDir: null });
    onNotify("success", t("settings.mcModpacksDirResetToast"));
  }

  async function handlePickRepoDir(repo: TrackedRepo) {
    try {
      const initialDir =
        repo.customInstallDir ||
        settings.baseInstallDir ||
        defaultInstallDir ||
        undefined;
      const picked = await api.pickDirectory(initialDir);
      if (!picked) return;
      const updated = await api.setRepoCustomInstallDir(repo.id, picked);
      onRepoUpdated(updated);
      showSavedBadge();
      onNotify("success", t("settings.customDirSaved"), repo.alias);
    } catch (err) {
      onNotify(
        "error",
        t("settings.customDirError"),
        typeof err === "string" ? err : undefined,
      );
    }
  }

  async function handleResetRepoDir(repo: TrackedRepo) {
    try {
      const updated = await api.setRepoCustomInstallDir(repo.id, null);
      onRepoUpdated(updated);
      showSavedBadge();
      onNotify("success", t("settings.customDirRestored"), repo.alias);
    } catch (err) {
      onNotify(
        "error",
        t("settings.customDirRestoreError"),
        typeof err === "string" ? err : undefined,
      );
    }
  }

  async function handleSaveProviderToken(provider: BuiltinTokenProvider) {
    const label = t(
      PROVIDER_TOKEN_ROWS.find((r) => r.key === provider)?.labelKey ??
        "settings.tokensGithubLabel",
    );
    setSavingProviderToken(provider);
    setError(null);
    try {
      const normalized = providerDrafts[provider].trim() || null;
      await onSave({
        ...settings,
        providerTokens: {
          ...settings.providerTokens,
          [provider]: normalized,
        },
      });
      showSavedBadge();
      onNotify(
        "success",
        normalized
          ? t("settings.tokensSavedToast", { name: label })
          : t("settings.tokensClearedToast", { name: label }),
      );
    } catch (err) {
      onNotify(
        "error",
        t("settings.tokensSaveError", { name: label }),
        typeof err === "string" ? err : undefined,
      );
    } finally {
      setSavingProviderToken(null);
    }
  }

  async function handleClearProviderToken(provider: BuiltinTokenProvider) {
    const label = t(
      PROVIDER_TOKEN_ROWS.find((r) => r.key === provider)?.labelKey ??
        "settings.tokensGithubLabel",
    );
    setProviderDrafts((prev) => ({ ...prev, [provider]: "" }));
    setSavingProviderToken(provider);
    setError(null);
    try {
      await onSave({
        ...settings,
        providerTokens: {
          ...settings.providerTokens,
          [provider]: null,
        },
      });
      showSavedBadge();
      onNotify("success", t("settings.tokensClearedToast", { name: label }));
    } catch (err) {
      onNotify(
        "error",
        t("settings.tokensClearError", { name: label }),
        typeof err === "string" ? err : undefined,
      );
    } finally {
      setSavingProviderToken(null);
    }
  }

  async function handleAddCustomHost(e: FormEvent) {
    e.preventDefault();
    setCustomHostError(null);
    const normalizedHost = normalizeCustomHost(newCustomHost);
    if (!normalizedHost) {
      setCustomHostError(t("settings.customHostsInvalidDomain"));
      return;
    }
    const trimmedToken = newCustomToken.trim();
    if (!trimmedToken) {
      setCustomHostError(t("settings.customHostsEmptyToken"));
      return;
    }

    setSavingCustomHost(true);
    try {
      await onSave({
        ...settings,
        customHostTokens: {
          ...(settings.customHostTokens ?? {}),
          [normalizedHost]: trimmedToken,
        },
      });
      setNewCustomHost("");
      setNewCustomToken("");
      setShowNewCustomToken(false);
      showSavedBadge();
      onNotify(
        "success",
        t("settings.customHostsAddedToast", { host: normalizedHost }),
      );
    } catch (err) {
      onNotify(
        "error",
        t("settings.customHostsSaveError"),
        typeof err === "string" ? err : undefined,
      );
    } finally {
      setSavingCustomHost(false);
    }
  }

  async function handleRemoveCustomHost(host: string) {
    setSavingCustomHost(true);
    setCustomHostError(null);
    try {
      const next = { ...(settings.customHostTokens ?? {}) };
      delete next[host];
      await onSave({
        ...settings,
        customHostTokens: next,
      });
      setRevealedCustomHosts((prev) => {
        const copy = { ...prev };
        delete copy[host];
        return copy;
      });
      showSavedBadge();
      onNotify("success", t("settings.customHostsRemovedToast", { host }));
    } catch (err) {
      onNotify(
        "error",
        t("settings.customHostsSaveError"),
        typeof err === "string" ? err : undefined,
      );
    } finally {
      setSavingCustomHost(false);
    }
  }

  async function handleSaveVtKey() {
    setVtSaving(true);
    try {
      const normalized = vtApiKey.trim() || null;
      await onSave({
        ...settings,
        virustotalApiKey: normalized,
      });
      showSavedBadge();
      onNotify(
        "success",
        normalized ? t("settings.vtSavedToast") : t("settings.vtClearedToast"),
      );
    } catch (err) {
      onNotify(
        "error",
        t("settings.vtSaveError"),
        typeof err === "string" ? err : undefined,
      );
    } finally {
      setVtSaving(false);
    }
  }

  async function handleClearVtKey() {
    setVtApiKey("");
    setVtSaving(true);
    try {
      await onSave({
        ...settings,
        virustotalApiKey: null,
      });
      showSavedBadge();
      onNotify("success", t("settings.vtClearedToast"));
    } catch (err) {
      onNotify(
        "error",
        t("settings.vtClearError"),
        typeof err === "string" ? err : undefined,
      );
    } finally {
      setVtSaving(false);
    }
  }

  async function handleClearVtCache() {
    setVtClearingCache(true);
    try {
      const cleared = await api.clearVirusTotalCache();
      showSavedBadge();
      if (cleared === 0) {
        onNotify("success", t("settings.vtCacheAlreadyEmpty"));
      } else if (cleared === 1) {
        onNotify("success", t("settings.vtCacheClearedOne"));
      } else {
        onNotify("success", t("settings.vtCacheClearedMany", { count: cleared }));
      }
    } catch (err) {
      onNotify(
        "error",
        t("settings.vtCacheClearError"),
        typeof err === "string" ? err : undefined,
      );
    } finally {
      setVtClearingCache(false);
    }
  }

  async function handleOpenConfigDir() {
    try {
      await api.openDataDir();
    } catch (err) {
      onNotify(
        "error",
        t("settings.aboutOpenConfigDirError"),
        typeof err === "string" ? err : undefined,
      );
    }
  }

  const clearPollTimers = useCallback(() => {
    window.clearTimeout(pollTimerRef.current);
    window.clearTimeout(pollResumeTimerRef.current);
    pollTimerRef.current = undefined;
    pollResumeTimerRef.current = undefined;
  }, []);

  const scheduleNextDevicePoll = useCallback(
    (delaySecs: number) => {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = undefined;
      if (
        !mountedRef.current ||
        pollCancelledRef.current ||
        document.visibilityState !== "visible"
      ) {
        return;
      }
      pollTimerRef.current = window.setTimeout(() => {
        pollTimerRef.current = undefined;
        void runDeviceCheckRef.current?.(false);
      }, Math.max(delaySecs, 5) * 1000);
    },
    [],
  );

  useEffect(() => {
    if (!deviceLogin) {
      clearPollTimers();
      pollInFlightRef.current = false;
      setCheckingDeviceNow(false);
      return;
    }

    const activeCode = deviceLogin.device_code;
    const attemptId = pollAttemptRef.current;
    pollIntervalSecsRef.current = Math.max(deviceLogin.interval || 5, 5);
    pollTransientFailuresRef.current = 0;
    pollDeadlineRef.current =
      Date.now() + Math.max(deviceLogin.expires_in || 900, 60) * 1000;

    const runCheck = async (manual = false) => {
      if (
        !mountedRef.current ||
        pollCancelledRef.current ||
        pollAttemptRef.current !== attemptId
      ) {
        return;
      }
      if (!manual && document.visibilityState !== "visible") {
        return;
      }
      if (pollInFlightRef.current) {
        return;
      }
      if (Date.now() >= pollDeadlineRef.current) {
        clearPollTimers();
        setPollingDeviceLogin(false);
        setDeviceLogin(null);
        setSyncFlowError(t("error.syncExpired"));
        return;
      }

      pollInFlightRef.current = true;
      if (manual) {
        setCheckingDeviceNow(true);
        setSyncFlowError(null);
      }

      try {
        const result = await api.syncCheckDeviceLogin(
          activeCode,
          pollIntervalSecsRef.current,
        );

        if (
          !mountedRef.current ||
          pollCancelledRef.current ||
          pollAttemptRef.current !== attemptId
        ) {
          return;
        }

        if (result.status === "authorized") {
          clearPollTimers();
          const freshStatus = await api.syncGetStatus();
          if (
            !mountedRef.current ||
            pollCancelledRef.current ||
            pollAttemptRef.current !== attemptId
          ) {
            return;
          }
          onSyncStatusChange(freshStatus);
          setDeviceLogin(null);
          setPollingDeviceLogin(false);
          setSyncFlowError(null);
          onNotify(
            "success",
            t("sync.connectedToastTitle"),
            t("sync.connectedToastBody", { login: result.account.login }),
          );
          return;
        }

        if (result.status === "expired") {
          clearPollTimers();
          setPollingDeviceLogin(false);
          setDeviceLogin(null);
          setSyncFlowError(t("error.syncExpired"));
          return;
        }

        if (result.status === "denied") {
          clearPollTimers();
          setPollingDeviceLogin(false);
          setDeviceLogin(null);
          setSyncFlowError(t("error.syncDenied"));
          return;
        }

        if (result.status === "pending") {
          pollTransientFailuresRef.current = 0;
          pollIntervalSecsRef.current = Math.max(result.interval, 5);
          scheduleNextDevicePoll(pollIntervalSecsRef.current);
          return;
        }

        if (result.status === "slow_down") {
          pollTransientFailuresRef.current = 0;
          pollIntervalSecsRef.current = Math.max(
            result.interval,
            pollIntervalSecsRef.current + 5,
          );
          scheduleNextDevicePoll(pollIntervalSecsRef.current);
          return;
        }

        // Transient network hiccup ("retry"): ignore while backgrounded,
        // otherwise count up to 5 consecutive foreground failures.
        if (document.visibilityState === "visible") {
          pollTransientFailuresRef.current += 1;
          if (pollTransientFailuresRef.current >= 5) {
            clearPollTimers();
            setPollingDeviceLogin(false);
            setDeviceLogin(null);
            setSyncFlowError(
              localizeBackendError(result.message, t, "sync.pollError"),
            );
            return;
          }
        }
        scheduleNextDevicePoll(pollIntervalSecsRef.current);
      } catch (err) {
        if (
          !mountedRef.current ||
          pollCancelledRef.current ||
          pollAttemptRef.current !== attemptId
        ) {
          return;
        }
        clearPollTimers();
        setPollingDeviceLogin(false);
        setDeviceLogin(null);
        setSyncFlowError(localizeBackendError(err, t, "sync.pollError"));
      } finally {
        pollInFlightRef.current = false;
        if (mountedRef.current && manual) {
          setCheckingDeviceNow(false);
        }
      }
    };

    runDeviceCheckRef.current = runCheck;

    const triggerResumeCheck = () => {
      if (
        !mountedRef.current ||
        pollCancelledRef.current ||
        pollAttemptRef.current !== attemptId ||
        document.visibilityState !== "visible"
      ) {
        return;
      }
      window.clearTimeout(pollTimerRef.current);
      window.clearTimeout(pollResumeTimerRef.current);
      // Small delay so Android finishes restoring network sockets after switching back.
      pollResumeTimerRef.current = window.setTimeout(() => {
        pollResumeTimerRef.current = undefined;
        void runCheck(false);
      }, 400);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        triggerResumeCheck();
      } else {
        clearPollTimers();
      }
    };

    const handleWindowFocus = () => {
      if (document.visibilityState === "visible") {
        triggerResumeCheck();
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("focus", handleWindowFocus);

    scheduleNextDevicePoll(pollIntervalSecsRef.current);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("focus", handleWindowFocus);
      clearPollTimers();
      runDeviceCheckRef.current = null;
    };
  }, [
    deviceLogin,
    clearPollTimers,
    scheduleNextDevicePoll,
    onSyncStatusChange,
    onNotify,
    t,
  ]);

  async function handleStartGitHubSyncLogin() {
    clearPollTimers();
    setSyncFlowError(null);
    setCodeCopied(false);
    setStartingDeviceLogin(true);
    pollCancelledRef.current = false;
    const attemptId = ++pollAttemptRef.current;

    try {
      const start = await api.syncStartDeviceLogin();
      if (!mountedRef.current || pollAttemptRef.current !== attemptId) {
        return;
      }
      setDeviceLogin(start);
      setStartingDeviceLogin(false);
      setPollingDeviceLogin(true);
    } catch (err) {
      if (
        !mountedRef.current ||
        pollCancelledRef.current ||
        pollAttemptRef.current !== attemptId
      ) {
        return;
      }
      setStartingDeviceLogin(false);
      setPollingDeviceLogin(false);
      setSyncFlowError(localizeBackendError(err, t, "sync.startError"));
    }
  }

  async function handleCancelDeviceLogin() {
    clearPollTimers();
    pollCancelledRef.current = true;
    pollAttemptRef.current += 1;
    setDeviceLogin(null);
    setStartingDeviceLogin(false);
    setPollingDeviceLogin(false);
    setCheckingDeviceNow(false);
    setSyncFlowError(null);
    setCodeCopied(false);
    try {
      const status = await api.syncDisconnect();
      onSyncStatusChange(status);
    } catch {
      // Ignore cancel cleanup errors if already disconnected.
    }
  }

  async function handleCopyDeviceCode(code: string) {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(code);
      } else {
        const temp = document.createElement("textarea");
        temp.value = code;
        temp.style.position = "fixed";
        temp.style.opacity = "0";
        document.body.appendChild(temp);
        temp.focus();
        temp.select();
        document.execCommand("copy");
        document.body.removeChild(temp);
      }
      setCodeCopied(true);
      window.clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = window.setTimeout(() => {
        setCodeCopied(false);
      }, 2000);
    } catch {
      // Ignore clipboard failures on restricted contexts.
    }
  }

  async function handleToggleAutoSync(enabled: boolean) {
    setSyncAutoBusy(true);
    try {
      const updated = await api.syncSetAutoSync(enabled);
      onSyncStatusChange(updated);
      showSavedBadge();
    } catch (err) {
      onNotify(
        "error",
        t("sync.autoSyncError"),
        localizeBackendError(err, t, "sync.autoSyncError"),
      );
    } finally {
      setSyncAutoBusy(false);
    }
  }

  async function handleDisconnectSync() {
    setDisconnectBusy(true);
    pollCancelledRef.current = true;
    pollAttemptRef.current += 1;
    try {
      const updated = await api.syncDisconnect();
      onSyncStatusChange(updated);
      setDeviceLogin(null);
      setPollingDeviceLogin(false);
      setSyncFlowError(null);
      showSavedBadge();
      onNotify(
        "success",
        t("sync.disconnectedToastTitle"),
        t("sync.disconnectedToastBody"),
      );
    } catch (err) {
      onNotify(
        "error",
        t("sync.disconnectError"),
        localizeBackendError(err, t, "sync.disconnectError"),
      );
    } finally {
      setDisconnectBusy(false);
    }
  }

  const cardClass = (id: string) =>
    `settings-card ${highlightedId === id ? "is-highlighted" : ""}`;

  const intervalOptions = INTERVAL_OPTIONS.includes(
    settings.checkIntervalMinutes,
  )
    ? INTERVAL_OPTIONS
    : [...INTERVAL_OPTIONS, settings.checkIntervalMinutes].sort(
        (a, b) => a - b,
      );

  return (
    <section className="settings-view anim-rise">
      <header className="settings-header">
        <div className="settings-header-text">
          <h1>{t("settings.title")}</h1>
          <p className="detail-slug">{t("settings.subtitle")}</p>
        </div>

        <div className="settings-header-meta">
          <span
            className={`settings-saved-badge ${savedVisible ? "is-visible" : ""}`}
            role="status"
            aria-live="polite"
          >
            <Check size={13} strokeWidth={2.5} aria-hidden="true" />
            {t("settings.savedBadge")}
          </span>
          {!isMobile && (
            <button
              type="button"
              className="btn btn-ghost btn-sm settings-close-btn"
              onClick={onClose}
              aria-label={t("settings.closeAria")}
            >
              <X size={14} aria-hidden="true" />
              <span>{t("settings.closeLabel")}</span>
              <kbd className="settings-kbd">Esc</kbd>
            </button>
          )}
        </div>
      </header>

      <div className="settings-layout">
        <aside className="settings-nav-column">
          <div className="settings-search-box">
            <Search size={14} aria-hidden="true" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t("settings.searchPlaceholder")}
              aria-label={t("settings.searchAria")}
            />
            {searchQuery && (
              <button
                type="button"
                className="settings-search-clear"
                onClick={() => {
                  setSearchQuery("");
                  searchInputRef.current?.focus();
                }}
                aria-label={t("settings.searchClearAria")}
              >
                <X size={13} aria-hidden="true" />
              </button>
            )}
          </div>

          <div
            ref={navListRef}
            className="settings-nav-list"
            role="tablist"
            aria-label={t("settings.navAria")}
            onKeyDown={handleNavKeyDown}
          >
            {visibleCategories.map((category) => {
              const Icon = category.icon;
              const isActive = !normalizedQuery && activeCategory === category.id;
              const matchCount = matchesByCategory[category.id] ?? 0;

              return (
                <button
                  key={category.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  className={`settings-nav-btn ${isActive ? "active" : ""}`}
                  onClick={() => handleSelectCategory(category.id)}
                >
                  <Icon size={15} aria-hidden="true" />
                  <span className="settings-nav-label">
                    {t(category.labelKey)}
                  </span>
                  {normalizedQuery && matchCount > 0 && (
                    <span className="settings-nav-count mono">{matchCount}</span>
                  )}
                </button>
              );
            })}
          </div>
        </aside>

        <div className="settings-content">
          {error && <p className="alert alert-error">{error}</p>}

          {normalizedQuery ? (
            <div key="search-results" className="settings-category-panel">
              <div className="settings-card">
                <h2>
                  {matchingEntries.length === 1
                    ? t("settings.searchResultsOne")
                    : t("settings.searchResultsMany", {
                        count: matchingEntries.length,
                      })}
                </h2>

                {matchingEntries.length === 0 ? (
                  <div className="settings-search-empty">
                    <p>
                      {t("settings.searchEmpty", { query: searchQuery.trim() })}
                    </p>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        setSearchQuery("");
                        searchInputRef.current?.focus();
                      }}
                    >
                      {t("settings.searchClearBtn")}
                    </button>
                  </div>
                ) : (
                  <div className="settings-search-results">
                    {matchingEntries.map((entry) => {
                      const catMeta = CATEGORIES.find(
                        (c) => c.id === entry.category,
                      );
                      return (
                        <button
                          key={entry.id}
                          type="button"
                          className="settings-search-result"
                          onClick={() => handleJumpToResult(entry)}
                        >
                          <div className="settings-search-result-main">
                            <span className="settings-search-result-head">
                              <strong>{entry.title}</strong>
                              {catMeta && (
                                <span className="badge badge-tag">
                                  {t(catMeta.labelKey)}
                                </span>
                              )}
                            </span>
                            <small>{entry.description}</small>
                          </div>
                          <span className="settings-search-result-action">
                            <span>{t("settings.searchJumpHint")}</span>
                            <ArrowRight size={13} aria-hidden="true" />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div key={activeCategory} className="settings-category-panel">
              {activeCategory === "general" && (
                <>
                  <div id="setting-language" className={cardClass("setting-language")}>
                    <div className="settings-card-title-row">
                      <Globe size={16} aria-hidden="true" />
                      <h2>{t("settings.languageTitle")}</h2>
                    </div>
                    <div className="setting-row">
                      <span className="setting-row-text">
                        <strong>{t("settings.languageTitle")}</strong>
                        <small>{t("settings.languageDesc")}</small>
                      </span>
                      <div className="setting-row-control">
                        <div
                          className="segmented-control"
                          role="radiogroup"
                          aria-label={t("settings.languageAria")}
                        >
                          <button
                            type="button"
                            role="radio"
                            aria-checked={language === "es"}
                            className={`segmented-btn ${language === "es" ? "active" : ""}`}
                            onClick={() => handleLanguageSelect("es")}
                          >
                            Español
                          </button>
                          <button
                            type="button"
                            role="radio"
                            aria-checked={language === "en"}
                            className={`segmented-btn ${language === "en" ? "active" : ""}`}
                            onClick={() => handleLanguageSelect("en")}
                          >
                            English
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div id="setting-startup" className={cardClass("setting-startup")}>
                    <div className="settings-card-title-row">
                      <Home size={16} aria-hidden="true" />
                      <h2>{t("settings.startupTitle")}</h2>
                    </div>
                    <SwitchRow
                      title={t("settings.showHomeOnStartTitle")}
                      description={t("settings.showHomeOnStartDesc")}
                      checked={settings.showHomeOnStart ?? true}
                      onChange={(checked) =>
                        void patchSettings({ showHomeOnStart: checked })
                      }
                    />
                  </div>

                  <div id="setting-downloads" className={cardClass("setting-downloads")}>
                    <h2>
                      {isMobile
                        ? t("settings.androidDownloadsTitle")
                        : t("settings.downloadsTitle")}
                    </h2>
                    {isMobile ? (
                      <>
                        <p className="settings-description">
                          {t("settings.androidDownloadsDesc")}
                        </p>
                        <div className="path-box">
                          <Folder size={15} aria-hidden="true" />
                          <code>{t("settings.androidDownloadsPath")}</code>
                        </div>
                      </>
                    ) : (
                      <>
                        <p className="settings-description">
                          {t("settings.downloadsDescBefore")}
                          <code>&lt;base&gt;/&lt;repo&gt;/</code>
                          {t("settings.downloadsDescMid")}
                          <code>{defaultInstallDir || "Desktop/PortDock_Ports"}</code>.
                        </p>

                        <label className="field">
                          <span>{t("settings.baseDirLabel")}</span>
                          <div className="token-input-row">
                            <input
                              type="text"
                              value={baseInstallDir}
                              onChange={(e) => setBaseInstallDir(e.target.value)}
                              placeholder={defaultInstallDir || "Desktop/PortDock_Ports"}
                            />
                            <button
                              type="button"
                              className="btn btn-secondary"
                              onClick={() => void handleBrowseBaseDir()}
                            >
                              <FolderOpen size={15} aria-hidden="true" />
                              {t("common.browse")}
                            </button>
                            <button
                              type="button"
                              className="btn btn-primary"
                              onClick={() => void handleSaveBaseDir()}
                              disabled={
                                savingBaseDir ||
                                baseInstallDir.trim() ===
                                  (settings.baseInstallDir ?? "").trim()
                              }
                            >
                              <Save size={15} aria-hidden="true" />
                              {savingBaseDir
                                ? t("common.saving")
                                : t("settings.saveBaseDir")}
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-icon"
                              onClick={() => void handleResetBaseDir()}
                              title={t("settings.resetDefaultDir")}
                              aria-label={t("settings.resetDefaultDir")}
                              disabled={!baseInstallDir}
                            >
                              <RotateCcw size={15} aria-hidden="true" />
                            </button>
                          </div>
                        </label>
                      </>
                    )}

                    <SwitchRow
                      title={t("settings.autoExtractTitle")}
                      description={t("settings.autoExtractDesc")}
                      checked={settings.autoExtractZip}
                      onChange={(value) =>
                        void patchSettings({ autoExtractZip: value })
                      }
                    />
                    <SwitchRow
                      title={t("settings.deleteZipTitle")}
                      description={t("settings.deleteZipDesc")}
                      checked={settings.deleteZipAfterExtract}
                      disabled={!settings.autoExtractZip}
                      onChange={(value) =>
                        void patchSettings({ deleteZipAfterExtract: value })
                      }
                    />
                    <SwitchRow
                      title={t("settings.askBeforeDownloadTitle")}
                      description={t("settings.askBeforeDownloadDesc")}
                      checked={!settings.downloadSetupCompleted}
                      onChange={(value) =>
                        void patchSettings({ downloadSetupCompleted: !value })
                      }
                    />

                    {!isMobile && (
                      <>
                        <div className="mc-dirs-section">
                          <h3>{t("settings.mcSectionTitle")}</h3>

                          <label className="field">
                            <span>{t("settings.mcModsDirLabel")}</span>
                            <div className="token-input-row">
                              <input
                                type="text"
                                value={mcModsDir}
                                onChange={(e) => setMcModsDir(e.target.value)}
                                placeholder={
                                  defaultMinecraftDirs.modsDir ||
                                  "%APPDATA%\\.minecraft\\mods"
                                }
                              />
                              <button
                                type="button"
                                className="btn btn-secondary"
                                onClick={() => void handleBrowseMcModsDir()}
                              >
                                <FolderOpen size={15} aria-hidden="true" />
                                {t("common.browse")}
                              </button>
                              <button
                                type="button"
                                className="btn btn-primary"
                                onClick={() => void handleSaveMcModsDir()}
                                disabled={
                                  savingMcModsDir ||
                                  mcModsDir.trim() ===
                                    (settings.minecraftModsDir ?? "").trim()
                                }
                              >
                                <Save size={15} aria-hidden="true" />
                                {savingMcModsDir
                                  ? t("common.saving")
                                  : t("settings.saveBaseDir")}
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost btn-icon"
                                onClick={() => void handleResetMcModsDir()}
                                title={t("settings.mcModsDirReset")}
                                aria-label={t("settings.mcModsDirReset")}
                                disabled={!mcModsDir}
                              >
                                <RotateCcw size={15} aria-hidden="true" />
                              </button>
                            </div>
                          </label>

                          <label className="field">
                            <span>{t("settings.mcModpacksDirLabel")}</span>
                            <div className="token-input-row">
                              <input
                                type="text"
                                value={mcModpacksDir}
                                onChange={(e) => setMcModpacksDir(e.target.value)}
                                placeholder={
                                  defaultMinecraftDirs.modpacksDir ||
                                  "Desktop/PortDock_Ports/Modpacks"
                                }
                              />
                              <button
                                type="button"
                                className="btn btn-secondary"
                                onClick={() => void handleBrowseMcModpacksDir()}
                              >
                                <FolderOpen size={15} aria-hidden="true" />
                                {t("common.browse")}
                              </button>
                              <button
                                type="button"
                                className="btn btn-primary"
                                onClick={() => void handleSaveMcModpacksDir()}
                                disabled={
                                  savingMcModpacksDir ||
                                  mcModpacksDir.trim() ===
                                    (settings.minecraftModpacksDir ?? "").trim()
                                }
                              >
                                <Save size={15} aria-hidden="true" />
                                {savingMcModpacksDir
                                  ? t("common.saving")
                                  : t("settings.saveBaseDir")}
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost btn-icon"
                                onClick={() => void handleResetMcModpacksDir()}
                                title={t("settings.mcModpacksDirReset")}
                                aria-label={t("settings.mcModpacksDirReset")}
                                disabled={!mcModpacksDir}
                              >
                                <RotateCcw size={15} aria-hidden="true" />
                              </button>
                            </div>
                            <small className="field-hint">
                              {t("settings.mcModpacksDirHint")}
                            </small>
                          </label>
                        </div>

                        <div className="repo-dir-section">
                          <h3>{t("settings.customDirsTitle")}</h3>
                          <p className="field-hint">{t("settings.customDirsDesc")}</p>
                          {repositories.length === 0 ? (
                            <p className="field-hint">
                              {t("settings.customDirsEmpty")}
                            </p>
                          ) : (
                            <div className="repo-dir-list">
                              {repositories.map((repo) => {
                                const effectiveBase =
                                  settings.baseInstallDir?.trim() ||
                                  defaultInstallDir ||
                                  "Desktop/PortDock_Ports";
                                const sep = effectiveBase.includes("\\") ? "\\" : "/";
                                const displayPath =
                                  repo.customInstallDir ??
                                  `${effectiveBase}${effectiveBase.endsWith(sep) ? "" : sep}${repo.repo}`;
                                return (
                                  <div key={repo.id} className="repo-dir-row">
                                    <div className="repo-dir-info">
                                      <div className="repo-dir-title">
                                        <strong>{repo.alias}</strong>
                                        <span className="field-hint">
                                          {repo.owner}/{repo.repo}
                                        </span>
                                        {repo.customInstallDir && (
                                          <span className="badge badge-latest">
                                            {t("settings.customDirBadge")}
                                          </span>
                                        )}
                                      </div>
                                      <code className="repo-dir-path" title={displayPath}>
                                        {displayPath}
                                      </code>
                                    </div>
                                    <div className="repo-dir-actions">
                                      <button
                                        type="button"
                                        className="btn btn-secondary btn-sm"
                                        onClick={() => void handlePickRepoDir(repo)}
                                      >
                                        <FolderOpen size={14} aria-hidden="true" />
                                        {t("common.browse")}
                                      </button>
                                      <button
                                        type="button"
                                        className="btn btn-ghost btn-icon"
                                        onClick={() => void handleResetRepoDir(repo)}
                                        title={t("settings.useBaseDir")}
                                        aria-label={t("settings.restoreBaseDirAria", {
                                          alias: repo.alias,
                                        })}
                                        disabled={!repo.customInstallDir}
                                      >
                                        <RotateCcw size={14} aria-hidden="true" />
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </>
                    )}
                  </div>

                  <div id="setting-onboarding" className={cardClass("setting-onboarding")}>
                    <div className="setting-row">
                      <span className="setting-row-text">
                        <strong>{t("settings.onboardingTitle")}</strong>
                        <small>{t("settings.onboardingDesc")}</small>
                      </span>
                      <div className="setting-row-control">
                        <button
                          type="button"
                          className="btn btn-secondary"
                          onClick={onReopenOnboarding}
                        >
                          <Sparkles size={14} aria-hidden="true" />
                          {t("settings.onboardingReopenBtn")}
                        </button>
                      </div>
                    </div>
                  </div>
                </>
              )}

              {activeCategory === "account" && (
                <div
                  id="setting-account-sync"
                  className={cardClass("setting-account-sync")}
                >
                  <div className="settings-card-title-row sync-card-header">
                    <Cloud size={16} aria-hidden="true" />
                    <h2>{t("sync.title")}</h2>
                    <span className="sync-optional-badge">
                      {t("sync.optionalBadge")}
                    </span>
                  </div>

                  <p className="settings-description">{t("sync.desc")}</p>
                  <p className="sync-privacy-note">{t("sync.privacyNote")}</p>

                  {syncStatus?.connected && syncStatus.account ? (
                    <>
                      <div className="sync-account-card">
                        <div className="sync-account-identity">
                          {syncStatus.account.avatar_url && !avatarLoadError ? (
                            <img
                              src={syncStatus.account.avatar_url}
                              alt={`@${syncStatus.account.login}`}
                              className="sync-avatar"
                              width={44}
                              height={44}
                              onError={() => setAvatarLoadError(true)}
                            />
                          ) : (
                            <span
                              className="sync-avatar sync-avatar-fallback"
                              aria-hidden="true"
                            >
                              <User size={20} />
                            </span>
                          )}
                          <div className="sync-account-meta">
                            <div className="sync-account-handle-row">
                              <strong className="sync-account-login mono">
                                @{syncStatus.account.login}
                              </strong>
                              {syncStatus.account.name &&
                                syncStatus.account.name.trim() !==
                                  syncStatus.account.login && (
                                  <span className="sync-account-name">
                                    {syncStatus.account.name}
                                  </span>
                                )}
                            </div>
                            <span className="sync-last-synced">
                              {t("sync.lastSyncedLabel")}{" "}
                              <span className="mono">
                                {syncStatus.last_synced_at
                                  ? formatDate(syncStatus.last_synced_at)
                                  : t("sync.neverSynced")}
                              </span>
                            </span>
                          </div>
                        </div>

                        <div className="sync-account-actions">
                          <button
                            type="button"
                            className="btn btn-primary"
                            onClick={() => void onSyncNow()}
                            disabled={isSyncing || disconnectBusy}
                          >
                            <RefreshCw
                              size={15}
                              className={isSyncing ? "spin" : ""}
                              aria-hidden="true"
                            />
                            {isSyncing
                              ? t("sync.syncingBtn")
                              : t("sync.syncNowBtn")}
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary"
                            onClick={() => void handleDisconnectSync()}
                            disabled={disconnectBusy || isSyncing}
                          >
                            <LogOut size={15} aria-hidden="true" />
                            {disconnectBusy
                              ? t("sync.disconnectingBtn")
                              : t("sync.disconnectBtn")}
                          </button>
                        </div>
                      </div>

                      <div className="settings-divider" />

                      <SwitchRow
                        title={t("sync.autoSyncTitle")}
                        description={t("sync.autoSyncDesc")}
                        checked={syncStatus.auto_sync}
                        disabled={syncAutoBusy || disconnectBusy}
                        onChange={(enabled) =>
                          void handleToggleAutoSync(enabled)
                        }
                      />
                    </>
                  ) : (
                    <>
                      {!deviceLogin && (
                        <div className="sync-disconnected-actions">
                          <button
                            type="button"
                            className="btn btn-primary"
                            onClick={() => void handleStartGitHubSyncLogin()}
                            disabled={startingDeviceLogin}
                          >
                            {startingDeviceLogin ? (
                              <Loader2
                                size={15}
                                className="spin"
                                aria-hidden="true"
                              />
                            ) : (
                              <LogIn size={15} aria-hidden="true" />
                            )}
                            {startingDeviceLogin
                              ? t("sync.startingBtn")
                              : t("sync.connectBtn")}
                          </button>
                        </div>
                      )}

                      {deviceLogin && (
                        <div className="sync-device-card">
                          <div className="sync-device-text">
                            <strong>{t("sync.deviceStepTitle")}</strong>
                            <p>{t("sync.deviceStepDesc")}</p>
                          </div>

                          <div className="sync-code-block">
                            <span className="sync-code-label">
                              {t("sync.codeLabel")}
                            </span>
                            <div className="sync-code-row">
                              <code className="sync-user-code mono">
                                {deviceLogin.user_code}
                              </code>
                              <button
                                type="button"
                                className="btn btn-secondary"
                                onClick={() =>
                                  void handleCopyDeviceCode(
                                    deviceLogin.user_code,
                                  )
                                }
                                aria-label={t("sync.copyAria")}
                              >
                                {codeCopied ? (
                                  <Check size={15} aria-hidden="true" />
                                ) : (
                                  <Copy size={15} aria-hidden="true" />
                                )}
                                {codeCopied
                                  ? t("sync.copiedBtn")
                                  : t("sync.copyBtn")}
                              </button>
                            </div>
                          </div>

                          <div className="sync-device-actions">
                            <button
                              type="button"
                              className="btn btn-primary"
                              onClick={() =>
                                void api.openExternalUrl(
                                  deviceLogin.verification_uri,
                                )
                              }
                            >
                              <ExternalLink size={15} aria-hidden="true" />
                              {t("sync.openDeviceBtn")}
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary"
                              disabled={checkingDeviceNow}
                              onClick={() =>
                                void runDeviceCheckRef.current?.(true)
                              }
                            >
                              <RefreshCw
                                size={14}
                                className={checkingDeviceNow ? "spin" : ""}
                                aria-hidden="true"
                              />
                              {checkingDeviceNow
                                ? t("sync.checkingNowBtn")
                                : t("sync.checkNowBtn")}
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary"
                              onClick={() => void handleCancelDeviceLogin()}
                            >
                              {t("sync.cancelBtn")}
                            </button>
                          </div>

                          {pollingDeviceLogin && (
                            <div
                              className="sync-device-waiting"
                              role="status"
                              aria-live="polite"
                            >
                              <Loader2
                                size={14}
                                className="spin"
                                aria-hidden="true"
                              />
                              <span>{t("sync.waitingLabel")}</span>
                            </div>
                          )}
                        </div>
                      )}

                      {syncFlowError && (
                        <div className="sync-error-box">
                          <p className="alert alert-error">{syncFlowError}</p>
                          {!deviceLogin && (
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => void handleStartGitHubSyncLogin()}
                              disabled={startingDeviceLogin}
                            >
                              <RefreshCw size={14} aria-hidden="true" />
                              {t("sync.retryBtn")}
                            </button>
                          )}
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}

              {activeCategory === "appearance" && (
                <div id="setting-appearance" className={highlightedId === "setting-appearance" ? "is-highlighted-wrap" : ""}>
                  <AppearancePanel
                    appearance={settings.appearance}
                    onChange={handleAppearanceUpdate}
                  />
                </div>
              )}

              {activeCategory === "background" && (
                <>
                  <div id="setting-tray" className={cardClass("setting-tray")}>
                    <h2>{t("settings.trayGroupTitle")}</h2>
                    <p className="settings-description">
                      {t("settings.trayDesc")}
                    </p>

                    <SwitchRow
                      title={t("settings.closeToTrayTitle")}
                      description={t("settings.closeToTrayDesc")}
                      checked={settings.closeToTray}
                      onChange={(value) =>
                        void patchSettings({ closeToTray: value })
                      }
                    />
                    <SwitchRow
                      title={t("settings.minimizeToTrayTitle")}
                      description={t("settings.minimizeToTrayDesc")}
                      checked={settings.minimizeToTray}
                      onChange={(value) =>
                        void patchSettings({ minimizeToTray: value })
                      }
                    />
                    <SwitchRow
                      title={t("settings.autostartTitle")}
                      description={t("settings.autostartDesc")}
                      checked={autostart}
                      disabled={autostartBusy}
                      onChange={(value) => void handleAutostart(value)}
                    />
                  </div>

                  <div id="setting-updates" className={cardClass("setting-updates")}>
                    <h2>{t("settings.updatesGroupTitle")}</h2>
                    <SwitchRow
                      title={t("settings.bgCheckTitle")}
                      description={t("settings.bgCheckDesc")}
                      checked={settings.backgroundCheckEnabled}
                      onChange={(value) =>
                        void patchSettings({ backgroundCheckEnabled: value })
                      }
                    />
                    <label className="switch-row">
                      <span className="switch-text">
                        <strong>{t("settings.intervalTitle")}</strong>
                        <small>{t("settings.intervalDesc")}</small>
                      </span>
                      <span className="inline-field">
                        <select
                          value={settings.checkIntervalMinutes}
                          disabled={!settings.backgroundCheckEnabled}
                          onChange={(e) =>
                            void patchSettings({
                              checkIntervalMinutes: Number(e.target.value),
                            })
                          }
                        >
                          {intervalOptions.map((minutes) => (
                            <option key={minutes} value={minutes}>
                              {formatInterval(minutes)}
                            </option>
                          ))}
                        </select>
                      </span>
                    </label>
                    <SwitchRow
                      title={t("settings.notificationsTitle")}
                      description={t("settings.notificationsDesc")}
                      checked={settings.notificationsEnabled}
                      onChange={(value) =>
                        void patchSettings({ notificationsEnabled: value })
                      }
                    />
                  </div>
                </>
              )}

              {activeCategory === "security" && (
                <>
                  <div id="setting-checksum" className={cardClass("setting-checksum")}>
                    <div className="settings-card-title-row">
                      <ShieldCheck size={16} aria-hidden="true" />
                      <h2>{t("settings.sha256Title")}</h2>
                    </div>
                    <SwitchRow
                      title={t("settings.verifySha256Title")}
                      description={t("settings.verifySha256Desc")}
                      checked={settings.verifySha256}
                      onChange={(value) =>
                        void patchSettings({ verifySha256: value })
                      }
                    />
                  </div>

                  <div id="setting-virustotal" className={cardClass("setting-virustotal")}>
                    <div className="settings-card-title-row">
                      <Shield size={16} aria-hidden="true" />
                      <h2>{t("settings.vtTitle")}</h2>
                    </div>
                    <p className="settings-description">
                      {t("settings.vtDescBefore")}
                      <strong>{t("settings.vtDescLimit")}</strong>
                      {t("settings.vtDescMid")}
                      <code>x-apikey</code>.{" "}
                      <button
                        type="button"
                        className="vt-external-link"
                        onClick={() =>
                          void api.openExternalUrl(VIRUSTOTAL_API_KEY_URL)
                        }
                      >
                        {t("settings.vtGetFreeKey")}
                        <ExternalLink size={12} aria-hidden="true" />
                      </button>
                    </p>

                    <label className="field">
                      <span>{t("settings.vtKeyLabel")}</span>
                      <div className="token-input-row">
                        <input
                          type={showVtKey ? "text" : "password"}
                          value={vtApiKey}
                          onChange={(e) => setVtApiKey(e.target.value)}
                          placeholder={t("settings.vtKeyPlaceholder")}
                          autoComplete="off"
                        />
                        <button
                          type="button"
                          className="btn btn-secondary btn-icon"
                          onClick={() => setShowVtKey((prev) => !prev)}
                          aria-label={
                            showVtKey
                              ? t("settings.hideKey")
                              : t("settings.showKey")
                          }
                        >
                          {showVtKey ? (
                            <EyeOff size={15} aria-hidden="true" />
                          ) : (
                            <Eye size={15} aria-hidden="true" />
                          )}
                        </button>
                      </div>
                    </label>

                    <div className="settings-actions">
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => void handleSaveVtKey()}
                        disabled={vtSaving}
                      >
                        <Save size={15} aria-hidden="true" />
                        {vtSaving ? t("common.saving") : t("common.save")}
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => void handleClearVtKey()}
                        disabled={vtSaving || !vtApiKey}
                      >
                        <Trash2 size={15} aria-hidden="true" />
                        {t("common.clear")}
                      </button>
                    </div>

                    <div className="settings-divider" />

                    <div className="setting-row">
                      <span className="setting-row-text">
                        <strong>{t("settings.vtCacheTitle")}</strong>
                        <small>{t("settings.vtCacheDesc")}</small>
                      </span>
                      <div className="setting-row-control">
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => void handleClearVtCache()}
                          disabled={vtClearingCache}
                        >
                          <Trash2 size={14} aria-hidden="true" />
                          {t("settings.vtClearCacheBtn")}
                        </button>
                      </div>
                    </div>
                  </div>

                  <div id="setting-pat" className={cardClass("setting-pat")}>
                    <div className="settings-card-title-row">
                      <KeyRound size={16} aria-hidden="true" />
                      <h2>{t("settings.tokensTitle")}</h2>
                    </div>
                    <p className="settings-description">
                      {t("settings.tokensDesc")}
                    </p>

                    <div className="provider-tokens-list">
                      {PROVIDER_TOKEN_ROWS.map((row) => {
                        const label = t(row.labelKey);
                        const draft = providerDrafts[row.key];
                        const isRevealed = showProviderToken[row.key];
                        const isBusy = savingProviderToken === row.key;
                        const persistedValue =
                          settings.providerTokens?.[row.key] ?? "";
                        const isDirty = draft.trim() !== persistedValue.trim();

                        return (
                          <div key={row.key} className="field">
                            <span>{label}</span>
                            <div className="token-input-row">
                              <input
                                type={isRevealed ? "text" : "password"}
                                value={draft}
                                onChange={(e) =>
                                  setProviderDrafts((prev) => ({
                                    ...prev,
                                    [row.key]: e.target.value,
                                  }))
                                }
                                placeholder={t(row.placeholderKey)}
                                autoComplete="off"
                                aria-label={label}
                              />
                              <button
                                type="button"
                                className="btn btn-secondary btn-icon"
                                onClick={() =>
                                  setShowProviderToken((prev) => ({
                                    ...prev,
                                    [row.key]: !prev[row.key],
                                  }))
                                }
                                aria-label={
                                  isRevealed
                                    ? t("settings.tokensHideAria", {
                                        name: label,
                                      })
                                    : t("settings.tokensShowAria", {
                                        name: label,
                                      })
                                }
                              >
                                {isRevealed ? (
                                  <EyeOff size={15} aria-hidden="true" />
                                ) : (
                                  <Eye size={15} aria-hidden="true" />
                                )}
                              </button>
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                onClick={() =>
                                  void handleSaveProviderToken(row.key)
                                }
                                disabled={isBusy || !isDirty}
                              >
                                <Save size={14} aria-hidden="true" />
                                {isBusy ? t("common.saving") : t("common.save")}
                              </button>
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={() =>
                                  void handleClearProviderToken(row.key)
                                }
                                disabled={isBusy || (!draft && !persistedValue)}
                              >
                                <Trash2 size={14} aria-hidden="true" />
                                {t("common.clear")}
                              </button>
                            </div>
                            {row.hintKey && (
                              <small className="field-hint">
                                {t(row.hintKey)}
                              </small>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    <div className="settings-divider" />

                    <div className="custom-hosts-section">
                      <h3>{t("settings.customHostsTitle")}</h3>
                      <p className="field-hint">
                        {t("settings.customHostsDesc")}
                      </p>

                      <form
                        className="custom-host-add-row"
                        onSubmit={handleAddCustomHost}
                      >
                        <input
                          type="text"
                          value={newCustomHost}
                          onChange={(e) => {
                            setNewCustomHost(e.target.value);
                            if (customHostError) setCustomHostError(null);
                          }}
                          placeholder={t("settings.customHostsDomainPlaceholder")}
                          aria-label={t("settings.customHostsDomainLabel")}
                          autoComplete="off"
                          className="custom-host-domain-input"
                        />
                        <input
                          type={showNewCustomToken ? "text" : "password"}
                          value={newCustomToken}
                          onChange={(e) => {
                            setNewCustomToken(e.target.value);
                            if (customHostError) setCustomHostError(null);
                          }}
                          placeholder={t("settings.customHostsTokenPlaceholder")}
                          aria-label={t("settings.customHostsTokenLabel")}
                          autoComplete="off"
                          className="custom-host-token-input"
                        />
                        <button
                          type="button"
                          className="btn btn-secondary btn-icon"
                          onClick={() =>
                            setShowNewCustomToken((prev) => !prev)
                          }
                          aria-label={
                            showNewCustomToken
                              ? t("settings.hideToken")
                              : t("settings.showToken")
                          }
                        >
                          {showNewCustomToken ? (
                            <EyeOff size={15} aria-hidden="true" />
                          ) : (
                            <Eye size={15} aria-hidden="true" />
                          )}
                        </button>
                        <button
                          type="submit"
                          className="btn btn-secondary btn-sm"
                          disabled={savingCustomHost}
                        >
                          <Plus size={14} aria-hidden="true" />
                          {t("settings.customHostsAddBtn")}
                        </button>
                      </form>

                      {customHostError && (
                        <p className="alert alert-error">{customHostError}</p>
                      )}

                      {Object.keys(settings.customHostTokens ?? {}).length ===
                      0 ? (
                        <p className="field-hint">
                          {t("settings.customHostsEmpty")}
                        </p>
                      ) : (
                        <div className="custom-host-list">
                          {Object.entries(settings.customHostTokens ?? {})
                            .sort(([a], [b]) => a.localeCompare(b))
                            .map(([host, hostToken]) => {
                              const isRevealed = Boolean(
                                revealedCustomHosts[host],
                              );
                              return (
                                <div key={host} className="custom-host-row">
                                  <div className="custom-host-meta">
                                    <code className="custom-host-name">
                                      {host}
                                    </code>
                                    <span className="custom-host-token mono">
                                      {isRevealed ? hostToken : "••••••••••••"}
                                    </span>
                                  </div>
                                  <div className="custom-host-actions">
                                    <button
                                      type="button"
                                      className="btn btn-ghost btn-icon"
                                      onClick={() =>
                                        setRevealedCustomHosts((prev) => ({
                                          ...prev,
                                          [host]: !prev[host],
                                        }))
                                      }
                                      aria-label={
                                        isRevealed
                                          ? t("settings.tokensHideAria", {
                                              name: host,
                                            })
                                          : t("settings.tokensShowAria", {
                                              name: host,
                                            })
                                      }
                                    >
                                      {isRevealed ? (
                                        <EyeOff size={14} aria-hidden="true" />
                                      ) : (
                                        <Eye size={14} aria-hidden="true" />
                                      )}
                                    </button>
                                    <button
                                      type="button"
                                      className="btn btn-ghost btn-icon"
                                      onClick={() =>
                                        void handleRemoveCustomHost(host)
                                      }
                                      disabled={savingCustomHost}
                                      aria-label={t(
                                        "settings.customHostsRemoveAria",
                                        { host },
                                      )}
                                    >
                                      <Trash2 size={14} aria-hidden="true" />
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                        </div>
                      )}
                    </div>
                  </div>
                </>
              )}

              {activeCategory === "about" && (
                <>
                  <div id="setting-about" className={cardClass("setting-about")}>
                    <div className="settings-about-hero">
                      <img
                        src={portdockLogo}
                        alt="PortDock"
                        width={44}
                        height={44}
                        className="settings-about-logo"
                      />
                      <div className="settings-about-info">
                        <div className="settings-about-title-row">
                          <h2>{t("settings.aboutTitle")}</h2>
                          <span className="settings-version-badge mono">
                            v{appVersion}
                          </span>
                        </div>
                        <p className="settings-description">
                          {t("settings.aboutDescription")}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div id="setting-data-dir" className={cardClass("setting-data-dir")}>
                    <div className="setting-row">
                      <span className="setting-row-text">
                        <strong>{t("settings.dataDirTitle")}</strong>
                        <small>
                          {t("settings.dataDirDescBefore")}
                          <code>portdock_state.json</code>
                          {t("settings.dataDirDescAfter")}
                        </small>
                      </span>
                      {!isMobile && (
                        <div className="setting-row-control">
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => void handleOpenConfigDir()}
                          >
                            <FolderOpen size={14} aria-hidden="true" />
                            {t("settings.aboutOpenConfigDir")}
                          </button>
                        </div>
                      )}
                    </div>
                    <div className="path-box">
                      <Folder size={15} aria-hidden="true" />
                      <code>{dataDirPath || t("settings.resolvingPath")}</code>
                    </div>
                  </div>

                  <div id="setting-privacy" className={cardClass("setting-privacy")}>
                    <div className="setting-row">
                      <span className="setting-row-text">
                        <strong>{t("settings.aboutPrivacyTitle")}</strong>
                        <small>{t("settings.aboutPrivacyDesc")}</small>
                      </span>
                      <div className="setting-row-control">
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() =>
                            void api.openExternalUrl(PRIVACY_POLICY_URL)
                          }
                        >
                          {t("settings.aboutPrivacyLink")}
                          <ExternalLink size={13} aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
