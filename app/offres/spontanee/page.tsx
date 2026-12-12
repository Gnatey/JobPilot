import { notFound } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { PageTitle } from "@/components/ui/page-title";
import { OfferModeTabs } from "@/components/offer-mode-tabs";
import { SpontaneousForm, type SpontaneousInitial } from "@/components/spontaneous-form";
import { isSpontaneous } from "@/lib/spontaneous";
import type { OfferExtract } from "@/lib/types";
import { getProfile } from "@/lib/profile";

export const dynamic = "force-dynamic";
export const metadata = { title: "Candidature spontanée" };

export default async function Spontanee({ searchParams }: { searchParams: Promise<{ o?: string; company?: string; role?: string }> }) {
  const sp = await searchParams;
  const { supabase, user } = await requireUser();
  const profile = await getProfile(supabase, user);
  const targets = profile.targets.map((t) => ({ id: t.id, title: t.title })).filter((t) => t.title.trim());

  // « Compléter ou corriger » : le formulaire repart de ce qui est déjà noté sur cette candidature
  let initial: SpontaneousInitial = { company: (sp.company ?? "").slice(0, 120), role: (sp.role ?? "").slice(0, 80), location: "", contract: "", contact: "", text: "", link: "" };
  let offerId: string | null = null;
  if (sp.o) {
    const { data: offer } = await supabase.from("offers").select("id, title, company, location, contract, raw_text, extracted").eq("id", sp.o).maybeSingle();
    if (!offer || !isSpontaneous(offer.extracted)) notFound();
    const x = offer.extracted as Partial<OfferExtract>;
    offerId = offer.id as string;
    initial = {
      company: offer.company ?? "", role: offer.title ?? "", location: offer.location ?? "", contract: offer.contract ?? "",
      contact: x.spontaneous?.contact ?? "", text: String(offer.raw_text ?? ""), link: x.spontaneous?.page ?? "",
    };
  }

  return (
    <>
      <PageTitle
        title={offerId ? "Compléter ma candidature spontanée" : "Candidature spontanée"}
        sub="Pas d'annonce : dis à qui tu écris et pour quel poste. Le CV et la lettre partent de ton profil, sans score ni analyse."
      />
      <OfferModeTabs current="spontanee" />
      <SpontaneousForm targets={targets} initial={initial} editing={offerId} />
    </>
  );
}
