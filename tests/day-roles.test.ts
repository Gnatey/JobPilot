// « Je mets Chef de projet, Product Owner… et ça ne m'envoie que des annonces Data » (30 novembre, Juliana, avec la capture de Recherche).
// « Préparer ma journée » choisit d'abord parmi les offres DÉJÀ reçues (Recommandées) : avec un profil Data, elles sont presque toutes Data.
// Sans réseau, sans vraie base : fausse base en mémoire.
import { ok, done } from "./helpers";
import { fakeSupabase } from "./fake-supabase";
import { completeProfile } from "../lib/profile";
import { buildDay } from "../lib/day";
import { titleSaysDayRole } from "../lib/role-fit";

const ROLES = ["assistant chef de projet", "Chef de projet Data", "Chef de projet", "Chef de projet IT", "Product Owner"];
const profile = completeProfile({
  skills: { "Bases de données": ["SQL", "Power BI", "Python", "Excel", "PostgreSQL"] },
  targets: [{ title: "Data Analyst" }, { title: "Business Analyst" }, { title: "Data Engineer" }],
  preferences: { daily_quota: 14, criteria: { roles: ROLES, zone: null, contracts: [], publishedWithin: "14", maxYears: null, saved_at: "2026-11-30T00:00:00Z" } },
});
const now = new Date().toISOString();
const snippet = "SQL Power BI Python Excel PostgreSQL reporting tableaux de bord";
const reco = (id: string, title: string) => ({ id, user_id: "u1", status: "new", senior: false, title, company: `Société ${id}`, location: "Paris", url: `https://example.com/${id}`, source: "adzuna", origin: "search", snippet, received_at: now, offer_id: null, quick_score: 80 });

const data = ["Data Analyst", "Data Engineer", "Data Scientist", "Analyste BI", "Data Analyst H/F", "Business Analyst", "Consultant décisionnel", "Data Manager", "Ingénieur Data", "Analyste de données"];
const wanted = ["Chef de projet digital", "Chef de projet Data", "Product Owner", "Cheffe de projet SIRH", "IT Project Manager"];
const rows = [...data.map((t, i) => reco(`d${i}`, t)), ...wanted.map((t, i) => reco(`w${i}`, t))];
const { sb: db } = fakeSupabase({ recommendations: rows, profiles: [{ user_id: "u1", data: profile }] });

const r = await buildDay(db as never, { id: "u1", email: "x@y.fr" }, profile, { noWeb: true });
const titles = r.ids.map((id) => rows.find((x) => x.id === id)!.title);
ok("la liste du jour ne contient AUCUNE offre Data quand on demande Chef de projet / Product Owner", !titles.some((t) => data.includes(t)), JSON.stringify(titles));
ok("les offres demandées y sont (chef de projet, product owner)", ["Chef de projet digital", "Chef de projet Data", "Product Owner", "Cheffe de projet SIRH"].every((t) => titles.includes(t)), JSON.stringify(titles));

// Le filtre de titre lui-même
ok("« Chef de projet Data » exige les deux : « Data Analyst » ne passe plus", !titleSaysDayRole("Data Analyst", ["Chef de projet Data"]) && !titleSaysDayRole("Data Engineer H/F", ["Chef de projet Data"]));
ok("… mais « Chef de projet Data/BI » passe", titleSaysDayRole("Chef de projet Data/BI", ["Chef de projet Data"]) && titleSaysDayRole("Cheffe de projet data", ["Chef de projet Data"]));
ok("« Chef de projet » : chargé de projet, responsable de projet, project manager, au pluriel aussi", ["Chargé de projet digital", "Responsable de projet SI", "Digital Project Manager", "Chef de projets transverses"].every((t) => titleSaysDayRole(t, ["Chef de projet"])));
ok("« Assistant chef de projet » n'ouvre pas la porte à « Assistant administratif » ni à « Data Analyst »", !titleSaysDayRole("Assistant administratif", ["assistant chef de projet"]) && !titleSaysDayRole("Data Analyst", ["assistant chef de projet"]));
ok("« Chef de projet IT » exige « projet » ET « IT »", titleSaysDayRole("IT Project Manager", ["Chef de projet IT"]) && !titleSaysDayRole("Chef de projet marketing", ["Chef de projet IT"]));
ok("« Product Owner » passe sur « Product Owner » et « Data Product Owner », pas sur « Data Analyst »", titleSaysDayRole("Data Product Owner", ["Product Owner"]) && !titleSaysDayRole("Data Analyst", ["Product Owner"]));
ok("un poste sans « projet » garde la règle d'avant : « Data Analyst » accepte « Analyste BI » et « Analyste de données »", titleSaysDayRole("Analyste BI", ["Data Analyst"]) && titleSaysDayRole("Analyste de données", ["Data Analyst"]));
ok("sans poste demandé, rien n'est écarté", titleSaysDayRole("N'importe quoi", []));
done();
