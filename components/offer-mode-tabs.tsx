import Link from "next/link";

/** Les deux façons d'ajouter une offre : une annonce à analyser, ou une candidature spontanée (pas d'annonce). Posé en haut des deux pages. */
export const OFFER_MODES = [
  { id: "offre", href: "/offres/nouvelle", label: "Analyser une offre" },
  { id: "spontanee", href: "/offres/spontanee", label: "Candidature spontanée" },
] as const;
export type OfferMode = (typeof OFFER_MODES)[number]["id"];

export function OfferModeTabs({ current }: { current: OfferMode }) {
  return (
    <nav aria-label="Type de candidature" className="mb-6 flex flex-wrap gap-2">
      {OFFER_MODES.map((m) => (
        <Link key={m.id} href={m.href} className={m.id === current ? "btn btn-primary" : "btn"} aria-current={m.id === current ? "page" : undefined}>
          {m.id === "offre" ? "+ " : ""}{m.label}
        </Link>
      ))}
    </nav>
  );
}
