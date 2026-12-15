"use client";

import { useState } from "react";
import { hostname } from "@/lib/format";

export function CompanyLogo({
  name,
  logoUrl,
  website,
}: {
  name: string;
  logoUrl: string | null;
  website: string | null;
}) {
  const [sourceIndex, setSourceIndex] = useState(0);
  const host = hostname(website);
  const sources = [
    logoUrl,
    host ? `https://icons.duckduckgo.com/ip3/${host}.ico` : null,
    host ? `https://www.google.com/s2/favicons?domain=${host}&sz=128` : null,
  ].filter((value): value is string => Boolean(value));
  const src = sources[sourceIndex];
  const initial = name.trim().charAt(0).toUpperCase() || "?";

  if (!src) {
    return (
      <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-lg font-semibold text-accent">
        {initial}
      </span>
    );
  }

  return (
    <span className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden bg-white">
      {/* Company logos come from Wikidata or the site's public icon. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt=""
        className="h-10 w-10 object-contain"
        onError={() => setSourceIndex((current) => current + 1)}
      />
    </span>
  );
}
