/**
 * RELECTURE ADVERSARIALE — LE GARDE-FOU DE LISIBILITÉ (docs/17 §5, rôle « casseur »).
 *
 * `readability.ts` promet « purement mécanique et testé » (docs/08 §1 bis). Les tests du
 * lot vérifient les textes que le dossier décrit ; ce fichier-ci cherche ceux qu'il ne
 * décrit pas : chapitres dégénérés (vides, un mot, 100 % balises, emojis, nombres seuls),
 * textes français PARFAITEMENT ordinaires que la mesure classe pourtant mal, et les bornes
 * exactement À la limite. Le garde-fou décide quand PAYER un W3 d'office : une mesure
 * faussée coûte de vrais appels, ou en laisse passer qui auraient dû partir.
 *
 * Chaque test dit POURQUOI l'attaque est pertinente ; les défauts trouvés sont marqués
 * `DÉFAUT TROUVÉ` — ils échouent volontairement, c'est leur rôle.
 */

import { describe, expect, it } from "vitest";
import {
  DEFAULT_READABILITY_BOUNDS,
  checkReadability,
  measureReadability,
  splitSentences,
  splitWords,
  tightenBounds,
  type ReadabilityMetrics,
} from "./readability";

/** Toutes les valeurs d'une mesure doivent rester des nombres finis : un NaN ou un
 *  Infinity traverserait les comparaisons (`NaN > borne` est faux) et rendrait le
 *  garde-fou silencieusement inopérant — pire qu'une erreur franche. */
function toutFini(metrics: ReadabilityMetrics, quoi: string): void {
  for (const [cle, valeur] of Object.entries(metrics)) {
    expect(Number.isFinite(valeur), `${quoi} : ${cle} n'est pas un nombre fini`).toBe(true);
  }
}

/* ========================================================= textes dégénérés */

describe("textes dégénérés — le garde-fou ne doit ni mentir ni exploser", () => {
  it("mesure un texte vide sans NaN et sans déclencher W3", () => {
    // Un chapitre vide arrive dès qu'une étape d'écriture rend une pièce sans contenu ou
    // qu'un rejeu partiel juge avant d'écrire. Le garde-fou est appelé AVANT tout LLM :
    // s'il explose ou rend NaN, c'est toute la boucle qualité du chapitre qui tombe.
    const metrics = measureReadability({ content: "", chapterPosition: 1 });
    toutFini(metrics, "texte vide");
    expect(metrics.sentenceCount).toBe(0);
    expect(metrics.wordCount).toBe(0);
    expect(metrics.averageSentenceWords).toBe(0);
    // Un texte vide passe le garde-fou MÉCANIQUE (rien à simplifier) : c'est aux juges de
    // constater le vide — payer un W3 sur zéro phrase serait un appel jeté par la fenêtre.
    expect(checkReadability(metrics).ok).toBe(true);
  });

  it("mesure un texte 100 % balises pivot comme un texte vide", () => {
    // Une pièce entièrement faite de figures et d'encadrés vides est possible pour une
    // annexe visuelle : les balises ne sont pas des mots (ADR-6) et ne doivent fausser
    // aucune moyenne — ni dans le sens de la complexité, ni dans celui de la simplicité.
    const metrics = measureReadability({
      content: "{{fig:schema-un}}\n\n{{fig:schema-deux}}\n\n{{aretenir}}\n{{/aretenir}}",
      chapterPosition: 3,
    });
    toutFini(metrics, "100 % balises");
    expect(metrics.wordCount).toBe(0);
    expect(metrics.sentenceCount).toBe(0);
    expect(checkReadability(metrics).ok).toBe(true);
  });

  it("supporte un chapitre d'un seul mot, sans ponctuation", () => {
    const metrics = measureReadability({ content: "Bonjour", chapterPosition: 1 });
    toutFini(metrics, "un seul mot");
    expect(metrics.sentenceCount).toBe(1);
    expect(metrics.averageSentenceWords).toBe(1);
    expect(metrics.longSentenceRatio).toBe(0);
  });

  it("ne compte ni phrase ni mot pour des emojis et de la ponctuation exotique", () => {
    // Un modèle qui « décore » sa sortie (emojis, filets de tirets) ne doit pas fabriquer
    // des phrases fantômes : le filtre exige au moins une lettre par phrase.
    const metrics = measureReadability({
      content: "😀 🚀 ✨ !!! ??? ⁂ ——— ",
      chapterPosition: 2,
    });
    toutFini(metrics, "emojis");
    expect(metrics.sentenceCount).toBe(0);
    expect(metrics.wordCount).toBe(0);
    expect(checkReadability(metrics).ok).toBe(true);
  });

  it("documente la divergence des deux compteurs de mots sur un texte de nombres seuls", () => {
    // « 3 14 15. » : la phrase est filtrée (aucune lettre), donc ZÉRO phrase et zéro mot
    // pour les moyennes — mais `wordCount` vient de `countWords`, qui compte les nombres.
    // Les deux compteurs mesurent des choses différentes (matière des moyennes vs longueur
    // de la pièce) ; ce test fige la divergence pour qu'un futur lecteur ne la « corrige »
    // pas dans un sens qui casserait l'autre usage.
    const metrics = measureReadability({ content: "3 14 15.", chapterPosition: 1 });
    toutFini(metrics, "nombres seuls");
    expect(metrics.sentenceCount).toBe(0);
    expect(metrics.averageSentenceWords).toBe(0);
    expect(metrics.wordCount).toBe(3);
  });
});

/* ============================== la protection d'abréviations, retournée contre le texte */

describe("protection des abréviations — le sentinelle et le mot en « p. »", () => {
  it("ne transforme pas un nombre isolé en abréviation à la restauration", () => {
    // ATTAQUE TENUE (le test reste comme garde-fou) : la protection remplace « etc. » par
    // un jeton borné par des octets NUL LITTÉRAUX — invisibles à la relecture du fichier
    // source — puis la restauration remplace le jeton même quand la protection n'a jamais
    // eu lieu. Si le sentinelle était un chiffre entouré d'espaces, tout nombre isolé du
    // texte — « faites 3 copies », omniprésent en non-fiction — serait réécrit en
    // abréviation (« faitesetc.copies ») puis compté comme mot RARE. Le NUL rend la
    // collision impossible en langue naturelle ; ce test fige la propriété pour qu'un
    // futur « nettoyage » du caractère invisible ne la détruise pas en silence.
    expect(splitSentences("Faites 3 copies. Gardez 1 disque.")).toEqual([
      "Faites 3 copies.",
      "Gardez 1 disque.",
    ]);
  });

  it("ne fusionne pas deux phrases quand la première finit par un mot en « p. »", () => {
    // DÉFAUT TROUVÉ (important) : la protection remplace « p. » PARTOUT,
    // y compris à la fin de « trop. », « coup. », « beaucoup. » — des fins de phrase
    // banales. Le point disparaît, les deux phrases fusionnent, et la moyenne de mots par
    // phrase est gonflée : un texte à la cible (12 mots) peut franchir la borne (18) et
    // payer un W3, pour un défaut de découpage et non d'écriture.
    // CORRECTION PROPOSÉE : ne protéger l'abréviation qu'en début de mot (limite de mot
    // avant le « p »), là où « M. Dupont » l'exige réellement.
    expect(splitSentences("Il mange trop. Elle dort.")).toHaveLength(2);
  });
});

/* ==================================== les élisions françaises comptées « rares » */

describe("mots rares — l'élision française contre la liste de fréquence", () => {
  it("ne classe pas « c'est » et « l'heure » comme mots rares", () => {
    // DÉFAUT TROUVÉ (important) : `splitWords` garde l'apostrophe DANS le mot (« c'est »,
    // « l'heure » — c'est testé et voulu), mais la liste de fréquence ne contient que les
    // formes nues (« est », « heure »). Tout mot élidé de plus de deux caractères est donc
    // classé RARE. Ce texte — que lit un enfant de six ans — mesure 100 % de mots rares et
    // DÉCLENCHE le garde-fou : un W3 payé pour « C'est l'heure ». Sur un vrai chapitre,
    // chaque « c'est », « j'aime », « l'ordinateur » grignote la marge des bornes (0,35,
    // durcie 0,2), dans la langue où l'élision est la règle.
    // CORRECTION PROPOSÉE : dans `normaliserMot`, replier ’ vers ' puis retirer le préfixe
    // d'élision (l', d', c', j', n', s', m', t', qu') avant l'interrogation de la liste.
    const metrics = measureReadability({
      content: "C'est l'heure. C'est l'école. J'aime l'école.",
      chapterPosition: 1,
    });
    expect(metrics.rareWordRatio).toBeLessThanOrEqual(DEFAULT_READABILITY_BOUNDS.maxRareWordRatio);
  });

  it("mesure pareil l'apostrophe droite et l'apostrophe typographique", () => {
    // Les chapitres réels sortent du polisseur typographique avec l'apostrophe COURBE (’).
    // Si la mesure change selon l'apostrophe, deux versions identiques à l'œil ont deux
    // lisibilités différentes — la promesse « aucune variance » ne tient plus.
    const droite = measureReadability({
      content: "C'est l'heure de la copie. On garde l'ordinateur.",
      chapterPosition: 1,
    });
    const courbe = measureReadability({
      content: "C’est l’heure de la copie. On garde l’ordinateur.",
      chapterPosition: 1,
    });
    expect(courbe.rareWordRatio).toBe(droite.rareWordRatio);
    expect(courbe.wordCount).toBe(droite.wordCount);
    expect(courbe.averageSentenceWords).toBe(droite.averageSentenceWords);
  });
});

/* =========================================== glossaire compté par sous-chaîne */

describe("concepts nouveaux — le glossaire compté par sous-chaîne", () => {
  it("ne compte pas un terme du glossaire caché DANS un autre mot", () => {
    // DÉFAUT TROUVÉ (mineur) : `compterOccurrences` est un `indexOf` nu. Le terme « os »
    // est compté dans « philosophie », « ia » dans « familiale » : la densité de concepts
    // nouveaux (`newConceptsPerThousandWords`) est gonflée par des occurrences qui n'en
    // sont pas. La métrique part telle quelle dans `qualityReport` (docs/08 §1 bis) — le
    // document de confiance du checkpoint affiche une densité fausse.
    // CORRECTION PROPOSÉE : chercher le terme entre limites de mot (regex `\b` Unicode ou
    // recherche sur les mots tokenisés), comme le fait déjà le découpage des mots.
    const metrics = measureReadability({
      content: "La philosophie familiale reste simple.",
      chapterPosition: 1,
      glossaryTerms: ["os", "ia"],
    });
    expect(metrics.newConceptsPerThousandWords).toBe(0);
  });

  it("ignore proprement un terme de glossaire vide", () => {
    // Un terme vide (ligne de glossaire mal saisie) matcherait « partout » avec un indexOf
    // naïf ; le garde `terme.length === 0` existe — ce test le fige.
    const metrics = measureReadability({
      content: "La copie reste simple.",
      chapterPosition: 1,
      glossaryTerms: [""],
    });
    expect(metrics.newConceptsPerThousandWords).toBe(0);
  });
});

/* ======================================================= bornes À la limite */

describe("bornes exactement à la limite — de part et d'autre, au centième", () => {
  const surLaBorne: ReadabilityMetrics = {
    chapterPosition: 1,
    averageSentenceWords: DEFAULT_READABILITY_BOUNDS.maxAverageSentenceWords,
    longSentenceRatio: DEFAULT_READABILITY_BOUNDS.maxLongSentenceRatio,
    averageWordLength: 5,
    rareWordRatio: DEFAULT_READABILITY_BOUNDS.maxRareWordRatio,
    newConceptsPerThousandWords: 0,
    fleschKandelMoles: 100,
    sentenceCount: 10,
    wordCount: 180,
  };

  it("laisse passer un texte EXACTEMENT sur les trois bornes", () => {
    // La borne est inclusive (`>` strict) : « jamais plus de 25 » veut dire que 25 est
    // légal. Si quelqu'un resserrait en `>=`, chaque texte calibré pile sur l'objectif
    // paierait un W3 — ce test rend le changement impossible sans le dire.
    const check = checkReadability(surLaBorne);
    expect(check.ok).toBe(true);
    expect(check.breaches).toEqual([]);
  });

  it("déclenche au premier centième au-delà de chaque borne, motif par motif", () => {
    const franchies = checkReadability({
      ...surLaBorne,
      averageSentenceWords: surLaBorne.averageSentenceWords + 0.01,
      longSentenceRatio: surLaBorne.longSentenceRatio + 0.01,
      rareWordRatio: surLaBorne.rareWordRatio + 0.01,
    });
    expect(franchies.ok).toBe(false);
    // Trois bornes franchies = trois motifs NOMMÉS : le rapport doit dire chaque cause.
    expect(franchies.breaches).toHaveLength(3);
  });
});

/* ==================================================== tightenBounds, deux fois */

describe("tightenBounds — idempotence et monotonie", () => {
  it("est idempotent : durcir deux fois ne durcit pas plus", () => {
    // Le durcissement est appelé À CHAQUE passage du Tribunal quand le moule promet la
    // simplicité : si un double appel resserrait encore, la Nième boucle jugerait contre
    // des bornes différentes de la première — la convergence deviendrait mouvante.
    const unefois = tightenBounds(DEFAULT_READABILITY_BOUNDS);
    expect(tightenBounds(unefois)).toEqual(unefois);
  });

  it("ne RELÂCHE jamais des bornes déjà plus dures que ses plafonds", () => {
    const dejaDures = {
      maxAverageSentenceWords: 9,
      maxLongSentenceRatio: 0.01,
      maxRareWordRatio: 0.05,
    };
    expect(tightenBounds(dejaDures)).toEqual(dejaDures);
  });
});

/* ============================================= élisions dans le découpage de mots */

describe("splitWords — apostrophes mélangées dans un même texte", () => {
  it("découpe pareil quelle que soit l'apostrophe, y compris en bord de mot", () => {
    expect(splitWords("l'heure l’heure ’orpheline’")).toEqual(["l'heure", "l’heure", "orpheline"]);
  });
});
