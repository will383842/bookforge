/**
 * Textes fictifs de la source d'exemples (3.8e). Entièrement inventés, déterministes :
 * le même titre donne toujours le même texte. Aucun extrait d'un vrai livre.
 */
import type { EtatLivre } from "@bookforge/shared";

const PHRASES = [
  "On commence par un geste très simple, que tout le monde peut refaire le soir même.",
  "Rien ne presse : une petite habitude tenue vaut mieux qu'un grand élan abandonné.",
  "Voici ce que cela change, concrètement, dans une journée ordinaire.",
  "Prends un papier, un crayon, et note ce que tu constates sans te juger.",
  "Beaucoup de gens s'arrêtent ici ; c'est justement là que tout se joue.",
  "Un exemple : une voisine, un samedi matin, un tiroir qui ne ferme plus.",
  "À retenir : on avance par petits pas, et on vérifie après chacun.",
];

function graine(texte: string): number {
  let h = 7;
  for (const c of texte) h = (h * 31 + c.codePointAt(0)!) % 1_000_003;
  return h;
}

/** Un texte de plusieurs paragraphes, en Markdown simple (titre, paragraphes, liste). */
export function texteFictif(titre: string, paragraphes = 4): string {
  const g = graine(titre);
  const blocs: string[] = [`# ${titre}`];
  for (let i = 0; i < paragraphes; i++) {
    const a = PHRASES[(g + i) % PHRASES.length]!;
    const b = PHRASES[(g + 2 * i + 3) % PHRASES.length]!;
    blocs.push(`${a} ${b}`);
  }
  blocs.push("- Premier point à retenir.\n- Deuxième point à retenir.");
  return blocs.join("\n\n");
}

/** Le texte d'une partie d'accord, d'un chapitre, ou rien (`null`) si la cible n'existe pas. */
export function texteDeCible(
  etat: EtatLivre,
  nature: string,
  cle: string,
): { texte: string; empreinte: string } | null {
  if (nature === "chapitre") {
    const numero = Number(cle);
    const c = etat.chapitres.find((x) => String(x.numero) === cle && Number.isInteger(numero));
    if (c === undefined || c.empreinte === null || c.chemin === null) return null;
    return {
      texte: texteFictif(`${c.titre} (livre « ${etat.titre} »)`, 5),
      empreinte: c.empreinte,
    };
  }
  if (nature === "fiche") {
    // Fiche Amazon fictive (3.8h) : français pour « amazon », anglais pour « en » ; les autres
    // langues n'ont pas de fiche lisible. Format : voir l'en-tête de `amazon-console/fiche.ts`.
    const anglais = cle === "en";
    if (cle !== "amazon" && !anglais) return null;
    const titre = anglais ? `${etat.titre} (English)` : etat.titre;
    const corps = [
      `## Titre\n${titre}`,
      `## Sous-titre\n${etat.sousTitre ?? "Un guide simple"}`,
      `## Auteur\n${etat.auteur.nom}`,
      "## Description\nUn guide pour débutants : « on commence petit », sans matériel coûteux.\n\n## Extrait\nPremier geste : choisir un coin de lumière.",
      "## 7 mots-clés\njardin · potager · débutant · semis · légumes · balcon · saison",
      "## Catégories\nMaison, jardin et bricolage · Santé, forme et diététique",
      "## Prix conseillé\nBroché 14,90 € · Numérique 6,99 €",
    ];
    const texte = `${corps.join("\n\n")}\n`;
    return { texte, empreinte: "f".repeat(64) };
  }
  if (nature === "partie") {
    const p = etat.accordAttendu?.parties.find((x) => x.cle === cle);
    if (p === undefined) return null;
    return {
      texte: texteFictif(`${p.titre} (livre « ${etat.titre} »)`, 3),
      empreinte: p.empreinte,
    };
  }
  return null;
}
