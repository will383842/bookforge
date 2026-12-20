/**
 * La NARRATION du pipeline (docs/14 §2) : « narration en langage humain — "Le Tribunal
 * relit le chapitre 4 — 2e boucle : le Juge Ennui veut plus d'histoires" ».
 *
 * Une clé d'étape (`J6:chapitre:4:boucle:2`) est un identifiant technique : l'afficher
 * telle quelle dans la timeline reviendrait à demander à l'utilisateur de lire le code.
 * Cette table la traduit. Elle est PURE et testée : c'est de l'affichage, aucune donnée
 * n'en dépend.
 */

/** Ce que fait une famille d'étapes, en une phrase de français. */
const FAMILLES: { motif: RegExp; phrase: (groupes: string[]) => string }[] = [
  { motif: /^S1$/, phrase: () => "Cerner le sujet et ses pièges" },
  { motif: /^S2$/, phrase: () => "Compiler les prompts sur mesure du livre" },
  { motif: /^S3$/, phrase: () => "Étudier le marché et les livres comparables" },
  { motif: /^S4$/, phrase: () => "Choisir le positionnement" },
  { motif: /^S5$/, phrase: () => "Écrire le contrat de lecture" },
  { motif: /^S6$/, phrase: () => "Relever les mécaniques des best-sellers" },
  { motif: /^R1$/, phrase: () => "Bâtir le plan de recherche" },
  { motif: /^R2$/, phrase: () => "Extraire les faits sourcés" },
  { motif: /^R3$/, phrase: () => "Recouper les faits avec une seconde source" },
  { motif: /^R4$/, phrase: () => "Chercher des histoires vraies" },
  { motif: /^R5$/, phrase: () => "Constituer la banque d'analogies" },
  { motif: /^R6$/, phrase: () => "Lire le corpus de la marque" },
  { motif: /^A1:candidat:(\d+)$/, phrase: (g) => `Dessiner l'architecture candidate n°${g[0]}` },
  { motif: /^A2$/, phrase: () => "Départager les trois architectures" },
  { motif: /^A3$/, phrase: () => "Écrire la bible du livre" },
  { motif: /^A4$/, phrase: () => "Rédiger les briefs de chapitres" },
  { motif: /^A5$/, phrase: () => "Planifier les visuels" },
  { motif: /^E1$/, phrase: () => "Fixer la voix de l'auteur" },
  { motif: /^E2:chapitre:(\d+)$/, phrase: (g) => `Ouvrir le chapitre ${g[0]}` },
  { motif: /^E3:chapitre:(\d+)$/, phrase: (g) => `Rédiger le chapitre ${g[0]}` },
  { motif: /^E4:chapitre:(\d+)$/, phrase: (g) => `Résumer le chapitre ${g[0]} pour la suite` },
  { motif: /^E5$/, phrase: () => "Écrire l'introduction" },
  { motif: /^E6$/, phrase: () => "Écrire la conclusion" },
  { motif: /^E0$/, phrase: () => "Écrire le préambule" },
  { motif: /^E9$/, phrase: () => "Écrire « L'essentiel du livre »" },
  { motif: /^E7$/, phrase: () => "Titrer les sections" },
  { motif: /^E8$/, phrase: () => "Tendre le fil narratif" },
  { motif: /^E10$/, phrase: () => "Ciseler les phrases-choc" },
  { motif: /^W([1-6])$/, phrase: (g) => `Passe de réécriture W${g[0]}` },
  { motif: /^TRIBUNAL:chapitre:(\d+)$/, phrase: (g) => `Le Tribunal juge le chapitre ${g[0]}` },
  { motif: /^TRIBUNAL:pieces$/, phrase: () => "Le Tribunal juge les pièces liminaires" },
  { motif: /^TRIBUNAL:([a-z]{2})$/, phrase: (g) => `Le Tribunal juge le manuscrit ${g[0]}` },
  { motif: /^REJUGEMENT-DIFF$/, phrase: () => "Re-jugement des passages modifiés" },
  { motif: /^DOUBLE-JURY$/, phrase: () => "Double jury sur le manuscrit complet" },
  { motif: /^LEXIQUE$/, phrase: () => "Assembler le lexique" },
  { motif: /^ASSEMBLAGE$|^MANUSCRIT-COMPLET$/, phrase: () => "Assembler le manuscrit" },
  { motif: /^I1$/, phrase: () => "Établir la charte visuelle" },
  { motif: /^I2:visuel:(\d+)$/, phrase: (g) => `Concevoir le schéma n°${g[0]}` },
  { motif: /^RENDU:visuel:(\d+)$/, phrase: (g) => `Rendre le schéma n°${g[0]}` },
  // Les trois familles de visuels portent désormais leur RANG (levée de DT-20 : un livre
  // n'a plus droit qu'à un seul graphique et une seule illustration). Sans le rang dans le
  // motif, la timeline retombait sur la clé brute — lisible, mais muette sur le n-ième.
  { motif: /^I3:graphique:(\d+)$/, phrase: (g) => `Concevoir le graphique n°${g[0]}` },
  { motif: /^RENDU:graphique:(\d+)$/, phrase: (g) => `Rendre le graphique n°${g[0]}` },
  { motif: /^I4:illustration:(\d+)$/, phrase: (g) => `Écrire le prompt d'illustration n°${g[0]}` },
  { motif: /^I5$/, phrase: () => "Le Juge Visuel contrôle les images" },
  {
    motif: /^CONTROLE-SCHEMAS$/,
    phrase: () => "Revérifier les schémas dont le texte autour a changé",
  },
  { motif: /^I6$/, phrase: () => "Concevoir les directions de couverture" },
  { motif: /^COUVERTURE$/, phrase: () => "Composer et exporter la couverture" },
  { motif: /^J11-COUVERTURE$/, phrase: () => "Le Juge Visuel regarde la couverture dépliée" },
  { motif: /^CONTROLE-MARQUE$/, phrase: () => "Vérifier l'engagement de marque" },
  { motif: /^PLAGIAT$/, phrase: () => "Contrôle de plagiat" },
  { motif: /^BANC-ESSAI$/, phrase: () => "Le banc d'essai exécute les artefacts" },
  { motif: /^FABRICATION:([a-z]{2}):(\w+)$/, phrase: (g) => `Fabriquer le ${g[1]} (${g[0]})` },
  { motif: /^KIT-KDP:([a-z]{2})$/, phrase: (g) => `Assembler le kit KDP (${g[0]})` },
  { motif: /^PAQUET-WEB:([a-z]{2})$/, phrase: (g) => `Préparer le paquet web (${g[0]})` },
  { motif: /^T1:([a-z]{2})$/, phrase: (g) => `Figer la bible de traduction (${g[0]})` },
  {
    motif: /^T2:([a-z]{2}):chapitre:(\d+)$/,
    phrase: (g) => `Réécrire le chapitre ${g[1]} en ${g[0]}`,
  },
  { motif: /^T2:([a-z]{2}):piece:([a-z-]+)$/, phrase: (g) => `Réécrire « ${g[1]} » en ${g[0]}` },
  { motif: /^T3:([a-z]{2})$/, phrase: (g) => `Harmoniser la version ${g[0]}` },
  { motif: /^T4:([a-z]{2})$/, phrase: (g) => `Le juge natif lit la version ${g[0]}` },
  { motif: /^U1:chapitre:(\d+)$/, phrase: (g) => `Adapter le chapitre ${g[0]} à l'oral` },
  { motif: /^U1:piece:([a-z-]+)$/, phrase: (g) => `Adapter « ${g[0]} » à l'oral` },
  { motif: /^T5:([a-z]{2})$/, phrase: (g) => `Bureau du buzz de la version ${g[0]}` },
  { motif: /^COUVERTURE:([a-z]{2})$/, phrase: (g) => `Composer la couverture (${g[0]})` },
  { motif: /^U([1-5])$/, phrase: (g) => `Préparer l'audio (U${g[0]})` },
  { motif: /^Z([1-8])$/, phrase: (g) => `Bureau du buzz (Z${g[0]})` },
  { motif: /^VERIF-PROMPTS:(\w+)$/, phrase: (g) => `Vérifier les prompts (${g[0]})` },
  { motif: /^PROMPT-SNAPSHOT$/, phrase: () => "Geler le jeu de prompts du run" },
  { motif: /^CHECKPOINT-1$/, phrase: () => "Votre validation du sommaire" },
  { motif: /^CHECKPOINT-FINAL$/, phrase: () => "Votre validation finale" },
];

/**
 * La phrase humaine d'une étape. Une clé inconnue rend la clé elle-même : mieux vaut un
 * identifiant technique visible qu'une phrase inventée qui décrirait autre chose.
 */
export function raconterEtape(stepKey: string): string {
  for (const famille of FAMILLES) {
    const trouve = famille.motif.exec(stepKey);
    if (trouve !== null) return famille.phrase(trouve.slice(1));
  }
  return stepKey;
}

/** La phase du livre à laquelle appartient une étape — les grands blocs de la timeline. */
export function phaseDeLEtape(stepKey: string): string {
  if (/^S\d/.test(stepKey)) return "Stratégie";
  if (/^R\d/.test(stepKey)) return "Recherche";
  if (/^A\d/.test(stepKey)) return "Architecture";
  if (/^(E\d|W\d|LEXIQUE|ASSEMBLAGE|MANUSCRIT)/.test(stepKey)) return "Écriture";
  if (/^(TRIBUNAL|REJUGEMENT|DOUBLE-JURY|BANC-ESSAI)/.test(stepKey)) return "Jugement";
  if (/^(I\d|RENDU|COUVERTURE|J11|CONTROLE-SCHEMAS)/.test(stepKey)) return "Visuels";
  if (/^(FABRICATION|KIT-KDP|PAQUET-WEB|PLAGIAT)/.test(stepKey)) return "Fabrication";
  if (/^T\d/.test(stepKey)) return "Traduction";
  if (/^U\d/.test(stepKey)) return "Audio";
  if (/^Z\d/.test(stepKey)) return "Buzz";
  if (/^CHECKPOINT/.test(stepKey)) return "Vos validations";
  return "Préparation";
}
