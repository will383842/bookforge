/**
 * LE DIFF ENTRE DEUX VERSIONS D'UN CHAPITRE (docs/14 §2, onglet Manuscrit).
 *
 * Les données existaient depuis le lot 1 : `ChapterVersion.diffFromId` pointe la version
 * précédente, et rien n'est jamais écrasé (ADR-7). C'est l'affichage qui manquait.
 *
 * À QUOI IL SERT. Au point de contrôle, l'utilisateur doit pouvoir répondre à une question
 * précise : « qu'est-ce que la boucle de Tribunal a changé dans ce chapitre ? ». Relire deux
 * textes de 3 000 mots côte à côte ne répond pas à cette question. Un diff, oui — et c'est
 * pour cela que docs/14 §2 le demande dans le même souffle que l'éditeur.
 *
 * PAR LIGNE, PAS PAR MOT. Le pivot est du Markdown : ses unités de sens sont le paragraphe et
 * la balise (`{{aretenir}}`, `{{fig:…}}`). Un diff de mots disperserait une réécriture de
 * paragraphe en trente micro-changements illisibles, et ferait disparaître le seul type de
 * changement qui compte structurellement — une balise déplacée.
 *
 * Aucune dépendance : l'algorithme tient en trente lignes, et une bibliothèque de diff
 * apporterait ses options, ses formats et sa surface de mise à jour pour un besoin qui n'a
 * qu'une forme.
 */

export type TypeDeLigne = "egal" | "ajout" | "retrait";

export interface LigneDeDiff {
  type: TypeDeLigne;
  texte: string;
}

/**
 * Au-delà de cette taille, la table de la plus longue sous-séquence commune coûte trop cher.
 *
 * C'est le garde-fou qui manque le plus souvent dans un diff maison : l'algorithme est
 * quadratique. Sur deux chapitres — quelques centaines de lignes — c'est immédiat ; sur un
 * manuscrit complet passé là par erreur, l'écran se figerait. Au-delà, on rend un diff
 * GROSSIER (tout retiré, tout ajouté) plutôt que rien : l'utilisateur voit qu'il y a un
 * changement, même s'il ne voit pas lequel.
 */
const LIGNES_MAX = 1_200;

/**
 * Les lignes de `avant` et `apres`, marquées égales, ajoutées ou retirées.
 *
 * L'ordre à l'intérieur d'un changement est toujours RETRAIT puis AJOUT : on lit « avant →
 * après », et l'inverse se relit deux fois.
 */
export function diffDeLignes(avant: string, apres: string): LigneDeDiff[] {
  const a = decouper(avant);
  const b = decouper(apres);

  if (a.length + b.length > LIGNES_MAX) {
    return [
      ...a.map((texte): LigneDeDiff => ({ type: "retrait", texte })),
      ...b.map((texte): LigneDeDiff => ({ type: "ajout", texte })),
    ];
  }

  // Table de la plus longue sous-séquence commune. `lcs[i][j]` = longueur de la PLSC des
  // suffixes `a[i…]` et `b[j…]` — on remonte depuis la fin pour que le parcours de sortie
  // aille dans le sens de la lecture.
  const lcs: number[][] = Array.from({ length: a.length + 1 }, () =>
    new Array<number>(b.length + 1).fill(0),
  );
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      lcs[i]![j] =
        a[i] === b[j] ? (lcs[i + 1]![j + 1] ?? 0) + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);
    }
  }

  const lignes: LigneDeDiff[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      lignes.push({ type: "egal", texte: a[i]! });
      i += 1;
      j += 1;
    } else if (lcs[i + 1]![j]! >= lcs[i]![j + 1]!) {
      // Le retrait AVANT l'ajout : c'est ce qui fait lire « ancien → nouveau ».
      lignes.push({ type: "retrait", texte: a[i]! });
      i += 1;
    } else {
      lignes.push({ type: "ajout", texte: b[j]! });
      j += 1;
    }
  }
  while (i < a.length) lignes.push({ type: "retrait", texte: a[i++]! });
  while (j < b.length) lignes.push({ type: "ajout", texte: b[j++]! });
  return lignes;
}

/**
 * Découpe en lignes. Les lignes VIDES sont écartées : dans le pivot elles ne portent aucun
 * sens (elles séparent les paragraphes), et les compter ferait signaler comme changement un
 * simple saut de ligne ajouté ou retiré à la frappe.
 */
function decouper(texte: string): string[] {
  return texte
    .split("\n")
    .map((ligne) => ligne.trimEnd())
    .filter((ligne) => ligne.length > 0);
}

/** Le résumé qu'on lit AVANT d'ouvrir le détail : combien de lignes ont bougé. */
export function resumeDuDiff(lignes: readonly LigneDeDiff[]): {
  ajouts: number;
  retraits: number;
  inchange: boolean;
} {
  const ajouts = lignes.filter((ligne) => ligne.type === "ajout").length;
  const retraits = lignes.filter((ligne) => ligne.type === "retrait").length;
  return { ajouts, retraits, inchange: ajouts === 0 && retraits === 0 };
}
