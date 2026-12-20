/**
 * Contenus FICTIFS des écrans Schémas et Couverture en mode exemples (tests seulement).
 * Tant que `lib/source-exemples/` (3.8e) n'est pas là, ces écrans reçoivent les exemples
 * partagés ici, dans leur propre dossier : ce n'est pas une seconde source de données.
 */
export const DEMANDE_EXEMPLE =
  "Crée une illustration de couverture pour un livre pratique sur le potager.\n" +
  "Format : 3 900 × 2 850 px, 300 DPI, JPEG ou PNG.\n" +
  "Style : chaleureux, sans texte dans l'image. Laisse le centre dégagé pour le titre.\n" +
  "Caractères spéciaux à garder tels quels : « é », « œ », l’apostrophe.";

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** Un SVG simple, en couleur, pour juger la vue noir et blanc. */
export function svgExemple(titre: string): string {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 260" width="400" height="260">` +
    `<rect width="400" height="260" fill="#fff7e0"/>` +
    `<rect x="20" y="60" width="110" height="140" fill="#2f7d4f"/>` +
    `<rect x="150" y="90" width="110" height="110" fill="#c0392b"/>` +
    `<rect x="280" y="40" width="100" height="160" fill="#e6a700"/>` +
    `<text x="200" y="30" font-size="20" text-anchor="middle" fill="#222">${esc(titre)}</text>` +
    `</svg>`
  );
}
