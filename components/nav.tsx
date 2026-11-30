"use client";
import { Logo } from "./logo";
export { Logo };
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Sun, Inbox, Plus, Columns3, Search, UserRound, Settings, X, LogOut, ShieldCheck, ChevronDown, Lock } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { followupDue } from "@/lib/followup";
import { withKind } from "@/lib/interview-kind-db";
import { openPalette } from "./palette";
import { ThemeToggle } from "./theme";
import { useT } from "@/components/i18n";
import { tx } from "@/lib/i18n/translate";
import { sectionOf, type SectionId } from "@/lib/sections";

type BadgeKey = "recos" | "due";
/** Cinq entrées (refonte du 30 novembre 2026) : les quatre d'usage ici, Réglages en bas. `section` : l'entrée reste allumée sur toutes les pages de sa section (voir lib/sections.ts). */
const MAIN: { href: string; label: string; icon: typeof Sun; badge?: BadgeKey; section?: SectionId }[] = [
  { href: "/", label: tx("Aujourd'hui"), icon: Sun },
  { href: "/recommandees", label: tx("Offres"), icon: Inbox, badge: "recos", section: "offres" },
  { href: "/suivi", label: tx("Suivi"), icon: Columns3, badge: "due", section: "suivi" },
  { href: "/profil", label: tx("Mon profil"), icon: UserRound, section: "profil" },
];
/** Feuille « Moi » du téléphone (la barre du bas n'a que cinq places). */
const SECONDARY = [
  { href: "/profil", label: tx("Mon profil"), icon: UserRound },
  { href: "/parametres", label: tx("Réglages"), icon: Settings },
  { href: "/confidentialite", label: tx("Confidentialité"), icon: Lock },
];

/** Bureau : le groupe « Réglages » (s'ouvre au clic, pas au survol : tactile, clavier et lecteurs d'écran). Sur mobile, la feuille « Plus » garde ses entrées à plat. */
const SETTINGS_KIDS = [
  { href: "/parametres", label: tx("Mes réglages"), icon: Settings },
  { href: "/confidentialite", label: tx("Confidentialité"), icon: Lock },
];

function active(path: string, href: string) {
  return href === "/" ? path === "/" : path.startsWith(href);
}
/** Une entrée du menu est allumée sur sa page et sur toute sa section (Offres : À trier, Chercher, Mes offres, une offre…). */
function onEntry(path: string, m: { href: string; section?: SectionId }) {
  return m.section ? sectionOf(path) === m.section : active(path, m.href);
}

/** Compteurs de la barre latérale : chargés après l'affichage, sans ralentir la page. */
function useBadges(path: string) {
  const [b, setB] = useState<Record<BadgeKey, number>>({ recos: 0, due: 0 });
  const load = useCallback(async () => {
    const sb = supabaseBrowser();
    const cols = await withKind(sb, "status, interview_at, next_action_at, last_email_at"); // + le type d'entretien (un simple contact ne lance pas de relance), quand la base est à jour
    const [r, d] = await Promise.all([
      sb.from("recommendations").select("id", { count: "exact", head: true }).in("status", ["new", "analyzed"]).eq("senior", false),
      // Relances à faire : seulement après un entretien ou une épreuve (lib/followup.ts), la date se déduit de l'entretien
      sb.from("applications").select(cols).in("status", ["entretien", "test"]).not("interview_at", "is", null),
    ]);
    setB({ recos: r.count ?? 0, due: ((d.data ?? []) as unknown as Parameters<typeof followupDue>[0][]).filter((a) => followupDue(a)).length });
  }, []);
  useEffect(() => { load(); }, [path, load]);
  useEffect(() => {
    const on = () => load();
    window.addEventListener("jp:badges", on);
    window.addEventListener("focus", on);
    return () => { window.removeEventListener("jp:badges", on); window.removeEventListener("focus", on); };
  }, [load]);
  return b;
}
/** À appeler après une action qui change les compteurs (trier une offre, envoyer une candidature…). */
export const refreshBadges = () => window.dispatchEvent(new Event("jp:badges"));

function Badge({ n, tone }: { n: number; tone: BadgeKey }) {
  if (!n) return null;
  return (
    <span className={`ml-auto grid min-w-5 place-items-center rounded-full px-1.5 text-[0.72rem] font-bold leading-5 ${tone === "due" ? "bg-bad text-on-solid" : "bg-marigold text-chrome"}`}>
      {n > 99 ? "99+" : n}
    </span>
  );
}

/** Se déconnecter et revenir à la page d'accueil du site. */
function useSignOut() {
  const router = useRouter();
  return async () => {
    await supabaseBrowser().auth.signOut();
    router.replace("/");
    router.refresh();
  };
}

/** `admin` : l'entrée « Administration » n'existe dans le menu que pour les adresses de OWNER_EMAILS (la page se protège aussi toute seule). */
export function Nav({ admin = false }: { admin?: boolean }) {
  const t = useT();
  const path = usePathname();
  const secondary = admin ? [...SECONDARY, { href: "/admin", label: tx("Administration"), icon: ShieldCheck }] : SECONDARY;
  // Bureau : « Réglages » regroupe Mes réglages, Confidentialité et (pour l'admin) Administration ; il s'ouvre tout seul quand on est sur l'une de ces pages
  const settingsKids = admin ? [...SETTINGS_KIDS, { href: "/admin", label: tx("Administration"), icon: ShieldCheck }] : SETTINGS_KIDS;
  const inSettings = settingsKids.some((k) => active(path, k.href));
  const [groupOpen, setGroupOpen] = useState(inSettings);
  useEffect(() => { if (inSettings) setGroupOpen(true); }, [inSettings]);
  const signOut = useSignOut();
  const badges = useBadges(path);
  const [more, setMore] = useState(false);
  const [mac, setMac] = useState(false);
  useEffect(() => setMore(false), [path]);
  useEffect(() => setMac(/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)), []);
  useEffect(() => {
    if (!more) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMore(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [more]);
  if (path.startsWith("/bienvenue")) return null;

  const item = (href: string, label: string, Icon: typeof Sun, badge?: BadgeKey, sub = false, section?: SectionId) => {
    const on = onEntry(path, { href, section });
    return (
      <Link key={href} href={href} aria-current={on ? "page" : undefined}
        className={`relative flex items-center gap-3 rounded-xl px-3 ${sub ? "py-1.5 text-[0.9rem]" : "py-2 text-[0.94rem]"} transition-colors ${on ? "bg-chrome-2 font-semibold text-white" : "text-chrome-ink hover:bg-chrome-2/60 hover:text-white"}`}>
        {on && !sub && <span className="absolute -left-4 top-2 bottom-2 w-1 rounded-r-full bg-action" aria-hidden />}
        <Icon size={sub ? 16 : 18} /> {t(label)}
        {badge && <Badge n={badges[badge]} tone={badge} />}
      </Link>
    );
  };

  return (
    <>
      {/* Bureau : tableau de bord à gauche */}
      <aside aria-label={t("Menu")} className="no-print sticky top-0 hidden h-dvh w-60 shrink-0 flex-col bg-chrome px-4 py-6 md:flex">
        <Logo tone="light" />
        <button onClick={openPalette} className="mt-6 flex items-center gap-2 rounded-xl border border-white/10 px-3 py-2 text-sm text-chrome-ink hover:bg-chrome-2/60">
          <Search size={16} /> {t("Rechercher")}
          <span className="ml-auto flex gap-1"><span className="kbd !border-white/15 !bg-transparent !text-chrome-ink">{mac ? "⌘" : t("Ctrl")}</span><span className="kbd !border-white/15 !bg-transparent !text-chrome-ink">{t("K")}</span></span>
        </button>
        <Link href="/offres/nouvelle" className="btn btn-primary mt-3 w-full"><Plus size={18} /> {t("Analyser une offre")}</Link>
        <nav className="mt-6 flex flex-col gap-0.5" aria-label={t("Navigation principale")}>
          {MAIN.map((m) => item(m.href, m.label, m.icon, m.badge, false, m.section))}
        </nav>
        <nav className="mt-auto flex flex-col gap-0.5 border-t border-white/10 pt-4" aria-label={t("Compte")}>
          <div>
            <button type="button" onClick={() => setGroupOpen((o) => !o)} aria-expanded={groupOpen} aria-controls="nav-reglages"
              className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-[0.94rem] transition-colors ${inSettings && !groupOpen ? "bg-chrome-2 font-semibold text-white" : "text-chrome-ink hover:bg-chrome-2/60 hover:text-white"}`}>
              <Settings size={18} /> {t("Réglages")}
              <ChevronDown size={16} aria-hidden className={`ml-auto transition-transform ${groupOpen ? "rotate-180" : ""}`} />
            </button>
            <div id="nav-reglages" className={groupOpen ? "ml-4 mt-0.5 flex flex-col gap-0.5 border-l border-white/10 pl-2" : "hidden"}>
              {settingsKids.map((k) => item(k.href, k.label, k.icon, undefined, true))}
            </div>
          </div>
          <ThemeToggle withLabel className="mt-1 flex items-center gap-3 rounded-xl px-3 py-2 text-[0.94rem] text-chrome-ink hover:bg-chrome-2/60 hover:text-white" />
          <button onClick={signOut} className="flex items-center gap-3 rounded-xl px-3 py-2 text-left text-[0.94rem] text-chrome-ink hover:bg-chrome-2/60 hover:text-white">
            <LogOut size={18} /> {t("Se déconnecter")}
          </button>
        </nav>
      </aside>

      {/* Mobile : barre du haut */}
      <header className="no-print sticky top-0 z-30 flex items-center justify-between bg-chrome px-4 py-2.5 md:hidden">
        <Logo tone="light" size={26} />
        <button onClick={openPalette} aria-label={t("Rechercher")} className="grid h-10 w-10 place-items-center rounded-full text-chrome-ink hover:bg-chrome-2"><Search size={20} /></button>
      </header>

      {/* Mobile : barre du bas (Aujourd'hui, Offres, +, Suivi, Moi) */}
      <nav className="no-print fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 bg-chrome pb-[env(safe-area-inset-bottom)] md:hidden" aria-label={t("Navigation principale")}>
        {[MAIN[0], MAIN[1]].map((m) => {
          const on = onEntry(path, m), Icon = m.icon;
          return (
            <Link key={m.href} href={m.href} aria-current={on ? "page" : undefined}
              className={`relative flex flex-col items-center gap-0.5 py-2.5 text-[0.7rem] ${on ? "font-semibold text-white" : "text-chrome-ink"}`}>
              <span className="relative"><Icon size={21} />{m.badge && badges[m.badge] > 0 && <span className="absolute -right-2 -top-1 grid min-w-4 place-items-center rounded-full bg-marigold px-1 text-[0.62rem] font-bold leading-4 text-chrome">{badges[m.badge]}</span>}</span>
              {t(m.label)}
            </Link>
          );
        })}
        <Link href="/offres/nouvelle" aria-label={t("Analyser une offre")} className="flex items-center justify-center">
          <span className="-mt-7 grid h-14 w-14 place-items-center rounded-full bg-action text-on-action shadow-[0_8px_20px_-6px_rgb(196_23_95_/_.6)] ring-4 ring-paper">
            <Plus size={26} strokeWidth={2.5} />
          </span>
        </Link>
        <Link href="/suivi" aria-current={onEntry(path, MAIN[2]) ? "page" : undefined}
          className={`flex flex-col items-center gap-0.5 py-2.5 text-[0.7rem] ${onEntry(path, MAIN[2]) ? "font-semibold text-white" : "text-chrome-ink"}`}>
          <span className="relative"><Columns3 size={21} />{badges.due > 0 && <span className="absolute -right-2 -top-1 grid min-w-4 place-items-center rounded-full bg-bad px-1 text-[0.62rem] font-bold leading-4 text-on-solid">{badges.due}</span>}</span>
          {t("Suivi")}
        </Link>
        <button onClick={() => setMore(true)} aria-expanded={more} className={`flex flex-col items-center gap-0.5 py-2.5 text-[0.7rem] ${[...secondary].some((m) => active(path, m.href)) ? "font-semibold text-white" : "text-chrome-ink"}`}><UserRound size={21} /> {t("Moi")}</button>
      </nav>

      {more && (
        <div className="no-print fixed inset-0 z-40 md:hidden" role="dialog" aria-modal="true" aria-label={t("Moi")}>
          <button className="absolute inset-0 bg-black/55" aria-label={t("Fermer")} onClick={() => setMore(false)} />
          <div className="absolute inset-x-0 bottom-0 rounded-t-3xl bg-surface p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]" style={{ animation: "toast-in .2s ease-out both" }}>
            <div className="mb-2 flex items-center justify-between"><p className="heading text-lg">{t("Moi")}</p><button aria-label={t("Fermer")} className="btn btn-ghost btn-icon" onClick={() => setMore(false)}><X size={20} /></button></div>
            <div className="grid grid-cols-3 gap-2">
              {secondary.map(({ href, label, icon: Icon }) => (
                <Link key={href} href={href} className={`flex flex-col items-center gap-1.5 rounded-2xl border border-line px-2 py-3.5 text-center text-sm ${active(path, href) ? "bg-paper font-semibold" : ""}`}>
                  <Icon size={22} /> {t(label)}
                </Link>
              ))}
              <ThemeToggle withLabel className="flex flex-col items-center gap-1.5 rounded-2xl border border-line px-2 py-3.5 text-center text-sm" />
              <button onClick={signOut} className="flex flex-col items-center gap-1.5 rounded-2xl border border-line px-2 py-3.5 text-center text-sm">
                <LogOut size={22} /> {t("Se déconnecter")}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
