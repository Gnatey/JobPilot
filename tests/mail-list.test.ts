// Connecteur Claude, lecture de Gmail (paquet 60) : la partie PURE (lib/mail-list.ts) : la recherche Gmail construite, les en-têtes décodés,
// les e-mails « déjà notés » et le rapprochement avec les candidatures. Aucun réseau.
import { ok, done } from "./helpers";
import { ALERT_DOMAINS, MARKER, buildQuery, candidateCards, cleanSearch, decodeMimeWords, handledIds, type CardRef } from "../lib/mail-list";

// ---------- la recherche ----------
{
  const q = buildQuery({});
  ok("jamais les rapports de la routine de Claude (ils citent des entreprises : ce ne sont pas des réponses de recruteurs)", ["recruteurs", "alertes", "tous"].every((t) => buildQuery({ type: t as "tous" }).includes("-from:mail.anthropic.com")), q);
  ok("par défaut : 2 derniers jours, jamais les envoyés, brouillons, corbeille, spam ni mes propres messages", /newer_than:2d/.test(q) && ["-in:sent", "-in:drafts", "-in:trash", "-in:spam", "-from:me"].every((x) => q.includes(x)), q);
  ok("« tous » n'ajoute aucun filtre de sujet", !/from:\(|candidature|alerte/.test(buildQuery({ type: "tous" })));
  const rec = buildQuery({ type: "recruteurs", days: 5 });
  ok("« recruteurs » : les mots de recrutement, sans promotions ni réseaux sociaux", /newer_than:5d/.test(rec) && /candidature/.test(rec) && rec.includes("-category:promotions") && rec.includes("-category:social"), rec);
  const al = buildQuery({ type: "alertes" });
  ok("« alertes » : mots d'alerte OU sites d'emploi, et NE retire PAS les promotions (c'est là que tombent les alertes)", /alerte/.test(al) && al.includes("from:(linkedin.com OR indeed.com") && !al.includes("-category:promotions"), al);
  ok("la liste des sites d'alerte ne contient que des domaines", ALERT_DOMAINS.every((d) => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d)) && new Set(ALERT_DOMAINS).size === ALERT_DOMAINS.length);
  ok("les jours sont bornés à 1..30 et arrondis", /newer_than:1d/.test(buildQuery({ days: 0 })) && /newer_than:30d/.test(buildQuery({ days: 400 })) && /newer_than:3d/.test(buildQuery({ days: 2.6 })));
  ok("les mots libres de Claude sont ajoutés entre parenthèses", buildQuery({ type: "tous", search: "from:acme.com" }).endsWith("(from:acme.com)"));
  ok("les mots libres sont nettoyés (retours à la ligne, caractères de contrôle) et bornés à 200 signes", cleanSearch("a\nb\u0000  c") === "a b c" && cleanSearch("x".repeat(500)).length === 200 && cleanSearch(undefined) === "" && !buildQuery({ search: "   " }).includes("()"));
  ok("une recherche libre ne peut pas retirer les protections (elles restent devant)", buildQuery({ type: "tous", search: "in:sent" }).startsWith("newer_than:2d -in:sent"));
}

// ---------- en-têtes encodés ----------
{
  ok("mot encodé en base64 (UTF-8)", decodeMimeWords("=?UTF-8?B?Q2FuZGlkYXR1cmUgcmV0ZW51ZQ==?=") === "Candidature retenue");
  ok("mot encodé en quoted-printable, accents et soulignés", decodeMimeWords("=?UTF-8?Q?Entretien_=C3=A0_pr=C3=A9voir?=") === "Entretien à prévoir");
  ok("deux mots encodés qui se suivent : l'espace entre eux ne compte pas", decodeMimeWords("=?UTF-8?Q?Ca?= =?UTF-8?Q?ndidature?=") === "Candidature");
  ok("texte mêlé : le reste est gardé tel quel", decodeMimeWords("Re: =?ISO-8859-1?Q?R=E9ponse?= <a@b.test>") === "Re: Réponse <a@b.test>");
  ok("un jeu de caractères inconnu ou un texte invalide ne plante jamais", typeof decodeMimeWords("=?X-BIZARRE?B?!!!?=") === "string" && typeof decodeMimeWords("=?X-BIZARRE?Q?abc?=") === "string" && decodeMimeWords("Bonjour") === "Bonjour");
}

// ---------- la marque « déjà traité » ----------
{
  ok("MARKER écrit gmail:<id>", MARKER("18c0ffee0001") === "gmail:18c0ffee0001");
  const s = handledIds(["gmail:18C0FFEE0001 refus Storm", null, undefined, "rien", "vu gmail:abcdef12 et gmail:0123456789abcdef0123456789abcdef"]);
  ok("les identifiants notés sont retrouvés, en minuscules, dans tous les textes", s.has("18c0ffee0001") && s.has("abcdef12") && s.has("0123456789abcdef0123456789abcdef") && s.size === 3);
  ok("une marque trop courte ou non hexadécimale n'est pas prise", handledIds(["gmail:abc", "gmail:zzzzzzzz"]).size === 0);
}

// ---------- le rapprochement avec les candidatures ----------
{
  const apps: CardRef[] = [
    { id: "1", company: "Storm Group", title: "Data Analyst", status: "postule" },
    { id: "2", company: "Storm Group", title: "Business Analyst", status: "refuse" },
    { id: "3", company: "Acme", title: "Chef de projet", status: "entretien" },
    { id: "4", company: "Entreprise ?", title: "Annonce à analyser", status: "a_postuler" },
    { id: "5", company: "AXA France", title: "Data Engineer", status: "postule" },
    { id: "6", company: "IA", title: "x", status: "postule" },
  ];
  const m = (from: string, subject: string, snippet = "") => ({ from, subject, snippet });
  const ids = (x: CardRef[]) => x.map((a) => a.id).join();
  ok("le nom de l'entreprise dans l'objet : les cartes vivantes d'abord, la refusée après", ids(candidateCards(m("rh@x.test", "Votre candidature chez Storm Group"), apps)) === "1,2");
  ok("le domaine de l'expéditeur dit l'entreprise (stormgroup.test)", ids(candidateCards(m("Marie <marie@stormgroup.test>", "Bonjour"), apps)) === "1,2");
  ok("un domaine qui ressemble seulement (stormy.test) ne compte pas", ids(candidateCards(m("a@stormy.test", "Bonjour"), apps)) === "");
  ok("un nom d'entreprise inconnu (« Entreprise ? ») ne rapproche jamais rien", ids(candidateCards(m("a@b.test", "Entreprise ? Annonce à analyser"), apps)) === "");
  ok("AXA France est reconnue dans l'expéditeur « L'équipe recrutement d'AXA France »", ids(candidateCards(m("L'équipe recrutement d'AXA France <noreply@axa.fr>", "Votre candidature"), apps)) === "5");
  ok("un nom de moins de 3 lettres (« IA ») n'est jamais utilisé comme repère", ids(candidateCards(m("a@b.test", "ia ia ia", "ia"), apps)) === "");
  ok("4 cartes au plus", candidateCards(m("a@b.test", "Storm Group Acme"), [...apps, ...apps.map((a) => ({ ...a, id: a.id + "b" }))], 4).length <= 4);
  ok("rien à rapprocher : liste vide", candidateCards(m("a@b.test", "Bonjour"), []).length === 0);
}
done();
