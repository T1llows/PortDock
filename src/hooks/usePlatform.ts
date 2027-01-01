import { useEffect, useState } from "react";
import { api } from "../api/tauri";
import type { PlatformInfo } from "../types";

export interface PlatformState {
  isMobile: boolean;
  isAndroid: boolean;
  platform: string;
}

const MOBILE_MEDIA_QUERY = "(max-width: 767.98px)";
const MOBILE_CLASS = "platform-mobile";
const ANDROID_CLASS = "platform-android";

function getInitialNarrowMatch(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia(MOBILE_MEDIA_QUERY).matches;
}

function getUserAgentIsAndroid(): boolean {
  if (typeof navigator === "undefined") return false;
  return /android/i.test(navigator.userAgent);
}

/**
 * Detects whether PortDock is running on a mobile platform (Android via Tauri
 * `get_platform_info`) or inside a narrow viewport (`< 768px`) for responsive
 * previewing. Syncs `.platform-mobile` / `.platform-android` on `<html>`.
 */
export function usePlatform(): PlatformState {
  const [isNarrow, setIsNarrow] = useState<boolean>(getInitialNarrowMatch);
  const [nativeInfo, setNativeInfo] = useState<PlatformInfo | null>(null);

  useEffect(() => {
    let disposed = false;

    const mediaQuery =
      typeof window !== "undefined" && window.matchMedia
        ? window.matchMedia(MOBILE_MEDIA_QUERY)
        : null;

    const handleChange = (event: MediaQueryListEvent) => {
      if (!disposed) {
        setIsNarrow(event.matches);
      }
    };

    if (mediaQuery) {
      setIsNarrow(mediaQuery.matches);
      if (typeof mediaQuery.addEventListener === "function") {
        mediaQuery.addEventListener("change", handleChange);
      } else if (typeof mediaQuery.addListener === "function") {
        mediaQuery.addListener(handleChange);
      }
    }

    api
      .getPlatformInfo()
      .then((info) => {
        if (!disposed) {
          setNativeInfo(info);
        }
      })
      .catch(() => {
        // Fallback cleanly to viewport media query / UA outside Tauri.
      });

    return () => {
      disposed = true;
      if (mediaQuery) {
        if (typeof mediaQuery.removeEventListener === "function") {
          mediaQuery.removeEventListener("change", handleChange);
        } else if (typeof mediaQuery.removeListener === "function") {
          mediaQuery.removeListener(handleChange);
        }
      }
    };
  }, []);

  const uaIsAndroid = getUserAgentIsAndroid();
  const platform =
    nativeInfo?.platform.toLowerCase() ?? (uaIsAndroid ? "android" : "desktop");
  const isAndroid = platform === "android";
  const isMobile = Boolean(nativeInfo?.isMobile) || uaIsAndroid || isNarrow;

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle(MOBILE_CLASS, isMobile);
    root.classList.toggle(ANDROID_CLASS, isAndroid);
    return () => {
      root.classList.remove(MOBILE_CLASS, ANDROID_CLASS);
    };
  }, [isMobile, isAndroid]);

  return { isMobile, isAndroid, platform };
}
