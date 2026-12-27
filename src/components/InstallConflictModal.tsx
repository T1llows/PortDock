import { Archive, RefreshCw, X } from "lucide-react";
import { useExitTransition } from "../hooks/useExitTransition";
import { useI18n } from "../i18n";
import type { InstallStrategy } from "../types";

interface InstallConflictModalProps {
  repoAlias: string;
  assetName: string;
  releaseTag: string;
  installPath: string;
  currentVersion: string | null;
  onSelect: (strategy: InstallStrategy) => void;
  onClose: () => void;
}

export function InstallConflictModal({
  repoAlias,
  assetName,
  releaseTag,
  installPath,
  currentVersion,
  onSelect,
  onClose,
}: InstallConflictModalProps) {
  const { t } = useI18n();
  const { closing, requestClose } = useExitTransition(onClose);

  return (
    <div
      className={`modal-backdrop ${closing ? "is-closing" : ""}`}
      role="dialog"
      aria-modal="true"
    >
      <div className="modal modal-wide">
        <div className="modal-header">
          <h2>{t("conflict.title")}</h2>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={() => requestClose()}
            aria-label={t("common.close")}
          >
            <X size={16} />
          </button>
        </div>

        <p className="settings-description">
          {t("conflict.introBefore")}
          <strong>{repoAlias}</strong>
          {currentVersion ? ` (${currentVersion})` : ""}
          {t("conflict.introBeforeInstall")}
          <strong>{releaseTag}</strong> (<code>{assetName}</code>).
        </p>

        <div className="path-box">
          <code>{installPath}</code>
        </div>

        <div className="conflict-options">
          <button
            type="button"
            className="conflict-option-btn"
            onClick={() => requestClose(() => onSelect("replace"))}
          >
            <RefreshCw size={18} />
            <div>
              <strong>{t("conflict.replaceTitle")}</strong>
              <span>{t("conflict.replaceDesc")}</span>
            </div>
          </button>

          <button
            type="button"
            className="conflict-option-btn conflict-option-accent"
            onClick={() => requestClose(() => onSelect("backup"))}
          >
            <Archive size={18} />
            <div>
              <strong>{t("conflict.backupTitle")}</strong>
              <span>
                {t("conflict.backupDescBefore")}
                <code>_backups/&lt;repo&gt;_&lt;version&gt;_&lt;date&gt;/</code>
                {t("conflict.backupDescAfter")}
              </span>
            </div>
          </button>
        </div>

        <div className="modal-actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => requestClose()}
          >
            {t("common.cancel")}
          </button>
        </div>
      </div>
    </div>
  );
}
