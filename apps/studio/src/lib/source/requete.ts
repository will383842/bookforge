/**
 * LA PORTE D'ENTRÉE DE LA CONSOLE (tâche 3.8b, règles 2 à 6).
 *
 * Fonctions pures, sans Next ni réseau : `proxy.ts` les appelle, les tests les exercent
 * directement. Aucun module de ce dossier n'est importé par un composant client.
 */

export type VerdictRequete = { ok: true } | { ok: false; status: 403 | 421 };

export interface EntreeRequete {
  methode: string;
  entetes: Headers;
  /** Le port sur lequel Next écoute (`process.env.PORT`). */
  port: string;
}

/** Les hôtes que le navigateur de l'auteur peut légitimement employer. */
export function hotesAutorises(port: string): readonly string[] {
  return [`127.0.0.1:${port}`, `localhost:${port}`];
}

/**
 * Décide si une requête peut entrer. 421 : mauvais `Host` (DNS rebinding). 403 : requête
 * d'écriture sans `Origin` exact, ou venue d'un autre site.
 */
export function jugerRequete(r: EntreeRequete): VerdictRequete {
  const hote = r.entetes.get("host");
  const autorises = hotesAutorises(r.port);
  if (hote === null || !autorises.includes(hote)) return { ok: false, status: 421 };
  // Next ajoute lui-même `x-forwarded-host` : on ne le refuse que s'il diffère de `Host`.
  const transmis = r.entetes.get("x-forwarded-host");
  if (transmis !== null && transmis !== hote) return { ok: false, status: 421 };

  const methode = r.methode.toUpperCase();
  const lecture = methode === "GET" || methode === "HEAD";

  if (!lecture) {
    // Next laisse passer un `Origin` absent : ici il est OBLIGATOIRE et exact.
    const origine = r.entetes.get("origin");
    if (origine === null || origine !== `http://${hote}`) return { ok: false, status: 403 };
  }

  const site = r.entetes.get("sec-fetch-site");
  if (site === "cross-site" || site === "same-site") {
    const navigation =
      lecture &&
      r.entetes.get("sec-fetch-mode") === "navigate" &&
      r.entetes.get("sec-fetch-dest") === "document";
    if (!navigation) return { ok: false, status: 403 };
  }
  return { ok: true };
}

/** En-têtes posés sur TOUTES les réponses (règle 5). */
export const ENTETES_SECURITE: Readonly<Record<string, string>> = {
  "X-Content-Type-Options": "nosniff",
  // `same-origin` et non `no-referrer` : ce dernier peut mettre `Origin` à `null`.
  "Referrer-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
  "X-Frame-Options": "SAMEORIGIN",
};

/** La CSP des pages (règle 6). `'unsafe-eval'` : développement seulement. */
export function cspPage(o: { nonce: string; portWs: string | number; dev: boolean }): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${o.nonce}' 'strict-dynamic'${o.dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    `connect-src 'self' ws://localhost:${o.portWs}`,
    "frame-src 'self'",
    "frame-ancestors 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ].join("; ");
}

/** CSP d'un SVG servi seul (règles 22 et 23) : aucun script, aucune ressource, bac à sable. */
export const CSP_SVG = "default-src 'none'; style-src 'unsafe-inline'; sandbox";

/** Les routes de fichiers posent leur propre CSP : le proxy ne leur met pas celle des pages. */
export function estRouteFichier(chemin: string): boolean {
  return chemin === "/fichier" || chemin === "/lecture";
}
