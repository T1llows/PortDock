import { useState } from "react";
import { AlertTriangle, ShieldAlert, Trash2, X } from "lucide-react";
import { useExitTransition } from "../hooks/useExitTransition";
import { useI18n } from "../i18n";
import type { ChecksumAlgorithm } from "../types";

interface ChecksumMismatchModalProps {
  repoAlias: string;
  assetName: string;
  releaseTag: string;
  expected: string;
  actual: string;
  algorithm?: ChecksumAlgorithm | null;
  onDiscard: () => Promise<void>;
  onContinue: () => Promise<void>;
}

export function ChecksumMismatchModal({
  repoAlias,
  assetName,
  releaseTag,
  expected,
  actual,
  algorithm = null,
  onDiscard,
  onContinue,
}: ChecksumMismatchModalProps) {
  const { t } = useI18n();
  const algoLabel = algorithm === "sha512" ? "SHA-512" : "SHA-256";
  const [busyAction, setBusyAction] = useState<"discard" | "continue" | null>(
    null,
  );
  const { closing, requestClose } = useExitTransition(() => {
    if (!busyAction) {
      void onDiscard();
    }
  });

  async function handleDiscard() {
    if (busyAction) return;
    setBusyAction("discard");
    try {
      await onDiscard();
    } finally {
      setBusyAction(null);
    }
  }

  async function handleContinue() {
    if (busyAction) return;
    setBusyAction("continue");
    try {
      await onContinue();
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <div
      className={`modal-backdrop ${closing ? "is-closing" : ""}`}
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="checksum-mismatch-title"
    >
      <div className="modal modal-wide checksum-mismatch-modal">
        <div className="modal-header">
          <div className="checksum-mismatch-heading">
            <span className="checksum-mismatch-icon" aria-hidden="true">
              <ShieldAlert size={18} />
            </span>
            <h2 id="checksum-mismatch-title">{t("checksum.mismatchTitle")}</h2>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            disabled={busyAction !== null}
            onClick={() => requestClose()}
            aria-label={t("common.close")}
          >
            <X size={16} />
          </button>
        </div>

        <p className="settings-description">{t("checksum.mismatchSubtitle")}</p>

        <div className="checksum-mismatch-meta">
          <span className="checksum-mismatch-label">
            {t("checksum.mismatchFileLabel")}
          </span>
          <div className="checksum-mismatch-file">
            <strong>{repoAlias}</strong>
            <span className="badge badge-tag">{releaseTag}</span>
            <code className="inline-code">{assetName}</code>
          </div>
        </div>

        <div className="checksum-compare-grid">
          <div className="checksum-hash-box is-expected">
            <span className="checksum-hash-label">
              {algorithm === "sha512"
                ? t("checksum.mismatchExpectedLabel").replace("SHA-256", algoLabel)
                : t("checksum.mismatchExpectedLabel")}
            </span>
            <code className="mono">{expected}</code>
          </div>

          <div className="checksum-hash-box is-actual">
            <span className="checksum-hash-label">
              {algorithm === "sha512"
                ? t("checksum.mismatchActualLabel").replace("SHA-256", algoLabel)
                : t("checksum.mismatchActualLabel")}
            </span>
            <code className="mono">{actual}</code>
          </div>
        </div>

        <div className="checksum-warning-note">
          <AlertTriangle size={15} aria-hidden="true" />
          <span>{t("checksum.mismatchWarningNote")}</span>
        </div>

        <div className="modal-actions checksum-mismatch-actions">
          <button
            type="button"
            className="btn btn-secondary"
            disabled={busyAction !== null}
            onClick={() => void handleContinue()}
          >
            {busyAction === "continue"
              ? t("checksum.continuing")
              : t("checksum.continueAnyway")}
          </button>
          <button
            type="button"
            className="btn btn-danger"
            disabled={busyAction !== null}
            onClick={() => void handleDiscard()}
          >
            <Trash2 size={14} aria-hidden="true" />
            {busyAction === "discard"
              ? t("checksum.deletingFile")
              : t("checksum.deleteFile")}
          </button>
        </div>
      </div>
    </div>
  );
}
