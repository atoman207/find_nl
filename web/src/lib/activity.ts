import { after } from "next/server";
import { USER_NAME } from "@/lib/auth";
import { getPool } from "@/lib/db";

export type Activity = {
  id: string;
  action: string;
  detail: string | null;
  created_at: Date;
};

export async function recordActivity(action: string, detail?: string) {
  await getPool().query(
    `insert into activities (user_name, action, detail)
     select $1, $2, $3
     where not exists (
       select 1 from activities
       where user_name = $1
         and action = $2
         and detail is not distinct from $3
         and created_at > now() - interval '4 seconds'
     )`,
    [USER_NAME, action, detail ?? null],
  );
}

export function trackActivity(action: string, detail?: string) {
  after(() => {
    recordActivity(action, detail).catch(() => {});
  });
}

export async function listActivities(limit = 80) {
  const { rows } = await getPool().query<Activity>(
    `select id::text, action, detail, created_at
     from activities
     where user_name = $1
     order by created_at desc
     limit $2`,
    [USER_NAME, limit],
  );
  return rows;
}
