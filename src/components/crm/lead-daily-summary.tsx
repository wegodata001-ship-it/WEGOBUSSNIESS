"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, ClipboardCopy, Download } from "lucide-react";
import { callOutcomeKey, leadStatusKey } from "@/components/crm/lead-badges";
import { listValueLabel, useLeadLists } from "@/components/crm/lead-lists";
import { localDate } from "@/components/crm/lead-agenda";
import { useI18n } from "@/components/providers/i18n-provider";
import { DateField } from "@/components/ui/date-fields";
import { Spinner } from "@/components/ui/spinner";
import { fetchLeadReport } from "@/lib/crm/client";
import { toCsv, type DailySummary } from "@/lib/crm/lead-report";
import { shiftDateOnly } from "@/lib/dates/format";
import type { MessageKey } from "@/lib/i18n/types";
import { CALL_OUTCOMES, type LeadActivity, type LeadLists } from "@/types/lead";

type Translate = ReturnType<typeof useI18n>["t"];

function clock(date: Date | null) {
  if (!date) return "";
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

/** One line of what was done with a lead (same words as the lead history). */
export function entryText(t: Translate, lists: LeadLists, entry: LeadActivity) {
  if (entry.type === "CALL" && entry.outcome) return `${t("crm.activity.call")}: ${t(callOutcomeKey(entry.outcome))}`;
  if (entry.type === "STATUS" && entry.status) return `${t("crm.activity.status")}: ${t(leadStatusKey(entry.status))}`;
  if (entry.type.startsWith("ACTION_")) {
    const label = listValueLabel(t, lists, "actionTypes", entry.actionTypeId) || t("leadAction.step");
    return `${t(`crm.activity.${entry.type}` as MessageKey)}: ${label}`;
  }
  if (entry.type === "CREATED") return t("crm.activity.created");
  if (entry.type === "ASSIGN") return t("crm.activity.assign");
  return t("crm.activity.note");
}

/** The summary as plain text — to paste into a message to the manager. */
export function summaryText(t: Translate, lists: LeadLists, date: string, summary: DailySummary) {
  const outcomes = CALL_OUTCOMES.filter((outcome) => summary.callsByOutcome[outcome])
    .map((outcome) => `${t(callOutcomeKey(outcome))} ${summary.callsByOutcome[outcome]}`)
    .join(", ");
  const lines = [
    `${t("leadDaily.title")} · ${date.split("-").reverse().join("/")}`,
    `${t("leadDaily.newLeads")}: ${summary.newLeads}`,
    `${t("leadDaily.calls")}: ${summary.calls}${outcomes ? ` (${outcomes})` : ""}`,
    `${t("leadDaily.meetingsScheduled")}: ${summary.meetingsScheduled} · ${t("leadDaily.meetingsHeld")}: ${summary.meetingsHeld}`,
    `${t("leadDaily.statusChanges")}: ${summary.statusChanges}`,
    `${t("leadDaily.won")}: ${summary.won} · ${t("leadDaily.lost")}: ${summary.lost}`,
  ];
  if (summary.leads.length) {
    lines.push("", `${t("leadDaily.perLead")}:`);
    for (const row of summary.leads) {
      const done = row.entries.map((entry) => entryText(t, lists, entry) + (entry.note ? ` (${entry.note.replace(/\s+/g, " ").slice(0, 80)})` : "")).join("; ");
      lines.push(`• ${row.name || row.phone}: ${done}`);
    }
  }
  return lines.join("\n");
}

export function summaryCsv(t: Translate, lists: LeadLists, summary: DailySummary) {
  const rows: Array<Array<string | number>> = [[t("crm.lead"), t("common.phone"), t("leadDaily.time"), t("leadDaily.action"), t("common.note"), t("leadDaily.by")]];
  for (const row of summary.leads) {
    for (const entry of row.entries) {
      rows.push([row.name, row.phone, clock(entry.createdAt), entryText(t, lists, entry), entry.note, entry.byName]);
    }
  }
  return toCsv(rows);
}

export function LeadDailySummary({ businessId, onOpenLead }: { businessId: string; onOpenLead: (id: string) => void }) {
  const { t } = useI18n();
  const { lists } = useLeadLists();
  const today = localDate();
  const [date, setDate] = useState(today);
  const [summary, setSummary] = useState<DailySummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const result = await fetchLeadReport(businessId, date, date);
    setLoading(false);
    if (!result.ok) {
      setError(true);
      return;
    }
    setError(false);
    setSummary(result.report.summary);
  }, [businessId, date]);

  useEffect(() => {
    void load();
  }, [load]);

  async function copy() {
    if (!summary) return;
    try {
      await navigator.clipboard.writeText(summaryText(t, lists, date, summary));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  function download() {
    if (!summary) return;
    const blob = new Blob([summaryCsv(t, lists, summary)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `leads-${date}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  const tile = "rounded-[var(--radius)] border border-[var(--line)] bg-white p-3 shadow-[var(--shadow)]";
  const button = "inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50";

  return (
    <div className="space-y-4" data-testid="lead-daily">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => setDate(shiftDateOnly(date, -1))} aria-label={t("leadAgenda.prev")} className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white hover:bg-slate-50">
            <ChevronRight className="h-4 w-4 ltr:rotate-180" />
          </button>
          <div className="w-52 min-w-0">
            <DateField value={date} max={today} onChange={(next) => next && setDate(next)} aria-label={t("leadDaily.day")} />
          </div>
          <button type="button" disabled={date >= today} onClick={() => setDate(shiftDateOnly(date, 1))} aria-label={t("leadAgenda.next")} className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40">
            <ChevronLeft className="h-4 w-4 ltr:rotate-180" />
          </button>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={button} disabled={!summary} onClick={() => void copy()} data-testid="daily-copy">
            <ClipboardCopy className="h-4 w-4" />
            {copied ? t("leadDaily.copied") : t("leadDaily.copy")}
          </button>
          <button type="button" className={button} disabled={!summary} onClick={download} data-testid="daily-csv">
            <Download className="h-4 w-4" />
            CSV
          </button>
        </div>
      </div>

      {error ? <p className="text-sm text-red-600">{t("crm.loadFailed")}</p> : null}
      {loading && !summary ? <Spinner label={t("common.loading")} /> : null}

      {summary ? (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <div className={tile} data-testid="daily-new"><p className="text-xs text-slate-500">{t("leadDaily.newLeads")}</p><p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">{summary.newLeads}</p></div>
            <div className={tile} data-testid="daily-calls"><p className="text-xs text-slate-500">{t("leadDaily.calls")}</p><p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">{summary.calls}</p></div>
            <div className={tile} data-testid="daily-meetings-scheduled"><p className="text-xs text-slate-500">{t("leadDaily.meetingsScheduled")}</p><p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">{summary.meetingsScheduled}</p></div>
            <div className={tile} data-testid="daily-meetings-held"><p className="text-xs text-slate-500">{t("leadDaily.meetingsHeld")}</p><p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">{summary.meetingsHeld}</p></div>
            <div className={tile} data-testid="daily-status"><p className="text-xs text-slate-500">{t("leadDaily.statusChanges")}</p><p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">{summary.statusChanges}</p></div>
            <div className={tile} data-testid="daily-closed">
              <p className="text-xs text-slate-500">{t("leadDaily.won")} / {t("leadDaily.lost")}</p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">
                <span className="text-emerald-700">{summary.won}</span> <span className="text-slate-400">/</span> <span className="text-slate-500">{summary.lost}</span>
              </p>
            </div>
          </div>

          {summary.calls ? (
            <div className="flex flex-wrap gap-2" data-testid="daily-outcomes">
              {CALL_OUTCOMES.filter((outcome) => summary.callsByOutcome[outcome]).map((outcome) => (
                <span key={outcome} className="rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-700">
                  {t(callOutcomeKey(outcome))} · <b className="tabular-nums">{summary.callsByOutcome[outcome]}</b>
                </span>
              ))}
            </div>
          ) : null}

          <section className="rounded-[var(--radius)] border border-[var(--line)] bg-white shadow-[var(--shadow)]">
            <h3 className="border-b border-slate-100 px-4 py-3 text-sm font-semibold text-slate-900">{t("leadDaily.perLead")}</h3>
            {summary.leads.length ? (
              <ul className="divide-y divide-slate-100" data-testid="daily-leads">
                {summary.leads.map((row) => (
                  <li key={row.leadId} className="px-4 py-3">
                    <button type="button" onClick={() => onOpenLead(row.leadId)} className="font-semibold text-slate-900 hover:underline">
                      {row.name || row.phone || t("crm.noName")}
                    </button>
                    <ul className="mt-1 space-y-0.5">
                      {row.entries.map((entry) => (
                        <li key={entry.id} className="text-sm text-slate-600">
                          <span className="me-2 tabular-nums text-slate-400" dir="ltr">{clock(entry.createdAt)}</span>
                          {entryText(t, lists, entry)}
                          {entry.note ? <span className="text-slate-500"> — {entry.note}</span> : null}
                          {entry.byName ? <span className="text-xs text-slate-400"> · {entry.byName}</span> : null}
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-4 py-6 text-center text-sm text-slate-500">{t("leadDaily.nothing")}</p>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}
