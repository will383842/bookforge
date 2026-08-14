/**
 * LA PROMESSE CHIFFRÉE DU TITRE — « 12 méthodes concrètes », « 7 étapes », « 5 clés ».
 *
 * Ce module existe parce qu'un livre a été publié en annonçant douze méthodes et en en
 * contenant trois. Le défaut n'était pas une erreur de génération : le sous-titre est un
 * champ libre que l'utilisateur tape, et RIEN dans la chaîne ne le lisait. Le nombre de
 * chapitres, lui, se déduit de `targetWords` et du moule (docs/06 §3) — un calcul qui n'a
 * jamais vu le sous-titre. Les deux nombres pouvaient donc diverger sans que personne, ni
 * le plan, ni les dix-huit juges du Tribunal, ne s'en aperçoive : le Tribunal juge le
 * TEXTE, jamais ce qui est imprimé sur la couverture.
 *
 * Le parti pris suit celui du reste du dossier : on ne devine pas, on ne corrige pas en
 * silence. On LIT la promesse, on la compare au plan, et on laisse l'appelant refuser en
 * nommant les deux sorties possibles — allonger le livre, ou tenir une autre promesse.
 */

/**
 * Les noms qui font d'un nombre une PROMESSE DE DÉCOUPAGE, et pas une quantité quelconque.
 *
 * « 12 méthodes » promet douze chapitres ; « 30 jours » promet un rythme, « 3 minutes par
 * jour » une durée, « la règle 3-2-1 » un procédé. Seuls les noms de cette liste engagent
 * le sommaire, et ils sont au PLURIEL : « la règle 3 » ne promet rien.
 */
const NOMS_DE_DECOUPAGE = [
  "méthodes",
  "methodes",
  "étapes",
  "etapes",
  "clés",
  "cles",
  "règles",
  "regles",
  "leçons",
  "lecons",
  "principes",
  "piliers",
  "chapitres",
  "astuces",
  "secrets",
  "techniques",
  "exercices",
  "recettes",
  "fiches",
  "questions",
  "erreurs",
  "habitudes",
  "outils",
  "stratégies",
  "strategies",
] as const;

/** Les nombres écrits en toutes lettres — « sept étapes » promet autant que « 7 étapes ». */
const NOMBRES_EN_LETTRES: Record<string, number> = {
  deux: 2,
  trois: 3,
  quatre: 4,
  cinq: 5,
  six: 6,
  sept: 7,
  huit: 8,
  neuf: 9,
  dix: 10,
  onze: 11,
  douze: 12,
  treize: 13,
  quatorze: 14,
  quinze: 15,
  seize: 16,
  vingt: 20,
  trente: 30,
  cinquante: 50,
  cent: 100,
};

export interface PromesseChiffree {
  /** Le nombre annoncé. */
  nombre: number;
  /** Le nom qui l'accompagne, tel qu'il est écrit — pour le citer dans un refus. */
  nom: string;
  /** L'expression complète repérée, pour la montrer à l'utilisateur. */
  expression: string;
}

/**
 * Lit la promesse chiffrée d'un titre ou d'un sous-titre. `null` quand il n'y en a pas —
 * ce qui est le cas le plus fréquent et parfaitement normal.
 *
 * Les textes sont examinés dans l'ordre reçu et la PREMIÈRE promesse gagne : un titre qui
 * annonce un nombre l'emporte sur un sous-titre qui en annonce un autre, parce que c'est
 * le titre que le lecteur retient.
 */
export function lirePromesseChiffree(
  ...textes: readonly (string | null | undefined)[]
): PromesseChiffree | null {
  const noms = NOMS_DE_DECOUPAGE.join("|");
  const lettres = Object.keys(NOMBRES_EN_LETTRES).join("|");
  // Le nombre colle au nom : au plus un adjectif entre les deux (« 12 grandes leçons »).
  const motif = new RegExp(
    `\\b(\\d{1,3}|${lettres})\\s+(?:[a-zàâçéèêëîïôûùüÿœ]+s\\s+)?(${noms})\\b`,
    "i",
  );

  for (const texte of textes) {
    if (typeof texte !== "string" || texte.trim() === "") continue;
    const trouve = motif.exec(texte);
    if (trouve === null) continue;

    const brut = (trouve[1] ?? "").toLowerCase();
    const nombre = /^\d+$/.test(brut) ? Number.parseInt(brut, 10) : NOMBRES_EN_LETTRES[brut];
    // Un « 1 méthode » n'est pas une promesse de découpage, et au-delà de 99 on est dans un
    // format de liste (« 100 astuces ») qui ne se traduit pas en chapitres.
    if (nombre === undefined || nombre < 2 || nombre > 99) continue;

    return { nombre, nom: (trouve[2] ?? "").toLowerCase(), expression: trouve[0] };
  }
  return null;
}
