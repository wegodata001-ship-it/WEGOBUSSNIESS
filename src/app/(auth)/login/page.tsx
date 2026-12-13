"use client";

import { Suspense, useEffect } from "react";
import { CalendarDays, CheckCircle2, Clock3, PhoneCall } from "lucide-react";
import { useRouter } from "next/navigation";
import { LoginForm } from "@/components/auth/login-form";
import { LanguageSwitcher } from "@/components/layout/language-switcher";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { InstallAppButton } from "@/components/pwa/install-app-button";
import { useAuth } from "@/components/providers/auth-provider";
import { useI18n } from "@/components/providers/i18n-provider";
import { BrandLogo } from "@/components/ui/brand-logo";
import { Spinner } from "@/components/ui/spinner";

function HeroBackdrop() {
  return (
    <>
      <div aria-hidden className="absolute inset-0 bg-[radial-gradient(120%_90%_at_80%_0%,#33466b_0%,#1e2b45_45%,#111a2c_100%)]" />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-[0.06] [background-image:linear-gradient(rgba(240,197,110,0.6)_1px,transparent_1px),linear-gradient(90deg,rgba(240,197,110,0.6)_1px,transparent_1px)] [background-size:44px_44px] [mask-image:radial-gradient(ellipse_at_center,black_30%,transparent_75%)]"
      />
      <div aria-hidden className="pointer-events-none absolute -top-32 end-[-120px] h-96 w-96 rounded-full bg-[#e5a93c]/20 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -bottom-24 start-[-80px] h-80 w-80 rounded-full bg-[#c85a32]/30 blur-3xl" />
    </>
  );
}

function HeroLogo() {
  return (
    <div className="relative -ms-4 mb-6 flex h-[200px] w-[200px] items-center justify-center xl:h-[230px] xl:w-[230px]">
      <div aria-hidden className="brand-ring absolute inset-0 rounded-full border border-dashed border-[#f0c56e]/30" />
      <div aria-hidden className="absolute inset-4 rounded-full border border-[#f0c56e]/15" />
      <div aria-hidden className="absolute inset-8 rounded-full bg-[#e5a93c]/10 blur-2xl" />
      <div className="brand-float relative">
        <BrandLogo size={150} ring />
      </div>
    </div>
  );
}

function LoginContent() {
  const { t } = useI18n();
  const auth = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (auth.status === "ready") {
      router.replace("/dashboard");
    }
  }, [auth.status, router]);

  if (auth.status === "loading") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--app-bg)]">
        <Spinner label={t("common.loading")} />
      </div>
    );
  }

  const features = [
    { icon: PhoneCall, label: t("auth.featureLeads") },
    { icon: CheckCircle2, label: t("auth.featureTasks") },
    { icon: CalendarDays, label: t("auth.featureMeetings") },
    { icon: Clock3, label: t("auth.featureHours") },
  ];

  return (
    <div className="min-h-dvh overflow-x-hidden bg-[var(--app-bg)] text-[var(--text)] md:flex md:h-dvh md:overflow-hidden">
      {/* Brand side */}
      <aside className="relative hidden overflow-hidden text-white md:flex md:w-[46%] md:flex-col md:justify-between md:gap-6 md:px-10 md:py-8 lg:w-[54%] lg:px-14 xl:px-20 [@media(max-height:700px)]:md:py-5">
        <HeroBackdrop />

        <div className="relative flex items-center gap-3 lg:invisible [@media(max-height:820px)]:lg:visible">
          <BrandLogo size={40} />
          <div>
            <p className="text-lg font-bold tracking-tight">WEGO <span className="brand-gold-text">Business</span></p>
            <p className="text-[11px] tracking-[0.2em] text-slate-300/80">{t("auth.brandProduct")}</p>
          </div>
        </div>

        <div className="relative max-w-xl">
          <div className="hidden lg:block [@media(max-height:820px)]:!hidden">
            <HeroLogo />
          </div>
          <h1 className="whitespace-pre-line text-4xl font-bold leading-[1.15] tracking-tight xl:text-5xl [@media(max-height:700px)]:text-3xl">
            {t("auth.heroTitle")}
          </h1>
          <div className="mt-5 h-1 w-20 rounded-full brand-gold-bg [@media(max-height:700px)]:mt-3" />
          <p className="mt-5 max-w-md text-sm leading-7 text-slate-300 xl:text-base [@media(max-height:700px)]:mt-3">{t("auth.heroText")}</p>
          <ul className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-2 [@media(max-height:820px)]:mt-6 [@media(max-height:700px)]:hidden">
            {features.map((feature) => (
              <li
                key={feature.label}
                className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.04] px-3 py-3 text-sm text-slate-100 backdrop-blur-sm transition hover:border-[#f0c56e]/40 hover:bg-white/[0.07]"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#e5a93c]/15 ring-1 ring-[#f0c56e]/30">
                  <feature.icon className="h-4 w-4 text-[#f0c56e]" />
                </span>
                {feature.label}
              </li>
            ))}
          </ul>
        </div>

        <p className="relative text-xs text-slate-400">© {new Date().getFullYear()} WEGO Business</p>
      </aside>

      {/* Form side */}
      <section className="relative flex min-h-dvh flex-1 flex-col md:h-dvh md:min-h-0 md:overflow-y-auto">
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_50%_at_50%_0%,rgba(229,169,60,0.10),transparent_70%)]" />

        <div className="relative flex shrink-0 items-center justify-between gap-2 px-4 pt-[max(1rem,env(safe-area-inset-top))] sm:px-8">
          <div className="flex items-center gap-2 md:invisible">
            <BrandLogo size={36} />
            <p className="text-sm font-bold">WEGO <span className="text-[var(--brand-gold-deep)] dark:text-[var(--brand-gold-light)]">Business</span></p>
          </div>
          <div className="flex items-center gap-2">
            <LanguageSwitcher compact />
            <ThemeToggle />
          </div>
        </div>

        <div className="relative flex flex-1 items-center justify-center px-4 py-6 sm:px-8 [@media(max-height:820px)]:py-4">
          <div className="login-card-in w-full max-w-[440px]">
            <div className="rounded-[24px] border border-[var(--line)] bg-[var(--surface)] px-5 py-7 shadow-[0_24px_70px_rgba(13,18,64,0.12)] sm:rounded-[28px] sm:px-10 sm:py-9 dark:shadow-[0_24px_70px_rgba(0,0,0,0.45)] [@media(max-height:820px)]:sm:py-7 [@media(max-height:700px)]:sm:py-5">
              <div className="mb-6 text-center [@media(max-height:700px)]:mb-4">
                <BrandLogo size={72} ring className="mx-auto [@media(max-height:700px)]:hidden" />
                <h2 className="mt-4 text-2xl font-bold tracking-tight text-[var(--text)] sm:text-[28px] [@media(max-height:700px)]:mt-0">{t("auth.loginTitle")}</h2>
                <p className="mt-1.5 text-sm leading-6 text-[var(--text-muted)]">{t("auth.welcomeSubtitle")}</p>
              </div>
              <LoginForm />
            </div>
            <p className="mt-4 text-center text-xs text-[var(--text-muted)] [@media(max-height:820px)]:hidden">{t("auth.cornerTagline")}</p>
            <div className="mt-2 flex justify-center">
              <InstallAppButton variant="link" />
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[var(--app-bg)]">
          <Spinner />
        </div>
      }
    >
      <LoginContent />
    </Suspense>
  );
}
