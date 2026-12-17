"use client";

import { useEffect, useState } from "react";
import { GhostButton, PrimaryButton } from "@/components/admin/ui";
import { useI18n } from "@/components/providers/i18n-provider";
import { DateField } from "@/components/ui/date-fields";
import { SectionCard } from "@/components/ui/section-card";
import { formatDateDisplay } from "@/lib/admin/meeting-time";
import type { ClockStartInfo } from "@/lib/attendance/clock-start";

type Loaded = ClockStartInfo & { canEdit: boolean };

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
    const str = (value: unknown) => (typeof value === "string" ? value : null);
    return {
      ok: true,
      data: {
        clockStart: str(payload.clockStart),
        configured: str(payload.configured),
        firstShiftDate: str(payload.firstShiftDate),
        canEdit: payload.canEdit === true,
      },
    };
  } catch {
    return { ok: false, error: "NETWORK" };
  }
}

/**
 * Settings → "Attendance clock start". Only owners and managers change it (the server checks).
 * Empty = the date of the business's first shift (computed, not stored).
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
      setValue(result.data.configured ?? "");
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
    setValue(result.data.configured ?? "");
    setMessage({ kind: "ok", text: t("clockStart.saved") });
  }

  if (!info) return null;
  const changed = (value || null) !== info.configured;

  return (
    <SectionCard title={t("clockStart.title")}>
      <div className="grid max-w-xl gap-3" data-testid="clock-start-settings">
        <p className="text-sm text-slate-600">{t("clockStart.help")}</p>
        <div className="max-w-xs">
          <DateField
            value={value}
            onChange={setValue}
            today={today}
            max={today}
            disabled={!info.canEdit || busy}
            placeholder={info.firstShiftDate ? formatDateDisplay(info.firstShiftDate) : t("clockStart.title")}
            aria-label={t("clockStart.title")}
            testId="clock-start-field"
          />
        </div>
        <p className="text-xs text-slate-500">
          {info.firstShiftDate ? t("clockStart.default", { date: formatDateDisplay(info.firstShiftDate) }) : t("clockStart.noShifts")}
          {info.clockStart ? <span className="mt-0.5 block font-medium text-slate-700">{t("clockStart.inEffect", { date: formatDateDisplay(info.clockStart) })}</span> : null}
        </p>
        {info.canEdit ? (
          <div className="flex flex-wrap items-center gap-2">
            <PrimaryButton disabled={busy || !changed || !value} onClick={() => void save(value)}>{t("common.save")}</PrimaryButton>
            {info.configured ? (
              <GhostButton disabled={busy} onClick={() => void save(null)}>{t("clockStart.reset")}</GhostButton>
            ) : null}
          </div>
        ) : (
          <p className="text-xs text-slate-500">{t("clockStart.managersOnly")}</p>
        )}
        {message ? (
          <p className={`text-sm ${message.kind === "ok" ? "text-emerald-700 dark:text-emerald-300" : "text-red-600"}`} role="status">{message.text}</p>
        ) : null}
      </div>
    </SectionCard>
  );
}
