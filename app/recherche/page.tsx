"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, X, Bookmark, ExternalLink, Search as SearchIcon, Loader2, CalendarCheck, Inbox, Plus, Bell, Compass } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { PageTitle, Section, Empty } from "@/components/ui/page-title";
import { ScorePill, isClose } from "@/components/ui/score";
import { type Profile, type SavedCriteria, type SearchZone } from "@/lib/types";
import { ReasonChips } from "@/components/reason-chips";
import { MAX_PAGE, type SearchCriteria } from "@/lib/sources/types";
import { explainSearch } from "@/lib/search-why";
import { fmtDate, plural, today } from "@/lib/format";
import { deptName } from "@/lib/departements";
import { alertSuggestions, pendingCount, sanitizeMade, toggleMade, type AlertSite, type AlertsMade } from "@/lib/alerts";
import { searchWhere } from "@/lib/job-sites";
import { CONTRACT_CODE, DEFAULT_DAILY_QUOTA, MAX_DAILY_QUOTA, zoneDepartments } from "@/lib/onboarding";
import { JOB_OPTIONS, MAX_ROLES, ROLES_PER_RUN, splitRoles } from "@/lib/job-families";
import { profileRoles } from "@/lib/profile-roles";
import { loadAppliedRoles } from "@/lib/applied-roles-db";
import { Combobox, type Opt } from "@/components/ui/combobox";
import { ZonePicker } from "@/components/zone-picker";
import { ChipGroup } from "@/components/ui/chip-group";
import { OtherBoards } from "@/components/other-boards";
import { CompanyDirectory } from "@/components/company-directory";
import { SearchAlerts } from "@/components/search-alerts";
import { launchClaude, useClaudeLaunch } from "@/components/ask-claude";
import { MAX_MORE } from "@/lib/claude-run";
import { useFeedback } from "@/components/ui/feedback";
import { refreshBadges } from "@/components/nav";
import { prepareLoop, shortfallNote } from "@/lib/day-loop";
import { runChecks } from "@/lib/check-run";
import { applyNote } from "@/lib/check-apply";

type Result = {
  key: string; source: string; id: string; title: string; company: string; location: string; contract: string; salary: string; experience: string;
  date: string; url: string; description: string; quick_score: number; matched: string[]; penalties: string[]; offer_id: string | null; decision: string | null;
  fit_reason?: string | null;
};
type SourceReport = { id: string; label: string; ok: boolean; count: number; error?: string };
type Dropped = { exclude: number; remote: number; years: number; contract: number; old: number };
const NO_DROP: Dropped = { exclude: 0, remote: 0, years: 0, contract: 0, old: 0 };
type DayStats = { total: number; left: number; yes: number; no: number };

const CONTRACTS = [{ id: "CDI", label: "CDI" }, { id: "CDD", label: "CDD" }, { id: "MIS", label: "Intérim" }, { id: "LIB", label: "Freelance" }, { id: "ALT", label: "Alternance" }, { id: "STG", label: "Stage" }];
const SINCE = [{ id: "1", label: "24 h" }, { id: "3", label: "3 jours" }, { id: "7", label: "7 jours" }, { id: "14", label: "14 jours" }, { id: "31", label: "1 mois" }];

// Aucun poste n'est présélectionné : les critères viennent de ceux que tu as validés, à défaut du questionnaire
const DEFAULT: SearchCriteria = { keywords: "", departments: [], contracts: [], experience: "", publishedWithin: "14", maxYears: null, exclude: "" };
const FRANCE: SearchZone = { scope: "france", departments: [], cities: [] };
const toOpt = (x: string): Opt => ({ id: x, label: x });
const sig = (c: Pick<SavedCriteria, "roles" | "zone" | "contracts" | "publishedWithin" | "remoteOnly" | "exclude" | "maxYears">) =>
  JSON.stringify([c.roles, c.zone, [...c.contracts].sort(), c.publishedWithin, !!c.remoteOnly, c.exclude ?? "", c.maxYears ?? null]);

export default function Recherche() {
  const sb = useMemo(() => supabaseBrowser(), []);
  const router = useRouter();
  const { toast } = useFeedback();
  const withClaude = useClaudeLaunch(); // propriétaire seulement, quand la routine de Claude est branchée : « Préparer ma journée » la lance au lieu de la préparation habituelle
  const [claudeSent, setClaudeSent] = useState<{ n: number; asked: number; url: string | null } | null>(null);
  const [targets, setTargets] = useState<string[]>([]);
  const [fallback, setFallback] = useState<string[]>([]); // postes cherchés quand aucun n'est saisi : ceux postulés, puis les cibles du profil (`profileRoles`)
  const [appliedNow, setAppliedNow] = useState<string[]>([]); // parmi eux, ceux tirés de tes candidatures (vide : le profil seul)
  const [fromProfile, setFromProfile] = useState<string[]>([]); // postes réellement utilisés par le dernier aperçu quand rien n'était saisi (vide : des postes étaient saisis)
  const [fromApplied, setFromApplied] = useState(false); // … et le dernier aperçu s'est appuyé sur tes candidatures
  const [sectors, setSectors] = useState<string[]>([]); // secteurs du profil : ils orientent l'annuaire d'entreprises
  const [c, setC] = useState<SearchCriteria>(DEFAULT);
  const [zone, setZone] = useState<SearchZone | null>(FRANCE);
  const [quota, setQuota] = useState(DEFAULT_DAILY_QUOTA);
  const [savedQuota, setSavedQuota] = useState<number | null>(null); // le nombre que le serveur connaît : changer seulement « Candidatures par jour » ne rendait pas le formulaire modifié (`sig` ne le contient pas), donc rien n'était enregistré
  const [loaded, setLoaded] = useState(false);
  const [savedSig, setSavedSig] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [fromQuestionnaire, setFromQuestionnaire] = useState(false);
  const [working, setWorking] = useState<"save" | "day" | "more" | null>(null);
  const [phase, setPhase] = useState<string | null>(null); // étape en cours de « Préparer ma journée » : alertes e-mail, sites
  const [day, setDay] = useState<DayStats | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [results, setResults] = useState<Result[] | null>(null);
  const [showFar, setShowFar] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [view, setView] = useState<"chercher" | "alertes">("chercher"); // les deux boutons du haut de la page ; « #alertes » ouvre directement les Alertes
  const [made, setMade] = useState<AlertsMade>({}); // alertes que la personne dit avoir créées sur les sites (preferences.alerts_made)
  const [rowBusy, setRowBusy] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [done, setDone] = useState<Record<string, string>>({});
  const [sources, setSources] = useState<{ id: string; label: string }[] | null>(null); // sources d'offres branchées (null = pas encore connu)
  const [report, setReport] = useState<SourceReport[]>([]);
  // « Voir la suite » : pages déjà lues, ce qu'elles ont donné en tout, et les critères de la première page (le formulaire a pu changer depuis)
  const [pages, setPages] = useState(1);
  const [read, setRead] = useState(0);
  const [dropped, setDropped] = useState<Dropped>(NO_DROP);
  const [variants, setVariants] = useState<string[]>([]);
  const [lastCrit, setLastCrit] = useState<SearchCriteria | null>(null);
  const [exhausted, setExhausted] = useState(false);
  const [moreBusy, setMoreBusy] = useState(false);
  const auto = (sources?.length ?? 0) > 0;

  const roles = splitRoles(c.keywords);
  const searchRoles = roles.length ? roles : fallback; // les postes réellement cherchés : ceux saisis, sinon ceux du profil
  const setRoles = (xs: string[]) => setC((x) => ({ ...x, keywords: xs.join(", ") }));
  /** Critères envoyés à l'API de recherche : la zone choisie devient une liste de départements */
  const criteriaNow = (): SearchCriteria => ({ ...c, departments: zoneDepartments(zone), cities: zone?.scope === "ville" ? zone.cities.map((x) => x.name) : [] });
  /** Critères à valider (format enregistré dans le profil) */
  const formCriteria = (): Omit<SavedCriteria, "saved_at"> => ({ roles, zone, contracts: c.contracts, publishedWithin: c.publishedWithin, remoteOnly: !!c.remoteOnly, exclude: c.exclude ?? "", maxYears: c.maxYears ?? null });
  const dirty = loaded && savedSig !== sig(formCriteria());

  const loadDay = useCallback(async (ids: string[]) => {
    if (!ids.length) return setDay(null);
    const { data } = await sb.from("recommendations").select("id, status").in("id", ids.slice(0, 300));
    const st = (data ?? []).map((r) => r.status as string);
    setDay({ total: ids.length, left: st.filter((s) => s === "new" || s === "analyzed").length, yes: st.filter((s) => s === "accepted").length, no: st.filter((s) => s === "rejected").length });
  }, [sb]);

  useEffect(() => {
    sb.from("profiles").select("data").maybeSingle().then(({ data }) => {
      const p = data?.data as Profile | undefined;
      setTargets(p?.targets?.map((x) => x.title).filter(Boolean) ?? []);
      setFallback(profileRoles(p));
      // Les postes auxquels tu as vraiment postulé orientent la recherche quand le champ est vide (lus dans tes candidatures, sécurité par ligne)
      loadAppliedRoles(sb).then((a) => { if (a.length) { setAppliedNow(a); setFallback(profileRoles(p, a)); } });
      const pref = p?.preferences;
      setSectors(pref?.sectors ?? []);
      setMade(sanitizeMade(pref?.alerts_made));
      const q0 = Math.max(1, Math.min(MAX_DAILY_QUOTA, pref?.daily_quota ?? DEFAULT_DAILY_QUOTA));
      setQuota(q0);
      setSavedQuota(q0);
      const crit = pref?.criteria;
      if (crit) {
        // Les critères validés, tels que tu les as laissés (sans poste : « d'après mon profil »)
        setC({ ...DEFAULT, keywords: (crit.roles ?? []).join(", "), contracts: crit.contracts, publishedWithin: crit.publishedWithin, remoteOnly: crit.remoteOnly, exclude: crit.exclude ?? "", maxYears: crit.maxYears ?? null });
        setZone(crit.zone ?? pref?.search_zone ?? FRANCE);
        setSavedSig(sig({ roles: crit.roles ?? [], zone: crit.zone ?? pref?.search_zone ?? FRANCE, contracts: crit.contracts, publishedWithin: crit.publishedWithin, remoteOnly: !!crit.remoteOnly, exclude: crit.exclude ?? "", maxYears: crit.maxYears ?? null }));
        setSavedAt(crit.saved_at);
      } else {
        // Première visite : ce que tu as répondu au questionnaire
        const t = (p?.targets?.map((x) => x.title).filter(Boolean) ?? []).slice(0, MAX_ROLES);
        const fc = [...new Set((pref?.contracts ?? []).map((k) => CONTRACT_CODE[k]).filter(Boolean))];
        setC({ ...DEFAULT, keywords: t.join(", "), contracts: fc, maxYears: pref?.max_years ?? null });
        setZone(pref?.search_zone ?? FRANCE);
        setFromQuestionnaire(true);
      }
      if (pref?.day?.date === today()) loadDay(pref.day.ids);
      setLoaded(true);
    });
    fetch("/api/sources").then((r) => r.json()).then((j) => setSources(j.sources ?? [])).catch(() => setSources([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sb]);

  /** Bouton 1 : enregistre les critères (ils remplacent les précédents). Renvoie true si c'est fait. */
  async function saveCriteria(quiet = false): Promise<boolean> {
    setErr(null);
    const form = formCriteria();
    const r = await fetch("/api/criteria", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...form, daily_quota: quota }) })
      .then((x) => x.json()).catch(() => ({ error: "Connexion interrompue, réessaie." }));
    if (r.error) { setErr(r.error); return false; }
    setSavedSig(sig(form));
    setSavedQuota(quota);
    setSavedAt(r.saved_at ?? new Date().toISOString());
    setFromQuestionnaire(false);
    refreshBadges();
    if (r.changed || r.reset) setDay(null);
    if (!quiet) {
      const ofProfile = !form.roles.length && r.from_profile?.length ? ` Sans poste saisi, je cherche d'après ${r.applied?.length ? "ce que tu as postulé et ton profil" : "ton profil"} : ${(r.from_profile as string[]).join(", ")}.` : "";
      toast((r.paused ? `Critères enregistrés. ${plural(r.paused, "ancienne recherche automatique est", "anciennes recherches automatiques sont")} en pause.` : "Critères enregistrés : ils remplacent les précédents.") + ofProfile);
    }
    return true;
  }

  async function onSave() {
    setWorking("save");
    setNotice(null);
    await saveCriteria();
    setWorking(null);
  }

  /** Étape 1 : lit les alertes emploi rangées dans Gmail jusqu'à avoir `want` nouvelles offres. Rend une phrase pour le bilan, ou null s'il n'y avait rien à lire. */
  async function readMails(want: number): Promise<string | null> {
    let fresh = 0, mails = 0, why = "";
    for (let pass = 0; pass < 3; pass++) {
      const r = await fetch("/api/search/mails", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ want: Math.max(1, want - fresh) }) })
        .then((x) => x.json()).catch(() => ({ error: "Connexion interrompue." }));
      if (r.error) { why = ` ${r.error}`; break; }
      if (r.skipped) return null;
      fresh += r.fresh ?? 0; mails += r.mails ?? 0;
      if (r.stopped === "ia") { why = " L'IA de Google est saturée : il reste des alertes à lire, relance plus tard."; break; }
      if (r.stopped === "quota") { why = " Limite d'actions du jour atteinte : le reste des alertes sera lu demain."; break; }
      if (r.stopped === "gmail") { why = " Gmail ne répond pas : relance dans un instant."; break; }
      if (r.left <= 0 || fresh >= want) break;
    }
    if (!mails && !why) return null;
    return `Alertes e-mail : ${plural(mails, "e-mail lu", "e-mails lus")}, ${plural(fresh, "nouvelle offre à trier", "nouvelles offres à trier")}.${why}`;
  }

  /**
   * Bouton 2 : enregistre les critères s'ils ont changé, puis, dans l'ordre : lit les alertes e-mail (Gmail d'abord, une seule fois), cherche sur les sites d'offres, VÉRIFIE les annonces
   * retenues (disparues, au-delà de la limite d'années, phrase refusée : écartées) et, s'il en manque pour atteindre le nombre demandé, cherche la page suivante des sites pour compléter
   * (`prepareLoop`, lib/day-loop.ts : jusqu'à MAX_PAGE tours). Les offres gardées restent dans Recommandées › À trier, où l'on arrive. « Voir d'autres offres du même type » (`more`) : un tour, vérifié.
   */
  async function prepareDay(more = false) {
    setWorking(more ? "more" : "day");
    setNotice(null);
    setClaudeSent(null);
    if (!more && (dirty || savedSig === null || savedQuota !== quota) && !(await saveCriteria(true))) return setWorking(null);
    const lines: string[] = [];
    // Pour le propriétaire : Claude prépare la journée (stock d'Offres & CV, puis Recommandées, puis alertes e-mail, puis internet). Le travail dure plusieurs minutes, le résultat arrive
    // dans Offres & CV. Si le lancement n'a pas abouti, rien n'est parti : la préparation habituelle ci-dessous prend le relais, et le message le dit.
    if (!more && withClaude) {
      setPhase("Préparation de ta journée…");
      const asked = Math.min(quota, MAX_MORE);
      const l = await launchClaude(asked);
      if (l.ok) {
        setWorking(null);
        setPhase(null);
        return setClaudeSent({ n: l.n, asked: quota, url: l.url });
      }
      lines.push(`Le lancement automatique n'a pas abouti (${l.error.replace(/\.$/, "")}) : je passe par la recherche habituelle de JobPilot.`);
    }
    if (!more) {
      setPhase("Lecture de tes alertes e-mail…");
      const mails = await readMails(quota);
      if (mails) lines.push(mails);
    }
    const loop = await prepareLoop({
      quota,
      more,
      callDay: async ({ page, refill, more: m, round }) => {
        setPhase(round === 1 ? "Recherche sur les sites d'emploi…" : `Il en manque : page ${page} des sites d'emploi…`);
        const body = refill ? { refill: true, page } : { more: m };
        return fetch("/api/day", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
          .then((x) => x.json()).catch(() => ({ error: "Connexion interrompue, réessaie." }));
      },
      check: async (ids, round) => {
        setPhase(round === 1 ? `Vérification des annonces (${ids.length})…` : `Page ${round} : vérification des annonces (${ids.length})…`);
        return runChecks({ endpoint: "/api/recommendations/check-day", ids, cancelled: () => false });
      },
    });
    setWorking(null);
    setPhase(null);
    refreshBadges();
    const r = loop.last;
    if (loop.error && !r) return setErr([...lines, loop.error].join(" "));
    if (r?.ids?.length) await loadDay(r.ids);
    const checked = applyNote(loop.tally, c.maxYears ?? null);
    const lack = shortfallNote(loop, quota, r?.why);
    // Le message de la liste du jour (« Je n'ai trouvé que N offres… ») ne sert que quand la boucle n'a rien à dire de plus : un seul tour sans note de manque (« d'autres offres », etc.)
    const dayMessage = !lack && loop.rounds === 1 ? r?.message : "";
    const text = [...lines, checked, loop.error, lack, dayMessage].filter(Boolean).join(" ");
    if (text) { setNotice(text); if (r?.added || loop.left || lines.length || loop.tally.checked) toast(text, { tone: "info", ms: 12000 }); }
    if (loop.left > 0) router.push("/recommandees");
  }

  async function run(given?: SearchCriteria) {
    const criteria = { ...(given ?? criteriaNow()), page: 1 };
    setBusy(true);
    setErr(null);
    const r = await fetch("/api/search", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(criteria) }).then((r) => r.json()).catch(() => ({ error: "Connexion interrompue, réessaie." }));
    setBusy(false);
    if (r.error) return setErr(r.error);
    setResults(r.results);
    setReport(r.sources ?? []);
    setRead(r.read ?? 0);
    setDropped(r.dropped ?? NO_DROP);
    setVariants(r.variants ?? []);
    setPages(1);
    // Rien n'était saisi : le serveur a cherché les postes du profil, la suite (« Voir la suite ») les reprend tels quels
    const used = (r.roles as string[] | undefined) ?? [];
    setFromProfile(r.from_profile ? used : []);
    setFromApplied(!!r.from_profile && (r.applied?.length ?? 0) > 0);
    setLastCrit(r.from_profile && used.length ? { ...criteria, keywords: used.join(", ") } : criteria);
    setExhausted(!(r.sources ?? []).some((s: SourceReport) => s.ok && s.count > 0));
    setDone({});
    setShowFar(false);
  }

  /** « Voir la suite » : la page suivante de chaque source, avec les critères de la première page ; les offres déjà vues ne reviennent pas. */
  async function runMore() {
    if (!lastCrit || !results || pages >= MAX_PAGE) return;
    setMoreBusy(true);
    setErr(null);
    const r = await fetch("/api/search", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...lastCrit, page: pages + 1 }) }).then((r) => r.json()).catch(() => ({ error: "Connexion interrompue, réessaie." }));
    setMoreBusy(false);
    if (r.error) return setErr(r.error);
    const seen = new Set(results.map((x) => x.key));
    const fresh = (r.results as Result[]).filter((x) => !seen.has(x.key));
    setResults([...results, ...fresh].sort((a, b) => b.quick_score - a.quick_score));
    setReport((prev) => prev.map((s) => { const n = (r.sources as SourceReport[] | undefined)?.find((x) => x.id === s.id); return n ? { ...s, count: s.count + n.count, ok: s.ok || n.ok, error: n.ok ? undefined : n.error } : s; }));
    setRead((x) => x + (r.read ?? 0));
    setDropped((d) => { const n: Dropped = r.dropped ?? NO_DROP; return { exclude: d.exclude + n.exclude, remote: d.remote + n.remote, years: d.years + n.years, contract: d.contract + n.contract, old: d.old + n.old }; });
    setVariants((v) => [...new Set([...v, ...((r.variants as string[] | undefined) ?? [])])]);
    setPages(pages + 1);
    // Une page sans aucune offre lue : les sources n'ont plus rien à donner pour ces critères
    setExhausted(!(r.sources ?? []).some((s: SourceReport) => s.ok && s.count > 0) || pages + 1 >= MAX_PAGE);
  }

  async function store(items: Result[]) {
    const r = await fetch("/api/recommendations", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items }) }).then((r) => r.json()).catch(() => ({}));
    return (r.ids ?? {}) as Record<string, string>;
  }

  async function decide(o: Result, decision: "accept" | "reject" | "store", reason?: string) {
    setRowBusy(o.key);
    const ids = await store([o]);
    if (!ids[o.key]) { setRowBusy(null); return toast("Impossible d'enregistrer cette offre, réessaie.", { tone: "err" }); }
    if (decision === "store") {
      setRowBusy(null);
      refreshBadges();
      return setDone((d) => ({ ...d, [o.key]: "Rangée dans Recommandées" }));
    }
    const res = await fetch(`/api/recommendations/${ids[o.key]}/decide`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ decision, reason }),
    }).then((r) => r.json()).catch(() => ({ error: "Connexion interrompue, réessaie." }));
    setRowBusy(null);
    setRejecting(null);
    if (res.error) return toast(res.error, { tone: "err" });
    refreshBadges();
    if (decision === "accept") {
      toast("Ajoutée à ton suivi.", { action: { label: "Préparer le CV", run: () => router.push(res.offer_id ? `/offres/${res.offer_id}?go=cv` : `/offres/nouvelle?auto=1&then=cv&reco=${ids[o.key]}&url=${encodeURIComponent(o.url)}`) } });
      setDone((d) => ({ ...d, [o.key]: "Dans ton suivi" }));
    } else setDone((d) => ({ ...d, [o.key]: "Écartée" }));
  }

  const far = results?.filter((r) => r.fit_reason).length ?? 0;
  const shown = results ? results.filter((r) => showFar || !r.fit_reason) : [];
  // Encadré « Pourquoi si peu d'offres ? » : les comptes réels de la recherche et les réglages qu'elle portait
  const why = results && lastCrit
    ? explainSearch({
        sources: report, read, dropped, far, shown: shown.length, pages, variants,
        criteria: lastCrit,
        zone: lastCrit.cities?.length ? lastCrit.cities.join(", ") : lastCrit.departments.map(deptName).join(", "),
      })
    : [];

  // Alertes proposées : postes postulés, cibles du profil, puis postes saisis ici ; le lieu est celui de la recherche
  const suggestions = useMemo(() => alertSuggestions({ applied: appliedNow, targets, typed: roles }), [appliedNow, targets, roles.join("|")]); // eslint-disable-line react-hooks/exhaustive-deps
  const pending = pendingCount(suggestions, made);
  const where = searchWhere(zone);

  useEffect(() => { if (window.location.hash === "#alertes") setView("alertes"); }, []);
  function show(v: "chercher" | "alertes") {
    setView(v);
    window.history.replaceState(null, "", v === "alertes" ? "#alertes" : window.location.pathname + window.location.search);
  }

  /** « Créée » coché ou décoché : affiché tout de suite, enregistré sur le compte, remis comme avant si l'enregistrement échoue. */
  async function toggleAlert(key: string, site: AlertSite, on: boolean) {
    const before = made;
    setMade(toggleMade(before, key, site, on));
    const r = await fetch("/api/alerts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key, site, made: on }) })
      .then((x) => x.json()).catch(() => ({ error: "Connexion interrompue, réessaie." }));
    if (r.error) { setMade(before); toast(`Alerte non enregistrée : ${r.error}`, { tone: "err" }); }
  }

  const years = c.maxYears;
  const summary = [
    c.contracts.length ? c.contracts.map((id) => CONTRACTS.find((x) => x.id === id)?.label ?? id).join(", ") : "Tous contrats (hors stages et alternances)",
    c.publishedWithin === "0" ? "sans limite de date" : SINCE.find((x) => x.id === c.publishedWithin)?.label ?? "",
    years != null ? `${years} an${years > 1 ? "s" : ""} max` : "sans limite d'années",
    c.remoteOnly ? "télétravail" : "",
    `${quota} par jour`,
  ].filter(Boolean).join(" · ");

  const pill = (active: boolean) => `inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-base font-semibold transition-colors ${active ? "bg-ink text-paper" : "bg-surface text-ink hover:bg-line"}`;

  return (
    <>
      <PageTitle title="Recherche" sub="Choisis un poste et une zone, puis prépare ta journée." />

      <div className="mb-6 flex flex-wrap gap-2" role="group" aria-label="Section de la page">
        <button type="button" className={pill(view === "chercher")} aria-pressed={view === "chercher"} onClick={() => show("chercher")}>
          <Compass size={18} aria-hidden /> Chercher
        </button>
        <button type="button" className={pill(view === "alertes")} aria-pressed={view === "alertes"} onClick={() => show("alertes")}>
          <Bell size={18} aria-hidden /> Alertes
          {pending > 0 && <span className="grid min-w-6 place-items-center rounded-full bg-marigold px-1.5 text-xs font-bold text-chrome">{pending}<span className="sr-only"> à créer</span></span>}
        </button>
      </div>

      {view === "alertes" ? (
        <SearchAlerts suggestions={suggestions} made={made} where={where} onToggle={toggleAlert} />
      ) : (
        <>
          <form onSubmit={(e) => e.preventDefault()} className="card mb-6 space-y-6 p-5 md:p-6">
            <div>
              <h2 className="heading">Ma recherche</h2>
              {fromQuestionnaire && <p className="mt-0.5 text-sm text-muted">Repris de ton questionnaire : change ce que tu veux pour aujourd'hui.</p>}
            </div>

            <div className="grid gap-x-12 gap-y-7 lg:grid-cols-2">
              <fieldset>
                <legend className="heading">Quel poste cherches-tu ?</legend>
                <p className="mt-0.5 text-sm text-muted">Choisis dans la liste ou écris le tien, autant que tu veux.</p>
                <div className="mt-2">
                  <Combobox label="Postes recherchés" placeholder="Ex : Data Analyst, Business Analyst… ou rien" options={JOB_OPTIONS} allowCustom
                    value={roles.map(toOpt)} onChange={(v) => setRoles(v.map((o) => o.label))} />
                </div>
                {loaded && (roles.length ? fallback.length > 0 : true) && (
                  <p className="mt-2 text-sm text-muted" id="no-role-hint">
                    {roles.length
                      ? `Rien en tête ? Retire tes postes : je cherche d'après ${appliedNow.length ? "ce que tu as postulé et ton profil" : "ton profil"}.`
                      : fallback.length
                        ? `Aucun poste saisi : je cherche d'après ${appliedNow.length ? "ce que tu as postulé et ton profil" : "ton profil"} (${fallback.join(", ")}).`
                        : "Aucun poste saisi, et ton profil n'a pas encore de cible : écris un poste, ou ajoute une cible dans Profil."}
                  </p>
                )}
                {roles.length > ROLES_PER_RUN && (
                  <p className="mt-2 text-sm text-muted" role="note">
                    Au-delà de {ROLES_PER_RUN} postes, « Préparer ma journée » ne peut pas tous les chercher à chaque fois : elle envoie une dizaine de requêtes aux sites (titres voisins compris) et prend les postes dans l'ordre de la liste. Mets en premier ceux qui comptent le plus.
                  </p>
                )}
                {targets.length > 0 && (
                  <div className="mt-3">
                    <p className="label">Tes cibles</p>
                    <ChipGroup multi label="Tes cibles" className="mt-1.5" options={targets} value={roles.filter((r) => targets.includes(r))}
                      onChange={(v) => { setErr(null); setRoles([...roles.filter((r) => !targets.includes(r)), ...v]); }} />
                  </div>
                )}
              </fieldset>

              <fieldset>
                <legend className="heading">Où ?</legend>
                <div className="mt-2"><ZonePicker value={zone} onChange={setZone} /></div>
              </fieldset>
            </div>

            <div className="border-t border-line pt-6">
              <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
                <button type="button" className="btn btn-primary btn-xl justify-center max-sm:w-full" onClick={() => prepareDay(false)} disabled={working !== null}>
                  {working === "day" ? <><Loader2 size={18} className="animate-spin" /> {phase ?? "Je prépare ta liste…"}</> : <>Préparer ma journée ({quota})</>}
                </button>
                <button type="button" className="link text-sm" onClick={onSave} disabled={working !== null}>
                  {working === "save" ? "Enregistrement…" : "Enregistrer sans chercher"}
                </button>
                <span className="text-sm text-muted" aria-live="polite">
                  {dirty || fromQuestionnaire ? "Modifications non enregistrées : « Préparer ma journée » les enregistre." : savedAt ? `Critères enregistrés le ${fmtDate(savedAt)}.` : ""}
                </span>
              </div>
              <p className="mt-3 max-w-[70ch] text-sm text-muted">
                {withClaude
                  ? <>Prépare ta journée, jusqu'à {Math.min(quota, MAX_MORE)} candidatures prêtes : je choisis les plus pertinentes parmi tes offres déjà reçues (ton stock d'Offres &amp; CV, puis Recommandées, que JobPilot garde remplie autour de 100 offres), puis dans tes alertes e-mail, puis sur internet (tous les sites d'emploi et les sites officiels des entreprises) tant qu'il en manque. Seules les offres retenues sont analysées. Rien n'est envoyé : les candidatures arrivent dans Offres &amp; CV.</>
                  : <>Lit tes alertes e-mail, cherche sur les sites d'emploi, vérifie les annonces (disparues, trop d'années demandées, phrases refusées dans Réglages : écartées), puis range les meilleures dans Recommandées, jusqu'à {quota} offres. Rien ne se lance tout seul le matin.</>}{" "}
                <button type="button" className="link" onClick={() => show("alertes")}>Pas encore d'alertes ? Crée-les dans l'onglet Alertes.</button>
              </p>
            </div>

            {err && <p className="rounded-xl bg-bad/10 p-3 text-sm text-bad" role="alert">{err}</p>}
            {notice && <p className="rounded-xl bg-marigold/10 p-3 text-sm" role="status">{notice}</p>}
            {claudeSent && (
              <p className="rounded-xl bg-marigold/10 p-3 text-sm" role="status">
                Préparation de {plural(claudeSent.n, "candidature", "candidatures")}{claudeSent.asked > claudeSent.n ? ` (30 au plus à la fois, tu en avais demandé ${claudeSent.asked})` : ""}.
                Dans l'ordre : ton stock d'Offres &amp; CV, tes offres de Recommandées (les plus pertinentes d'abord), tes alertes e-mail, puis internet (tous les sites d'emploi et les sites officiels des entreprises) tant qu'il en manque. Seules les offres retenues sont analysées ; elles apparaissent dans Offres &amp; CV.
              </p>
            )}
          </form>

          {day && (
            <section className="mb-6 rounded-2xl border border-line bg-surface p-4 md:p-5" aria-label="Ma journée">
              <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
                <div className="min-w-0">
                  <p className="heading flex items-center gap-2"><CalendarCheck size={18} className="text-marigold-deep" /> Ma journée</p>
                  <p className="mt-0.5 text-sm text-muted">
                    {plural(day.total, "offre préparée", "offres préparées")}, {day.yes} retenue{day.yes > 1 ? "s" : ""} sur {quota} visée{quota > 1 ? "s" : ""}
                    {day.no ? `, ${day.no} écartée${day.no > 1 ? "s" : ""}` : ""}, {day.left} à trancher.
                  </p>
                </div>
                <div className="ml-auto flex flex-wrap gap-2">
                  {day.left > 0 && <Link href="/recommandees" className="btn btn-primary btn-sm"><Inbox size={15} /> Voir mes offres</Link>}
                  <button type="button" className="btn btn-sm" disabled={working !== null} onClick={() => prepareDay(true)}>
                    {working === "more" ? <><Loader2 size={15} className="animate-spin" /> Recherche…</> : <><Plus size={15} /> Voir d'autres offres du même type</>}
                  </button>
                </div>
              </div>
            </section>
          )}


          <details className="card group mb-8">
            <summary className="flex cursor-pointer flex-wrap items-center gap-x-4 gap-y-1 p-5 md:px-6">
              <span className="heading">Réglages de la recherche</span>
              <span className="min-w-0 text-sm text-muted">{summary}</span>
            </summary>
            <div className="space-y-7 border-t border-line p-5 md:p-6">
              <div className="grid gap-x-12 gap-y-7 lg:grid-cols-2">
                <fieldset>
                  <legend className="heading">Contrat</legend>
                  <ChipGroup multi className="mt-2" label="Types de contrat" options={CONTRACTS.map((x) => x.label)}
                    value={c.contracts.map((id) => CONTRACTS.find((x) => x.id === id)?.label ?? "")}
                    onChange={(v) => setC({ ...c, contracts: v.map((l) => CONTRACTS.find((x) => x.label === l)?.id ?? "") })} />
                  <p className="mt-1.5 text-sm text-muted">{c.contracts.length ? "Clique à nouveau pour retirer un choix. Les stages et alternances n'apparaissent que si tu les coches." : "Aucun choix : tous les contrats sont proposés, sauf stages et alternances."}</p>
                </fieldset>
                <fieldset>
                  <legend className="heading">Publiées depuis</legend>
                  <ChipGroup className="mt-2" label="Période" options={SINCE.map((x) => x.label)} value={SINCE.filter((x) => x.id === c.publishedWithin).map((x) => x.label)}
                    onChange={(v) => { const id = SINCE.find((x) => x.label === v[0])?.id; setC({ ...c, publishedWithin: (id ?? "0") as SearchCriteria["publishedWithin"] }); }} />
                  <p className="mt-1.5 text-sm text-muted">
                    {c.publishedWithin === "0"
                      ? "Aucune période : les sites renvoient les offres les plus récentes d'abord, quelle que soit leur date. « Préparer ma journée » regarde au plus 1 mois."
                      : "Clique à nouveau sur la période choisie pour la retirer."}
                  </p>
                </fieldset>
              </div>

              <div className="grid gap-x-12 gap-y-7 lg:grid-cols-2">
                <fieldset className="space-y-2">
                  <legend className="heading">Filtres</legend>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <label className="flex items-center gap-2">
                      <input type="checkbox" className="h-4 w-4 accent-[var(--color-marigold)]" checked={c.maxYears != null} onChange={(e) => setC({ ...c, maxYears: e.target.checked ? 3 : null })} />
                      Adaptées à mon expérience : pas plus de
                    </label>
                    <input aria-label="Années d'expérience maximum" type="number" min={0} max={15} disabled={c.maxYears == null} className="field !w-20 text-center"
                      value={c.maxYears ?? 3} onChange={(e) => setC({ ...c, maxYears: Math.max(0, Math.min(15, Math.round(Number(e.target.value)) || 0)) })} />
                    <span>ans demandés</span>
                  </div>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" className="h-4 w-4 accent-[var(--color-marigold)]" checked={!!c.remoteOnly} onChange={(e) => setC({ ...c, remoteOnly: e.target.checked })} />
                    Télétravail possible uniquement
                  </label>
                  <label className="block max-w-xl">
                    <span className="label">Mots à exclure, séparés par des virgules</span>
                    <input className="field mt-1" value={c.exclude ?? ""} onChange={(e) => setC({ ...c, exclude: e.target.value })} />
                  </label>
                </fieldset>
                <fieldset>
                  <legend className="heading">Candidatures par jour</legend>
                  <p className="mt-0.5 text-sm text-muted">La taille de ta liste du jour.</p>
                  <input aria-label="Candidatures visées par jour" type="number" min={1} max={MAX_DAILY_QUOTA} className="field mt-2 !w-24 text-center" value={quota}
                    onChange={(e) => setQuota(Number(e.target.value))}
                    onBlur={() => setQuota((q) => Math.max(1, Math.min(MAX_DAILY_QUOTA, Math.round(q) || DEFAULT_DAILY_QUOTA)))} />
                </fieldset>
              </div>
            </div>
          </details>

          <section className="mb-8" aria-labelledby="elsewhere">
            <h2 id="elsewhere" className="heading text-xl">Chercher ailleurs</h2>
            {sources && !auto && (
              <p className="mt-2 max-w-[65ch] rounded-xl bg-surface p-4 text-sm" role="note">
                <strong>Pas de recherche automatique ici.</strong> Les offres arrivent autrement : le favori « Envoyer à JobPilot » (elles se rangent dans <Link href="/recommandees" className="link">Recommandées</Link>) et le copier-coller ci-dessous.
                Pour brancher une source automatique, voir <Link href="/parametres#sources" className="link">Réglages, Sources d'offres</Link>.
              </p>
            )}
            <div className="mt-3"><OtherBoards roles={searchRoles} zone={zone} days={c.publishedWithin} /></div>
          </section>

          <CompanyDirectory roles={searchRoles} sectors={sectors} />

          {auto && (
            <details className="card mb-8">
              <summary className="cursor-pointer p-5 md:px-6">
                <span className="heading">Aperçu des offres trouvées</span>
                <span className="ml-3 text-sm text-muted">Parcourir à la main avec ces critères, sans rien ranger.</span>
              </summary>
              <div className="border-t border-line p-5 md:p-6">
                <div className="flex flex-wrap items-center gap-3">
                  <button type="button" className="btn" disabled={busy} onClick={() => run()}>{busy ? <><Loader2 size={16} className="animate-spin" /> Recherche…</> : <><SearchIcon size={16} /> Voir les offres trouvées avec ces critères</>}</button>
                  <p className="text-sm text-muted">Pour gagner du temps, « Préparer ma journée » fait le tri pour toi.</p>
                </div>
              {results && report.some((r) => !r.ok) && (
                <p className="mb-3 rounded-xl bg-marigold/10 p-3 text-sm" role="status">
                  {report.filter((r) => !r.ok).map((r) => `${r.label} n'a pas répondu (${r.error}).`).join(" ")} Les autres sources ont répondu.
                </p>
              )}
              {results && fromProfile.length > 0 && (
                <p className="mb-3 text-sm text-muted" role="note">Aucun poste saisi : j'ai cherché d'après {fromApplied ? "ce que tu as postulé et ton profil" : "ton profil"} ({fromProfile.join(", ")}).</p>
              )}
              {results && (
                <Section title={`${shown.length} offre${shown.length > 1 ? "s" : ""}`}>
                  {far > 0 && (
                    <label className="mb-3 flex items-start gap-2 text-sm">
                      <input type="checkbox" checked={showFar} onChange={(e) => setShowFar(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-marigold)]" />
                      <span>Afficher aussi {plural(far, "offre éloignée", "offres éloignées")} de mes postes {!showFar && <span className="text-muted">(masquée{far > 1 ? "s" : ""})</span>}</span>
                    </label>
                  )}
                  {!shown.length ? (
                    far > 0 ? (
                      <Empty action={<button type="button" className="btn btn-sm" onClick={() => setShowFar(true)}>{far > 1 ? `Afficher les ${far} offres éloignées` : "Afficher l'offre éloignée"}</button>}>
                        Aucune offre proche de tes postes, mais {plural(far, "offre éloignée est masquée", "offres éloignées sont masquées")}.
                      </Empty>
                    ) : <Empty>Aucune offre. Élargis la zone, la période ou les mots-clés, ou lis la suite des sources.</Empty>
                  ) : (
                    <ul className="list">
                      {shown.map((o) => (
                        <li key={o.key} className="px-4 py-3">
                          <div className="flex items-start gap-3">
                            {isClose(o.quick_score) && <div className="w-[5.6rem] shrink-0 pt-0.5 text-center"><ScorePill value={o.quick_score} estimate /></div>}
                            <div className="min-w-0 flex-1">
                              <p className="font-semibold leading-snug">{o.title}</p>
                              <p className="text-sm text-muted">{[o.company, o.location, o.contract, o.salary].filter(Boolean).join(", ")}</p>
                              <p className="text-xs text-muted">{[o.experience, o.date ? `publiée le ${fmtDate(o.date)}` : "", `via ${o.source}`].filter(Boolean).join(", ")}</p>
                              {o.matched.length > 0 && <div className="mt-1.5 flex flex-wrap gap-1">{o.matched.map((m) => <span key={m} className="tag tag-good">{m}</span>)}</div>}
                              {o.penalties.length > 0 && <p className="mt-1 text-xs text-bad">{o.penalties.join(" ; ")}</p>}
                              {o.fit_reason && <p className="mt-1 text-xs text-muted">{o.fit_reason === "fit_phrase" ? "Contient une phrase que tu refuses (Réglages)." : "Éloignée de tes postes visés."}</p>}
                            </div>
                          </div>
                          <div className={`mt-2 flex flex-wrap gap-2 ${isClose(o.quick_score) ? "md:pl-[6.5rem]" : ""}`}>
                            {done[o.key] ? <p className="py-2 text-sm font-semibold">{done[o.key]}</p> : o.decision === "accepted" ? <p className="py-2 text-sm font-semibold">Déjà dans ton suivi</p> : (
                              <>
                                <button className="btn btn-sm btn-primary" disabled={rowBusy === o.key} onClick={() => decide(o, "accept")}><Check size={15} /> Je candidate</button>
                                <button className="btn btn-sm" onClick={() => setRejecting(rejecting === o.key ? null : o.key)}><X size={15} /> Pas pour moi</button>
                                <button className="btn btn-sm btn-ghost" disabled={rowBusy === o.key} onClick={() => decide(o, "store")}><Bookmark size={15} /> Ranger</button>
                              </>
                            )}
                            {o.offer_id && <Link href={`/offres/${o.offer_id}`} className="btn btn-sm btn-ghost">Analyse</Link>}
                            <a href={o.url} target="_blank" rel="noreferrer" className="btn btn-sm btn-ghost"><ExternalLink size={15} /> Annonce</a>
                          </div>
                          {rejecting === o.key && (
                            <ReasonChips className={`mt-2 ${isClose(o.quick_score) ? "md:pl-[6.5rem]" : ""}`} disabled={rowBusy === o.key} onPick={(reason) => decide(o, "reject", reason)} />
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                  {lastCrit && (
                    <div className="mt-4 flex flex-wrap items-center gap-3">
                      {!exhausted ? (
                        <>
                          <button type="button" className="btn" disabled={moreBusy || busy} onClick={runMore}>
                            {moreBusy ? <><Loader2 size={16} className="animate-spin" /> Lecture…</> : <><Plus size={16} /> Voir la suite des offres</>}
                          </button>
                          <p className="text-sm text-muted">Lit la page suivante de chaque source (page {pages + 1} sur {MAX_PAGE} au plus).</p>
                        </>
                      ) : (
                        <p className="text-sm text-muted">Les sources n'ont rien d'autre pour ces critères{pages >= MAX_PAGE ? ` (${MAX_PAGE} pages lues, c'est le maximum)` : ""}.</p>
                      )}
                    </div>
                  )}
                  {why.length > 0 && shown.length < 20 && (
                    <details className="mt-4 rounded-xl bg-surface p-4 text-sm" open={!shown.length}>
                      <summary className="cursor-pointer font-semibold">Pourquoi si peu d'offres ?</summary>
                      <ul className="mt-2 list-disc space-y-1 pl-5">{why.map((l) => <li key={l}>{l}</li>)}</ul>
                      <p className="mt-2 text-muted">Pour en voir plus : retire un de ces réglages, choisis « Afficher aussi… », ou clique sur « Voir la suite des offres ».</p>
                    </details>
                  )}
                </Section>
              )}

              </div>
            </details>
          )}
        </>
      )}
    </>
  );
}
