import { getPool } from "@/lib/db";
import { EMPTY_SENDER, type SendOutcome, type SenderDetails } from "@/lib/contact-form";
import type { User } from "@/lib/users";

export type SendRecordStatus = "sent" | "unconfirmed" | "failed" | "manual";

export type SendRecord = {
  id: string;
  batch_id: string;
  company_external_id: string;
  company_name: string;
  company_id: string | null;
  user_id: string | null;
  user_email: string;
  user_name: string;
  status: SendRecordStatus;
  detail: string | null;
  sender: SenderDetails;
  filled: SendOutcome["filled"];
  form_url: string | null;
  platform: string | null;
  http_status: number | null;
  created_at: Date;
};

/** Statuses that count as "this company has been contacted". */
export const DELIVERED: SendRecordStatus[] = ["sent", "unconfirmed", "manual"];

const SEND_COLUMNS = `m.id::text, m.batch_id::text, m.company_external_id, m.company_name, c.id::text as company_id,
  m.user_id::text, m.user_email, m.user_name, m.status, m.detail, m.sender, m.filled, m.form_url, m.platform,
  m.http_status, m.created_at`;

export async function getSenderProfile(userId: string): Promise<SenderDetails> {
  const { rows } = await getPool().query<Record<string, string>>(
    `select first_name, last_name, company, email, phone, website, subject, message from sender_profiles where user_id = $1`,
    [userId],
  );
  const row = rows[0];
  if (!row) return { ...EMPTY_SENDER };
  return {
    firstName: row.first_name,
    lastName: row.last_name,
    company: row.company,
    email: row.email,
    phone: row.phone,
    website: row.website,
    subject: row.subject,
    message: row.message,
  };
}

export async function saveSenderProfile(userId: string, sender: SenderDetails) {
  await getPool().query(
    `insert into sender_profiles (user_id, first_name, last_name, company, email, phone, website, subject, message, updated_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, now())
     on conflict (user_id) do update set first_name = $2, last_name = $3, company = $4, email = $5, phone = $6,
       website = $7, subject = $8, message = $9, updated_at = now()`,
    [userId, sender.firstName, sender.lastName, sender.company, sender.email, sender.phone, sender.website, sender.subject, sender.message],
  );
}

export async function recordSend(input: {
  batchId: string;
  company: { external_id: string; name: string };
  user: Pick<User, "id" | "email" | "username">;
  sender: SenderDetails;
  outcome: Pick<SendOutcome, "status" | "detail" | "filled" | "formUrl" | "platform" | "httpStatus"> | {
    status: "manual";
    detail: string;
    filled: SendOutcome["filled"];
    formUrl: string | null;
    platform: null;
    httpStatus: null;
  };
}) {
  const { rows } = await getPool().query<{ id: string; created_at: Date }>(
    `insert into message_sends (batch_id, company_external_id, company_name, user_id, user_email, user_name, status, detail,
       sender, filled, form_url, platform, http_status)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
     returning id::text, created_at`,
    [
      input.batchId,
      input.company.external_id,
      input.company.name,
      input.user.id,
      input.user.email,
      input.user.username,
      input.outcome.status,
      input.outcome.detail,
      JSON.stringify(input.sender),
      JSON.stringify(input.outcome.filled),
      input.outcome.formUrl,
      input.outcome.platform,
      input.outcome.httpStatus,
    ],
  );
  return rows[0];
}

export type SendSummary = {
  /** The latest successful (or manual) send, if any. */
  delivered: { userName: string; at: Date; status: SendRecordStatus; count: number } | null;
  /** The latest attempt of any kind. */
  last: { userName: string; at: Date; status: SendRecordStatus };
};

/** Latest send per company, for the badges in the directory. */
export async function getSendSummaries(externalIds: string[]) {
  const result = new Map<string, SendSummary>();
  if (externalIds.length === 0) return result;
  const { rows } = await getPool().query<{
    company_external_id: string;
    last_user: string;
    last_at: Date;
    last_status: SendRecordStatus;
    delivered_user: string | null;
    delivered_at: Date | null;
    delivered_status: SendRecordStatus | null;
    delivered_count: number;
  }>(
    `select distinct on (m.company_external_id)
       m.company_external_id,
       m.user_name as last_user, m.created_at as last_at, m.status as last_status,
       d.user_name as delivered_user, d.created_at as delivered_at, d.status as delivered_status,
       coalesce(d.total, 0)::int as delivered_count
     from message_sends m
     left join lateral (
       select x.user_name, x.created_at, x.status, count(*) over () as total
       from message_sends x
       where x.company_external_id = m.company_external_id and x.status = any($2)
       order by x.created_at desc
       limit 1
     ) d on true
     where m.company_external_id = any($1)
     order by m.company_external_id, m.created_at desc`,
    [externalIds, DELIVERED],
  );
  for (const row of rows) {
    result.set(row.company_external_id, {
      delivered: row.delivered_at
        ? { userName: row.delivered_user ?? "", at: row.delivered_at, status: row.delivered_status!, count: row.delivered_count }
        : null,
      last: { userName: row.last_user, at: row.last_at, status: row.last_status },
    });
  }
  return result;
}

export async function listSendsForCompany(externalId: string) {
  const { rows } = await getPool().query<SendRecord>(
    `select ${SEND_COLUMNS}
     from message_sends m left join companies c on c.external_id = m.company_external_id
     where m.company_external_id = $1
     order by m.created_at desc`,
    [externalId],
  );
  return rows;
}

export async function getSend(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { rows } = await getPool().query<SendRecord>(
    `select ${SEND_COLUMNS}
     from message_sends m left join companies c on c.external_id = m.company_external_id
     where m.id = $1`,
    [id],
  );
  return rows[0] ?? null;
}

export type SendFilter = { userId: string; status: string; q: string; page: number; pageSize: number };

export async function listSends(filter: SendFilter) {
  const statuses =
    filter.status === "delivered" ? DELIVERED : filter.status && ["sent", "unconfirmed", "failed", "manual"].includes(filter.status) ? [filter.status] : null;
  const { rows } = await getPool().query<SendRecord & { total_count: number }>(
    `select ${SEND_COLUMNS}, count(*) over ()::int as total_count
     from message_sends m left join companies c on c.external_id = m.company_external_id
     where ($1::uuid is null or m.user_id = $1::uuid)
       and ($2::text[] is null or m.status = any($2::text[]))
       and ($3::text = '' or m.company_name ilike '%' || $3 || '%')
     order by m.created_at desc
     offset $4 limit $5`,
    [filter.userId || null, statuses, filter.q, (filter.page - 1) * filter.pageSize, filter.pageSize],
  );
  return { rows, total: rows[0]?.total_count ?? 0 };
}

export async function sendCounts() {
  const { rows } = await getPool().query<{ status: SendRecordStatus; total: number }>(
    `select status, count(*)::int as total from message_sends group by status`,
  );
  return Object.fromEntries(rows.map((row) => [row.status, row.total])) as Partial<Record<SendRecordStatus, number>>;
}
