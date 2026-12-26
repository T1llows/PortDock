import type { ComponentPropsWithoutRef, MouseEvent } from "react";
import ReactMarkdown from "react-markdown";
import rehypeRaw from "rehype-raw";
import rehypeSanitize from "rehype-sanitize";
import remarkGfm from "remark-gfm";
import { api } from "../api/tauri";

interface MarkdownViewerProps {
  content: string;
  /**
   * Base raw URL used to resolve relative image paths
   * (e.g. "https://raw.githubusercontent.com/owner/repo/main/").
   */
  rawBaseUrl?: string;
  /**
   * Base HTML URL used to resolve relative document links
   * (e.g. "https://github.com/owner/repo/blob/main/").
   */
  htmlBaseUrl?: string;
  /**
   * Repository root raw URL for root-relative paths starting with "/".
   */
  rawRootUrl?: string;
  /**
   * Repository root HTML URL for root-relative links starting with "/".
   */
  htmlRootUrl?: string;
}

function isAbsoluteUrl(url: string): boolean {
  return (
    /^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(url) ||
    url.startsWith("//")
  );
}

function isSafeExternalUrl(url: string): boolean {
  return url.startsWith("https://") || url.startsWith("http://");
}

function resolveUrl(
  rawHref: string | undefined,
  baseUrl: string | undefined,
  rootUrl: string | undefined,
): string | undefined {
  if (!rawHref) return undefined;
  const trimmed = rawHref.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith("#")) return trimmed;
  if (trimmed.startsWith("data:image/")) return trimmed;
  if (isAbsoluteUrl(trimmed)) return trimmed;

  if (trimmed.startsWith("/") && rootUrl) {
    return `${rootUrl.replace(/\/+$/, "")}/${trimmed.replace(/^\/+/, "")}`;
  }

  if (baseUrl) {
    try {
      return new URL(trimmed, baseUrl).toString();
    } catch {
      return `${baseUrl.replace(/\/+$/, "")}/${trimmed.replace(/^\.\//, "")}`;
    }
  }

  return trimmed;
}

export { getDirectoryUrl } from "../utils/providers";

export function MarkdownViewer({
  content,
  rawBaseUrl,
  htmlBaseUrl,
  rawRootUrl,
  htmlRootUrl,
}: MarkdownViewerProps) {
  function handleLinkClick(
    event: MouseEvent<HTMLAnchorElement>,
    resolvedHref: string | undefined,
  ) {
    if (!resolvedHref) return;
    if (resolvedHref.startsWith("#")) return;

    event.preventDefault();
    if (isSafeExternalUrl(resolvedHref)) {
      void api.openExternalUrl(resolvedHref);
    }
  }

  return (
    <div className="markdown-body">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeRaw, rehypeSanitize]}
        components={{
          a: ({ href, children, ...props }: ComponentPropsWithoutRef<"a">) => {
            const resolvedHref = resolveUrl(href, htmlBaseUrl, htmlRootUrl);
            return (
              <a
                {...props}
                href={resolvedHref}
                onClick={(e) => handleLinkClick(e, resolvedHref)}
                rel="noreferrer"
                title={resolvedHref}
              >
                {children}
              </a>
            );
          },
          img: ({ src, alt, ...props }: ComponentPropsWithoutRef<"img">) => {
            const resolvedSrc = resolveUrl(src, rawBaseUrl, rawRootUrl);
            return (
              <img
                {...props}
                src={resolvedSrc}
                alt={alt ?? ""}
                loading="lazy"
              />
            );
          },
          table: ({ children, ...props }: ComponentPropsWithoutRef<"table">) => (
            <div className="md-table-wrapper">
              <table {...props}>{children}</table>
            </div>
          ),
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
