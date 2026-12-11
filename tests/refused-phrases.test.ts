import { ok, done } from "./helpers";
import { cleanPhrases, directPhrases, refusedHit, noteSuggestions, fold, MAX_DISMISSED, MAX_PHRASES, MAX_PHRASE_LENGTH } from "../lib/refused-phrases";

// --- fold
ok("fold : accents, casse, apostrophes et ponctuation ne comptent pas", fold("L’Anglais  COURANT, exigé !") === "l anglais courant exige");

// --- cleanPhrases
ok("cleanPhrases : espaces nettoyés, doublons (accents et casse ignorés) retirés", JSON.stringify(cleanPhrases(["  anglais   courant ", "Anglais courant", "école", "ÉCOLE"])) === JSON.stringify(["anglais courant", "école"]));
ok("cleanPhrases : trop court ou vide retiré", cleanPhrases(["a", "  ", "ok", "bac"]).join("|") === "bac");
ok("cleanPhrases : pas une liste = liste vide", cleanPhrases(null).length === 0 && cleanPhrases("anglais").length === 0 && cleanPhrases({ a: 1 }).length === 0);
ok("cleanPhrases : valeurs qui ne sont pas du texte ignorées", cleanPhrases([3, null, { x: 1 }, "anglais courant"]).join("|") === "anglais courant");
ok("cleanPhrases : bornée en nombre et en longueur", cleanPhrases(Array.from({ length: 50 }, (_, i) => `phrase numero ${i}`)).length === MAX_PHRASES && cleanPhrases(["x".repeat(200)])[0].length <= MAX_PHRASE_LENGTH);

// --- refusedHit
ok("une phrase est trouvée dans le texte, accents et casse ignorés", refusedHit("Vous maîtrisez L'ANGLAIS courant à l'oral.", ["anglais courant"]) === "anglais courant");
ok("la phrase rendue est celle de la liste (pour l'afficher telle quelle)", refusedHit("anglais COURANT", ["Anglais Courant"]) === "Anglais Courant");
ok("mots entiers seulement : « courant » ne trouve pas « concourant »", refusedHit("un poste concourant à la stratégie", ["courant"]) === null);
ok("les mots doivent se suivre : « anglais » puis « courant » plus loin ne suffit pas", refusedHit("anglais lu, écrit ; courant alternatif", ["anglais courant"]) === null);
ok("le pluriel du dernier mot compte (« école » trouve « écoles »)", refusedHit("diplômé des grandes écoles", ["grande école"]) === null && refusedHit("issu de grandes écoles", ["grandes écoles"]) === "grandes écoles" && refusedHit("diplômé d'écoles d'ingénieurs", ["école"]) === "école");
ok("« anglais un plus » ne déclenche pas « anglais courant »", refusedHit("Anglais apprécié, un plus", ["anglais courant"]) === null);
ok("la première phrase de la liste qui correspond", refusedHit("très bon niveau d'anglais et école d'ingénieur", ["école d'ingénieur", "très bon niveau"]) === "école d'ingénieur");
ok("liste vide, texte vide ou liste invalide : rien", refusedHit("anglais courant", []) === null && refusedHit("", ["anglais"]) === null && refusedHit("anglais courant", "anglais courant") === null && refusedHit("anglais courant", undefined) === null);
ok("une phrase trop vague dans la liste est ignorée", refusedHit("ok partout", ["ok"]) === null);
ok("+ et # restent des lettres (« C# », « Bac+5 »)", refusedHit("Bac+5 exigé", ["bac+5"]) === "bac+5" && refusedHit("expert C#", ["c#"]) === null /* 2 signes : trop court */);

// --- noteSuggestions
const reasons = ["autre: anglais courant / très bon niveau", "autre: école", "autre: Anglais courant", "trop_senior", "autre: Trop senior", "autre: école", null, "autre: ", "metier"];
const sug = noteSuggestions(reasons, []);
ok("noteSuggestions : les notes sont découpées sur « / » et comptées", sug.find((s) => s.phrase === "anglais courant")?.count === 2 && sug.find((s) => s.phrase === "très bon niveau")?.count === 1 && sug.find((s) => s.phrase === "école")?.count === 2);
ok("noteSuggestions : les plus répétées d'abord", sug[0].count >= sug[sug.length - 1].count && sug.slice(0, 2).map((s) => s.phrase).sort().join("|") === "anglais courant|école");
ok("noteSuggestions : une raison du choix habituel recopiée en « Autre » n'est pas proposée", !sug.some((s) => /senior/i.test(s.phrase)));
ok("noteSuggestions : ce qui est déjà dans la liste n'est plus proposé", !noteSuggestions(reasons, ["Anglais Courant"]).some((s) => s.phrase === "anglais courant"));
ok("noteSuggestions : seules les notes « autre: » comptent", noteSuggestions(["metier", "trop_senior", "fit_phrase:anglais courant", null, undefined], []).length === 0);
ok("noteSuggestions : une note vide ou trop courte ne donne rien", noteSuggestions(["autre:", "autre:  ", "autre: a"], []).length === 0);
ok("noteSuggestions : bornée", noteSuggestions(Array.from({ length: 40 }, (_, i) => `autre: phrase refusee ${i}`), [], 5).length === 5);

// --- reprise directe des notes « Autre » (paquet 43)
{
  const sug2 = noteSuggestions(reasons, []);
  const direct = directPhrases(sug2, []);
  ok("directPhrases : les phrases de deux mots ou plus entrent toutes seules (« anglais courant », « très bon niveau »)", direct.includes("anglais courant") && direct.includes("très bon niveau"));
  ok("directPhrases : un mot seul (« école ») reste une proposition, jamais reprise toute seule", !direct.includes("école") && sug2.some((s) => s.phrase === "école"));
  ok("directPhrases : bornée par la place restante de la liste", directPhrases(sug2, Array.from({ length: MAX_PHRASES - 1 }, (_, i) => `phrase numero ${i}`)).length === 1 && directPhrases(sug2, Array.from({ length: MAX_PHRASES }, (_, i) => `phrase numero ${i}`)).length === 0);
  ok("une phrase retirée à la main n'est jamais reprise ni reproposée", !directPhrases(noteSuggestions(reasons, [], 12, ["Anglais courant"]), []).includes("anglais courant") && !noteSuggestions(reasons, [], 12, ["école"]).some((s) => s.phrase === "école"));
  ok("cleanPhrases : le plafond se règle (mémoire des retraits plus large que la liste)", cleanPhrases(Array.from({ length: 50 }, (_, i) => `retrait numero ${i}`), MAX_DISMISSED).length === 50 && cleanPhrases(Array.from({ length: 50 }, (_, i) => `retrait numero ${i}`)).length === MAX_PHRASES);
}

done();
