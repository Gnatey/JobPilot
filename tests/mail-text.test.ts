// Lecture du texte d'un e-mail de recruteur (lib/mail-text.ts) : un refus poli n'est jamais pris pour une invitation. Sans réseau ni IA.
// Cas du 18 décembre 2026 : Thales et Bouygues Telecom (formulations recopiées de ses deux e-mails, sans le nom de la personne).
import { readFileSync } from "node:fs";
import { decodeEntities, headOf, proposalCue, refusalCue, verifyCategory, CHECKED_CATEGORIES } from "../lib/mail-text";
import { ok, done } from "./helpers";

const read = (f: string) => readFileSync(f, "utf8");

const BOUYGUES = "Bonjour, Nous vous remercions pour votre candidature au poste de Data analyst Power BI et Anaplan F/H. Après avoir étudié attentivement votre profil, nous avons décidé d'avancer dans le processus de recrutement avec d'autres candidats dont les parcours et compétences correspondent davantage à nos attentes. Nous espérons que vous trouverez rapidement l’opportunité qui vous correspond.";
const THALES = "Bonjour, Merci beaucoup pour votre candidature au poste de Compensation HR Data Analyst - F/H (R0334306) et pour le temps que vous y avez consacré. Nous avons vraiment apprécié en apprendre davantage sur vous et votre expérience. Après un examen attentif de votre candidature, nous avons décidé de poursuivre le processus avec d’autres candidats pour ce poste. Bien que cette décision puisse être décevante, cela ne signifie pas nécessairement la fin de votre parcours avec nous.";
// Ce que l'IA voyait : l'extrait de Gmail, coupé en pleine phrase
const BOUYGUES_SNIPPET = "Bonjour Juliana, Nous vous remercions pour votre candidature au poste de Data analyst Power BI et Anaplan F/H. Après avoir étudié attentivement votre profil, nous avons décidé d&#39;avancer dans le";
const THALES_SNIPPET = "Bonjour Juliana, Merci beaucoup pour votre candidature au poste de Compensation HR Data Analyst - F/H (R0334306) et pour le temps que vous y avez consacré. Nous avons vraiment apprécié en apprendre davantage sur vous";

/* ---------- Entités ---------- */
{
  ok("entités : « d&#39;avancer » donne « d'avancer »", decodeEntities("décidé d&#39;avancer") === "décidé d'avancer");
  ok("entités : &amp; &quot; &lt; &gt; &nbsp; &#x27;", decodeEntities("A &amp; B &quot;c&quot; &lt;d&gt; e&nbsp;f &#x27;g") === 'A & B "c" <d> e f \'g');
  ok("entités : une seule passe (« &amp;#39; » reste « &#39; »)", decodeEntities("&amp;#39;") === "&#39;");
  ok("entités : une entité inconnue ou absurde est laissée telle quelle", decodeEntities("&zzz; &#99999999999;") === "&zzz; &#99999999999;");
  ok("entités : un texte sans entité ne change pas", decodeEntities("Bonjour, ça va ? A&B") === "Bonjour, ça va ? A&B");
}

/* ---------- Les deux refus de Juliana ---------- */
{
  ok("Bouygues : la phrase de refus est reconnue dans le message entier", refusalCue(BOUYGUES));
  ok("Thales : la phrase de refus est reconnue dans le message entier", refusalCue(THALES));
  ok("Bouygues : classé « entretien » par l'IA, le texte le ramène à « refus »", verifyCategory("entretien", `BOUYGUES TELECOM – Votre candidature\n${BOUYGUES}`).category === "refus");
  ok("Thales : classé « entretien » par l'IA, le texte le ramène à « refus »", verifyCategory("entretien", `Mise à jour de votre candidature\n${THALES}`).category === "refus");
  ok("Bouygues : un accusé de réception qui était en fait un refus devient « refus »", verifyCategory("accuse_reception", BOUYGUES).category === "refus");
  ok("un « test » ou une « offre » qui sont en fait un refus aussi", verifyCategory("test", THALES).category === "refus" && verifyCategory("offre", BOUYGUES).category === "refus");
  // LIMITE assumée : l'extrait coupé seul ne dit pas le refus (c'est pourquoi la synchro lit le début du vrai message)
  ok("limite : l'extrait coupé de Bouygues, seul, ne contient pas la phrase de refus", !refusalCue(BOUYGUES_SNIPPET));
  ok("limite : l'extrait coupé de Thales, seul, ne contient pas la phrase de refus", !refusalCue(THALES_SNIPPET));
}

/* ---------- Autres formulations de refus ---------- */
{
  const refus = [
    "Suite à notre entretien, nous n’avons pas retenu votre candidature.",
    "Votre candidature n'a pas été retenue.",
    "Nous avons le regret de vous informer que votre profil ne correspond pas à nos besoins.",
    "Malheureusement, nous ne pouvons pas donner suite à votre candidature.",
    "Le poste a été pourvu.",
    "Nous poursuivons avec d'autres candidatures.",
    "Unfortunately, we will not be moving forward with your application.",
    "We have decided to proceed with other candidates.",
    "Votre candidature ne sera pas retenue.",
  ];
  for (const t of refus) ok(`refus reconnu : « ${t.slice(0, 50)}… »`, refusalCue(t) && verifyCategory("entretien", t).category === "refus");
}

/* ---------- Ce qui n'est PAS un refus ---------- */
{
  const invitations = [
    "Bonjour, nous avons étudié votre candidature avec attention et souhaiterions échanger avec vous. Pourriez-vous nous indiquer vos disponibilités cette semaine ?",
    "Votre profil a été retenu parmi d'autres candidats : nous vous proposons un entretien le mardi 22 décembre à 14 h. Lien Teams : https://teams.example/abc",
    "Nous souhaitons vous rencontrer pour un échange de 30 minutes. Choisissez un créneau : https://calendly.com/x/y",
    "Bonjour, vous êtes invitée à un entretien avec notre équipe. Merci de confirmer votre présence.",
    "Interview invitation: please pick a time that works for you. We were impressed by your profile.",
  ];
  for (const t of invitations) ok(`invitation gardée : « ${t.slice(0, 50)}… »`, verifyCategory("entretien", t).category === "entretien");
  ok("une invitation qui parle d'un refus ailleurs (« malheureusement ») mais propose un créneau reste une invitation", verifyCategory("entretien", "Malheureusement, la date prévue ne convient plus. Voici mes disponibilités : lundi, mardi.").category === "entretien");
  ok("une proposition d'embauche reste une offre", verifyCategory("offre", "Nous avons le plaisir de vous proposer le poste de Data Analyst. Malheureusement, le démarrage ne peut pas se faire avant février.").category === "offre");
  ok("accusé de réception conditionnel : « sans réponse sous 15 jours, nous aurons poursuivi avec d'autres candidats » n'est pas un refus",
    verifyCategory("accuse_reception", "Merci d'avoir postulé ! Votre candidature sera étudiée sous 15 jours. Sans réponse de notre part, nous aurons poursuivi avec d'autres candidats.").category === "accuse_reception");
  ok("accusé de réception : « si nous décidons de poursuivre avec d'autres candidats » n'est pas un refus", !refusalCue("Si nous décidons de poursuivre avec d'autres candidats, nous ne reviendrons pas vers vous."));
  ok("accusé de réception ordinaire inchangé", verifyCategory("accuse_reception", "Merci d'avoir pris le temps de postuler ! Votre candidature sera étudiée avec la plus grande attention.").category === "accuse_reception");
  ok("« parmi d'autres candidats » n'est pas un refus", !refusalCue("Votre candidature a été retenue parmi d'autres candidats."));
  ok("« d'autres offres » dans un refus ne gêne pas, mais n'en fait pas un refus à elle seule", !refusalCue("Découvrez d'autres offres sur notre site carrière."));
  ok("un texte vide ou sans rapport ne change rien", verifyCategory("entretien", "").category === "entretien" && verifyCategory("entretien", "Bonjour").changed === false);
}

/* ---------- Seules les catégories qui font bouger une carte sont revues ---------- */
{
  ok("les catégories relues sont entretien, test, offre et accusé de réception", CHECKED_CATEGORIES.slice().sort().join() === "accuse_reception,entretien,offre,test");
  for (const c of ["refus", "autre", "alerte_offres", "relance_recruteur"]) ok(`« ${c} » n'est jamais modifiée`, verifyCategory(c, THALES).category === c && !verifyCategory(c, THALES).changed);
  ok("proposalCue : disponibilités, créneau, lien visio", proposalCue("vos disponibilités") && proposalCue("un créneau") && proposalCue("lien visio") && !proposalCue(THALES));
}

/* ---------- Début gardé pour l'affichage ---------- */
{
  ok("headOf : texte court inchangé, espaces réduits", headOf("  Bonjour \n\n  tout le monde  ") === "Bonjour tout le monde");
  const long = "mot ".repeat(400);
  const h = headOf(long, 600);
  ok("headOf : coupé à 600 signes environ, à un mot, avec « … »", h.length <= 601 && h.endsWith("…") && !h.slice(0, -1).endsWith("mo"));
  ok("headOf : les entités sont décodées", headOf("d&#39;avancer") === "d'avancer");
}

/* ---------- Câblage (lecture du code) ---------- */
{
  const sync = read("lib/sync.ts");
  ok("la synchro relit le début du message et applique verifyCategory AVANT de faire avancer une carte",
    /fetchMailText\(token, m\.id\)/.test(sync) && /verifyCategory\(c\.category, text\)/.test(sync) && sync.indexOf("verifyCategory(") < sync.indexOf("applyEmail(supabase, userId, m, c.category, app)"));
  ok("l'extrait de Gmail est décodé à la lecture (plus de « d&#39;avancer »)", /decodeEntities\(j\.snippet/.test(read("lib/gmail.ts")));
  ok("le dossier décode aussi les extraits déjà rangés", /decodeEntities\(m\.snippet\)/.test(read("lib/dossier.ts")));
  ok("la relecture ne passe par AUCUNE IA (pas de classifyEmails dans le contrôle)", !/verifyCategory[\s\S]{0,400}classifyEmails/.test(sync));
}

done();
