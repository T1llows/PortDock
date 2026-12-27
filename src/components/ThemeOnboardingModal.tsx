import { useEffect, useState } from "react";
import { ArrowLeft, Check, Globe, Sparkles, X } from "lucide-react";
import { useExitTransition } from "../hooks/useExitTransition";
import { useI18n, type Language, type TranslationKey } from "../i18n";
import { THEME_PRESETS } from "../theme/presets";

interface ThemeOnboardingModalProps {
  selectedLanguage: Language;
  selectedPresetId: string;
  onSelectLanguage: (lang: Language) => void;
  onSelectPreset: (presetId: string) => void;
  onConfirm: () => Promise<void> | void;
  onClose?: () => void;
}

const PRESET_TAGLINE_KEYS: Record<string, TranslationKey> = {
  carbon: "theme.carbon.tagline",
  neon: "theme.neon.tagline",
  emerald: "theme.emerald.tagline",
  slate: "theme.slate.tagline",
};

const LANGUAGE_OPTIONS: Array<{
  id: Language;
  code: string;
  nameKey: TranslationKey;
  subKey: TranslationKey;
}> = [
  {
    id: "es",
    code: "ES",
    nameKey: "onboarding.langEsName",
    subKey: "onboarding.langEsSub",
  },
  {
    id: "en",
    code: "EN",
    nameKey: "onboarding.langEnName",
    subKey: "onboarding.langEnSub",
  },
];

export function ThemeOnboardingModal({
  selectedLanguage,
  selectedPresetId,
  onSelectLanguage,
  onSelectPreset,
  onConfirm,
  onClose,
}: ThemeOnboardingModalProps) {
  const { t } = useI18n();
  const [step, setStep] = useState<1 | 2>(1);
  const [saving, setSaving] = useState(false);
  const { closing, requestClose } = useExitTransition(() => {
    onClose?.();
  });

  useEffect(() => {
    if (!onClose) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !saving) {
        e.preventDefault();
        requestClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, requestClose, saving]);

  async function handleConfirm() {
    if (saving) return;
    setSaving(true);
    try {
      await onConfirm();
      requestClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className={`modal-backdrop ${closing ? "is-closing" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-modal-title"
    >
      <div className="modal modal-onboarding">
        <div className="modal-header">
          <div className="onboarding-title-row">
            {step === 1 ? (
              <Globe size={20} className="onboarding-icon" aria-hidden="true" />
            ) : (
              <Sparkles
                size={20}
                className="onboarding-icon"
                aria-hidden="true"
              />
            )}
            <h2 id="onboarding-modal-title">
              {step === 1
                ? t("onboarding.languageTitle")
                : t("onboarding.themeTitle")}
            </h2>
          </div>
          <div className="modal-header-actions">
            <span className="onboarding-step-indicator" aria-live="polite">
              {t("onboarding.stepLabel", { step })}
            </span>
            {onClose && (
              <button
                type="button"
                className="btn btn-ghost btn-icon btn-sm"
                onClick={() => requestClose()}
                disabled={saving}
                aria-label={t("common.close")}
              >
                <X size={15} />
              </button>
            )}
          </div>
        </div>

        {step === 1 ? (
          <div key="step-language" className="onboarding-step-content">
            <p className="onboarding-intro">{t("onboarding.languageIntro")}</p>

            <div
              className="language-grid"
              role="radiogroup"
              aria-label={t("settings.languageAria")}
            >
              {LANGUAGE_OPTIONS.map((option) => {
                const selected = selectedLanguage === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    className={`language-card ${selected ? "selected" : ""}`}
                    onClick={() => onSelectLanguage(option.id)}
                  >
                    <span className="theme-check" aria-hidden="true">
                      <Check size={13} strokeWidth={3} />
                    </span>
                    <span className="language-card-code" aria-hidden="true">
                      {option.code}
                    </span>
                    <div className="language-card-info">
                      <strong>{t(option.nameKey)}</strong>
                      <span>{t(option.subKey)}</span>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="onboarding-footer">
              <p className="onboarding-hint">{t("onboarding.languageHint")}</p>
              <div className="onboarding-footer-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => setStep(2)}
                >
                  {t("common.continue")}
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div key="step-theme" className="onboarding-step-content">
            <p className="onboarding-intro">{t("onboarding.themeIntro")}</p>

            <div
              className="appearance-grid"
              role="radiogroup"
              aria-label={t("onboarding.themeGroupAria")}
            >
              {THEME_PRESETS.map((preset) => {
                const selected = selectedPresetId === preset.id;
                const taglineKey = PRESET_TAGLINE_KEYS[preset.id];
                return (
                  <button
                    key={preset.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    data-theme={preset.id}
                    className={`theme-card ${selected ? "selected" : ""}`}
                    onClick={() => onSelectPreset(preset.id)}
                  >
                    <span className="theme-check" aria-hidden="true">
                      <Check size={13} strokeWidth={3} />
                    </span>
                    <div className="theme-card-preview" aria-hidden="true">
                      <div className="theme-preview-side">
                        <span />
                        <span />
                        <span />
                      </div>
                      <div className="theme-preview-main">
                        <div className="theme-preview-bar" />
                        <div className="theme-preview-chips">
                          <span />
                          <span />
                          <span />
                        </div>
                      </div>
                    </div>
                    <div className="theme-card-info">
                      <strong>{preset.name}</strong>
                      <span>
                        {taglineKey ? t(taglineKey) : preset.tagline}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="onboarding-footer">
              <p className="onboarding-hint">
                {t("onboarding.themeHintBefore")}
                <strong>{t("onboarding.themeHintStrong")}</strong>.
              </p>
              <div className="onboarding-footer-actions">
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={saving}
                  onClick={() => setStep(1)}
                >
                  <ArrowLeft size={14} />
                  {t("common.back")}
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={saving}
                  onClick={() => void handleConfirm()}
                >
                  {saving ? t("common.saving") : t("common.getStarted")}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
