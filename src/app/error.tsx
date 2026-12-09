"use client";
import { RotateCw } from "lucide-react";
import { useTranslations } from "next-intl";
export default function ErrorPage({ reset }: { reset: () => void }) {
  const t = useTranslations("common");
  return (
    <main className="center-page">
      <span className="status-symbol" aria-hidden="true">
        !
      </span>
      <h1>{t("errorTitle")}</h1>
      <p>{t("errorDescription")}</p>
      <button className="button primary" onClick={reset}>
        <RotateCw size={16} aria-hidden="true" />
        {t("retry")}
      </button>
    </main>
  );
}
