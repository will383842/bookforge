/**
 * Le gabarit de secours (docs/11 §1.4) : après trois régénérations refusées par J11,
 * « fallback : schéma SVG simplifié depuis un gabarit maîtrisé (JAMAIS de trou dans le
 * livre) ». Ce gabarit est volontairement pauvre : des boîtes empilées, des flèches, la
 * charte — rien qui puisse échouer. Sa seule qualité exigée est d'être lisible.
 */

import type { ArtDirection } from "@bookforge/shared";
import { z } from "zod";

const fallbackInputSchema = z
  .object({
    title: z.string().min(1),
    /** Le message unique du visuel (A5) — il devient le sous-titre du schéma. */
    message: z.string().min(1),
    /** Les étapes/éléments à empiler. Sept au plus : la borne de l'annexe 99 F.2. */
    labels: z.array(z.string().min(1)).min(1).max(7),
  })
  .strict();

export type FallbackInput = z.input<typeof fallbackInputSchema>;

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function roleHex(charte: ArtDirection, role: string, defaut: string): string {
  return charte.palette.find((entry) => entry.role === role)?.hex ?? defaut;
}

/**
 * Construit le SVG de secours : titre, message, boîtes verticales reliées par des flèches.
 * Déterministe — même entrée, même SVG au caractère près : le Livre d'Or le compare en
 * golden file.
 */
export function buildFallbackSvg(input: FallbackInput, charte: ArtDirection): string {
  const { title, message, labels } = fallbackInputSchema.parse(input);

  const fond = roleHex(charte, "fond", "#ffffff");
  const encre = roleHex(charte, "encre", "#1a1a1a");
  const police = charte.typography.schemaFamily;

  const largeur = 800;
  const boiteLargeur = 520;
  const boiteHauteur = 64;
  const ecart = 36;
  const enTete = 110;
  const hauteur = enTete + labels.length * (boiteHauteur + ecart) - ecart + 40;
  const x = (largeur - boiteLargeur) / 2;

  const blocs: string[] = [];
  for (const [index, label] of labels.entries()) {
    const y = enTete + index * (boiteHauteur + ecart);
    blocs.push(
      `<rect x="${x}" y="${y}" width="${boiteLargeur}" height="${boiteHauteur}" rx="8" ` +
        `fill="${fond}" stroke="${encre}" stroke-width="2"/>`,
      `<text x="${largeur / 2}" y="${y + boiteHauteur / 2 + 6}" text-anchor="middle" ` +
        `font-size="20" fill="${encre}">${escapeXml(label)}</text>`,
    );
    if (index < labels.length - 1) {
      const yFleche = y + boiteHauteur;
      blocs.push(
        `<line x1="${largeur / 2}" y1="${yFleche}" x2="${largeur / 2}" y2="${yFleche + ecart - 8}" ` +
          `stroke="${encre}" stroke-width="2"/>`,
        `<path d="M ${largeur / 2 - 6} ${yFleche + ecart - 14} L ${largeur / 2} ${yFleche + ecart - 4} ` +
          `L ${largeur / 2 + 6} ${yFleche + ecart - 14} Z" fill="${encre}"/>`,
      );
    }
  }

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${largeur} ${hauteur}" ` +
    `width="${largeur}" height="${hauteur}" font-family="${escapeXml(police)}">` +
    `<rect x="0" y="0" width="${largeur}" height="${hauteur}" fill="${fond}"/>` +
    `<text x="${largeur / 2}" y="44" text-anchor="middle" font-size="26" font-weight="bold" ` +
    `fill="${encre}">${escapeXml(title)}</text>` +
    `<text x="${largeur / 2}" y="76" text-anchor="middle" font-size="17" ` +
    `fill="${encre}">${escapeXml(message)}</text>` +
    blocs.join("") +
    `</svg>`
  );
}
