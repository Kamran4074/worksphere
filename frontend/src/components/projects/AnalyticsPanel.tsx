"use client";

// Project analytics computed by the FastAPI service (via Express, cached in Redis).
import { useQuery } from "@tanstack/react-query";
import { apiFetch, errorMessage } from "@/lib/api";

interface Summary {
  projectHealth: { status: string; completion_rate: number | null; overdue_tasks: number; open_tasks: number }[];
  cycleTime: { avg_days: number | null; completed_tasks: number };
  delivery: { completed_in_period: number; on_time_rate: number | null };
}

const HEALTH_STYLE: Record<string, string> = {
  ON_TRACK: "bg-emerald-50 text-emerald-800",
  AT_RISK: "bg-amber-50 text-amber-800",
  OFF_TRACK: "bg-red-50 text-red-800",
};

const percent = (v: number | null | undefined) => (v === null || v === undefined ? "—" : `${Math.round(v * 100)}%`);

export function AnalyticsPanel({ orgId, projectId }: { orgId: string; projectId: string }) {
  const query = useQuery({
    queryKey: ["orgs", orgId, "projects", projectId, "analytics"],
    queryFn: () => apiFetch<{ data: Summary }>(`/orgs/${orgId}/analytics/projects/${projectId}`),
    retry: false,
  });

  if (query.isPending) return <p className="text-sm text-slate-500">Loading analytics…</p>;
  if (query.isError) return <p className="text-sm text-slate-500">Analytics unavailable: {errorMessage(query.error)}</p>;

  const health = query.data.data.projectHealth[0];
  const { cycleTime, delivery } = query.data.data;
  const stats = [
    { label: "Health", value: health ? health.status.replace("_", " ") : "No tasks", style: HEALTH_STYLE[health?.status ?? ""] ?? "bg-slate-50" },
    { label: "Completed", value: percent(health?.completion_rate) },
    { label: "Overdue", value: String(health?.overdue_tasks ?? 0) },
    { label: "Avg cycle time", value: cycleTime.avg_days === null ? "—" : `${cycleTime.avg_days} days` },
    { label: "On time", value: percent(delivery.on_time_rate) },
  ];

  return (
    <section aria-label="Project analytics" className="grid grid-cols-2 gap-3 sm:grid-cols-5">
      {stats.map((s) => (
        <div key={s.label} className={`rounded-lg border border-slate-200 px-3 py-2 ${s.style ?? "bg-white"}`}>
          <p className="text-xs text-slate-500">{s.label}</p>
          <p className="text-lg font-semibold">{s.value}</p>
        </div>
      ))}
    </section>
  );
}
