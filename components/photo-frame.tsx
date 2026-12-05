"use client";
import { useEffect, useRef, useState } from "react";
import { Camera, Loader2, Trash2, UserRound } from "lucide-react";
import { useFeedback } from "@/components/ui/feedback";
import { MAX_PHOTO_CHARS, PHOTO_H, PHOTO_W, cropBox } from "@/lib/photo";

/** Dernière photo connue : évite un cadre vide quand l'écran du profil se redessine (sa lecture est refaite en arrière-plan). */
let known: string | null | undefined;

/**
 * Convertit l'image choisie en JPEG 300 × 400 (cadre 3:4, recadré vers le haut) DANS LE NAVIGATEUR : le serveur ne reçoit qu'une petite image,
 * et le fichier d'origine (souvent plusieurs Mo, avec ses métadonnées) ne quitte jamais l'appareil.
 */
export async function toPhoto(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("Choisis un fichier image (JPEG, PNG ou WebP).");
  if (file.size > 20 * 1024 * 1024) throw new Error("Cette image est trop lourde (20 Mo au plus).");
  let w = 0, h = 0;
  let src: CanvasImageSource;
  let url: string | null = null;
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" }); // respecte le sens de la photo prise au téléphone
    src = bmp; w = bmp.width; h = bmp.height;
  } catch {
    url = URL.createObjectURL(file);
    const img = new Image();
    await new Promise<void>((ok, ko) => { img.onload = () => ok(); img.onerror = () => ko(new Error("Cette image n'a pas pu être lue.")); img.src = url!; });
    src = img; w = img.naturalWidth; h = img.naturalHeight;
  }
  try {
    const box = cropBox(w, h);
    if (!box) throw new Error("Cette image n'a pas pu être lue.");
    const canvas = document.createElement("canvas");
    canvas.width = PHOTO_W; canvas.height = PHOTO_H;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Ton navigateur ne peut pas réduire l'image.");
    ctx.fillStyle = "#fff"; // un PNG transparent ne doit pas devenir noir
    ctx.fillRect(0, 0, PHOTO_W, PHOTO_H);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(src, box.sx, box.sy, box.sw, box.sh, 0, 0, PHOTO_W, PHOTO_H);
    for (const q of [0.85, 0.75, 0.65, 0.55]) {
      const data = canvas.toDataURL("image/jpeg", q);
      if (data.length <= MAX_PHOTO_CHARS - 1000) return data;
    }
    throw new Error("Cette image reste trop lourde après réduction : essaie une autre photo.");
  } finally {
    if (url) URL.revokeObjectURL(url);
  }
}

/** Cadre photo du profil maître (section Identité). La photo n'est jamais dans le profil : elle a sa propre table et ne part vers aucune IA. */
export function PhotoFrame() {
  const { toast } = useFeedback();
  const input = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState<string | null>(known ?? null);
  const [loading, setLoading] = useState(known === undefined);
  const [busy, setBusy] = useState(false);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch("/api/profile/photo").then((r) => r.json()).then((d: { photo?: string | null; missing?: boolean }) => {
      if (!alive) return;
      known = d.photo ?? null;
      setPhoto(known);
      setMissing(d.missing === true);
    }).catch(() => {}).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, []);

  async function choose(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    try {
      const data = await toPhoto(file);
      const r = await fetch("/api/profile/photo", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ photo: data }) });
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) throw new Error(j.error ?? "Ta photo n'a pas pu être enregistrée.");
      known = data;
      setPhoto(data);
      toast("Photo enregistrée.");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Ta photo n'a pas pu être enregistrée.", { tone: "err" });
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  async function remove() {
    setBusy(true);
    try {
      const r = await fetch("/api/profile/photo", { method: "DELETE" });
      if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? "Ta photo n'a pas pu être retirée.");
      known = null;
      setPhoto(null);
      toast("Photo retirée.");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Ta photo n'a pas pu être retirée.", { tone: "err" });
    } finally {
      setBusy(false);
    }
  }

  /** Un clic sur le cadre ajoute ou change la photo. Base pas à jour : on le dit tout de suite, sans faire choisir un fichier pour rien. */
  function pick() {
    if (busy || loading) return;
    if (missing) {
      toast("Pour enregistrer une photo, la base doit d'abord être mise à jour (Administration › Installation).", { tone: "err" });
      return;
    }
    input.current?.click();
  }

  return (
    <div aria-busy={busy || loading}>
      <p className="font-semibold">Photo</p>
      <div className="relative mt-2 h-32 w-24">
        <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" tabIndex={-1} aria-hidden onChange={(e) => choose(e.target.files?.[0])} />
        <button type="button" onClick={pick} disabled={busy || loading} aria-label={photo ? "Changer la photo" : "Ajouter une photo"}
          className={`relative grid h-full w-full place-items-center overflow-hidden rounded-md border bg-paper text-muted transition-colors hover:border-ink ${photo ? "border-line" : "border-dashed border-line"}`}>
          {photo
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={photo} alt="" className="h-full w-full object-cover" />
            : loading ? <Loader2 size={20} className="animate-spin" aria-hidden /> : <UserRound size={34} aria-hidden />}
          {busy
            ? <span aria-hidden className="absolute inset-0 grid place-items-center bg-surface/70 text-ink"><Loader2 size={22} className="animate-spin" /></span>
            : !loading && <span aria-hidden className="absolute bottom-1.5 right-1.5 grid h-7 w-7 place-items-center rounded-full border border-line bg-surface text-ink shadow-sm"><Camera size={14} /></span>}
        </button>
        {photo && !busy && (
          <button type="button" onClick={remove} aria-label="Retirer la photo"
            className="hit absolute -right-2 -top-2 grid h-7 w-7 place-items-center rounded-full border border-line bg-surface text-muted shadow-sm transition-colors hover:text-bad">
            <Trash2 size={14} aria-hidden />
          </button>
        )}
      </div>
    </div>
  );
}
