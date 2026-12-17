"use client";

import { useEffect, useState } from "react";
import { GhostButton, PrimaryButton } from "@/components/admin/ui";
import { useI18n } from "@/components/providers/i18n-provider";
import { DateField } from "@/components/ui/date-fields";
import { SectionCard } from "@/components/ui/section-card";
import { formatDateDisplay } from "@/lib/admin/meeting-time";
import { sanitizeClockStarts, type ClockStarts } from "@/lib/attendance/clock-start";

type Loaded = ClockStarts & { employees: Array<{ id: string; name: string }> };

async function call(url: string, init?: RequestInit): Promise<{ ok: true; data: Loaded } | { ok: false; error: string }> {
  try {
    const response = await fetch(url, {
      credentials: "include",
      cache: "no-store",
      ...init,
      headers: init?.body ? { "Content-Type": "application/json" } : undefined,
    });
    const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (!response.ok || payload.error) return { ok: false, error: String(payload.error || "LOAD_FAILED") };
    const starts = sanitizeClockStarts(payload) ?? { override: null, byEmployee: {} };
    const employees = Array.isArray(payload.employees)
      ? (payload.employees as Array<Record<string, unknown>>)
        .filter((item) => typeof item.id === "string")
        .map((item) => ({ id: String(item.id), name: typeof item.name === "string" ? item.name : "—" }))
      : [];
    return { ok: true, data: { ...starts, employees } };
  } catch {
    return { ok: false, error: "NETWORK" };
  }
}

/**
 * Settings → "Attendance clock start". Default: each employee from their own first shift
 * (computed). An owner/manager may save one date that overrides it for everyone; "back to default"
 * removes the override. The table shows each employee's actual start. Owners/managers only.
 */
export function ClockStartSettings({ businessId, today }: { businessId: string; today: string }) {
  const { t } = useI18n();
  const [info, setInfo] = useState<Loaded | null>(null);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  useEffect(() => {
    let alive = true;
    void call(`/api/attendance/clock-start?${new URLSearchParams({ businessId })}`).then((result) => {
      if (!alive || !result.ok) return;
      setInfo(result.data);
      setValue(result.data.override ?? "");
    });
    return () => {
      alive = false;
    };
  }, [businessId]);

  async function save(next: string | null) {
    setBusy(true);
    setMessage(null);
    const result = await call("/api/attendance/clock-start", {
      method: "POST",
      body: JSON.stringify({ businessId, clockStart: next }),
    });
    setBusy(false);
    if (!result.ok) {
      setMessage({ kind: "error", text: result.error === "FORBIDDEN" ? t("clockStart.managersOnly") : t("clockStart.failed") });
      return;
    }
    setInfo(result.data);
    setValue(result.data.override ?? "");
    setMessage({ kind: "ok", text: t("clockStart.saved") });
  }

  if (!info) return null;
  const changed = (value || null) !== info.override;

  return (
    <SectionCard title={t("clockStart.title")}>
      <div className="grid max-w-xl gap-3" data-testid="clock-start-settings">
        <p className="text-sm text-slate-600">{t("clockStart.help")}</p>
        <p className="text-sm font-medium text-slate-700">{t("clockStart.default")}</p>
        <p className="text-xs text-slate-500">{t("clockStart.overrideHelp")}</p>
        <div className="max-w-xs">
          <DateField
            value={value}
            onChange={setValue}
            today={today}
            max={today}
            disabled={busy}
            placeholder={t("clockStart.title")}
            aria-label={t("clockStart.title")}
            testId="clock-start-field"
          />
        </div>
        {info.override ? (
          <p className="text-xs font-medium text-sky-700 dark:text-sky-300" data-testid="clock-start-override">
            {t("clockStart.overrideActive", { date: formatDateDisplay(info.override) })}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-2">
          <PrimaryButton disabled={busy || !changed || !value} onClick={() => void save(value)}>{t("common.save")}</PrimaryButton>
          {info.override ? (
            <GhostButton disabled={busy} onClick={() => void save(null)}>{t("clockStart.reset")}</GhostButton>
          ) : null}
        </div>
        {message ? (
          <p className={`text-sm ${message.kind === "ok" ? "text-emerald-700 dark:text-emerald-300" : "text-red-600"}`} role="status">{message.text}</p>
        ) : null}

        {info.employees.length ? (
          <div className="overflow-hidden rounded-xl border border-[var(--line)]">
            <table className="w-full text-sm" data-testid="clock-start-table">
              <thead className="bg-slate-50 text-xs text-slate-500">
                <tr>
                  <th className="px-3 py-2 text-start">{t("common.employee")}</th>
                  <th className="px-3 py-2 text-start">{t("clockStart.colStart")}</th>
                </tr>
              </thead>
              <tbody>
                {info.employees.map((employee) => {
                  const own = info.byEmployee[employee.id] ?? null;
                  const date = info.override ?? own;
                  return (
                    <tr key={employee.id} className="border-t border-slate-100 align-top">
                      <td className="px-3 py-2 font-medium text-slate-800">{employee.name}</td>
                      <td className="px-3 py-2">
                        {date ? <span className="tabular-nums">{formatDateDisplay(date)}</span> : null}
                        <span className="block text-xs text-slate-500">
                          {info.override ? t("clockStart.sourceOverride") : own ? t("clockStart.sourceOwn") : t("clockStart.noShiftsEmployee")}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>
    </SectionCard>
  );
}
