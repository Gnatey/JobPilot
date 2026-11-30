// Remplace proxy.ts dans la COPIE du banc d'essai : aucune porte, tout le monde est « connecté ».
import { NextResponse } from "next/server";

export async function proxy() {
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|opengraph-image|.*\\.(?:png|svg|webmanifest)$).*)"],
};
