"use client";

import { useState, type CSSProperties } from "react";
import type { ShownPicture } from "@/lib/catalogue/picture-src";

// A catalogue picture that loads fast, sharp and without jumping: the browser picks the copy that suits the screen
// from its srcset, its size is set before it arrives, a tiny blurred preview
// in its main colour fills the space while it loads and goes once it has, and only pictures near the top of the
// page are fetched straight away. Looks exactly like a plain picture once loaded.

export function CataloguePicture({
  picture,
  alt,
  className,
  priority = false,
  sizes,
}: {
  picture: ShownPicture | string;
  alt: string;
  className?: string;
  /** In the first row or the main picture: fetched straight away, ahead of other pictures. */
  priority?: boolean;
  /** How wide the picture shows, for choosing from its srcset, such as "(min-width: 1024px) 50vw, 100vw". */
  sizes?: string;
}) {
  const shown: ShownPicture = typeof picture === "string" ? { src: picture, srcSet: null, width: null, height: null, blur: null, colour: null } : picture;
  const [loaded, setLoaded] = useState(false);
  const placeholder: CSSProperties | undefined =
    !loaded && (shown.blur || shown.colour)
      ? { backgroundColor: shown.colour ?? undefined, backgroundImage: shown.blur ? `url("${shown.blur}")` : undefined, backgroundSize: "cover", backgroundPosition: "center" }
      : undefined;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- our own resized copies, or the supplier's picture before a copy is stored
    <img
      // A picture already in the browser's cache can finish before the page is ready to listen for it.
      ref={(img) => {
        if (img?.complete && img.naturalWidth > 0) setLoaded(true);
      }}
      src={shown.src}
      srcSet={shown.srcSet ?? undefined}
      sizes={shown.srcSet ? sizes : undefined}
      alt={alt}
      width={shown.width ?? undefined}
      height={shown.height ?? undefined}
      referrerPolicy="no-referrer"
      loading={priority ? "eager" : "lazy"}
      fetchPriority={priority ? "high" : "auto"}
      decoding="async"
      onLoad={() => setLoaded(true)}
      onError={() => setLoaded(true)}
      style={placeholder}
      className={className}
    />
  );
}
