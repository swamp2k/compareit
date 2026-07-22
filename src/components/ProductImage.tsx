import { useState } from "react";
import { proxiedImage } from "../lib/api";

/**
 * A product photo that degrades to a caption instead of a broken-image icon.
 * Scraped og:image URLs are real but not guaranteed to still resolve, and this
 * is the screen where a broken image undermines the whole verification step.
 */
export function ProductImage({
  url,
  alt,
  fallback = "no photo found",
  className,
}: {
  url: string | null;
  alt: string;
  fallback?: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const src = proxiedImage(url);

  if (!src || failed) {
    return (
      <span className={`noimage ${className ?? ""}`} aria-label={fallback}>
        {fallback}
      </span>
    );
  }

  return (
    <img
      className={className}
      src={src}
      alt={alt}
      loading="lazy"
      onError={() => setFailed(true)}
    />
  );
}
