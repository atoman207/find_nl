import { NextResponse } from "next/server";
import { getHeroState, saveHeroImage } from "@/lib/data";
import { findHeroImage } from "@/lib/hero";

export const dynamic = "force-dynamic";
export const maxDuration = 20;

// Hero images that were not found are looked up again after this long: sites change.
const RETRY_AFTER_MS = 14 * 24 * 60 * 60 * 1000;

/** The main image of a company's website, for the background of its detail window. Looked up once, then stored. */
export async function GET(_request: Request, ctx: RouteContext<"/api/companies/[id]/hero">) {
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const state = await getHeroState(id);
  if (!state) return NextResponse.json({ error: "Not found." }, { status: 404 });

  const fresh = state.hero_checked_at && (state.hero_image_url || Date.now() - state.hero_checked_at.getTime() < RETRY_AFTER_MS);
  let url = state.hero_image_url;
  if (!fresh && state.website_url) {
    url = await findHeroImage(state.website_url).catch(() => null);
    // The directory is served over https: an http image would be blocked, so ask for its https address.
    if (url?.startsWith("http://")) url = `https://${url.slice("http://".length)}`;
    await saveHeroImage(id, url).catch(() => {});
  }
  return NextResponse.json({ url: url ?? null }, { headers: { "cache-control": "private, max-age=86400" } });
}
