import type { TranslationKey, TranslationParams } from "./types";

type TranslateFn = (key: TranslationKey, params?: TranslationParams) => string;

/**
 * Localizes known Spanish error messages returned by the Rust backend
 * when the UI language is switched (e.g. to English), falling back to the
 * original message if it contains unexpected diagnostic detail.
 */
export function localizeBackendError(
  err: unknown,
  t: TranslateFn,
  fallbackKey: TranslationKey,
): string {
  if (typeof err !== "string" || !err.trim()) {
    return t(fallbackKey);
  }
  const msg = err.trim();
  const lower = msg.toLowerCase();

  if (lower.includes("missingcurseforgekey") || lower.includes("api key de curseforge")) {
    return t("error.missingCurseForgeKey");
  }
  if (lower.includes("código de dispositivo expiró") || lower.includes("expired_token")) {
    return t("error.syncExpired");
  }
  if (lower.includes("acceso denegado por el usuario") || lower.includes("access_denied")) {
    return t("error.syncDenied");
  }
  if (lower.includes("sincronización cancelada")) {
    return t("error.syncCancelled");
  }
  if (lower.includes("no hay una cuenta de sincronización conectada")) {
    return t("error.syncNotConnected");
  }
  if (lower.includes("vuelve a conectar tu cuenta de github")) {
    return t("error.syncUnauthorized");
  }
  if (lower.includes("esquema de sincronización no soportada")) {
    return t("error.syncUnsupportedSchema");
  }
  if (lower.includes("estado interno bloqueado")) {
    return t("error.internalLocked");
  }
  if (lower.includes("repositorio no encontrado")) {
    return t("error.repoNotFound");
  }
  if (
    lower.includes("descarga cancelada") ||
    lower.includes("cancelled") ||
    lower.includes("canceled")
  ) {
    return t("error.downloadCancelled");
  }
  if (lower.includes("microsoft store (msix)")) {
    return t("error.msixAutostart");
  }
  if (
    lower.includes("rate limit") ||
    lower.includes("límite de peticiones") ||
    lower.includes("429")
  ) {
    return t("error.rateLimited");
  }
  if (lower.includes("401") || lower.includes("token inválido") || lower.includes("unauthorized")) {
    return t("error.unauthorized");
  }
  if (lower.includes("404") || lower.includes("no encontrado")) {
    return t("error.notFound");
  }
  if (
    lower.includes("permiso denegado") ||
    lower.includes("permission denied") ||
    lower.includes("access is denied") ||
    lower.includes("acceso denegado")
  ) {
    return t("error.permission");
  }
  if (
    lower.includes("zip") &&
    (lower.includes("descomprimir") || lower.includes("extraer") || lower.includes("zip slip"))
  ) {
    return t("error.extract");
  }
  if (
    lower.includes("error de red") ||
    lower.includes("network") ||
    lower.includes("timed out") ||
    lower.includes("dns") ||
    lower.includes("connection")
  ) {
    return t("error.network");
  }

  return msg;
}

/**
 * Localizes typed VirusTotal error payloads returned by Rust.
 */
export function localizeVirusTotalError(
  code: string | undefined,
  message: string | undefined,
  t: TranslateFn,
): string {
  switch (code) {
    case "MissingApiKey":
      return t("asset.vtMissingKeyMsg");
    case "InvalidApiKey":
      return t("error.vtInvalidApiKey");
    case "RateLimited":
      return t("asset.vtRateLimitFallback");
    case "InvalidInput":
      return t("error.vtInvalidInput");
    case "Network":
      return t("error.network");
    default:
      if (message && message.trim()) {
        return localizeBackendError(message, t, "asset.vtErrorFallback");
      }
      return t("asset.vtErrorFallback");
  }
}
