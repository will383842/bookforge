/**
 * Fiche Amazon d'un livre au format lu par la console (6.6-A, `clarte-1`).
 *
 * Module pur : ni base, ni réseau, ni horloge, ni appel IA. Même entrée, même sortie ; les
 * entrées ne sont jamais modifiées. À ne pas confondre avec `fiche.ts` (fiche de chapitre).
 *
 * Le format est celui du lecteur `apps/studio/src/lib/amazon-console/fiche.ts`, qui fait foi :
 * une section `## Nom` par champ, noms en français pour toutes les langues. Le test
 * d'aller-retour appelle ce lecteur : s'il change, le test casse.
 *
 * Limites :
 * - un seul mot-clé ou une seule catégorie s'écrit SANS puce : le lecteur ne retire les
 *   puces que s'il y a plusieurs lignes (écart assumé avec « une ligne `- ` par élément ») ;
 * - la limite de 200 signes vient du dépôt ; Amazon peut compter titre et sous-titre ensemble ;
 * - aucun prix n'est calculé ni choisi ici : les prix reçus sont seulement mis en forme.
 */

import { codeLangueSchema, KDP_ALLOWED_HTML_TAGS, kdpPriceSchema } from "@bookforge/shared";
import type { z } from "zod";
import { chercherInspirations, type TexteAControler } from "./inspiration";

export type PrixFiche = z.output<typeof kdpPriceSchema>;

export interface EntreeFicheAmazon {
  titre: string;
  sousTitre: string | null;
  auteur: string;
  descriptionHtml: string | null;
  motsCles: readonly string[];
  categories: readonly string[];
  prix: readonly PrixFiche[];
  nomsInspiration: readonly string[] | undefined;
}

export type ResultatFicheAmazon =
  { ok: true; markdown: string; avertissements: string[] } | { ok: false; erreurs: string[] };

const LIMITE_TITRE = 200;
const MOTS_CLES_MAX = 7;
const CATEGORIES_MAX = 3;

const NOM_MARCHE: Record<string, string> = {
  fr: "Amazon.fr",
  com: "Amazon.com",
  "co.uk": "Amazon.co.uk",
  de: "Amazon.de",
};

const SANS_ACCENTS = /[\u0300-\u036f]/g;
const CONTROLE_UNE_LIGNE = /[\u0000-\u001f\u007f\u0085\u2028\u2029]/;
/** Signes qui ne se voient pas : ceux qu'Unicode dit ignorables, plus le braille vide. */
const INVISIBLES = /\p{Default_Ignorable_Code_Point}|\u2800/gu;
const BALISE_OU_DECLARATION = /<(?=[A-Za-z/!?])/;
const LIMITE_DESCRIPTION = 4000;
const LIMITE_MOT_CLE = 50;
const A_CONFIRMER = "limite à confirmer chez Amazon";
const CONTROLE_DESCRIPTION = /[\u0000-\u0008\u000b-\u001f\u007f]/;

const normaliserRetours = (s: string): string => {
  const propre = s.replace(/\r\n?/g, "\n").trim();
  // Un champ sans rien de visible (signes invisibles, `&nbsp;`, `<p></p>`) est vide. Une balise
  // refusée sans texte reste telle quelle : l'erreur doit la nommer.
  return propre.replace(INVISIBLES, "").trim() === "" ||
    (erreursHtml("", propre).length === 0 && sansBalises(propre) === "")
    ? ""
    : propre;
};
const cle = (s: string): string =>
  s
    .replace(INVISIBLES, "")
    .normalize("NFD")
    .replace(SANS_ACCENTS, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
const longueur = (s: string): number => Array.from(s).length;

/**
 * Erreurs de balisage HTML. Tout `<` suivi d'une lettre, de `/`, `!` ou `?` doit former EXACTEMENT
 * une balise permise sans attribut (`<br/>` et `<br />` compris) ; sinon refus. Un `<` suivi d'une
 * espace ou d'un chiffre reste du texte.
 */
function erreursHtml(nom: string, texte: string): string[] {
  const sortie: string[] = [];
  if (texte.includes("<!--")) sortie.push(`${nom} : un commentaire HTML est refusé.`);
  const permises: readonly string[] = KDP_ALLOWED_HTML_TAGS;
  const vues = new Set<string>();
  for (const m of texte.matchAll(/<(?=[A-Za-z/!?])/g)) {
    const reste = texte.slice(m.index);
    if (reste.startsWith("<!--")) continue;
    const bien = /^<(\/?)([A-Za-z][A-Za-z0-9]*)\s*(\/?)>/.exec(reste);
    if (bien !== null) {
      const balise = bien[2]!.toLowerCase();
      if (!permises.includes(balise)) {
        if (!vues.has(balise)) {
          vues.add(balise);
          sortie.push(`${nom} : la balise <${balise}> n'est pas permise par Amazon.`);
        }
        continue;
      }
      // Seul `<br/>` s'écrit avec une barre finale.
      if (bien[3] === "" || (bien[1] === "" && balise === "br")) continue;
    }
    const extrait = reste.slice(0, 20).replace(/\n/g, " ");
    if (!vues.has(`mal:${extrait}`)) {
      vues.add(`mal:${extrait}`);
      sortie.push(
        `${nom} : « ${extrait} » n'est pas une balise permise sans attribut (balise inconnue, attribut, non fermée, commentaire ou déclaration).`,
      );
    }
  }
  return sortie;
}

const ENTITES_NOMMEES: Record<string, string> = {
  nbsp: " ",
  ensp: " ",
  emsp: " ",
  emsp13: " ",
  emsp14: " ",
  numsp: " ",
  puncsp: " ",
  thinsp: " ",
  hairsp: " ",
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  shy: "",
  zwnj: "",
  zwj: "",
  lrm: "",
  rlm: "",
  ndash: "–",
  mdash: "—",
  lsquo: "‘",
  rsquo: "’",
  laquo: "«",
  raquo: "»",
  hellip: "…",
  szlig: "ß",
  oslash: "ø",
  Oslash: "Ø",
  oelig: "œ",
  OElig: "Œ",
  aelig: "æ",
  AElig: "Æ",
};
/** Lettre + accent (`Eacute`, `euml`, `ntilde`…) : toutes les lettres, sans liste à tenir. */
const ACCENTS_NOMMES: Record<string, string> = {
  acute: "\u0301",
  grave: "\u0300",
  circ: "\u0302",
  uml: "\u0308",
  tilde: "\u0303",
  cedil: "\u0327",
  ring: "\u030a",
  caron: "\u030c",
};
const ENTITE_ACCENT = /&([A-Za-z])(acute|grave|circ|uml|tilde|cedil|ring|caron);?/g;
const INLINE = new Set(["b", "i", "em", "u"]);

function pointDeCode(n: number): string {
  return Number.isInteger(n) && n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "";
}

/** Texte lu par un humain : blocs et <br> = espace, balises en ligne retirées, entités décodées. */
function sansBalises(texte: string): string {
  return (
    texte
      .replace(/<\/?([A-Za-z][A-Za-z0-9-]*)[^>]*>/g, (_m, nom: string) =>
        INLINE.has(nom.toLowerCase()) ? "" : " ",
      )
      // Un navigateur lit aussi `&nbsp`, `&eacute` et `&#32` sans point-virgule.
      .replace(ENTITE_ACCENT, (_m, lettre: string, accent: string) =>
        `${lettre}${ACCENTS_NOMMES[accent] ?? ""}`.normalize("NFC"),
      )
      .replace(/&(?:nbsp|(shy));?/g, (_m, cesure) => (cesure === undefined ? " " : ""))
      .replace(/&(?:#(\d+);?|#[xX]([0-9A-Fa-f]+);?|([A-Za-z][A-Za-z0-9]*);)/g, (m, d, h, n) => {
        if (d !== undefined) return pointDeCode(Number.parseInt(d as string, 10));
        if (h !== undefined) return pointDeCode(Number.parseInt(h as string, 16));
        return ENTITES_NOMMEES[n as string] ?? m;
      })
      .replace(INVISIBLES, "")
      .replace(/\s+/g, " ")
      .trim()
  );
}

function aLigneTitre(texte: string): boolean {
  return texte.split("\n").some((l) => l.startsWith("##"));
}

function controlerChampUneLigne(nom: string, valeur: string): string[] {
  const e: string[] = [];
  if (valeur.includes("\n") || CONTROLE_UNE_LIGNE.test(valeur)) {
    e.push(`${nom} : retour à la ligne ou caractère de contrôle interdit.`);
  }
  if (valeur.startsWith("##"))
    e.push(`${nom} : une ligne commençant par « ## » casserait la lecture.`);
  if (BALISE_OU_DECLARATION.test(valeur)) {
    e.push(`${nom} : aucune balise HTML n'est permise dans ce champ.`);
  }
  return e;
}

function controlerListe(
  nom: string,
  accord: string,
  elements: readonly string[],
  maximum: number,
  e: string[],
  avertissements: string[],
): string[] {
  const propres = elements.map(normaliserRetours);
  if (propres.length === 0) {
    e.push(`${nom} : aucun élément (il en faut au moins un, ${maximum} au plus).`);
  }
  if (propres.length > maximum) e.push(`${nom} : ${propres.length} éléments, ${maximum} au plus.`);
  const vus = new Set<string>();
  propres.forEach((p, i) => {
    const lieu = `${nom} n° ${i + 1}`;
    if (p === "") e.push(`${lieu} : vide.`);
    if (nom === "Mots-clés" && longueur(p) > LIMITE_MOT_CLE) {
      avertissements.push(
        `${lieu} : ${longueur(p)} signes, au-delà de ${LIMITE_MOT_CLE} (${A_CONFIRMER}).`,
      );
    }
    e.push(...controlerChampUneLigne(lieu, p));
    if (/[·•|]/.test(p)) {
      e.push(
        `${lieu} : « · », « • » et « | » sont des séparateurs : le lecteur couperait l'élément.`,
      );
    }
    if (/^[-*]\s/.test(p)) e.push(`${lieu} : ne doit pas commencer par une puce.`);
    const k = cle(p);
    if (p !== "" && vus.has(k)) e.push(`${lieu} : doublon (« ${p} »), casse et accents ignorés.`);
    vus.add(k);
  });
  if (propres.length > 0 && propres.length < maximum) {
    avertissements.push(
      `${propres.length} ${accord} sur ${maximum} possibles : Amazon en accepte ${maximum}.`,
    );
  }
  return propres;
}

function ligneListe(elements: readonly string[]): string {
  // Le lecteur ne retire les puces que s'il y a plusieurs lignes.
  return elements.length === 1 ? elements[0]! : elements.map((x) => `- ${x}`).join("\n");
}

function formaterPrix(p: PrixFiche): string {
  const marche = NOM_MARCHE[p.marketplace] ?? `Amazon.${p.marketplace}`;
  return `${marche}, ebook : ${p.listPrice.toFixed(2).replace(".", ",")} ${p.currency}`;
}

export function composerFicheAmazon(entree: EntreeFicheAmazon): ResultatFicheAmazon {
  const erreurs: string[] = [];
  const avertissements: string[] = [];

  const titre = normaliserRetours(entree.titre);
  const sousTitreBrut = entree.sousTitre === null ? "" : normaliserRetours(entree.sousTitre);
  const sousTitre = sousTitreBrut === "" ? null : sousTitreBrut;
  const auteur = normaliserRetours(entree.auteur);
  const description =
    entree.descriptionHtml === null ? "" : normaliserRetours(entree.descriptionHtml);

  if (titre === "") erreurs.push("Titre : vide.");
  else {
    erreurs.push(...controlerChampUneLigne("Titre", titre));
    if (longueur(titre) > LIMITE_TITRE) {
      erreurs.push(`Titre : ${longueur(titre)} signes, ${LIMITE_TITRE} au plus.`);
    }
  }
  if (sousTitre === null) {
    avertissements.push("Sous-titre absent : la section n'est pas écrite.");
  } else {
    erreurs.push(...controlerChampUneLigne("Sous-titre", sousTitre));
    if (longueur(sousTitre) > LIMITE_TITRE) {
      erreurs.push(`Sous-titre : ${longueur(sousTitre)} signes, ${LIMITE_TITRE} au plus.`);
    }
  }
  if (auteur === "") erreurs.push("Auteur : vide.");
  else erreurs.push(...controlerChampUneLigne("Auteur", auteur));

  if (description === "") erreurs.push("Description : vide.");
  else {
    if (CONTROLE_DESCRIPTION.test(description)) {
      erreurs.push("Description : caractère de contrôle interdit.");
    }
    if (aLigneTitre(description)) {
      erreurs.push("Description : une ligne commençant par « ## » casserait la lecture.");
    }
    erreurs.push(...erreursHtml("Description", description));
    if (longueur(description) > LIMITE_DESCRIPTION) {
      avertissements.push(
        `Description : ${longueur(description)} signes, au-delà de ${LIMITE_DESCRIPTION} (${A_CONFIRMER}).`,
      );
    }
  }

  const motsCles = controlerListe(
    "Mots-clés",
    "mots-clés",
    entree.motsCles,
    MOTS_CLES_MAX,
    erreurs,
    avertissements,
  );
  const categories = controlerListe(
    "Catégories",
    "catégories",
    entree.categories,
    CATEGORIES_MAX,
    erreurs,
    avertissements,
  );

  if (entree.prix.length === 0) erreurs.push("Prix : aucun prix fourni.");
  const marches = new Set<string>();
  entree.prix.forEach((p, i) => {
    const r = kdpPriceSchema.safeParse(p);
    if (!r.success) {
      erreurs.push(`Prix n° ${i + 1} refusé : ${r.error.issues.map((x) => x.message).join(" ; ")}`);
    }
    if (marches.has(p.marketplace)) {
      erreurs.push(`Prix : deux prix pour le marché « ${p.marketplace} », un seul est permis.`);
    }
    marches.add(p.marketplace);
  });

  const textes: TexteAControler[] = [
    { ou: "titre", texte: titre },
    { ou: "sous-titre", texte: sousTitre ?? "" },
    { ou: "auteur", texte: auteur },
    { ou: "description", texte: description },
    ...motsCles.map((t, i) => ({ ou: `mot-clé ${i + 1}`, texte: t })),
    ...categories.map((t, i) => ({ ou: `catégorie ${i + 1}`, texte: t })),
  ];
  // Un nom coupé par du HTML (`Alba <b>Voisin</b>`, `Alba&nbsp;Voisin`) doit aussi être vu.
  const lisibles = textes
    .map((t) => ({ ou: `${t.ou}, sans balises`, texte: sansBalises(t.texte) }))
    .filter((t, i) => t.texte !== (textes[i] as TexteAControler).texte);
  const insp = chercherInspirations([...textes, ...lisibles], entree.nomsInspiration);
  if (insp.etat !== "reussi") {
    erreurs.push(
      `Inspiration : contrôle ${insp.etat === "echoue" ? "échoué" : "non fait"} (${insp.detail}).`,
    );
  }

  if (erreurs.length > 0) return { ok: false, erreurs };

  const parties: string[] = [`## Titre\n${titre}`];
  if (sousTitre !== null) parties.push(`## Sous-titre\n${sousTitre}`);
  parties.push(
    `## Auteur\n${auteur}`,
    `## Description\n${description}`,
    `## Mots-clés\n${ligneListe(motsCles)}`,
    `## Catégories\n${ligneListe(categories)}`,
    `## Prix conseillé\n${entree.prix.map(formaterPrix).join("\n")}`,
  );
  return { ok: true, markdown: `${parties.join("\n\n")}\n`, avertissements };
}

/** `amazon/fiche-<code>.md`. Code de langue invalide : lève une erreur. */
export function cheminFicheAmazon(codeLangue: string): string {
  const r = codeLangueSchema.safeParse(codeLangue);
  if (!r.success) throw new Error(`code de langue invalide : « ${codeLangue} »`);
  return `amazon/fiche-${r.data}.md`;
}
