/**
 * LA CRÉATION GUIDÉE d'un persona et d'un profil de narration (docs/14 §2 « Autres »,
 * docs/10 §2 et §3).
 *
 * Module PUR, sans `server-only` : ce qu'il décide — ce qui entre en base sous forme de
 * `styleGuide`, de `sampleTexts` et de `mechanics` — touche des FICHIERS UTILISATEUR au sens
 * de CLAUDE.md (le persona signe des livres publiés sous un nom de plume). Il est donc testé
 * à part, sans PostgreSQL.
 *
 * Toute la conversion passe par les schémas miroirs de `@bookforge/shared` : c'est la parade
 * mécanique de D-032. Une colonne `Json` remplie par un objet inventé ne proteste jamais —
 * elle rend `undefined` à la lecture, et le persona écrit sans style.
 */

import {
  narrationMechanicsSchema,
  sampleTextsSchema,
  styleGuideSchema,
  type NarrationMechanics,
  type SampleTexts,
  type StyleGuide,
} from "@bookforge/shared";

/**
 * Les personnes grammaticales proposées par le formulaire, DEMANDÉES au schéma partagé
 * plutôt que recopiées.
 *
 * Le lot 8 a livré un wizard proposant deux publics qui n'existaient dans aucun référentiel :
 * le livre entrait en base, puis le pipeline cassait à sa première étape (D-032 §2). La
 * parade est mécanique — il n'y a pas de seconde liste, donc rien ne peut diverger.
 */
export const PERSONNES: readonly string[] = styleGuideSchema.shape.person.removeDefault().options;

/** Une saisie multiligne devient une liste : une ligne = une entrée, les vides sautent. */
export function listeDepuisTexte(texte: string): string[] {
  return texte
    .split(/\r?\n/u)
    .map((ligne) => ligne.trim())
    .filter((ligne) => ligne !== "");
}

/**
 * LES SIGNALEMENTS N.14 sur une bio (docs/10 §2 : « un juge vérifie qu'aucun diplôme/titre
 * vérifiable n'est inventé ; suggestion de reformulation »).
 *
 * Ce n'est PAS le contrôle : le contrôle est un juge, il a besoin du modèle, et le Studio
 * n'appelle jamais le modèle (docs/02 §2). C'est un signalement à la saisie, qui attrape les
 * formes les plus courantes avant qu'elles n'atteignent le juge — et l'écran dit lequel des
 * deux il est. Une alerte silencieuse serait pire qu'aucune alerte : elle laisserait croire
 * que la bio a été validée.
 *
 * Les motifs sont volontairement peu nombreux et sûrs : un signalement qui se déclenche sur
 * toutes les bios n'est plus lu au bout de trois.
 */
const MOTIFS_N14: readonly { motif: RegExp; alerte: string }[] = [
  {
    motif: /\b(docteur|docteure|dr\.?|phd|ph\.d\.?|doctorat)\b/iu,
    alerte:
      "La bio revendique un doctorat. N.14 interdit un titre vérifiable inventé : décrivez une pratique plutôt qu'un diplôme.",
  },
  {
    motif: /\b(diplôm[ée]e?|dipl[oô]me|master|mba|licenci[ée]e?|ingénieure?\s+dipl)\b/iu,
    alerte:
      "La bio revendique un diplôme. N.14 interdit un diplôme vérifiable inventé : dites ce que l'auteur FAIT, pas ce qu'il a obtenu.",
  },
  {
    motif: /\b(certifi[ée]e?|certification|habilit[ée]e?|agr[ée]{2}e?)\b/iu,
    alerte:
      "La bio revendique une certification. Une certification est vérifiable — donc usurpable si elle est inventée (N.14).",
  },
  {
    motif: /\b(professeure?|ma[îi]tre de conf[ée]rences|chercheu[sr]e?)\b/iu,
    alerte:
      "La bio revendique un titre académique. N.14 : aucun titre vérifiable ne doit être inventé.",
  },
  {
    motif: /\b(prix|lauréate?|médaille|primée?)\b/iu,
    alerte: "La bio revendique une distinction. Un prix se vérifie : ne l'inventez pas (N.14).",
  },
  {
    motif:
      /\b(ancienne?\s+(de|du|des)\s|chez\s+(google|microsoft|amazon|apple|meta)|x-|polytechnique|hec|essec|sciences\s?po)\b/iu,
    alerte:
      "La bio nomme une école ou un employeur. C'est vérifiable — et donc usurpable si c'est inventé (N.14).",
  },
];

export function alertesBio(bio: string): string[] {
  const alertes: string[] = [];
  for (const { motif, alerte } of MOTIFS_N14) {
    if (motif.test(bio) && !alertes.includes(alerte)) alertes.push(alerte);
  }
  return alertes;
}

export interface SaisiePersona {
  penName: string;
  bio: string;
  tone: string;
  person: string;
  motsParPhrase: string;
  motsMaxParPhrase: string;
  signatures: string;
  forbidden: string;
  examples: string;
  analogyDomains: string;
  /** Un extrait d'étalonnage, facultatif — mais s'il est là, il doit être ORIGINAL (N.7). */
  extraitLabel: string;
  extraitTexte: string;
  extraitOriginal: boolean;
}

export interface PersonaConstruit {
  penName: string;
  bio: string;
  styleGuide: StyleGuide;
  sampleTexts: SampleTexts;
  /** Les signalements N.14, portés jusqu'à l'écran : la création n'est pas bloquée. */
  alertes: string[];
}

export type ResultatConstruction<T> = { ok: true; valeur: T } | { ok: false; erreur: string };

/** Lit un entier de formulaire, ou `undefined` — pour laisser jouer le défaut du schéma. */
function entierOuDefaut(valeur: string): number | undefined {
  const propre = valeur.trim();
  if (propre === "") return undefined;
  const nombre = Number(propre);
  return Number.isInteger(nombre) ? nombre : Number.NaN;
}

/**
 * Construit un persona depuis le formulaire guidé. Refuse en FRANÇAIS SIMPLE (exigence
 * UX 4) plutôt que de lever : un persona à moitié saisi n'est pas une erreur système.
 */
export function construirePersona(saisie: SaisiePersona): ResultatConstruction<PersonaConstruit> {
  const penName = saisie.penName.trim();
  const bio = saisie.bio.trim();
  if (penName.length < 2) {
    return { ok: false, erreur: "Le nom de plume est obligatoire." };
  }
  if (bio.length < 20) {
    return {
      ok: false,
      erreur:
        "La bio est trop courte : elle apparaît en 4e de couverture et dans le kit KDP, une phrase ne suffit pas.",
    };
  }

  const style = styleGuideSchema.safeParse({
    tone: saisie.tone.trim(),
    person: saisie.person.trim() === "" ? undefined : saisie.person.trim(),
    sentence: {
      averageWords: entierOuDefaut(saisie.motsParPhrase),
      maxWords: entierOuDefaut(saisie.motsMaxParPhrase),
    },
    signatures: listeDepuisTexte(saisie.signatures),
    forbidden: listeDepuisTexte(saisie.forbidden),
    examples: listeDepuisTexte(saisie.examples),
    analogyDomains: listeDepuisTexte(saisie.analogyDomains),
  });
  if (!style.success) {
    return { ok: false, erreur: messageDeSchema(style.error.issues[0], NOM_DU_CHAMP_PERSONA) };
  }

  // L'extrait d'étalonnage est facultatif ; s'il est fourni, la confirmation « texte
  // original » est OBLIGATOIRE. N.7 interdit l'extrait protégé d'un auteur réel, et le
  // schéma partagé en fait un `z.literal(true)` — décocher la case ne rend pas l'extrait
  // « moins original », cela le rend inacceptable.
  const extraitTexte = saisie.extraitTexte.trim();
  if (extraitTexte !== "" && !saisie.extraitOriginal) {
    return {
      ok: false,
      erreur:
        "Confirmez que l'extrait a été écrit POUR ce persona : un extrait d'un auteur réel est interdit (N.7).",
    };
  }
  const extraits = sampleTextsSchema.safeParse({
    samples:
      extraitTexte === ""
        ? []
        : [
            {
              label:
                saisie.extraitLabel.trim() === ""
                  ? "Extrait d'étalonnage"
                  : saisie.extraitLabel.trim(),
              locale: "fr",
              text: extraitTexte,
              original: true,
            },
          ],
  });
  if (!extraits.success) {
    return { ok: false, erreur: "L'extrait d'étalonnage est invalide." };
  }

  return {
    ok: true,
    valeur: {
      penName,
      bio,
      styleGuide: style.data,
      sampleTexts: extraits.data,
      alertes: alertesBio(bio),
    },
  };
}

export interface SaisieNarration {
  name: string;
  inspiredBy: string;
  structure: string;
  rhythm: string;
  readerRelation: string;
  devices: string;
  avoids: string;
  analysisSources: string;
}

export interface NarrationConstruite {
  name: string;
  inspiredBy: string | null;
  mechanics: NarrationMechanics;
}

/**
 * Construit un profil de narration. docs/10 §3 : « descriptions analytiques, zéro extrait
 * protégé (N.7) », et `inspiredBy` reste « une référence indicative, non contractuelle ».
 * Le formulaire ne propose donc aucun champ où coller du texte d'auteur : il ne demande que
 * des MÉCANIQUES, ce qui rend la faute difficile plutôt que seulement interdite.
 */
export function construireNarration(
  saisie: SaisieNarration,
): ResultatConstruction<NarrationConstruite> {
  const name = saisie.name.trim();
  if (name.length < 3) {
    return { ok: false, erreur: "Le nom du profil de narration est obligatoire." };
  }

  const mecaniques = narrationMechanicsSchema.safeParse({
    structure: saisie.structure.trim(),
    rhythm: saisie.rhythm.trim(),
    readerRelation: saisie.readerRelation.trim(),
    devices: listeDepuisTexte(saisie.devices),
    avoids: listeDepuisTexte(saisie.avoids),
    analysisSources: listeDepuisTexte(saisie.analysisSources),
  });
  if (!mecaniques.success) {
    return {
      ok: false,
      erreur: messageDeSchema(mecaniques.error.issues[0], NOM_DU_CHAMP_NARRATION),
    };
  }

  return {
    ok: true,
    valeur: {
      name,
      inspiredBy: saisie.inspiredBy.trim() === "" ? null : saisie.inspiredBy.trim(),
      mechanics: mecaniques.data,
    },
  };
}

/**
 * Le nom FRANÇAIS des champs (exigence UX 4 : « cause en français simple »). Un refus qui
 * dit « sentence.maxWords » nomme une structure de données, pas un champ que l'utilisateur
 * reconnaîtrait à l'écran.
 */
const NOM_DU_CHAMP_PERSONA: Record<string, string> = {
  tone: "Le ton général",
  person: "La personne grammaticale",
  "sentence.averageWords": "La longueur moyenne de phrase",
  "sentence.maxWords": "La longueur maximale de phrase",
  signatures: "Les tournures caractéristiques",
  forbidden: "Les interdits",
  examples: "Les exemples de phrases",
  analogyDomains: "Les domaines d'analogies",
};

const NOM_DU_CHAMP_NARRATION: Record<string, string> = {
  structure: "La structure",
  rhythm: "Le rythme",
  readerRelation: "Le rapport au lecteur",
  devices: "Les procédés",
  avoids: "Ce que le profil ne fait jamais",
  analysisSources: "Les sources d'analyse",
};

function messageDeSchema(
  probleme: { path: (string | number)[]; message: string } | undefined,
  noms: Record<string, string>,
): string {
  if (probleme === undefined) return "Un champ du formulaire est invalide.";
  const nom = noms[probleme.path.join(".")] ?? noms[String(probleme.path[0] ?? "")];
  return nom === undefined ? probleme.message : `${nom} : ${probleme.message}`;
}
