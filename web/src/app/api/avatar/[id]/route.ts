import { getPool } from "@/lib/db";

export async function GET(_request: Request, ctx: RouteContext<"/api/avatar/[id]">) {
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found", { status: 404 });
  const { rows } = await getPool().query<{ avatar: Buffer | null; avatar_type: string | null }>(
    `select avatar, avatar_type from users where id = $1`,
    [id],
  );
  const row = rows[0];
  if (!row?.avatar) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(row.avatar), {
    headers: {
      "content-type": row.avatar_type ?? "image/png",
      // The URL carries the upload time, so a new picture gets a new URL.
      "cache-control": "private, max-age=31536000, immutable",
      "x-content-type-options": "nosniff",
    },
  });
}
