"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { tabsFor } from "@/lib/sections";
import { useT } from "@/components/i18n";

/**
 * Onglets d'une section du menu (Offres : À trier, Chercher, Mes offres ; Suivi : Candidatures, Bilan ; Mon profil : Profil, CV).
 * Posés une seule fois dans le gabarit général : la barre se montre toute seule sur la page d'un onglet et se tait partout ailleurs.
 */
export function SectionTabs() {
  const t = useT();
  const path = usePathname();
  const s = tabsFor(path);
  if (!s) return null;
  return (
    <nav aria-label={t("Onglets de la section")} className="no-print -mt-1 mb-5 flex gap-6 overflow-x-auto border-b border-line">
      {s.tabs.map((tab) => {
        const on = tab.href === s.current;
        return (
          <Link key={tab.href} href={tab.href} aria-current={on ? "page" : undefined}
            className={`hit relative -mb-px shrink-0 border-b-[3px] pb-2.5 pt-1 text-[0.97rem] font-semibold transition-colors ${on ? "border-action text-ink" : "border-transparent text-muted hover:text-ink"}`}>
            {t(tab.label)}
          </Link>
        );
      })}
    </nav>
  );
}
