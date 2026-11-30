/** Les critères de Recherche en une phrase (lib/search-sentence.ts) et la carte « Ma journée » qui la montre à la place du formulaire. */
import { readFileSync } from "node:fs";
import { criteriaSentence, criteriaParts, listOf, zonePhrase, contractPhrase, sincePhrase, extrasPhrase } from "../lib/search-sentence";
import type { SearchZone } from "../lib/types";
import { ok, done } from "./helpers";

const FRANCE: SearchZone = { scope: "france", departments: [], cities: [] };
const base = { roles: ["Data Analyst", "Analyste BI"], zone: FRANCE, contracts: ["CDI"], publishedWithin: "14" };

ok("liste : un, deux, trois éléments", listOf(["A"]) === "A" && listOf(["A", "B"]) === "A et B" && listOf(["A", "B", "C"]) === "A, B et C");
ok("liste : au-delà du maximum, le reste est compté", listOf(["A", "B", "C", "D", "E"]) === "A, B, C et 2 autres" && listOf(["A", "B", "C", "D"]) === "A, B, C et 1 autre");
ok("liste : les éléments vides disparaissent", listOf(["", " A ", "  "]) === "A" && listOf([]) === "");

ok("zone : toute la France (ou aucune zone)", zonePhrase(FRANCE) === "partout en France" && zonePhrase(null) === "partout en France");
ok("zone : un département, plusieurs départements", zonePhrase({ scope: "departement", departments: [{ code: "93", name: "Seine-Saint-Denis" }], cities: [] }) === "dans le département Seine-Saint-Denis"
  && zonePhrase({ scope: "departement", departments: [{ code: "93", name: "Seine-Saint-Denis" }, { code: "75", name: "Paris" }], cities: [] }) === "dans les départements Seine-Saint-Denis et Paris");
ok("zone : des villes", zonePhrase({ scope: "ville", departments: [], cities: [{ name: "Lyon", dept: "69" }, { name: "Lille", dept: "59" }] }) === "à Lyon et Lille");
ok("zone : une zone vide ne dit pas « dans le département »", zonePhrase({ scope: "departement", departments: [], cities: [] }) === "partout en France" && zonePhrase({ scope: "ville", departments: [], cities: [] }) === "partout en France");

ok("contrats : aucun choix = tous, sauf stage et alternance (comme la recherche)", contractPhrase([]) === "tous contrats (hors stage et alternance)");
ok("contrats : les choix, avec leurs noms", contractPhrase(["CDI", "CDD"]) === "en CDI et CDD" && contractPhrase(["MIS", "LIB", "ALT"]) === "en intérim, freelance et alternance");
ok("contrats : un code inconnu est ignoré", contractPhrase(["XYZ", "CDI"]) === "en CDI" && contractPhrase(["XYZ"]) === "tous contrats (hors stage et alternance)");

ok("période : chaque durée, et « décochée » = quelle que soit la date", sincePhrase("1") === "publiées dans les dernières 24 h" && sincePhrase("31") === "publiées ce dernier mois" && sincePhrase("0") === "quelle que soit leur date");
ok("période inconnue : 14 jours, la valeur par défaut de l'écran", sincePhrase("zz") === "publiées ces 14 derniers jours");

ok("réglages en plus : rien = pas de phrase", extrasPhrase({ maxYears: null, remoteOnly: false, exclude: "" }) === "" && extrasPhrase({}) === "");
ok("réglages en plus : années, télétravail, mots exclus", extrasPhrase({ maxYears: 3, remoteOnly: true, exclude: "stage, senior" }) === "Je garde : pas plus de 3 ans d'expérience demandés, télétravail possible seulement, sans les mots « stage », « senior ».");
ok("réglages en plus : un an au singulier", extrasPhrase({ maxYears: 1 }) === "Je garde : pas plus de 1 an d'expérience demandés.");

ok("phrase complète d'un profil Data", criteriaSentence(base) === "Je cherche Data Analyst et Analyste BI, partout en France, en CDI, publiées ces 14 derniers jours.");
ok("phrase complète avec des réglages en plus : deux phrases", criteriaSentence({ ...base, maxYears: 3, contracts: [] }) === "Je cherche Data Analyst et Analyste BI, partout en France, tous contrats (hors stage et alternance), publiées ces 14 derniers jours. Je garde : pas plus de 3 ans d'expérience demandés.");
ok("sans poste : la phrase invite à en choisir un (le bouton en exige un)", /Choisis au moins un poste/.test(criteriaSentence({ ...base, roles: [] })) && /Choisis au moins un poste/.test(criteriaSentence({ ...base, roles: ["  "] })));
ok("la phrase ne montre jamais un mot exclu vide ni une virgule en trop", !/,\s*,|«\s*»|sans les mots/.test(criteriaSentence({ ...base, exclude: " , ," })));

ok("les deux morceaux : l'essentiel et les réglages en plus, à part", criteriaParts({ ...base, maxYears: 3 }).main.startsWith("Je cherche ") && criteriaParts({ ...base, maxYears: 3 }).extra.startsWith("Je garde") && criteriaParts(base).extra === "");

// ---------- L'écran ----------
{
  const page = readFileSync("app/recherche/page.tsx", "utf8");
  ok("la carte « Ma journée » montre la phrase et un seul gros bouton « Préparer ma journée »", /criteriaParts\(/.test(page) && /Préparer ma journée \(\{quota\}\)/.test(page));
  ok("le formulaire des critères est replié : « Modifier mes critères » l'ouvre (aria-expanded)", /aria-expanded=\{editing\}/.test(page) && /Modifier mes critères/.test(page) && /\{editing && \(/.test(page));
  ok("sans poste, le formulaire s'ouvre tout seul (il faut en choisir un)", /if \(!t\.length\) setEditing\(true\)/.test(page) && /Choisis au moins un poste\."\); setEditing\(true\)/.test(page));
  ok("les autres moyens de chercher sont dans un bloc replié « Chercher plus loin »", /<Fold[^>]*title="Chercher plus loin"/.test(page));
  ok("les réglages qui servent (période décochable, filtres, quota) sont toujours dans le formulaire", /legend className="heading">Publiées depuis/.test(page) && /Candidatures visées par jour/.test(page) && /Télétravail possible uniquement/.test(page));
}

done();
