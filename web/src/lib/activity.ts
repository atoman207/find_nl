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

/** Records a visit (once per 4 seconds) and returns the account's latest activity, the visit included, in one round trip. */
export async function recordAndListActivities(userId: string, action: string, limit = 80) {
  const { rows } = await getPool().query<Activity>(
    `with added as (
       insert into activities (user_id, user_name, action)
       select u.id, u.username, $2 from users u
       where u.id = $1
         and not exists (
           select 1 from activities
           where user_id = $1 and action = $2 and detail is null and created_at > now() - interval '4 seconds'
         )
       returning id::text, action, detail, created_at
     )
     select * from added
     union all
     (select id::text, action, detail, created_at from activities where user_id = $1 order by created_at desc limit $3)
     order by created_at desc
     limit $3`,
    [userId, action, limit],
  );
  return rows;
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
