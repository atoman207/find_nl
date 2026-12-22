import { getPool } from "@/lib/db";
import { EMPTY_SENDER, type SendOutcome, type SenderDetails } from "@/lib/contact-form";
import { invalidateDirectoryCounts } from "@/lib/data";
import { dateTimeFormat } from "@/lib/send-status";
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

type SenderRow = Record<string, string> & { user_id?: string };

function senderFromRow(row: SenderRow | undefined): SenderDetails {
  if (!row) return { ...EMPTY_SENDER };
  return {
    firstName: row.first_name,
    lastName: row.last_name,
    company: row.company,
    email: row.email,
    phone: row.phone,
    website: row.website,
    jobTitle: row.job_title ?? "",
    address: row.address ?? "",
    postcode: row.postcode ?? "",
    city: row.city ?? "",
    country: row.country ?? "",
    subject: row.subject,
    message: row.message,
    additional: row.additional ?? "",
  };
}

const SENDER_COLUMNS = `user_id::text, first_name, last_name, company, email, phone, website, job_title, address, postcode, city, country,
            subject, message, additional`;

export async function getSenderProfile(userId: string): Promise<SenderDetails> {
  const { rows } = await getPool().query<SenderRow>(`select ${SENDER_COLUMNS} from sender_profiles where user_id = $1`, [userId]);
  return senderFromRow(rows[0]);
}

export async function getSenderProfiles(userIds: string[]): Promise<Map<string, SenderDetails>> {
  const profiles = new Map(userIds.map((id) => [id, { ...EMPTY_SENDER }]));
  if (userIds.length === 0) return profiles;
  const { rows } = await getPool().query<SenderRow>(
    `select ${SENDER_COLUMNS} from sender_profiles where user_id = any($1::uuid[])`,
    [userIds],
  );
  for (const row of rows) {
    if (row.user_id) profiles.set(row.user_id, senderFromRow(row));
  }
  return profiles;
}

export async function saveSenderProfile(userId: string, sender: SenderDetails) {
  await getPool().query(
    `insert into sender_profiles (
       user_id, first_name, last_name, company, email, phone, website, job_title, address, postcode, city, country,
       subject, message, additional, updated_at
     )
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, now())
     on conflict (user_id) do update set first_name = $2, last_name = $3, company = $4, email = $5, phone = $6,
       website = $7, job_title = $8, address = $9, postcode = $10, city = $11, country = $12,
       subject = $13, message = $14, additional = $15, updated_at = now()`,
    [
      userId,
      sender.firstName,
      sender.lastName,
      sender.company,
      sender.email,
      sender.phone,
      sender.website,
      sender.jobTitle,
      sender.address,
      sender.postcode,
      sender.city,
      sender.country,
      sender.subject,
      sender.message,
      sender.additional,
    ],
  );
}

export type Delivery = {
  userName: string;
  at: Date;
  status: SendRecordStatus;
  /** The company that received it, when it is another company on the same website. */
  via: string | null;
  siteKey: string | null;
};

/**
 * The latest message (sent, submitted or sent by hand) to this company or to any company on the same website, if any.
 * Companies on one site share its contact form, so such a company is not sent another.
 */
export async function getDelivery(company: { external_id: string; site_key: string | null }): Promise<Delivery | null> {
  const { rows } = await getPool().query<{
    user_name: string;
    created_at: Date;
    status: SendRecordStatus;
    company_external_id: string;
    company_name: string;
    site_key: string | null;
  }>(
    `select user_name, created_at, status, company_external_id, company_name, site_key
     from message_sends
     where (company_external_id = $1 or ($2::text is not null and site_key = $2::text)) and status = any($3)
     order by created_at desc
     limit 1`,
    [company.external_id, company.site_key, DELIVERED],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    userName: row.user_name,
    at: row.created_at,
    status: row.status,
    via: row.company_external_id === company.external_id ? null : row.company_name,
    siteKey: row.site_key,
  };
}

// Sites being sent to right now on this server, so two users (or two tabs) cannot send to one site at once.
const sending = new Set<string>();

/**
 * Reserves a company's website (or the company, when it has none) for one send. Returns a release function, or null
 * when a send to it is already running.
 */
export function claimSend(company: { external_id: string; site_key: string | null }) {
  const key = company.site_key ? `site:${company.site_key}` : `company:${company.external_id}`;
  if (sending.has(key)) return null;
  sending.add(key);
  return () => {
    sending.delete(key);
  };
}

/** The error answered when a company, or its website, already received a message. */
export function alreadySentError(delivery: Delivery) {
  const when = dateTimeFormat.format(delivery.at);
  return {
    error: delivery.via
      ? `This website${delivery.siteKey ? ` (${delivery.siteKey})` : ""} was already messaged by ${delivery.userName} on ${when}, for ${delivery.via}. Messages are not sent twice to one site.`
      : `Already contacted by ${delivery.userName} on ${when}. Messages are not sent twice.`,
    alreadySent: { userName: delivery.userName, at: delivery.at, status: delivery.status, via: delivery.via },
  };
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
  invalidateDirectoryCounts();
  return rows[0];
}

export type SendSummary = {
  /** The latest successful (or manual) send, if any. */
  delivered: {
    userName: string;
    at: Date;
    status: SendRecordStatus;
    count: number;
    /** Set when the message went to another company on the same website. */
    via?: string | null;
  } | null;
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

/** A company's messages, newest first, by the company's id (read together with the company itself). */
export async function listSendsForCompanyId(companyId: string) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(companyId)) return [];
  const { rows } = await getPool().query<SendRecord>(
    `select ${SEND_COLUMNS}
     from message_sends m left join companies c on c.external_id = m.company_external_id
     where m.company_external_id = (select external_id from companies where id = $1)
     order by m.created_at desc`,
    [companyId],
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

export type SendDayCount = {
  userId: string;
  day: string;
  successful: number;
  failed: number;
  total: number;
};

/** Daily send counts per account, in Japan time, for the admin charts. */
export async function listSendDays(days = 365): Promise<SendDayCount[]> {
  const { rows } = await getPool().query<SendDayCount>(
    `select m.user_id::text as "userId",
            to_char((m.created_at at time zone 'Asia/Tokyo'), 'YYYY-MM-DD') as day,
            count(*) filter (where m.status in ('sent', 'unconfirmed', 'manual'))::int as successful,
            count(*) filter (where m.status = 'failed')::int as failed,
            count(*)::int as total
     from message_sends m
     where m.user_id is not null
       and m.created_at >= (now() - ($1::int * interval '1 day'))
     group by 1, 2
     order by 2`,
    [Math.max(1, Math.min(730, days))],
  );
  return rows;
}
