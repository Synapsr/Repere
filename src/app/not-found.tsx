import Link from "next/link";
import { Logo } from "@/components/ui";
import { getTranslations } from "next-intl/server";
export default async function NotFound() {
  const t = await getTranslations("common");
  return (
    <main className="center-page">
      <Logo />
      <span className="status-symbol" aria-hidden="true">
        ?
      </span>
      <h1>{t("notFoundTitle")}</h1>
      <p>{t("notFoundDescription")}</p>
      <Link className="button primary" href="/">
        {t("backToProjects")}
      </Link>
    </main>
  );
}
