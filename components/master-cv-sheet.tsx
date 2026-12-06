import type { ReactNode } from "react";
import { A, Photo } from "./cv-templates";
import type { MasterDoc } from "@/lib/master-pdf";

/**
 * La feuille du CV maître (lib/master-pdf.ts) : tout le parcours, sur autant de pages A4 que nécessaire. Rien n'est réduit pour tenir sur une page
 * (pas de FitPage). Aucun champ modifiable : le profil est la source, on le corrige dans le profil. Composant sans état, sans réseau.
 * Coupures de page : un titre reste avec ce qui le suit, une puce n'est jamais coupée en deux, un poste commence par son titre et sa première puce.
 * `photo` : la photo du profil (30 × 40 mm, à GAUCHE de l'en-tête comme sur les modèles de CV), null = aucune ; l'écran la passe seulement si la case est cochée.
 */
const H = ({ children }: { children: ReactNode }) => (
  <h2 className="mt-4 break-after-avoid border-b border-black pb-0.5 text-[10.5pt] font-bold">{children}</h2>
);

export function MasterCvSheet({ doc, withTargets = false, photo = null }: { doc: MasterDoc; withTargets?: boolean; photo?: string | null }) {
  const top = [...doc.contact, ...doc.links];
  return (
    <div className="font-[Arial,Helvetica,sans-serif] text-[9.6pt] leading-[1.35] text-black">
      <header className={`break-inside-avoid ${photo ? "flex items-center gap-5" : ""}`}>
        <Photo src={photo} />
        <div className="min-w-0 flex-1">
          <h1 className="text-[16pt] font-bold">{doc.name || "CV maître"}</h1>
          {top.length > 0 && (
            <p className="mt-0.5">
              {top.map((it, k) => <span key={k}>{k > 0 && " | "}<A it={it} /></span>)}
            </p>
          )}
        </div>
      </header>

      {withTargets && doc.targets.length > 0 && (
        <>
          <H>Profils visés</H>
          {doc.targets.map((t, i) => (
            <p key={i} className="mt-1 break-inside-avoid"><b>{t.title}</b>{t.title && t.pitch ? " : " : ""}{t.pitch}</p>
          ))}
        </>
      )}

      {doc.skills.length > 0 && (
        <>
          <H>Compétences</H>
          {doc.skills.map((s, i) => <p key={i} className="break-inside-avoid"><b>{s.label} :</b> {s.items}</p>)}
        </>
      )}

      {doc.experiences.length > 0 && (
        <>
          <H>Expérience professionnelle</H>
          {doc.experiences.map((x, i) => (
            <div key={i} className="mt-2">
              <div className="break-after-avoid break-inside-avoid">
                <div className="flex items-baseline justify-between gap-4">
                  <p><b>{x.role || x.company}</b>{x.role && x.company ? <> | {x.company}</> : null}</p>
                  {x.dates ? <p className="shrink-0 whitespace-nowrap">{x.dates}</p> : null}
                </div>
                {x.place ? <p className="text-[#4a5270]">{x.place}</p> : null}
              </div>
              {x.bullets.length > 0 && (
                <ul className="list-disc pl-5">
                  {x.bullets.map((b, k) => <li key={k} className="break-inside-avoid">{b}</li>)}
                </ul>
              )}
            </div>
          ))}
        </>
      )}

      {doc.education.length > 0 && (
        <>
          <H>Formation</H>
          {doc.education.map((e, i) => (
            <div key={i} className="break-inside-avoid">
              <div className="flex items-baseline justify-between gap-4">
                <p><b>{e.degree || e.school}</b>{e.degree && e.school ? <> | {e.school}</> : null}</p>
                {e.dates ? <p className="shrink-0 whitespace-nowrap">{e.dates}</p> : null}
              </div>
              {e.details.length > 0 && <ul className="list-disc pl-5">{e.details.map((d, k) => <li key={k}>{d}</li>)}</ul>}
            </div>
          ))}
        </>
      )}

      {doc.projects.length > 0 && (
        <>
          <H>Projets</H>
          {doc.projects.map((p, i) => (
            <p key={i} className="mt-0.5 break-inside-avoid">
              <b>{p.name}{p.year ? ` (${p.year})` : ""}</b>{p.name && p.description ? " : " : ""}{p.description}
              {p.tags ? <> Outils : {p.tags}.</> : null}
              {p.link ? <> <A it={p.link} wrap /></> : null}
            </p>
          ))}
        </>
      )}

      {doc.certifications.length > 0 && (
        <>
          <H>{doc.certifications.length > 1 ? "Certifications" : "Certification"}</H>
          <ul className="list-disc pl-5">{doc.certifications.map((c, i) => <li key={i} className="break-inside-avoid">{c}</li>)}</ul>
        </>
      )}

      {doc.languages && (<><H>Langues</H><p>{doc.languages}</p></>)}
      {doc.interests && (<><H>Centres d'intérêt</H><p>{doc.interests}</p></>)}
    </div>
  );
}
