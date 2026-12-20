/**
 * 7.1-A1 : la demande d'image de couverture, à coller dans ChatGPT.
 *
 * Fonction pure : aucun appel réseau, aucune base. Elle refuse tout nom d'inspiration
 * (recherche par mots entiers, copie locale en attendant COMMUN-A, que 7.1-B branchera)
 * et produit une empreinte qui change dès que ce qui est imprimé change : titre, sous-titre,
 * auteur, mode ou cotes. L'idée n'y entre pas : la reformuler ne rend pas l'image caduque.
 */

import { createHash } from "node:crypto";

export type ModeFace = "texte-incorpore" | "fond-sans-texte";

export interface EntreeDemande {
  mode: ModeFace;
  titre: string;
  sousTitre?: string;
  auteur: string;
  idee: string;
  cotes: { largeurPx: number; hauteurPx: number };
  nomsInterdits: readonly string[];
}

export type ResultatDemande =
  { ok: true; texte: string; empreinte: string } | { ok: false; erreurs: string[] };

/** Minuscules, sans accents : « Beauséjour » et « BEAUSEJOUR » sont le même nom. */
function normaliser(s: string): string {
  return s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/’/g, "'");
}

/** Espaces superflus retirés ; vide = absent. */
function nettoyer(s: string | undefined): string | undefined {
  if (s === undefined) return undefined;
  const n = s.trim().replace(/[ \t]+/g, " ");
  return n.length === 0 ? undefined : n;
}

function echapperRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Vrai si `nom` figure dans `texte` comme mot entier (ou suite de mots entiers). */
function contientNom(texte: string, nom: string): boolean {
  const n = normaliser(nom).replace(/-/g, " ").trim().replace(/\s+/g, " ");
  if (n.length === 0) return false;
  const motif = new RegExp(
    `(?<![\\p{L}\\p{N}])${echapperRegex(n).replace(/ /g, "\\s+")}(?![\\p{L}\\p{N}])`,
    "u",
  );
  return motif.test(normaliser(texte).replace(/-/g, " "));
}

function calculerEmpreinte(
  e: EntreeDemande,
  titre: string,
  sousTitre: string | undefined,
  auteur: string,
): string {
  const canon = JSON.stringify({
    mode: e.mode,
    titre,
    sousTitre: sousTitre ?? null,
    auteur,
    largeurPx: e.cotes.largeurPx,
    hauteurPx: e.cotes.hauteurPx,
  });
  return createHash("sha256").update(canon, "utf8").digest("hex");
}

export function preparerDemandeImage(e: EntreeDemande): ResultatDemande {
  const erreurs: string[] = [];
  const titre = nettoyer(e.titre) ?? "";
  const auteur = nettoyer(e.auteur) ?? "";
  const sousTitre = nettoyer(e.sousTitre);
  for (const [libelle, brut] of [
    ["titre", e.titre],
    ["sous-titre", e.sousTitre],
    ["nom d'auteur", e.auteur],
  ] as const) {
    if (brut !== undefined && /[\r\n]/.test(brut.trim())) {
      erreurs.push(`Le ${libelle} ne doit pas contenir de retour à la ligne.`);
    }
  }
  const idee = e.idee.trim();

  if (titre.length === 0) erreurs.push("Le titre est vide.");
  if (auteur.length === 0) erreurs.push("Le nom d'auteur est vide.");
  if (idee.length === 0) erreurs.push("L'idée d'image est vide.");
  const { largeurPx, hauteurPx } = e.cotes;
  if (
    !Number.isInteger(largeurPx) ||
    largeurPx <= 0 ||
    !Number.isInteger(hauteurPx) ||
    hauteurPx <= 0
  ) {
    erreurs.push(`Cotes invalides : ${largeurPx} × ${hauteurPx} px (entiers positifs attendus).`);
  } else if (largeurPx >= hauteurPx) {
    erreurs.push(`L'image doit être en portrait : ${largeurPx} × ${hauteurPx} px n'en est pas un.`);
  }

  const champs: Array<[string, string | undefined]> = [
    ["le titre", titre],
    ["le sous-titre", sousTitre],
    ["l'auteur", auteur],
    ["l'idée", idee],
  ];
  for (const nom of e.nomsInterdits) {
    for (const [libelle, valeur] of champs) {
      if (valeur !== undefined && contientNom(valeur, nom)) {
        erreurs.push(`Nom d'inspiration « ${nom} » interdit dans ${libelle}.`);
      }
    }
  }
  if (erreurs.length > 0) return { ok: false, erreurs };

  const lignes: string[] = [
    `Crée UNE image de couverture de livre, en portrait, de ${largeurPx} × ${hauteurPx} pixels.`,
    "",
    "Règles :",
    "- Fond blanc.",
    "- Une seule image forte, simple, lisible en vignette ; pas de collage ni de scène chargée.",
    "- Format portrait, exactement aux dimensions ci-dessus.",
    "- Marge intérieure généreuse : rien d'important près des bords (une partie des bords sera rognée à l'impression).",
    "- Aucun logo, aucune marque, aucun code-barres, aucun cadre imitant un code-barres.",
    "",
    `Idée de l'image : ${idee}`,
    "",
  ];
  if (e.mode === "texte-incorpore") {
    lignes.push(
      "Texte à écrire sur l'image, recopié au caractère près (orthographe, accents, majuscules, ponctuation) :",
      `- Titre : « ${titre} »`,
    );
    if (sousTitre !== undefined && sousTitre.length > 0)
      lignes.push(`- Sous-titre : « ${sousTitre} »`);
    lignes.push(
      `- Auteur : « ${auteur} »`,
      "N'ajoute aucun autre texte, aucune légende, aucun slogan.",
    );
  } else {
    lignes.push(
      "N'écris AUCUNE lettre, aucun chiffre, aucun mot, aucun faux texte sur l'image.",
      "Laisse une zone libre, calme et uniforme, dans le tiers supérieur : le titre y sera posé après coup par un autre outil.",
    );
  }
  return {
    ok: true,
    texte: lignes.join("\n"),
    empreinte: calculerEmpreinte(e, titre, sousTitre, auteur),
  };
}
