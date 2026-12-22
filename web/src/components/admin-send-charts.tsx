"use client";

import { useMemo, useState } from "react";
import { formatCount } from "@/lib/format";
import type { SendDayCount } from "@/lib/messages";
import type { UserSummary } from "@/lib/users";

type Period = "day" | "week" | "month";
type ChartKind = "line" | "bar" | "pie";
type SeriesKey = "successful" | "failed" | "total";

const SERIES: { key: SeriesKey; label: string; color: string }[] = [
  { key: "successful", label: "Successful", color: "#15803d" },
  { key: "failed", label: "Failed", color: "#dc2626" },
  { key: "total", label: "Total", color: "#334155" },
];

const PERIODS: { key: Period; label: string }[] = [
  { key: "day", label: "Day" },
  { key: "week", label: "Week" },
  { key: "month", label: "Month" },
];

const CHARTS: { key: ChartKind; label: string }[] = [
  { key: "line", label: "Line chart" },
  { key: "bar", label: "Bar chart" },
  { key: "pie", label: "Pie chart" },
];

const USER_COLORS = ["#0f766e", "#1d4ed8", "#7c3aed", "#c2410c", "#0e7490", "#be185d", "#4d7c0f", "#a16207"];

const SERIES_DASH: Record<SeriesKey, string | undefined> = {
  successful: undefined,
  failed: "6 4",
  total: "2 3",
};

type Point = { key: string; label: string; successful: number; failed: number; total: number };

function pad(value: number) {
  return String(value).padStart(2, "0");
}

function isoDate(date: Date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function parseDay(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function weekStart(value: string) {
  const date = parseDay(value);
  const shift = (date.getDay() + 6) % 7;
  date.setDate(date.getDate() - shift);
  return isoDate(date);
}

function monthStart(value: string) {
  return value.slice(0, 7);
}

function bucketKey(day: string, period: Period) {
  if (period === "week") return weekStart(day);
  if (period === "month") return monthStart(day);
  return day;
}

function bucketLabel(key: string, period: Period) {
  if (period === "month") {
    const [year, month] = key.split("-").map(Number);
    return new Date(year, month - 1, 1).toLocaleDateString("en-GB", { month: "short", year: "numeric" });
  }
  if (period === "week") {
    return `Week of ${parseDay(key).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`;
  }
  return parseDay(key).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

function emptyPoint(key: string, period: Period): Point {
  return { key, label: bucketLabel(key, period), successful: 0, failed: 0, total: 0 };
}

function addDays(date: Date, amount: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + amount);
  return next;
}

/** Buckets for the chosen period, including empty ones so the line stays continuous. */
function periodKeys(period: Period, today = new Date()) {
  const keys: string[] = [];
  if (period === "day") {
    for (let i = 29; i >= 0; i -= 1) keys.push(isoDate(addDays(today, -i)));
    return keys;
  }
  if (period === "week") {
    const start = parseDay(weekStart(isoDate(today)));
    for (let i = 11; i >= 0; i -= 1) keys.push(isoDate(addDays(start, -i * 7)));
    return keys;
  }
  for (let i = 11; i >= 0; i -= 1) {
    const date = new Date(today.getFullYear(), today.getMonth() - i, 1);
    keys.push(`${date.getFullYear()}-${pad(date.getMonth() + 1)}`);
  }
  return keys;
}

function pointsForUser(rows: SendDayCount[], userId: string, period: Period): Point[] {
  const map = new Map(periodKeys(period).map((key) => [key, emptyPoint(key, period)]));
  for (const row of rows) {
    if (row.userId !== userId) continue;
    const key = bucketKey(row.day, period);
    const point = map.get(key);
    if (!point) continue;
    point.successful += row.successful;
    point.failed += row.failed;
    point.total += row.total;
  }
  return [...map.values()];
}

function seriesValue(point: Point, key: SeriesKey) {
  return point[key];
}

function userColor(index: number) {
  return USER_COLORS[index % USER_COLORS.length];
}

function userLabel(user: UserSummary, currentUserId: string) {
  return `${user.username}${user.id === currentUserId ? " (you)" : ""}`;
}

/** Count used for a user's pie slice: total if that series is on, otherwise the selected successful/failed counts. */
function pieValue(point: Point, series: SeriesKey[]) {
  if (series.includes("total")) return point.total;
  return (series.includes("successful") ? point.successful : 0) + (series.includes("failed") ? point.failed : 0);
}

type UserSeries = {
  id: string;
  label: string;
  color: string;
  points: Point[];
};

function tickEvery(length: number) {
  return Math.ceil(length / 6);
}

/** Round the axis up so tick labels stay on whole message counts. */
function yScale(maxValue: number) {
  const max = Math.max(1, maxValue);
  const raw = max / 4;
  const exp = Math.floor(Math.log10(Math.max(raw, 1)));
  const base = 10 ** exp;
  const frac = raw / base;
  const step = (frac <= 1 ? 1 : frac <= 2 ? 2 : frac <= 5 ? 5 : 10) * base;
  const top = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let value = 0; value <= top; value += step) ticks.push(value);
  return { top, ticks };
}

function YAxis({
  padX,
  padY,
  innerH,
  width,
  right,
  top,
  ticks,
}: {
  padX: number;
  padY: number;
  innerH: number;
  width: number;
  right: number;
  top: number;
  ticks: number[];
}) {
  const y = (value: number) => padY + innerH - (value / top) * innerH;
  return (
    <g>
      {ticks.map((tick) => (
        <g key={tick}>
          {tick > 0 ? <line x1={padX} y1={y(tick)} x2={width - right} y2={y(tick)} className="send-chart-grid" /> : null}
          <text x={padX - 6} y={y(tick) + 3} textAnchor="end" className="send-chart-tick send-chart-y-tick">
            {formatCount(tick)}
          </text>
        </g>
      ))}
    </g>
  );
}

function LineChart({ points, series }: { points: Point[]; series: SeriesKey[] }) {
  const width = 640;
  const height = 220;
  const padX = 42;
  const padY = 18;
  const padRight = 16;
  const innerW = width - padX - padRight;
  const innerH = height - padY * 2;
  const max = Math.max(1, ...points.flatMap((point) => series.map((key) => seriesValue(point, key))));
  const { top, ticks } = yScale(max);
  const x = (index: number) => padX + (points.length <= 1 ? innerW / 2 : (index / (points.length - 1)) * innerW);
  const y = (value: number) => padY + innerH - (value / top) * innerH;

  return (
    <svg className="send-chart-svg" viewBox={`0 0 ${width} ${height}`} role="img">
      <YAxis padX={padX} padY={padY} innerH={innerH} width={width} right={padRight} top={top} ticks={ticks} />
      <line x1={padX} y1={padY + innerH} x2={width - padRight} y2={padY + innerH} className="send-chart-axis" />
      <line x1={padX} y1={padY} x2={padX} y2={padY + innerH} className="send-chart-axis" />
      {series.map((key) => {
        const color = SERIES.find((item) => item.key === key)?.color ?? "#334155";
        const d = points
          .map((point, index) => `${index === 0 ? "M" : "L"} ${x(index).toFixed(1)} ${y(seriesValue(point, key)).toFixed(1)}`)
          .join(" ");
        return (
          <g key={key}>
            <path d={d} fill="none" stroke={color} strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" />
            {points.map((point, index) => (
              <circle key={`${key}-${point.key}`} cx={x(index)} cy={y(seriesValue(point, key))} r="3" fill={color} />
            ))}
          </g>
        );
      })}
      {points.map((point, index) =>
        index % Math.ceil(points.length / 6) === 0 || index === points.length - 1 ? (
          <text key={point.key} x={x(index)} y={height - 4} textAnchor="middle" className="send-chart-tick">
            {point.label}
          </text>
        ) : null,
      )}
    </svg>
  );
}

function BarChart({ points, series }: { points: Point[]; series: SeriesKey[] }) {
  const width = 640;
  const height = 220;
  const padX = 42;
  const padY = 18;
  const padRight = 16;
  const innerW = width - padX - padRight;
  const innerH = height - padY * 2;
  const max = Math.max(1, ...points.flatMap((point) => series.map((key) => seriesValue(point, key))));
  const { top, ticks } = yScale(max);
  const groupW = innerW / Math.max(points.length, 1);
  const barW = Math.max(3, (groupW * 0.7) / Math.max(series.length, 1));

  return (
    <svg className="send-chart-svg" viewBox={`0 0 ${width} ${height}`} role="img">
      <YAxis padX={padX} padY={padY} innerH={innerH} width={width} right={padRight} top={top} ticks={ticks} />
      <line x1={padX} y1={padY + innerH} x2={width - padRight} y2={padY + innerH} className="send-chart-axis" />
      <line x1={padX} y1={padY} x2={padX} y2={padY + innerH} className="send-chart-axis" />
      {points.map((point, index) => {
        const origin = padX + index * groupW + groupW * 0.15;
        return (
          <g key={point.key}>
            {series.map((key, seriesIndex) => {
              const color = SERIES.find((item) => item.key === key)?.color ?? "#334155";
              const value = seriesValue(point, key);
              const h = (value / top) * innerH;
              return (
                <rect
                  key={key}
                  x={origin + seriesIndex * barW}
                  y={padY + innerH - h}
                  width={Math.max(2, barW - 1)}
                  height={h}
                  fill={color}
                  rx="2"
                />
              );
            })}
            {index % Math.ceil(points.length / 6) === 0 || index === points.length - 1 ? (
              <text x={padX + index * groupW + groupW / 2} y={height - 4} textAnchor="middle" className="send-chart-tick">
                {point.label}
              </text>
            ) : null}
          </g>
        );
      })}
    </svg>
  );
}

function piePath(cx: number, cy: number, r: number, start: number, end: number) {
  const toXY = (angle: number) => [cx + r * Math.cos(angle), cy + r * Math.sin(angle)] as const;
  const [x1, y1] = toXY(start);
  const [x2, y2] = toXY(end);
  const large = end - start > Math.PI ? 1 : 0;
  return `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2} Z`;
}

function PieChart({ points, series }: { points: Point[]; series: SeriesKey[] }) {
  // Total already includes successful and failed sends, so it is not a third slice.
  const sliceKeys = series.includes("successful") || series.includes("failed") ? series.filter((key) => key !== "total") : series;
  const totals = SERIES.filter((item) => series.includes(item.key)).map((item) => ({
    key: item.key,
    label: item.label,
    color: item.color,
    value: points.reduce((sum, point) => sum + seriesValue(point, item.key), 0),
  }));
  const slices = totals.filter((item) => sliceKeys.includes(item.key));
  const sum = slices.reduce((acc, item) => acc + item.value, 0);
  let angle = -Math.PI / 2;

  return (
    <div className="send-pie">
      <svg className="send-chart-svg send-pie-svg" viewBox="0 0 220 220" role="img">
        {sum === 0 ? (
          <circle cx="110" cy="110" r="78" fill="#e8ecef" />
        ) : (
          slices.map((item) => {
            if (item.value <= 0) return null;
            const sweep = (item.value / sum) * Math.PI * 2;
            if (sweep >= Math.PI * 2 - 1e-6) {
              angle += sweep;
              return <circle key={item.key} cx="110" cy="110" r="78" fill={item.color} />;
            }
            const path = piePath(110, 110, 78, angle, angle + sweep);
            angle += sweep;
            return <path key={item.key} d={path} fill={item.color} />;
          })
        )}
        <circle cx="110" cy="110" r="42" fill="#fff" />
        <text x="110" y="106" textAnchor="middle" className="send-pie-total">
          {formatCount(sum)}
        </text>
        <text x="110" y="124" textAnchor="middle" className="send-pie-caption">
          messages
        </text>
      </svg>
      <ul className="send-pie-legend">
        {totals.map((item) => (
          <li key={item.key}>
            <span className="send-pie-swatch" style={{ background: item.color }} />
            {item.label}: {formatCount(item.value)}
          </li>
        ))}
      </ul>
    </div>
  );
}

function SummaryLineChart({ users, series }: { users: UserSeries[]; series: SeriesKey[] }) {
  const width = 860;
  const height = 280;
  const padX = 46;
  const padY = 20;
  const padRight = 18;
  const innerW = width - padX - padRight;
  const innerH = height - padY * 2;
  const labels = users[0]?.points ?? [];
  const max = Math.max(
    1,
    ...users.flatMap((user) => user.points.flatMap((point) => series.map((key) => seriesValue(point, key)))),
  );
  const { top, ticks } = yScale(max);
  const x = (index: number) => padX + (labels.length <= 1 ? innerW / 2 : (index / (labels.length - 1)) * innerW);
  const y = (value: number) => padY + innerH - (value / top) * innerH;
  const step = tickEvery(labels.length);

  return (
    <svg className="send-chart-svg" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Messages sent by all selected users">
      <YAxis padX={padX} padY={padY} innerH={innerH} width={width} right={padRight} top={top} ticks={ticks} />
      <line x1={padX} y1={padY + innerH} x2={width - padRight} y2={padY + innerH} className="send-chart-axis" />
      <line x1={padX} y1={padY} x2={padX} y2={padY + innerH} className="send-chart-axis" />
      {users.map((user) =>
        series.map((key) => {
          const d = user.points
            .map((point, index) => `${index === 0 ? "M" : "L"} ${x(index).toFixed(1)} ${y(seriesValue(point, key)).toFixed(1)}`)
            .join(" ");
          return (
            <g key={`${user.id}-${key}`}>
              <path
                d={d}
                fill="none"
                stroke={user.color}
                strokeWidth="2.2"
                strokeDasharray={SERIES_DASH[key]}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              {user.points.map((point, index) => (
                <circle
                  key={`${user.id}-${key}-${point.key}`}
                  cx={x(index)}
                  cy={y(seriesValue(point, key))}
                  r="2.6"
                  fill={user.color}
                />
              ))}
            </g>
          );
        }),
      )}
      {labels.map((point, index) =>
        index % step === 0 || index === labels.length - 1 ? (
          <text key={point.key} x={x(index)} y={height - 4} textAnchor="middle" className="send-chart-tick">
            {point.label}
          </text>
        ) : null,
      )}
    </svg>
  );
}

function SummaryBarChart({ users, series }: { users: UserSeries[]; series: SeriesKey[] }) {
  const width = 860;
  const height = 280;
  const padX = 46;
  const padY = 20;
  const padRight = 18;
  const innerW = width - padX - padRight;
  const innerH = height - padY * 2;
  const labels = users[0]?.points ?? [];
  const barsPerGroup = Math.max(users.length * series.length, 1);
  const max = Math.max(
    1,
    ...users.flatMap((user) => user.points.flatMap((point) => series.map((key) => seriesValue(point, key)))),
  );
  const { top, ticks } = yScale(max);
  const groupW = innerW / Math.max(labels.length, 1);
  const barW = Math.max(2, (groupW * 0.78) / barsPerGroup);
  const step = tickEvery(labels.length);

  return (
    <svg className="send-chart-svg" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Messages sent by all selected users">
      <YAxis padX={padX} padY={padY} innerH={innerH} width={width} right={padRight} top={top} ticks={ticks} />
      <line x1={padX} y1={padY + innerH} x2={width - padRight} y2={padY + innerH} className="send-chart-axis" />
      <line x1={padX} y1={padY} x2={padX} y2={padY + innerH} className="send-chart-axis" />
      {labels.map((point, index) => {
        const origin = padX + index * groupW + groupW * 0.11;
        let barIndex = 0;
        return (
          <g key={point.key}>
            {users.map((user) =>
              series.map((key) => {
                const value = user.points[index] ? seriesValue(user.points[index], key) : 0;
                const h = (value / top) * innerH;
                const x = origin + barIndex * barW;
                barIndex += 1;
                return (
                  <rect
                    key={`${user.id}-${key}`}
                    x={x}
                    y={padY + innerH - h}
                    width={Math.max(1.5, barW - 0.6)}
                    height={h}
                    fill={user.color}
                    opacity={key === "failed" ? 0.7 : key === "total" ? 0.45 : 1}
                    rx="1.5"
                  />
                );
              }),
            )}
            {index % step === 0 || index === labels.length - 1 ? (
              <text x={padX + index * groupW + groupW / 2} y={height - 4} textAnchor="middle" className="send-chart-tick">
                {point.label}
              </text>
            ) : null}
          </g>
        );
      })}
    </svg>
  );
}

function SummaryPieChart({ users, series }: { users: UserSeries[]; series: SeriesKey[] }) {
  const slices = users.map((user) => ({
    key: user.id,
    label: user.label,
    color: user.color,
    value: user.points.reduce((sum, point) => sum + pieValue(point, series), 0),
  }));
  const sum = slices.reduce((acc, item) => acc + item.value, 0);
  let angle = -Math.PI / 2;

  return (
    <div className="send-pie">
      <svg className="send-chart-svg send-pie-svg send-summary-pie" viewBox="0 0 220 220" role="img" aria-label="Share of messages by user">
        {sum === 0 ? (
          <circle cx="110" cy="110" r="78" fill="#e8ecef" />
        ) : (
          slices.map((item) => {
            if (item.value <= 0) return null;
            const sweep = (item.value / sum) * Math.PI * 2;
            if (sweep >= Math.PI * 2 - 1e-6) {
              angle += sweep;
              return <circle key={item.key} cx="110" cy="110" r="78" fill={item.color} />;
            }
            const path = piePath(110, 110, 78, angle, angle + sweep);
            angle += sweep;
            return <path key={item.key} d={path} fill={item.color} />;
          })
        )}
        <circle cx="110" cy="110" r="42" fill="#fff" />
        <text x="110" y="106" textAnchor="middle" className="send-pie-total">
          {formatCount(sum)}
        </text>
        <text x="110" y="124" textAnchor="middle" className="send-pie-caption">
          messages
        </text>
      </svg>
      <ul className="send-pie-legend">
        {slices.map((item) => (
          <li key={item.key}>
            <span className="send-pie-swatch" style={{ background: item.color }} />
            {item.label}: {formatCount(item.value)}
          </li>
        ))}
      </ul>
    </div>
  );
}

function SummaryLegend({ users, series }: { users: UserSeries[]; series: SeriesKey[] }) {
  return (
    <ul className="send-summary-legend">
      {users.map((user) => (
        <li key={user.id}>
          <span className="send-pie-swatch" style={{ background: user.color }} />
          {user.label}
        </li>
      ))}
      {series.length > 1
        ? series.map((key) => {
            const item = SERIES.find((entry) => entry.key === key);
            return (
              <li key={key} className="send-summary-series">
                <span
                  className="send-summary-stroke"
                  style={{
                    borderTopStyle: key === "successful" ? "solid" : key === "failed" ? "dashed" : "dotted",
                    borderTopColor: item?.color,
                  }}
                />
                {item?.label}
              </li>
            );
          })
        : null}
    </ul>
  );
}

export function AdminSendCharts({
  users,
  rows,
  currentUserId,
}: {
  users: UserSummary[];
  rows: SendDayCount[];
  currentUserId: string;
}) {
  const [period, setPeriod] = useState<Period>("day");
  const [chart, setChart] = useState<ChartKind>("line");
  const [series, setSeries] = useState<Record<SeriesKey, boolean>>({
    successful: true,
    failed: false,
    total: false,
  });
  const [selected, setSelected] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(users.map((user) => [user.id, true])),
  );

  const activeSeries = SERIES.filter((item) => series[item.key]).map((item) => item.key);
  const visibleUsers = users.filter((user) => selected[user.id]);
  const shown = activeSeries.length ? activeSeries : (["successful"] as SeriesKey[]);

  const summary = useMemo(() => {
    return visibleUsers.reduce(
      (acc, user) => {
        for (const row of rows) {
          if (row.userId !== user.id) continue;
          acc.successful += row.successful;
          acc.failed += row.failed;
          acc.total += row.total;
        }
        return acc;
      },
      { successful: 0, failed: 0, total: 0 },
    );
  }, [rows, visibleUsers]);

  const overviewUsers: UserSeries[] = useMemo(
    () =>
      visibleUsers.map((user) => ({
        id: user.id,
        label: userLabel(user, currentUserId),
        color: userColor(Math.max(0, users.findIndex((item) => item.id === user.id))),
        points: pointsForUser(rows, user.id, period),
      })),
    [visibleUsers, users, currentUserId, rows, period],
  );

  function toggleSeries(key: SeriesKey, on: boolean) {
    setSeries((current) => {
      const next = { ...current, [key]: on };
      if (!next.successful && !next.failed && !next.total) next.successful = true;
      return next;
    });
  }

  return (
    <section className="panel send-charts" aria-labelledby="send-charts-title">
      <div>
        <h2 id="send-charts-title">Messages sent per user</h2>
        <p className="text-sm text-muted">
          Successful sends are green, failed sends are red. By default only successful messages are shown.
        </p>
      </div>

      <div className="send-chart-summary">
        <span>
          Total <strong>{formatCount(summary.total)}</strong>
        </span>
        <span className="tone-ok">
          Successful <strong>{formatCount(summary.successful)}</strong>
        </span>
        <span className="tone-bad">
          Failed <strong>{formatCount(summary.failed)}</strong>
        </span>
      </div>

      <div className="send-chart-toolbar">
        <div className="view-toggle" role="tablist" aria-label="Chart type">
          {CHARTS.map((item) => (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={chart === item.key}
              aria-current={chart === item.key ? "true" : undefined}
              onClick={() => setChart(item.key)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div className="view-toggle" role="tablist" aria-label="Count period">
          {PERIODS.map((item) => (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={period === item.key}
              aria-current={period === item.key ? "true" : undefined}
              onClick={() => setPeriod(item.key)}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div className="send-chart-checks" role="group" aria-label="Which counts to show">
        {SERIES.map((item) => (
          <label key={item.key} className={`select-box${series[item.key] ? " is-checked" : ""}`}>
            <input type="checkbox" checked={series[item.key]} onChange={(event) => toggleSeries(item.key, event.target.checked)} />
            <span style={{ color: item.color }}>{item.label}</span>
          </label>
        ))}
      </div>

      <div className="send-chart-checks" role="group" aria-label="Which users to show">
        {users.map((user) => (
          <label key={user.id} className={`select-box${selected[user.id] ? " is-checked" : ""}`}>
            <input
              type="checkbox"
              checked={Boolean(selected[user.id])}
              onChange={(event) => setSelected((current) => ({ ...current, [user.id]: event.target.checked }))}
            />
            <span>
              {user.username}
              {user.id === currentUserId ? " (you)" : ""}
            </span>
          </label>
        ))}
      </div>

      {visibleUsers.length === 0 ? (
        <p className="text-sm text-muted">Select at least one user to show a chart.</p>
      ) : (
        <>
          <article className="send-chart-card send-chart-summary-card">
            <h3>All selected users</h3>
            <p className="text-sm text-muted">Every selected account on one chart, using the same period and chart type.</p>
            {chart === "line" ? <SummaryLineChart users={overviewUsers} series={shown} /> : null}
            {chart === "bar" ? <SummaryBarChart users={overviewUsers} series={shown} /> : null}
            {chart === "pie" ? <SummaryPieChart users={overviewUsers} series={shown} /> : null}
            {chart === "pie" ? null : <SummaryLegend users={overviewUsers} series={shown} />}
          </article>

          <div className="send-chart-grid">
            {visibleUsers.map((user) => {
              const points = pointsForUser(rows, user.id, period);
              return (
                <article key={user.id} className="send-chart-card">
                  <h3>{userLabel(user, currentUserId)}</h3>
                  {chart === "line" ? <LineChart points={points} series={shown} /> : null}
                  {chart === "bar" ? <BarChart points={points} series={shown} /> : null}
                  {chart === "pie" ? <PieChart points={points} series={shown} /> : null}
                </article>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}
