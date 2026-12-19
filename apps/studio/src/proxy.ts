import { NextResponse, type NextRequest } from "next/server";
import { portWebsocket } from "./lib/port-websocket";
import { ENTETES_SECURITE, cspPage, estRouteFichier, jugerRequete } from "./lib/source/requete";

/**
 * LE PROXY DE LA CONSOLE (3.8b, règles 2 à 6) — SANS `matcher`.
 *
 * Un chemin exclu par un `matcher` perdrait aussi la protection de ses Server Actions :
 * tout passe donc ici. Il refuse les `Host` étrangers (DNS rebinding, 421), les écritures
 * sans `Origin` exact et les requêtes d'un autre site (403), pose les en-têtes de sécurité
 * et la CSP à nonce des pages.
 */
export function proxy(requete: NextRequest): NextResponse {
  const verdict = jugerRequete({
    methode: requete.method,
    entetes: requete.headers,
    port: process.env.PORT ?? "4780",
  });
  if (!verdict.ok) {
    const refus = new NextResponse(
      verdict.status === 421 ? "Hôte non autorisé." : "Requête refusée.",
      { status: verdict.status },
    );
    appliquer(refus.headers);
    return refus;
  }

  if (estRouteFichier(requete.nextUrl.pathname)) {
    const reponse = NextResponse.next();
    appliquer(reponse.headers);
    return reponse;
  }

  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const csp = cspPage({
    nonce,
    portWs: portWebsocket(),
    dev: process.env.NODE_ENV !== "production",
  });
  const entetesRequete = new Headers(requete.headers);
  entetesRequete.set("x-nonce", nonce);
  entetesRequete.set("Content-Security-Policy", csp);
  const reponse = NextResponse.next({ request: { headers: entetesRequete } });
  appliquer(reponse.headers);
  reponse.headers.set("Content-Security-Policy", csp);
  return reponse;
}

function appliquer(entetes: Headers): void {
  for (const [nom, valeur] of Object.entries(ENTETES_SECURITE)) entetes.set(nom, valeur);
}
