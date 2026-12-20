/**
 * Contrôle du lien « C'est publié ». Règle 14 des consignes : `https:` seulement, et un
 * domaine Amazon connu. Le contrôle porte sur le NOM D'HÔTE analysé, jamais sur le texte :
 * `amazon.fr.evil.com`, `evilamazon.fr` et `www.amazon.fr@evil.com` sont refusés.
 *
 * Le chemin doit être celui d'une page produit : `/dp/<identifiant>`, `/gp/product/<identifiant>`
 * ou `/<titre>/dp/<identifiant>`, l'identifiant (ASIN) ayant 10 caractères. La liste des
 * places de marché ci-dessous n'a PAS de source dans docs/ : elle est à confirmer.
 */

/** Les places de marché d'Amazon où un livre peut se vendre. */
export const DOMAINES_AMAZON = [
  "amazon.fr",
  "amazon.com",
  "amazon.co.uk",
  "amazon.de",
  "amazon.es",
  "amazon.it",
  "amazon.nl",
  "amazon.se",
  "amazon.pl",
  "amazon.ca",
  "amazon.com.au",
  "amazon.com.br",
  "amazon.com.mx",
  "amazon.co.jp",
  "amazon.in",
] as const;

/** Texte d'aide sous le champ : la console contrôle la forme du lien, pas le livre. */
export const AIDE_LIEN =
  "Colle l'adresse de la page de ton livre sur Amazon (elle contient /dp/ suivi de 10 caractères). La console ne peut pas savoir si c'est bien ton livre : vérifie-le avant d'envoyer.";

const CHEMIN_PRODUIT = /^(?:\/[^/]+)?\/(?:dp|gp\/product)\/[A-Za-z0-9]{10}(?:[/?#]|$)/;

export type ResultatLien = { ok: true; lien: string } | { ok: false; raison: string };

const MAX = 2000;

export function validerLienAmazon(brut: string): ResultatLien {
  const lien = brut.trim();
  if (lien === "") return { ok: false, raison: "Colle le lien de ton livre sur Amazon." };
  if (lien.length > MAX) return { ok: false, raison: "Ce lien est trop long." };
  if (/[\s\u0000-\u001f\u007f]/.test(lien)) {
    return { ok: false, raison: "Ce lien contient un espace ou un caractère caché." };
  }
  let url: URL;
  try {
    url = new URL(lien);
  } catch {
    return { ok: false, raison: "Ce n'est pas un lien complet. Il commence par https://" };
  }
  if (url.protocol !== "https:") {
    return { ok: false, raison: "Le lien doit commencer par https://" };
  }
  if (url.username !== "" || url.password !== "" || url.port !== "") {
    return { ok: false, raison: "Ce lien contient autre chose qu'une adresse Amazon." };
  }
  const hote = url.hostname.toLowerCase().replace(/\.$/, "");
  const connu = DOMAINES_AMAZON.some((d) => hote === d || hote.endsWith(`.${d}`));
  if (!connu) return { ok: false, raison: "Ce lien ne mène pas à un site Amazon." };
  if (!CHEMIN_PRODUIT.test(url.pathname)) {
    return {
      ok: false,
      raison:
        "Ce lien ne mène pas à la page d'un livre. Ouvre ton livre sur Amazon et copie l'adresse de cette page (elle contient /dp/ suivi de 10 caractères).",
    };
  }
  return { ok: true, lien };
}
