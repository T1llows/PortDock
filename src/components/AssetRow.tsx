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
import type {
  AssetInfo,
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
  isDownloading: boolean;
  hasVirusTotalApiKey: boolean;
  scanState: AssetScanState;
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

function formatModeLabel(mode: VirusTotalScanResult["scan_mode"]): string {
  return mode === "file_hash" ? "Hash SHA-256" : "URL";
}

function formatAnalysisDate(unixSeconds?: number | null): string | null {
  if (!unixSeconds) return null;
  const date = new Date(unixSeconds * 1000);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString("es-ES", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export function AssetRow({
  asset,
  isDownloading,
  hasVirusTotalApiKey,
  scanState,
  onScan,
  onDismissScan,
  onDownload,
  onOpenSettings,
  onOpenExternal,
  formatBytes,
}: AssetRowProps) {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [confirmMalicious, setConfirmMalicious] = useState(false);

  const sha256 = extractSha256FromDigest(asset.digest);
  const fallbackWebUrl = buildVirusTotalWebUrl(asset.downloadUrl, sha256);

  const isScanning = scanState.kind === "scanning";
  const result = scanState.kind === "done" ? scanState.result : null;
  const isMalicious = result?.status === "malicious";
  const isSuspicious = result?.status === "suspicious";
  const isClean = result?.status === "clean";
  const isPending = result?.status === "pending";

  const detections = result ? result.malicious + result.suspicious : 0;

  const rowClasses = [
    "asset-item",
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
          {asset.name}
        </span>

        <div className="asset-meta">
          <span className="asset-size">{formatBytes(asset.size)}</span>
          {asset.downloadCount !== null && (
            <span className="asset-size">{asset.downloadCount} desc.</span>
          )}

          {isScanning && (
            <span className="vt-pill vt-scanning" role="status">
              <Shield size={12} className="vt-shield-pulse" />
              Consultando VirusTotal...
            </span>
          )}

          {isClean && result && (
            <button
              type="button"
              className="vt-pill vt-clean"
              onClick={() => setDetailsOpen((prev) => !prev)}
              title={`Analizado por ${formatModeLabel(result.scan_mode)}${result.cached ? " (caché 24 h)" : ""}. Clic para ver detalle.`}
            >
              <CheckCircle2 size={12} />
              0/{result.total_engines} motores · Limpio
            </button>
          )}

          {isSuspicious && result && (
            <button
              type="button"
              className="vt-pill vt-suspicious"
              onClick={() => setDetailsOpen((prev) => !prev)}
              title={`Analizado por ${formatModeLabel(result.scan_mode)}. Clic para ver detalle.`}
            >
              <AlertTriangle size={12} />
              {detections}/{result.total_engines} detecciones · Sospechoso
            </button>
          )}

          {isMalicious && result && (
            <button
              type="button"
              className="vt-pill vt-malicious"
              onClick={() => setDetailsOpen((prev) => !prev)}
              title={`Analizado por ${formatModeLabel(result.scan_mode)}. Clic para ver detalle.`}
            >
              <ShieldAlert size={12} />
              {detections}/{result.total_engines} detecciones
            </button>
          )}

          {isPending && result && (
            <span className="vt-pill vt-pending">
              <Clock size={12} />
              En cola
            </span>
          )}

          {!isScanning && (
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
                    ? "Analizar en VirusTotal por hash SHA-256"
                    : "Analizar en VirusTotal por URL"
                  : "Configurar API key de VirusTotal para analizar"
              }
            >
              <Shield size={13} />
              {result ? "Reanalizar" : "Analizar"}
            </button>
          )}

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={isDownloading}
            onClick={handleDownloadClick}
          >
            <Download size={13} />
            Descargar
          </button>
        </div>
      </div>

      {/* Popover inline cuando no hay API key */}
      {scanState.kind === "missing_key" && (
        <div className="asset-vt-panel" role="status">
          <div className="asset-vt-info">
            <Shield size={14} />
            <span>
              Configura tu API key gratuita de VirusTotal en Ajustes para
              analizar este archivo antes de descargarlo.
            </span>
          </div>
          <div className="asset-vt-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={onOpenSettings}
            >
              <Settings size={13} />
              Ir a Ajustes
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => onOpenExternal(fallbackWebUrl)}
            >
              <ExternalLink size={13} />
              Abrir en VirusTotal
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-icon btn-sm"
              onClick={() => onDismissScan(asset.downloadUrl)}
              aria-label="Cerrar aviso"
            >
              <X size={13} />
            </button>
          </div>
        </div>
      )}

      {/* Detalle expandible del resultado (limpio, sospechoso o malicioso) */}
      {result && !isPending && detailsOpen && (
        <div className="asset-vt-panel">
          <div className="asset-vt-info">
            {isClean && <ShieldCheck size={14} />}
            {isSuspicious && <AlertTriangle size={14} />}
            {isMalicious && <ShieldAlert size={14} />}
            <span>
              Método: <strong>{formatModeLabel(result.scan_mode)}</strong> ·{" "}
              {result.malicious} malicioso(s), {result.suspicious} sospechoso(s),{" "}
              {result.harmless} limpio(s), {result.undetected} sin detectar
              {result.cached ? " · Caché 24 h" : ""}
              {formatAnalysisDate(result.last_analysis_date)
                ? ` · ${formatAnalysisDate(result.last_analysis_date)}`
                : ""}
            </span>
          </div>
          <div className="asset-vt-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onOpenExternal(result.permalink)}
            >
              <ExternalLink size={13} />
              Ver reporte
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-icon btn-sm"
              onClick={() => setDetailsOpen(false)}
              aria-label="Ocultar detalle"
            >
              <X size={13} />
            </button>
          </div>
        </div>
      )}

      {/* Enlace directo rápido cuando es sospechoso o malicioso */}
      {result && (isMalicious || isSuspicious) && !detailsOpen && !confirmMalicious && (
        <div className="asset-vt-panel">
          <div className="asset-vt-info">
            {isMalicious ? <ShieldAlert size={14} /> : <AlertTriangle size={14} />}
            <span>
              {isMalicious
                ? `VirusTotal reportó ${result.malicious} detección(es) maliciosa(s) (${formatModeLabel(result.scan_mode)}).`
                : `VirusTotal marcó ${result.suspicious} motor(es) como sospechoso(s) (${formatModeLabel(result.scan_mode)}).`}
            </span>
          </div>
          <div className="asset-vt-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onOpenExternal(result.permalink)}
            >
              <ExternalLink size={13} />
              Ver reporte
            </button>
          </div>
        </div>
      )}

      {/* Confirmación rápida antes de descargar un archivo marcado como malicioso */}
      {isMalicious && result && confirmMalicious && (
        <div className="asset-vt-panel asset-vt-confirm" role="alert">
          <div className="asset-vt-info">
            <ShieldAlert size={14} />
            <span>
              Este archivo tiene <strong>{result.malicious}</strong> detección(es)
              en VirusTotal. ¿Seguro que quieres descargarlo?
            </span>
          </div>
          <div className="asset-vt-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onOpenExternal(result.permalink)}
            >
              <ExternalLink size={13} />
              Ver reporte
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setConfirmMalicious(false)}
            >
              Cancelar
            </button>
            <button
              type="button"
              className="btn btn-danger btn-sm"
              onClick={() => {
                setConfirmMalicious(false);
                onDownload(asset);
              }}
            >
              Descargar igualmente
            </button>
          </div>
        </div>
      )}

      {/* Pendiente en cola de VirusTotal */}
      {isPending && result && (
        <div className="asset-vt-panel" role="status">
          <div className="asset-vt-info">
            <Clock size={14} />
            <span>
              El análisis sigue en cola en VirusTotal. Puedes reintentar en unos
              segundos o abrir el reporte en el navegador.
            </span>
          </div>
          <div className="asset-vt-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onScan(asset)}
            >
              <RotateCw size={13} />
              Reintentar
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => onOpenExternal(result.permalink)}
            >
              <ExternalLink size={13} />
              Abrir reporte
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
              Reintentar
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => onOpenExternal(fallbackWebUrl)}
            >
              <ExternalLink size={13} />
              Abrir en web
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-icon btn-sm"
              onClick={() => onDismissScan(asset.downloadUrl)}
              aria-label="Cerrar aviso"
            >
              <X size={13} />
            </button>
          </div>
        </div>
      )}

      {/* Otros errores (API key inválida, red, etc.) */}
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
                Ir a Ajustes
              </button>
            )}
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onScan(asset)}
            >
              <RotateCw size={13} />
              Reintentar
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => onOpenExternal(fallbackWebUrl)}
            >
              <ExternalLink size={13} />
              Abrir en web
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-icon btn-sm"
              onClick={() => onDismissScan(asset.downloadUrl)}
              aria-label="Cerrar aviso"
            >
              <X size={13} />
            </button>
          </div>
        </div>
      )}
    </li>
  );
}
