/** Reconnaissance des types PAR LES OCTETS (règle 22) : le nom ou l'en-tête ne comptent pas. */
export const MESSAGE_TYPE_INCONNU = "Type de fichier non pris en charge.";

const commence = (o: Uint8Array, sig: number[], dec = 0) => sig.every((v, i) => o[dec + i] === v);

export function detecterType(octets: Uint8Array, nom: string): string | null {
  if (commence(octets, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (commence(octets, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (commence(octets, [0x52, 0x49, 0x46, 0x46]) && commence(octets, [0x57, 0x45, 0x42, 0x50], 8)) {
    return "image/webp";
  }
  if (commence(octets, [0x25, 0x50, 0x44, 0x46, 0x2d])) return "application/pdf";
  if (commence(octets, [0x50, 0x4b, 0x03, 0x04]) && nom.toLowerCase().endsWith(".epub")) {
    return "application/epub+zip";
  }
  const debut = new TextDecoder("utf-8", { fatal: false })
    .decode(octets.subarray(0, 1024))
    .replace(/^\uFEFF/, "")
    .trimStart();
  if (/^(<\?xml[^>]*\?>\s*)?(<!--[\s\S]*?-->\s*)?(<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/i.test(debut)) {
    return "image/svg+xml";
  }
  return null;
}

/** Nom de téléchargement nettoyé (jamais de guillemet, de séparateur ni de caractère de contrôle). */
export function nomNettoye(nom: string): string {
  const propre = nom
    .replace(/[^A-Za-z0-9._-]/g, "_")
    .replace(/^\.+/, "")
    .slice(0, 100);
  return propre === "" ? "fichier" : propre;
}
