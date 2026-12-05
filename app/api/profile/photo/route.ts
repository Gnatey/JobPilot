import { requireUser } from "@/lib/supabase/server";
import { handle } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";
import { loadPhoto, removePhoto, savePhoto } from "@/lib/photo-db";

/**
 * Photo du profil maître. GET : `{ photo, missing }` ; PUT `{ photo }` : range une image JPEG déjà réduite par le navigateur (`readPhotoData`) ;
 * DELETE : la retire. Aucun appel d'IA, la photo ne va jamais dans le profil ni dans une consigne (voir lib/photo.ts).
 */
export async function GET() {
  return handle(async () => {
    const { supabase } = await requireUser();
    return loadPhoto(supabase);
  });
}

export async function PUT(req: Request) {
  return handle(async () => {
    const { supabase, user } = await requireUser();
    await rateLimit(supabase, "photo");
    const body = (await req.json().catch(() => ({}))) as { photo?: unknown };
    return savePhoto(supabase, user.id, body.photo);
  });
}

export async function DELETE() {
  return handle(async () => {
    const { supabase, user } = await requireUser();
    return removePhoto(supabase, user.id);
  });
}
