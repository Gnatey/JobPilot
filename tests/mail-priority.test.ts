// Ordre de lecture des e-mails par la synchro Gmail (paquet 49) : ce qui peut faire avancer une carte passe avant les alertes.
import { ok, done } from "./helpers";
import { prioritize, mailRank, trackedTokens } from "../lib/mail-priority";

const apps = [
  { company: "Storm Group", status: "postule" },
  { company: "Wavestone", status: "entretien" },
  { company: "Acme", status: "refuse" },
  { company: "Entreprise ?", status: "a_postuler" },
  { company: "Non spécifié", status: "postule" },
  { company: "", status: "postule" },
  { company: "BP", status: "postule" },
  { company: "Storm Group", status: "relance" },
];
const mail = (id: string, from: string, subject: string, snippet = "") => ({ id, from, subject, snippet });

/* ---- entreprises suivies ---- */
const tracked = trackedTokens(apps);
ok("entreprises suivies : une fois chacune, mots distinctifs", tracked.length === 2 && tracked.some((t) => t.join() === "storm") && tracked.some((t) => t.join() === "wavestone"), JSON.stringify(tracked));
ok("entreprises suivies : ni carte tranchée, ni repère « Entreprise ? », ni nom vide ou trop court", !tracked.some((t) => ["acme", "entreprise", "bp"].includes(t[0])));

/* ---- rangs ---- */
ok("rang 0 : l'expéditeur cite une entreprise suivie", mailRank(mail("1", "RH Storm Group <rh@stormgroup.test>", "Bonjour"), tracked) === 0);
ok("rang 0 : l'extrait cite une entreprise suivie", mailRank(mail("2", "x@y.test", "Suite", "Merci de votre candidature chez Wavestone"), tracked) === 0);
ok("rang 0 l'emporte sur une apparence d'alerte", mailRank(mail("3", "jobalerts@x.test", "5 nouvelles offres", "dont Storm Group"), tracked) === 0);
ok("mots entiers : « Wavestones » ou « stormy » ne comptent pas", mailRank(mail("4", "a@b.test", "Wavestones et stormy", "rien"), tracked) === 2);
ok("rang 1 : l'objet ressemble à une réponse", mailRank(mail("5", "recrutement@autre.test", "Invitation à un entretien visio"), tracked) === 1);
ok("rang 1 : accents et casse sans importance", mailRank(mail("6", "a@b.test", "Vos DISPONIBILITÉS pour un échange"), tracked) === 1);
ok("rang 2 : alerte d'offres", mailRank(mail("7", "Alertes <jobalerts-noreply@x.test>", "12 nouvelles offres de data analyst pour vous"), tracked) === 2);
ok("rang 2 : alerte même avec « candidature » dans l'objet", mailRank(mail("8", "a@b.test", "Nouvelles offres : candidature en un clic"), tracked) === 2);
ok("rang 2 : lettre d'information", mailRank(mail("9", "news@x.test", "Newsletter de décembre"), tracked) === 2);
ok("rang 2 : sans rapport", mailRank(mail("10", "a@b.test", "Votre facture"), tracked) === 2);

/* ---- nom de l'entreprise collé dans l'adresse de l'expéditeur ---- */
ok("adresse : stormgroup.test, storm-group.fr, storm.com, recrutement.storm.fr", ["rh@stormgroup.test", "rh@storm-group.fr", "x@storm.com", "x@recrutement.storm.fr"].every((a) => mailRank(mail("d", a, "Bonjour"), tracked) === 0));
ok("adresse : stormy.test, stormfront.com ne comptent pas", ["rh@stormy.test", "x@stormfront.com"].every((a) => mailRank(mail("d", a, "Bonjour"), tracked) === 2));
ok("adresse : l'adresse de la personne (gmail) n'est jamais un nom d'entreprise", mailRank(mail("d", "moi@gmail.com", "Bonjour"), tracked) === 2);

/* ---- ordre ---- */
const inbox = [
  mail("a1", "jobalerts@x.test", "8 nouvelles offres pour vous"),
  mail("a2", "news@x.test", "Newsletter"),
  mail("r1", "recrutement@cabinet.test", "Entretien : vos disponibilités"),
  mail("a3", "jobalerts@x.test", "Offres du jour"),
  mail("s1", "rh@stormgroup.test", "Re : votre candidature"),
  mail("r2", "x@y.test", "Votre candidature"),
  mail("w1", "talent@wavestone.test", "Bonjour"),
];
const ordered = prioritize(inbox, apps).map((m) => m.id);
ok("ordre : entreprises suivies, puis réponses probables, puis le reste", ordered.join() === "s1,w1,r1,r2,a1,a2,a3", ordered.join());
ok("ordre : tri stable (l'ordre reçu est gardé à rang égal)", ordered.indexOf("s1") < ordered.indexOf("w1") && ordered.indexOf("a1") < ordered.indexOf("a2") && ordered.indexOf("a2") < ordered.indexOf("a3"));
ok("ordre : rien n'est perdu ni dédoublé", ordered.length === inbox.length && new Set(ordered).size === inbox.length);
ok("ordre : la liste d'origine n'est pas modifiée", inbox[0].id === "a1" && inbox[6].id === "w1");
ok("ordre : sans carte suivie, seuls les objets de réponse montent", prioritize(inbox, []).map((m) => m.id).join() === "r1,s1,r2,a1,a2,a3,w1", prioritize(inbox, []).map((m) => m.id).join());
ok("ordre : liste vide", prioritize([], apps).length === 0);

done();
