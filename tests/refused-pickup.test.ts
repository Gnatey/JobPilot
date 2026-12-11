// Les notes « Autre » rejoignent directement la liste des phrases refusées (paquet 43, 11 décembre 2026 ; Juliana : « ça récupère directement »).
// De bout en bout avec une fausse base : lecture des notes des recommandations ET des offres, reprise des phrases de deux mots ou plus, mots seuls laissés en proposition,
// phrases retirées à la main jamais reprises, rien d'autre touché, rejouable.
import { readFileSync } from "node:fs";
import { ok, done } from "./helpers";
import { fakeSupabase } from "./fake-supabase";
import { completeProfile } from "../lib/profile";
import { loadNotes, pickUpNotes } from "../lib/refused-pickup";
import { fitSignature } from "../lib/fit";

const U = "u1";
const recos = [
  { id: "r1", user_id: U, reject_reason: "autre: anglais courant / très bon niveau" },
  { id: "r2", user_id: U, reject_reason: "autre: école" },
  { id: "r3", user_id: U, reject_reason: "trop_senior" },
  { id: "r4", user_id: "autre-personne", reject_reason: "autre: salaire trop bas" },
];
const offers = [{ id: "o1", user_id: U, reject_reason: "autre: Anglais courant" }, { id: "o2", user_id: U, reject_reason: null }];
const stored = (db: ReturnType<typeof fakeSupabase>) => (db.tables.profiles[0]?.data as { preferences?: { refused_phrases?: string[]; max_years?: number } } | undefined)?.preferences;

{
  const p = completeProfile({ preferences: { max_years: 3 } });
  const db = fakeSupabase({ recommendations: recos, offers, profiles: [{ user_id: U, data: p }] });
  const loaded = await loadNotes(db.sb as never, U);
  ok("lit les notes « autre: » des recommandations ET des offres, de cette personne seulement", loaded.ok && loaded.notes.length === 3 && !loaded.notes.some((n) => /salaire/.test(n ?? "")), JSON.stringify(loaded.notes));
  const added = await pickUpNotes(db.sb as never, U, p, loaded);
  ok("reprend directement « anglais courant » et « très bon niveau »", added.includes("anglais courant") && added.includes("très bon niveau"), added.join("|"));
  ok("« école » (un mot seul) n'est PAS repris tout seul", !added.includes("école"));
  ok("la liste est enregistrée dans le profil, et en mémoire pour la suite de la préparation", stored(db)?.refused_phrases?.join("|") === added.join("|") && (p.preferences.refused_phrases ?? []).length === added.length);
  ok("le reste des réglages est intact", stored(db)?.max_years === 3);
  const sigAfter = fitSignature(p);
  ok("le contrôle des offres déjà reçues est refait (la signature change avec la liste)", sigAfter !== fitSignature(completeProfile({ preferences: { max_years: 3 } })));
  const again = await pickUpNotes(db.sb as never, U, p);
  ok("rejouable : une deuxième fois, rien de plus (pas de doublon)", again.length === 0 && stored(db)?.refused_phrases?.length === added.length);
}
{
  // phrase retirée à la main : jamais reprise
  const p = completeProfile({ preferences: { refused_dismissed: ["Anglais courant"] } });
  const db = fakeSupabase({ recommendations: recos, offers, profiles: [{ user_id: U, data: p }] });
  const added = await pickUpNotes(db.sb as never, U, p);
  ok("une phrase retirée à la main ne revient pas toute seule", !added.includes("anglais courant") && added.includes("très bon niveau"), added.join("|"));
}
{
  // aucune note : aucune écriture
  const p = completeProfile({});
  const db = fakeSupabase({ recommendations: [{ id: "r1", user_id: U, reject_reason: "trop_senior" }], offers: [], profiles: [{ user_id: U, data: p }] });
  const added = await pickUpNotes(db.sb as never, U, p);
  ok("sans note « Autre » : rien n'est ajouté ni écrit", added.length === 0 && !db.log.includes("upsert profiles"));
}
{
  // liste pleine : rien n'entre
  const full = Array.from({ length: 20 }, (_, i) => `phrase numero ${i}`);
  const p = completeProfile({ preferences: { refused_phrases: full } });
  const db = fakeSupabase({ recommendations: recos, offers, profiles: [{ user_id: U, data: p }] });
  const added = await pickUpNotes(db.sb as never, U, p);
  ok("liste pleine (20) : rien ne s'ajoute, rien n'est écrit", added.length === 0 && !db.log.includes("upsert profiles"));
}
{
  // une lecture qui échoue ne casse rien
  const p = completeProfile({});
  const db = fakeSupabase({ recommendations: recos, offers, profiles: [{ user_id: U, data: p }] }, {}, { missing: ["recommendations"] });
  const added = await pickUpNotes(db.sb as never, U, p);
  ok("lecture impossible : aucune phrase ajoutée, aucune erreur", added.length === 0 && !db.log.includes("upsert profiles"));
}
{
  const route = readFileSync("app/api/day/route.ts", "utf8");
  ok("la préparation de la liste du jour reprend les notes AVANT le contrôle des offres reçues", /pickUpNotes[\s\S]{0,200}ensureFit/.test(route));
  const page = readFileSync("app/parametres/page.tsx", "utf8");
  ok("Réglages reprend les notes à l'ouverture et passe la mémoire des retraits à l'écran", /pickUpNotes\(supabase, user\.id, profile, loaded\)/.test(page) && /refused_dismissed/.test(page));
  const ui = readFileSync("components/refused-phrases.tsx", "utf8");
  ok("retirer une phrase à la main la mémorise (refused_dismissed)", /refused_dismissed: nextGone/.test(ui) && /cleanPhrases\(\[\.\.\.gone, phrase\]/.test(ui));
}
done();
