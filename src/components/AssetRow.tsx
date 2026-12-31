import { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  RotateCw,
  Settings,
  Shield,
  ShieldAlert,
  ShieldCheck,
  X,
} from "lucide-react";
import { useI18n } from "../i18n";
import type {
  AssetInfo,
  ChecksumVerification,
  VirusTotalErrorCode,
  VirusTotalScanResult,
} from "../types";

export type AssetScanState =
  | { kind: "idle" }
  | { kind: "scanning" }
  | { kind: "missing_key" }
  | { kind: "done"; result: VirusTotalScanResult }
  | { kind: "rate_limited"; message: string }
  | { kind: "error"; code?: VirusTotalErrorCode; message: string };

interface AssetRowProps {
  asset: AssetInfo;
  providerLabel?: string;
  isDownloading: boolean;
  hasVirusTotalApiKey: boolean;
  scanState: AssetScanState;
  checksum?: ChecksumVerification | null;
  isApk?: boolean;
  highlightApk?: boolean;
  onScan: (asset: AssetInfo) => void;
  onDismissScan: (downloadUrl: string) => void;
  onDownload: (asset: AssetInfo) => void;
  onOpenSettings: () => void;
  onOpenExternal: (url: string) => void;
  formatBytes: (bytes: number) => string;
}

export function extractSha256FromDigest(digest?: string | null): string | null {
  if (!digest) return null;
  const trimmed = digest.trim();
  const raw = trimmed.toLowerCase().startsWith("sha256:")
    ? trimmed.slice(7).trim()
    : trimmed;
  return /^[0-9a-fA-F]{64}$/.test(raw) ? raw.toLowerCase() : null;
}

function encodeBase64UrlNoPad(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function buildVirusTotalWebUrl(
  downloadUrl: string,
  sha256: string | null,
): string {
  if (sha256) {
    return `https://www.virustotal.com/gui/file/${sha256}`;
  }
  return `https://www.virustotal.com/gui/url/${encodeBase64UrlNoPad(downloadUrl)}`;
}

export function AssetRow({
  asset,
  providerLabel,
  isDownloading,
  hasVirusTotalApiKey,
  scanState,
  checksum,
  isApk = false,
  highlightApk = false,
  onScan,
  onDismissScan,
  onDownload,
  onOpenSettings,
  onOpenExternal,
  formatBytes,
}: AssetRowProps) {
  const { t, formatDate } = useI18n();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [confirmMalicious, setConfirmMalicious] = useState(false);

  const formatModeLabel = (mode: VirusTotalScanResult["scan_mode"]) =>
    mode === "file_hash" ? t("asset.scanModeHash") : t("asset.scanModeUrl");

  const sha256 = extractSha256FromDigest(asset.digest);
  const fallbackWebUrl = buildVirusTotalWebUrl(asset.downloadUrl, sha256);

  const isScanning = scanState.kind === "scanning";
  const result = scanState.kind === "done" ? scanState.result : null;
  const isMalicious = result?.status === "malicious";
  const isSuspicious = result?.status === "suspicious";
  const isClean = result?.status === "clean";
  const isPending = result?.status === "pending";

  const detections = result ? result.malicious + result.suspicious : 0;
  const analysisDate = result?.last_analysis_date
    ? formatDate(result.last_analysis_date * 1000)
    : null;

  const rowClasses = [
    "asset-item",
    highlightApk && isApk ? "is-apk-asset" : "",
    isScanning ? "is-vt-scanning" : "",
    isMalicious ? "is-vt-malicious" : "",
    isSuspicious ? "is-vt-suspicious" : "",
  ]
    .filter(Boolean)
    .join(" ");

  function handleDownloadClick() {
    if (isMalicious) {
      setConfirmMalicious(true);
      return;
    }
    onDownload(asset);
  }

  return (
    <li className={rowClasses}>
      <div className="asset-row-main">
        <span className="asset-name" title={asset.name}>
          {highlightApk && isApk && (
            <span className="badge badge-apk" title={t("asset.apkBadgeTitle")}>
              {t("asset.apkBadge")}
            </span>
          )}
          {asset.name}
        </span>

        <div className="asset-meta">
          <span className="asset-size">{formatBytes(asset.size)}</span>
          {asset.downloadCount !== null && (
            <span className="asset-size">
              {t("asset.downloadsAbbrev", { count: asset.downloadCount })}
            </span>
          )}

          {checksum?.status === "verified" && (
            <span
              className="sha-pill sha-verified"
              title={t(
                checksum.algorithm === "sha512"
                  ? "asset.sha512VerifiedTitle"
                  : "asset.shaVerifiedTitle",
                {
                  hash: `${checksum.sha256.slice(0, 12)}…`,
                },
              )}
            >
              <ShieldCheck size={12} aria-hidden="true" />
              {checksum.algorithm === "sha512"
                ? t("asset.sha512Verified")
                : t("asset.shaVerified")}
            </span>
          )}

          {isScanning && (
            <span className="vt-pill vt-scanning" role="status">
              <Shield size={12} className="vt-shield-pulse" />
              {t("asset.vtScanning")}
            </span>
          )}

          {isClean && result && (
            <button
              type="button"
              className="vt-pill vt-clean"
              onClick={() => setDetailsOpen((prev) => !prev)}
              title={t("asset.vtCleanTitle", {
                mode: formatModeLabel(result.scan_mode),
                cached: result.cached ? t("asset.vtCachedNote") : "",
              })}
            >
              <CheckCircle2 size={12} />
              {t("asset.vtCleanPill", { total: result.total_engines })}
            </button>
          )}

          {isSuspicious && result && (
            <button
              type="button"
              className="vt-pill vt-suspicious"
              onClick={() => setDetailsOpen((prev) => !prev)}
              title={t("asset.vtSuspiciousTitle", {
                mode: formatModeLabel(result.scan_mode),
              })}
            >
              <AlertTriangle size={12} />
              {t("asset.vtSuspiciousPill", {
                count: detections,
                total: result.total_engines,
              })}
            </button>
          )}

          {isMalicious && result && (
            <button
              type="button"
              className="vt-pill vt-malicious"
              onClick={() => setDetailsOpen((prev) => !prev)}
              title={t("asset.vtSuspiciousTitle", {
                mode: formatModeLabel(result.scan_mode),
              })}
            >
              <ShieldAlert size={12} />
              {t("asset.vtMaliciousPill", {
                count: detections,
                total: result.total_engines,
              })}
            </button>
          )}

          {isPending && result && (
            <span className="vt-pill vt-pending">
              <Clock size={12} />
              {t("asset.vtPendingPill")}
            </span>
          )}

          {!isScanning && !asset.externalOnly && (
            <button
              type="button"
              className="btn btn-ghost btn-sm vt-scan-btn"
              onClick={() => {
                setConfirmMalicious(false);
                onScan(asset);
              }}
              title={
                hasVirusTotalApiKey
                  ? sha256
                    ? t("asset.vtScanBtnHash")
                    : t("asset.vtScanBtnUrl")
                  : t("asset.vtScanBtnMissing")
              }
            >
              <Shield size={13} />
              {result ? t("asset.vtRescan") : t("asset.vtScan")}
            </button>
          )}

          {asset.externalOnly ? (
            <button
              type="button"
              className="btn btn-secondary btn-sm btn-external-only"
              onClick={() => onOpenExternal(asset.downloadUrl)}
              title={t("asset.externalOnlyTooltip")}
            >
              <ExternalLink size={13} />
              {t("asset.openOnProvider", {
                provider: providerLabel ?? "CurseForge",
              })}
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={isDownloading}
              onClick={handleDownloadClick}
            >
              <Download size={13} />
              {t("asset.download")}
            </button>
          )}
        </div>
      </div>

      {/* Inline notice when API key is missing */}
      {scanState.kind === "missing_key" && (
        <div className="asset-vt-panel" role="status">
          <div className="asset-vt-info">
            <Shield size={14} />
            <span>{t("asset.vtMissingKeyMsg")}</span>
          </div>
          <div className="asset-vt-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={onOpenSettings}
            >
              <Settings size={13} />
              {t("asset.goToSettings")}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => onOpenExternal(fallbackWebUrl)}
            >
              <ExternalLink size={13} />
              {t("asset.openInVt")}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-icon btn-sm"
              onClick={() => onDismissScan(asset.downloadUrl)}
              aria-label={t("asset.dismissAria")}
            >
              <X size={13} />
            </button>
          </div>
        </div>
      )}

      {/* Expandable scan result details */}
      {result && !isPending && detailsOpen && (
        <div className="asset-vt-panel">
          <div className="asset-vt-info">
            {isClean && <ShieldCheck size={14} />}
            {isSuspicious && <AlertTriangle size={14} />}
            {isMalicious && <ShieldAlert size={14} />}
            <span>
              {t("asset.vtDetailMethod")}
              <strong>{formatModeLabel(result.scan_mode)}</strong>
              {t("asset.vtDetailCounts", {
                malicious: result.malicious,
                suspicious: result.suspicious,
                harmless: result.harmless,
                undetected: result.undetected,
              })}
              {result.cached ? t("asset.vtDetailCache") : ""}
              {analysisDate ? ` · ${analysisDate}` : ""}
            </span>
          </div>
          <div className="asset-vt-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onOpenExternal(result.permalink)}
            >
              <ExternalLink size={13} />
              {t("asset.vtViewReport")}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-icon btn-sm"
              onClick={() => setDetailsOpen(false)}
              aria-label={t("asset.vtHideDetailAria")}
            >
              <X size={13} />
            </button>
          </div>
        </div>
      )}

      {/* Quick link when suspicious or malicious */}
      {result &&
        (isMalicious || isSuspicious) &&
        !detailsOpen &&
        !confirmMalicious && (
          <div className="asset-vt-panel">
            <div className="asset-vt-info">
              {isMalicious ? (
                <ShieldAlert size={14} />
              ) : (
                <AlertTriangle size={14} />
              )}
              <span>
                {isMalicious
                  ? result.malicious === 1
                    ? t("asset.vtMaliciousSummaryOne", {
                        mode: formatModeLabel(result.scan_mode),
                      })
                    : t("asset.vtMaliciousSummaryMany", {
                        count: result.malicious,
                        mode: formatModeLabel(result.scan_mode),
                      })
                  : result.suspicious === 1
                    ? t("asset.vtSuspiciousSummaryOne", {
                        mode: formatModeLabel(result.scan_mode),
                      })
                    : t("asset.vtSuspiciousSummaryMany", {
                        count: result.suspicious,
                        mode: formatModeLabel(result.scan_mode),
                      })}
              </span>
            </div>
            <div className="asset-vt-actions">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => onOpenExternal(result.permalink)}
              >
                <ExternalLink size={13} />
                {t("asset.vtViewReport")}
              </button>
            </div>
          </div>
        )}

      {/* Quick confirmation before downloading a malicious file */}
      {isMalicious && result && confirmMalicious && (
        <div className="asset-vt-panel asset-vt-confirm" role="alert">
          <div className="asset-vt-info">
            <ShieldAlert size={14} />
            <span>
              {result.malicious === 1
                ? t("asset.vtConfirmMaliciousOne")
                : t("asset.vtConfirmMaliciousMany", {
                    count: result.malicious,
                  })}
            </span>
          </div>
          <div className="asset-vt-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onOpenExternal(result.permalink)}
            >
              <ExternalLink size={13} />
              {t("asset.vtViewReport")}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setConfirmMalicious(false)}
            >
              {t("common.cancel")}
            </button>
            <button
              type="button"
              className="btn btn-danger btn-sm"
              onClick={() => {
                setConfirmMalicious(false);
                onDownload(asset);
              }}
            >
              {t("asset.vtDownloadAnyway")}
            </button>
          </div>
        </div>
      )}

      {/* Queued / pending */}
      {isPending && result && (
        <div className="asset-vt-panel" role="status">
          <div className="asset-vt-info">
            <Clock size={14} />
            <span>{t("asset.vtPendingDesc")}</span>
          </div>
          <div className="asset-vt-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onScan(asset)}
            >
              <RotateCw size={13} />
              {t("common.retry")}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => onOpenExternal(result.permalink)}
            >
              <ExternalLink size={13} />
              {t("asset.vtOpenReport")}
            </button>
          </div>
        </div>
      )}

      {/* Rate limit (429) */}
      {scanState.kind === "rate_limited" && (
        <div className="asset-vt-panel" role="status">
          <div className="asset-vt-info">
            <Clock size={14} />
            <span>{scanState.message}</span>
          </div>
          <div className="asset-vt-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onScan(asset)}
            >
              <RotateCw size={13} />
              {t("common.retry")}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => onOpenExternal(fallbackWebUrl)}
            >
              <ExternalLink size={13} />
              {t("asset.vtOpenWeb")}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-icon btn-sm"
              onClick={() => onDismissScan(asset.downloadUrl)}
              aria-label={t("asset.dismissAria")}
            >
              <X size={13} />
            </button>
          </div>
        </div>
      )}

      {/* Other errors */}
      {scanState.kind === "error" && (
        <div className="asset-vt-panel" role="alert">
          <div className="asset-vt-info">
            <AlertTriangle size={14} />
            <span>{scanState.message}</span>
          </div>
          <div className="asset-vt-actions">
            {scanState.code === "InvalidApiKey" && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={onOpenSettings}
              >
                <Settings size={13} />
                {t("asset.goToSettings")}
              </button>
            )}
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onScan(asset)}
            >
              <RotateCw size={13} />
              {t("common.retry")}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => onOpenExternal(fallbackWebUrl)}
            >
              <ExternalLink size={13} />
              {t("asset.vtOpenWeb")}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-icon btn-sm"
              onClick={() => onDismissScan(asset.downloadUrl)}
              aria-label={t("asset.dismissAria")}
            >
              <X size={13} />
            </button>
          </div>
        </div>
      )}
    </li>
  );
}
