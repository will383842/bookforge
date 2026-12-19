import { CSP_SVG } from "./requete";

/**
 * En-têtes de sécurité de `/fichier` (3.8b, règle 23) : `nosniff` toujours ; un SVG ouvert
 * dans un onglet s'exécuterait dans l'origine de la console, il reçoit donc une CSP sans
 * script. Pas de `sandbox` sur les PDF : l'aperçu en `iframe` casserait.
 */
export function enteteSecuriteFichier(contentType: string): Record<string, string> {
  const base: Record<string, string> = { "X-Content-Type-Options": "nosniff" };
  if (contentType.toLowerCase().startsWith("image/svg+xml")) {
    base["Content-Security-Policy"] = CSP_SVG;
  }
  return base;
}
