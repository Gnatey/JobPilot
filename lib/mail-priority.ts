/**
 * Ordre de lecture des e-mails par la synchro Gmail (14 décembre 2026, paquet 49). Logique pure, testée (tests/mail-priority.test.ts).
 *
 * Juliana, la veille d'un entretien : « Tout synchroniser » lisait 36 e-mails et ne mettait rien à jour, deux fois de suite. Les journaux de Vercel
 * montraient les deux IA gratuites à leur limite (Groq : 8 000 jetons par minute ; Gemini : quota du jour atteint) : la synchro ne peut classer que
 * quelques e-mails par passage, et elle les prenait du plus récent au plus ancien, alertes comprises, sans regarder lesquels pouvaient faire avancer
 * une carte de Suivi. Quand l'IA est le goulot, l'ordre décide de ce qui est lu aujourd'hui : on lit d'abord ce qui peut changer une carte.
 *
 * Trois rangs, sans aucun appel d'IA (l'ordre à l'intérieur d'un rang est celui reçu : du plus récent au plus ancien) :
 *  0 : l'e-mail cite (expéditeur, objet ou extrait) une entreprise d'une carte de Suivi pas encore tranchée ;
 *  1 : l'objet a l'air d'une réponse (entretien, candidature, disponibilités…) et ne ressemble pas à une alerte ;
 *  2 : le reste (alertes, lettres d'information, e-mails sans rapport).
 * Rien n'est jamais écarté : un e-mail de rang 2 est lu après les autres, au passage suivant.
 */
import { companyTokens, fromAddress } from "./email-match";
import { knownCompany } from "./offer-dups";

export type MailLite = { from: string; subject: string; snippet: string };
export type TrackedApp = { company: string; status: string; client?: string | null };

const flat = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const wordsOf = (s: string) => flat(s).split(/[^a-z0-9]+/).filter(Boolean);

/** Cartes tranchées : un e-mail de leur entreprise ne fait plus avancer rien d'important. */
const FINAL = ["refuse", "abandonne", "expiree"];

/** Réponse probable d'un recruteur, d'après l'objet seulement. */
const REPLY = /\b(entretien|candidature|candidat|rendez vous|visio|echange|disponibilit\w*|invitation|convocation|test technique|cas pratique|votre dossier|votre profil|reponse|proposition|interview|application)\b/;
/** Alerte, lettre d'information ou sélection d'offres : jamais prioritaire sur le seul objet. */
const ALERT = /(nouvelles? offres?|offres? (?:d emploi )?(?:pour vous|similaires?|recommandees?)|alertes?\b|newsletter|job alert|jobs? for you|selection de la semaine|\b\d+ offres?\b|offres? du jour)/;
const ALERT_SENDER = /(jobalert|job-alert|alerts?@|newsletter|no-?reply.*alert)/;

/** Ce qu'une adresse d'entreprise ajoute souvent au nom : stormgroup.com, wavestone-recrutement.fr, acmefrance.com. */
const DOMAIN_SUFFIX = new Set(["group", "groupe", "france", "fr", "recrutement", "recruitment", "rh", "careers", "carrieres", "jobs", "talent", "talents", "consulting", "conseil", "digital", "tech", "it", "solutions", "services"]);

/** Le domaine de l'expéditeur porte-t-il le nom de l'entreprise (nom collé, éventuellement suivi d'un mot courant) ? */
export function domainSaysCompany(from: string, tokens: string[]): boolean {
  const joined = tokens.join("");
  const domain = fromAddress(from).split("@")[1] ?? "";
  return domain.split(".").some((label) => {
    const parts = flat(label).split(/[^a-z0-9]+/).filter(Boolean);
    const whole = parts.join("");
    if (!whole.startsWith(joined)) return false;
    // le reste du libellé doit être fait de mots courants, jamais d'un autre nom (« stormy »)
    const rest = parts.length > 1 && parts[0] === joined ? parts.slice(1) : [whole.slice(joined.length)];
    return rest.every((r) => r === "" || DOMAIN_SUFFIX.has(r));
  });
}

/** Mots distinctifs de chaque entreprise suivie (cartes non tranchées, entreprise connue, au moins 3 lettres). */
export function trackedTokens(apps: TrackedApp[]): string[][] {
  const seen = new Set<string>();
  const out: string[][] = [];
  for (const a of apps) {
    if (FINAL.includes(a.status)) continue;
    // l'entreprise, et le client final quand il y en a un
    for (const name of [a.company, a.client ?? ""]) {
      if (!name || !knownCompany(name)) continue;
      const t = companyTokens(name);
      if (!t.length || t.join("").length < 3) continue;
      const k = t.join(" ");
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(t);
    }
  }
  return out;
}

/** Rang de lecture : 0 = cite une entreprise suivie, 1 = ressemble à une réponse, 2 = le reste. */
export function mailRank(m: MailLite, tracked: string[][]): 0 | 1 | 2 {
  const seen = new Set(wordsOf(`${m.from} ${m.subject} ${m.snippet}`));
  if (tracked.some((t) => t.every((w) => seen.has(w)) || domainSaysCompany(m.from, t))) return 0;
  const subject = flat(m.subject).replace(/[^a-z0-9' ]+/g, " ");
  if (ALERT.test(subject) || ALERT_SENDER.test(flat(m.from))) return 2;
  return REPLY.test(subject) ? 1 : 2;
}

/** Les e-mails dans l'ordre où la synchro doit les lire (tri stable : à rang égal, l'ordre reçu est gardé). */
export function prioritize<M extends MailLite>(mails: M[], apps: TrackedApp[]): M[] {
  const tracked = trackedTokens(apps);
  return mails
    .map((m, i) => ({ m, i, r: mailRank(m, tracked) }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map((x) => x.m);
}
