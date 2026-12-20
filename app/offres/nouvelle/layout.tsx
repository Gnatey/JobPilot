import { AskClaudeProvider } from "@/components/ask-claude";
import { isAdminViewer } from "@/lib/admin-guard";
import { readRunConfig } from "@/lib/claude-run";

// La page est un composant du navigateur (pas de `metadata` possible) : ce petit gabarit donne son titre à l'onglet
// et dit à la page si « Analyser » lance Claude (propriétaire seulement, deux variables dans Vercel). La route revérifie tout.
export const metadata = { title: "Analyser une offre" };

export default async function Layout({ children }: { children: React.ReactNode }) {
  const available = (await isAdminViewer()) && readRunConfig({ url: process.env.CLAUDE_ROUTINE_URL, token: process.env.CLAUDE_ROUTINE_TOKEN }).ok;
  return <AskClaudeProvider available={available}>{children}</AskClaudeProvider>;
}
