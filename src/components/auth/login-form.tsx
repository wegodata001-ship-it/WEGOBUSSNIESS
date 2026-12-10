"use client";

import { AlertCircle, ArrowLeft, Eye, EyeOff, LoaderCircle, Lock, Mail, ShieldCheck } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { useAuth } from "@/components/providers/auth-provider";
import { useI18n } from "@/components/providers/i18n-provider";
import type { SessionBlockReason } from "@/types/session";

function blockMessageKey(reason: SessionBlockReason) {
  if (reason === "invalid_credentials") return "auth.invalidCredentials" as const;
  if (reason === "inactive_user") return "auth.inactiveUser" as const;
  if (reason === "inactive_membership") return "auth.inactiveMembership" as const;
  if (reason === "no_membership") return "auth.noMembership" as const;
  if (reason === "no_business") return "auth.noBusiness" as const;
  if (reason === "too_many_requests") return "auth.tooManyRequests" as const;
  if (reason === "unconfigured") return "auth.unconfigured" as const;
  if (reason === "internal") return "auth.genericError" as const;
  return "auth.genericError" as const;
}

const EMAIL_MEMORY_KEY = "wego_login_email";

const fieldClass =
  "h-[54px] w-full rounded-2xl border border-[var(--line)] bg-[var(--surface-2)] ps-12 pe-4 text-sm text-[var(--text)] outline-none transition duration-200 placeholder:text-slate-400 hover:border-[var(--brand-gold)]/50 focus:border-[var(--brand-gold)] focus:bg-[var(--surface)] focus:ring-4 focus:ring-[var(--brand-gold)]/15";

export function LoginForm() {
  const { t } = useI18n();
  const router = useRouter();
  const searchParams = useSearchParams();
  const auth = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    const stored = window.localStorage.getItem(EMAIL_MEMORY_KEY);
    if (stored) {
      setEmail(stored);
      setRemember(true);
    }
  }, []);

  async function onForgotPassword() {
    if (loading || resetting) return;
    const value = email.trim();
    if (!value || !value.includes("@")) {
      setInfo(null);
      setError(t("auth.resetNeedEmail"));
      return;
    }
    setResetting(true);
    setError(null);
    setInfo(null);
    try {
      await fetch("/api/session/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: value }),
      });
      setInfo(t("auth.resetSent"));
    } catch {
      setError(t("auth.resetFailed"));
    } finally {
      setResetting(false);
    }
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (loading) return;

    setLoading(true);
    setError(null);
    setInfo(null);

    try {
      const resolved = await auth.login(email.trim(), password);
      if (resolved.status === "blocked") {
        setError(t(blockMessageKey(resolved.reason)));
        return;
      }

      if (remember) {
        window.localStorage.setItem(EMAIL_MEMORY_KEY, email.trim());
      } else {
        window.localStorage.removeItem(EMAIL_MEMORY_KEY);
      }

      const next = searchParams.get("next") || "/dashboard";
      router.replace(next.startsWith("/") ? next : "/dashboard");
    } catch {
      setError(t("auth.genericError"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-5">
      {error ? (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-sm leading-5 text-red-700">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <p className="whitespace-pre-line">{error}</p>
        </div>
      ) : null}
      {info ? (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-sm leading-5 text-emerald-800">
          <p className="whitespace-pre-line">{info}</p>
        </div>
      ) : null}

      <label className="block">
        <span className="mb-2 block text-sm font-medium text-[var(--text)]">
          {t("auth.email")}
        </span>
        <div className="relative">
          <Mail className="pointer-events-none absolute start-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="email"
            name="email"
            autoComplete="email"
            required
            dir="ltr"
            placeholder={t("auth.emailPlaceholder")}
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className={`${fieldClass} text-left`}
          />
        </div>
      </label>

      <label className="block">
        <span className="mb-2 block text-sm font-medium text-[var(--text)]">
          {t("auth.password")}
        </span>
        <div className="relative">
          <Lock className="pointer-events-none absolute start-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type={showPassword ? "text" : "password"}
            name="password"
            autoComplete="current-password"
            required
            dir="ltr"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className={`${fieldClass} pe-12 text-left`}
          />
          <button
            type="button"
            onClick={() => setShowPassword((open) => !open)}
            aria-label={showPassword ? t("auth.hidePassword") : t("auth.showPassword")}
            className="absolute inset-y-0 end-0 flex w-12 items-center justify-center text-slate-400 transition hover:text-slate-700"
          >
            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
      </label>

      <div className="flex items-center justify-between gap-3 text-sm">
        <label className="inline-flex cursor-pointer items-center gap-2 text-[var(--text-soft)]">
          <input
            type="checkbox"
            checked={remember}
            onChange={(event) => setRemember(event.target.checked)}
            className="h-4 w-4 rounded border-[var(--line)] accent-[var(--brand-gold)]"
          />
          {t("auth.rememberMe")}
        </label>
        <button
          type="button"
          onClick={() => void onForgotPassword()}
          disabled={loading || resetting}
          className="font-medium text-[var(--brand-gold-deep)] transition hover:text-[var(--brand-gold)] disabled:cursor-not-allowed disabled:opacity-60 dark:text-[var(--brand-gold-light)]"
        >
          {resetting ? t("auth.resetSending") : t("auth.forgotPassword")}
        </button>
      </div>

      <button
        type="submit"
        disabled={loading}
        className="group relative inline-flex h-[54px] w-full items-center justify-center gap-2 overflow-hidden rounded-2xl bg-[linear-gradient(135deg,#18205e,#0d1240)] text-sm font-semibold text-white shadow-[0_12px_30px_rgba(13,18,64,0.28)] ring-1 ring-[var(--brand-gold)]/40 transition duration-200 hover:shadow-[0_14px_36px_rgba(13,18,64,0.38)] disabled:cursor-not-allowed disabled:opacity-60 dark:[background:var(--brand-gold-gradient)] dark:text-[var(--brand-navy)] dark:ring-0"
      >
        {loading ? (
          <>
            <LoaderCircle className="h-4 w-4 animate-spin" />
            {t("auth.signingIn")}
          </>
        ) : (
          <>
            {t("auth.signIn")}
            <ArrowLeft className="h-4 w-4 text-[var(--brand-gold-light)] transition-transform group-hover:-translate-x-1 dark:text-[var(--brand-navy)]" />
          </>
        )}
      </button>

      <p className="flex items-center justify-center gap-1.5 pt-1 text-xs text-[var(--text-muted)]">
        <ShieldCheck className="h-3.5 w-3.5 text-[var(--brand-gold)]" />
        {t("auth.secureAccess")}
      </p>
    </form>
  );
}
