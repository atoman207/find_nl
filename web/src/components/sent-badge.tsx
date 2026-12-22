import Link from "next/link";
import type { SendSummary } from "@/lib/messages";
import { STATUS_LABEL, STATUS_TONE, dateTimeFormat } from "@/lib/send-status";

/** Who last contacted a company and when, linking to its message history. */
export function SentBadge({ summary, companyId }: { summary: SendSummary | undefined; companyId: string }) {
  if (!summary) return null;
  const shown = summary.delivered ?? summary.last;
  const tone = STATUS_TONE[shown.status];
  return (
    <Link href={`/bedrijf/${companyId}#messages`} className={`sent-badge tone-${tone}`}>
      <span className="font-semibold">{summary.delivered ? STATUS_LABEL[shown.status] : "Last attempt failed"}</span>
      <span>
        {" "}
        by <strong>{shown.userName}</strong> · {dateTimeFormat.format(new Date(shown.at))}
        {summary.delivered && summary.delivered.count > 1 ? ` · ${summary.delivered.count}×` : ""}
        {summary.delivered?.via ? <span className="block text-xs">Same website as {summary.delivered.via}</span> : null}
      </span>
    </Link>
  );
}
