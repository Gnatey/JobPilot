// Client final d'une candidature (mise à jour 13) : champ « Client » du dossier, rapprochement des e-mails par le client, base pas à jour.
import { readFileSync } from "node:fs";
import { ok, done } from "./helpers";
import { DETAIL_LABEL, cleanDetail } from "../lib/dossier";
import { NEED_CLIENT_COL, clientSearchWord, isMissingClientColumn } from "../lib/client-col-db";
import { appMatch, matchApplication, type AppRef, type MailRef } from "../lib/email-match";
import { candidateCards } from "../lib/mail-list";
import { trackedTokens } from "../lib/mail-priority";
import { writeApplication } from "../lib/dossier-db";

/* ---------- Le champ ---------- */
ok("le détail s'appelle « Client »", DETAIL_LABEL.client === "Client");
const c = cleanDetail("client", "  Jeety   Energy ");
ok("un client est nettoyé (espaces réduits)", c.ok && c.value === "Jeety Energy");
const empty = cleanDetail("client", "   ");
ok("un client vidé est effacé (null), pas refusé", empty.ok && empty.value === null);
ok("un client trop long est refusé", !cleanDetail("client", "x".repeat(201)).ok);

/* ---------- Colonne absente ---------- */
ok("42703 sur la colonne client = colonne absente", isMissingClientColumn({ code: "42703", message: 'column "client" of relation "applications" does not exist' }));
ok("PGRST204 sur la colonne client = colonne absente", isMissingClientColumn({ code: "PGRST204", message: "Could not find the 'client' column of 'applications' in the schema cache" }));
ok("une autre colonne absente n'est pas « client »", !isMissingClientColumn({ code: "42703", message: 'column "interview_kind" of relation "applications" does not exist' }));
ok("une panne ordinaire n'est pas une colonne absente", !isMissingClientColumn({ code: "500", message: "network" }));

const stub = (error: unknown) => ({ from: () => ({ update: (row: Record<string, unknown>) => ({ eq: async () => ({ error: error && "client" in row ? error : null }) }) }) }) as never;
const missing = await writeApplication(stub({ code: "42703", message: 'column "client" of relation "applications" does not exist' }), "A1", { client: "Jeety" });
ok("écrire le client sans la colonne dit de mettre la base à jour", missing.error === NEED_CLIENT_COL && Object.keys(missing.applied).length === 0);
const fine = await writeApplication(stub(null), "A1", { client: "Jeety" });
ok("écrire le client avec la colonne enregistre", fine.error === null && fine.applied.client === "Jeety");

/* ---------- Les e-mails du client rejoignent la carte du cabinet ---------- */
const mail = (company: string, category: string, extra: Partial<MailRef> = {}): MailRef => ({ company, subject: "", snippet: "", category, ...extra });
const predicteam: AppRef = { id: "P1", company: "Predicteam", title: "Chargé(e) de projets IA & data junior F/H", status: "postule", client: "Jeety" };
const noClient: AppRef = { ...predicteam, client: null };
ok("un e-mail de Jeety rejoint la carte Predicteam dont le client est Jeety", matchApplication([predicteam], mail("Jeety", "entretien"))?.app.id === "P1");
ok("sans client, le même e-mail ne rejoint aucune carte", matchApplication([noClient], mail("Jeety", "entretien")) === null);
ok("l'entreprise elle-même rejoint toujours sa carte", matchApplication([predicteam], mail("Predicteam", "entretien"))?.app.id === "P1");
ok("un autre client ne rejoint pas la carte", matchApplication([predicteam], mail("Autre Energie", "entretien")) === null);
ok("appMatch : le client compte, l'entreprise reste prioritaire", appMatch(predicteam, "Jeety") === "exact" && appMatch(predicteam, "Predicteam") === "exact" && appMatch(noClient, "Jeety") === null);

// Lecture du connecteur : l'e-mail de Jeety cite la carte de Predicteam
const m = { from: "Alexis Dana <a.dana.ext@jeety.energy>", subject: "Entretien Mme Niapoh x Jeety", snippet: "Invitation" };
ok("le connecteur rapproche l'e-mail de Jeety de la carte Predicteam", candidateCards(m, [predicteam]).map((a) => a.id).join() === "P1");
ok("sans client, rien n'est rapproché", candidateCards(m, [noClient]).length === 0);

// Ordre de lecture de la synchro : un e-mail du client passe devant les alertes
const tracked = trackedTokens([predicteam]);
ok("le client est un repère de lecture de la synchro", tracked.some((t) => t.join(" ") === "jeety") && tracked.some((t) => t.join(" ") === "predicteam"));
ok("une carte tranchée n'apporte aucun repère", trackedTokens([{ ...predicteam, status: "refuse" }]).length === 0);

/* ---------- Le mot cherché dans les e-mails déjà rangés ---------- */
ok("mot de recherche : lettres, chiffres et espaces seulement", clientSearchWord("Jeety (Énergie), SA %") === "Jeety Energie SA");
ok("un client trop court ou vide ne cherche rien", clientSearchWord("ab") === null && clientSearchWord(null) === null && clientSearchWord("(),%") === null);

/* ---------- Câblage (lecture du source) ---------- */
const read = (f: string) => readFileSync(f, "utf8");
ok("le dossier affiche la ligne Client après l'entreprise", /key: "company", input: "text" \}, \{ key: "client", input: "text" \}/.test(read("components/dossier.tsx")));
ok("la mise à jour 13 ajoute la colonne, rejouable", /add column if not exists client text/.test(read("scripts/upgrade.sql")) && /add column if not exists client text/.test(read("supabase/schema.sql")) && /add column if not exists client text/.test(read("lib/migration-sql.ts")));
ok("l'Administration sonde la colonne", /select\("client"\)/.test(read("app/admin/page.tsx")));
ok("la synchro lit le client seulement si la colonne existe", /withClient\(supabase/.test(read("lib/sync.ts")));
ok("le dossier lit aussi les e-mails qui citent le client", /clientSearchWord\(a\.client\)/.test(read("lib/dossier-db.ts")));

done();
