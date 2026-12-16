"use client";

import { useState } from "react";
import { hostname } from "@/lib/format";

export function CompanyLogo({
  name,
  logoUrl,
  website,
  size = "md",
}: {
  name: string;
  logoUrl: string | null;
  website: string | null;
  size?: "sm" | "md";
}) {
  const [sourceIndex, setSourceIndex] = useState(0);
  const host = hostname(website);
  const sources = [
    logoUrl,
    host ? `https://icons.duckduckgo.com/ip3/${host}.ico` : null,
    host ? `https://www.google.com/s2/favicons?domain=${host}&sz=128` : null,
  ].filter((value): value is string => Boolean(value));
  const src = sources[sourceIndex];
  // First letter or digit: "'t Baafje" -> "T".
  const initial = name.match(/[\p{L}\p{N}]/u)?.[0]?.toUpperCase() ?? "?";
  const frame = size === "sm" ? "logo-frame logo-sm" : "logo-frame";
  const imageClass = size === "sm" ? "h-7 w-7 object-contain" : "h-10 w-10 object-contain";

  if (!src) {
    return (
      <span className={`${frame} bg-accent-soft font-semibold text-accent ${size === "sm" ? "text-sm" : "text-lg"}`}>
        {initial}
      </span>
    );
  }

  return (
    <span className={frame}>
      {/* Company logos come from Wikidata or the site's public icon. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt=""
        className={imageClass}
        onError={() => setSourceIndex((current) => current + 1)}
      />
    </span>
  );
}
