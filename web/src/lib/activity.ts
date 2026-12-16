import { after } from "next/server";
import { getPool } from "@/lib/db";
import type { User } from "@/lib/users";

export type Activity = {
  id: string;
  action: string;
  detail: string | null;
  created_at: Date;
};

export async function recordActivity(user: Pick<User, "id" | "username">, action: string, detail?: string) {
  await getPool().query(
    `insert into activities (user_id, user_name, action, detail)
     select $1, $2, $3, $4
     where not exists (
       select 1 from activities
       where user_id = $1
         and action = $3
         and detail is not distinct from $4
         and created_at > now() - interval '4 seconds'
     )`,
    [user.id, user.username, action, detail ?? null],
  );
}

export function trackActivity(user: Pick<User, "id" | "username">, action: string, detail?: string) {
  after(() => {
    recordActivity(user, action, detail).catch(() => {});
  });
}

export async function listActivities(userId: string, limit = 80) {
  const { rows } = await getPool().query<Activity>(
    `select id::text, action, detail, created_at
     from activities
     where user_id = $1
     order by created_at desc
     limit $2`,
    [userId, limit],
  );
  return rows;
}
