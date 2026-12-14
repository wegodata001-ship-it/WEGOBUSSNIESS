"use client";

import { Building2, Home, LogIn, MapPin, Users } from "lucide-react";
import { useEffect, useState } from "react";
import { Field, GhostButton, Modal, PrimaryButton, inputClass } from "@/components/admin/ui";
import { useI18n } from "@/components/providers/i18n-provider";
import { useWindowDraft } from "@/components/ui/use-window-draft";
import { GEO_TIMEOUT_MS } from "@/lib/attendance/workplace";
import { fetchPickers, type PickerClient } from "@/lib/work-log/client";
import type { GeoStatus, Workplace } from "@/types/work-hours";

export type ClockInChoice = {
  workplace: Workplace | null;
  workplaceClientId: string | null;
  workplaceClientName: string | null;
  geo: { lat: number; lng: number; accuracy: number | null } | null;
  geoStatus: GeoStatus;
};

const PLACES: Array<{ value: Workplace; icon: typeof Building2 }> = [
  { value: "OFFICE", icon: Building2 },
  { value: "HOME", icon: Home },
  { value: "CLIENT", icon: Users },
];

/**
 * Asks the browser for the current position once. Resolves within GEO_TIMEOUT_MS no matter
 * what — including when the permission prompt is ignored, where the browser never answers.
 */
export function requestLocation(timeoutMs = GEO_TIMEOUT_MS): Promise<Pick<ClockInChoice, "geo" | "geoStatus">> {
  return new Promise((resolve) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      resolve({ geo: null, geoStatus: "UNAVAILABLE" });
      return;
    }
    let settled = false;
    const finish = (value: Pick<ClockInChoice, "geo" | "geoStatus">) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(value);
    };
    const timer = window.setTimeout(() => finish({ geo: null, geoStatus: "TIMEOUT" }), timeoutMs);
    try {
      navigator.geolocation.getCurrentPosition(
        (position) => finish({
          geo: { lat: position.coords.latitude, lng: position.coords.longitude, accuracy: position.coords.accuracy ?? null },
          geoStatus: "GRANTED",
        }),
        (error) => finish({
          geo: null,
          geoStatus: error.code === error.PERMISSION_DENIED ? "DENIED" : error.code === error.TIMEOUT ? "TIMEOUT" : "UNAVAILABLE",
        }),
        { enableHighAccuracy: false, timeout: timeoutMs, maximumAge: 60_000 },
      );
    } catch {
      finish({ geo: null, geoStatus: "UNAVAILABLE" });
    }
  });
}

export function ClockInModal({
  businessId,
  busy,
  onCancel,
  onConfirm,
}: {
  businessId: string;
  busy: boolean;
  onCancel: () => void;
  onConfirm: (choice: ClockInChoice) => Promise<void> | void;
}) {
  const { t } = useI18n();
  const [workplace, setWorkplace] = useState<Workplace | null>(null);
  const [clients, setClients] = useState<PickerClient[] | null>(null);
  const [clientKey, setClientKey] = useState("");
  const [clientText, setClientText] = useState("");
  const [shareLocation, setShareLocation] = useState(true);
  const [locating, setLocating] = useState(false);
  // Only the typed text is kept as a draft — never the place choice or the location.
  const win = useWindowDraft({
    form: "clockIn",
    recordId: "note",
    value: { clientText },
    onRestore: (draft) => {
      setClientText(draft.clientText);
      // The text is the client typed for "at a client": show it there.
      if (draft.clientText) setWorkplace("CLIENT");
    },
    onClose: onCancel,
  });

  useEffect(() => {
    if (workplace !== "CLIENT" || clients) return;
    let alive = true;
    void fetchPickers(businessId).then((result) => {
      if (alive) setClients(result.ok ? result.clients : []);
    });
    return () => {
      alive = false;
    };
  }, [businessId, clients, workplace]);

  async function confirm() {
    if (busy || locating) return;
    let location: Pick<ClockInChoice, "geo" | "geoStatus"> = { geo: null, geoStatus: "SKIPPED" };
    if (shareLocation) {
      setLocating(true);
      location = await requestLocation();
      setLocating(false);
    }
    const picked = clients?.find((item) => item.key === clientKey) ?? null;
    await onConfirm({
      workplace,
      workplaceClientId: workplace === "CLIENT" ? picked?.clientId ?? null : null,
      workplaceClientName: workplace === "CLIENT" ? (picked?.name ?? clientText.trim()) || null : null,
      ...location,
    });
    win.forget();
  }

  const working = busy || locating;

  return (
    <Modal
      title={t("attendance.workplace.title")}
      onClose={working ? () => undefined : win.requestClose}
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2">
          {win.unsavedLabel ? <div className="me-auto">{win.unsavedLabel}</div> : null}
          <GhostButton disabled={working} onClick={win.requestClose}>{t("attendance.cancel")}</GhostButton>
          <PrimaryButton disabled={working} onClick={() => void confirm()}>
            <span className="inline-flex items-center gap-1.5">
              <LogIn className="h-4 w-4" />
              {locating ? t("attendance.workplace.locating") : t("attendance.clockIn")}
            </span>
          </PrimaryButton>
        </div>
      }
    >
      <div className="space-y-4" data-testid="clock-in-modal">
        {win.notice}
        <div>
          <p className="mb-2 text-sm font-medium text-slate-700">{t("attendance.workplace.label")}</p>
          <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label={t("attendance.workplace.label")}>
            {PLACES.map(({ value, icon: Icon }) => {
              const active = workplace === value;
              return (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setWorkplace(active ? null : value)}
                  className={`flex flex-col items-center gap-1 rounded-xl border px-2 py-3 text-sm font-medium transition ${
                    active
                      ? "border-[var(--brand-primary)] bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]"
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  <Icon className="h-5 w-5" />
                  {t(`attendance.workplace.${value}`)}
                </button>
              );
            })}
          </div>
        </div>

        {workplace === "CLIENT" ? (
          clients && clients.length > 0 ? (
            <Field label={t("attendance.workplace.client")}>
              <select className={inputClass} value={clientKey} onChange={(event) => setClientKey(event.target.value)}>
                <option value="">{t("attendance.workplace.clientPlaceholder")}</option>
                {clients.map((item) => <option key={item.key} value={item.key}>{item.name}</option>)}
              </select>
            </Field>
          ) : (
            <Field label={t("attendance.workplace.clientName")}>
              <input
                className={inputClass}
                value={clientText}
                maxLength={120}
                disabled={!clients}
                onChange={(event) => setClientText(event.target.value)}
              />
            </Field>
          )
        ) : null}

        <label className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
          <input
            type="checkbox"
            className="mt-0.5 h-4 w-4 accent-[var(--brand-primary)]"
            checked={shareLocation}
            onChange={(event) => setShareLocation(event.target.checked)}
          />
          <span className="min-w-0">
            <span className="flex items-center gap-1.5 text-sm font-medium text-slate-800">
              <MapPin className="h-4 w-4 text-[var(--brand-primary)]" />
              {t("attendance.workplace.shareLocation")}
            </span>
            <span className="mt-1 block text-xs text-slate-500">{t("attendance.workplace.locationNote")}</span>
          </span>
        </label>
        <p className="text-xs text-slate-500">{t("attendance.workplace.optional")}</p>
      </div>
    </Modal>
  );
}
