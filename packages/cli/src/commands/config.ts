/**
 * `bookforge config` — lire et modifier `config.json` (docs/02 §4).
 *
 * POURQUOI CETTE COMMANDE EXISTE. L'écran Réglages du Studio est en LECTURE, à raison : un
 * formulaire y aurait dupliqué les contrôles de `configSchema` ou s'en serait passé. Il
 * renvoie donc l'utilisateur vers `bookforge config`… qui n'existait pas. Une interface qui
 * nomme une commande absente est pire qu'une interface qui se tait : elle fait chercher.
 *
 * Ce que la commande garantit, et qui justifie qu'elle ne soit pas un simple éditeur de
 * texte :
 *
 * 1. **Le chemin doit exister.** `llm.mod` n'est pas créé en silence à côté de `llm.mode` —
 *    il est refusé. La faute de frappe est l'erreur la plus fréquente sur un fichier de
 *    configuration, et c'est celle qu'un `set` permissif rend invisible : le réglage semble
 *    posé, et le produit continue avec l'ancienne valeur.
 * 2. **Le type vient de la valeur en place**, jamais d'une devinette sur la chaîne saisie.
 *    Deviner produit des surprises dans les deux sens : un slug numérique deviendrait un
 *    nombre, et `"false"` resterait une chaîne — donc vraie.
 * 3. **Le fichier entier est revalidé** par `configSchema` avant écriture. Un `set` qui
 *    n'écrit qu'un champ peut quand même produire un fichier invalide (une valeur hors
 *    énumération), et c'est au moment de l'écriture qu'il faut le dire — pas au prochain run.
 * 4. **Aucun secret n'est affiché.** La configuration n'en contient pas, et cette commande
 *    n'en lit aucun : elle ne touche pas au dossier `secrets/`.
 */

import { errorMessage, parseConfig, type BookForgeConfig } from "@bookforge/shared";

/** Une valeur de configuration atteignable par un chemin pointé. */
type Feuille = string | number | boolean | string[];

export interface ConfigDeps {
  /** La configuration effective, telle que le produit la lira. */
  charger: () => BookForgeConfig;
  /** Écrit la configuration validée. */
  ecrire: (config: BookForgeConfig) => void;
  /** Chemin du fichier, montré à l'utilisateur pour qu'il sache ce qui est modifié. */
  fichier: string;
}

export interface ConfigShowReport {
  fichier: string;
  /** Les chemins pointés et leur valeur, à plat — c'est la forme qu'on modifie. */
  entrees: { chemin: string; valeur: Feuille }[];
}

/**
 * Affiche la configuration à plat, sous la forme exacte que `set` accepte.
 *
 * Rendre le JSON tel quel obligerait à traduire mentalement `{"llm":{"mode":…}}` en
 * `llm.mode`. Montrer les chemins qu'on peut taper évite l'aller-retour, et rend la liste
 * des clés modifiables exhaustive par construction : elle est dérivée du fichier, pas
 * maintenue à la main dans un texte d'aide qui vieillirait.
 */
export function runConfigShow(deps: ConfigDeps): ConfigShowReport {
  return { fichier: deps.fichier, entrees: aplatir(deps.charger()) };
}

export interface ConfigSetReport {
  ok: boolean;
  chemin: string;
  ancienne?: Feuille;
  nouvelle?: Feuille;
  detail: string;
}

/**
 * Pose une valeur. Le rapport dit l'ANCIENNE et la NOUVELLE : « llm.mode = claude-max » seul
 * ne dit pas si quelque chose a changé, et une commande qui n'a rien changé doit pouvoir se
 * distinguer d'une commande qui a basculé le produit en mode facturé.
 */
export function runConfigSet(deps: ConfigDeps, chemin: string, brut: string): ConfigSetReport {
  const config = deps.charger();
  const plat = aplatir(config);
  const entree = plat.find((e) => e.chemin === chemin);

  if (entree === undefined) {
    const proches = plat
      .map((e) => e.chemin)
      .filter(
        (c) => c.includes(chemin) || chemin.includes(c) || finDeChemin(c) === finDeChemin(chemin),
      )
      .slice(0, 4);
    return {
      ok: false,
      chemin,
      detail:
        `Réglage inconnu : « ${chemin} ». ` +
        (proches.length > 0
          ? `Vouliez-vous dire ${proches.map((c) => `« ${c} »`).join(", ")} ?`
          : "Lancez `bookforge config` pour voir les réglages existants."),
    };
  }

  const convertie = convertir(brut, entree.valeur);
  if (convertie === undefined) {
    return {
      ok: false,
      chemin,
      ancienne: entree.valeur,
      detail: `« ${brut} » n'est pas ${attendu(entree.valeur)} — c'est le type de la valeur actuelle (${decrire(entree.valeur)}).`,
    };
  }

  const modifiee = poser(config, chemin, convertie);
  let valide: BookForgeConfig;
  try {
    // La revalidation intégrale, pas seulement celle du champ : c'est elle qui attrape une
    // valeur bien typée mais hors énumération (`llm.mode = "gpt"`), et qui refuse d'écrire
    // un fichier que le prochain démarrage rejetterait.
    valide = parseConfig(modifiee, deps.fichier);
  } catch (error) {
    return { ok: false, chemin, ancienne: entree.valeur, detail: errorMessage(error) };
  }

  deps.ecrire(valide);
  return {
    ok: true,
    chemin,
    ancienne: entree.valeur,
    nouvelle: convertie,
    detail: memeValeur(entree.valeur, convertie)
      ? `${chemin} valait déjà ${afficher(convertie)} — rien n'a changé.`
      : `${chemin} : ${afficher(entree.valeur)} → ${afficher(convertie)}`,
  };
}

/* --------------------------------------------------------------------- rouages */

const finDeChemin = (chemin: string): string => chemin.split(".").at(-1) ?? chemin;

/** Parcourt l'objet et rend les feuilles avec leur chemin pointé. */
export function aplatir(valeur: unknown, prefixe = ""): { chemin: string; valeur: Feuille }[] {
  if (Array.isArray(valeur)) {
    // Un tableau de chaînes est une FEUILLE (`locales`, `formats`) : on le modifie en entier,
    // par liste séparée de virgules. Indexer ses éléments (`locales.0`) inviterait à poser
    // `locales.5` sur un tableau de deux, et donnerait une commande qui ne peut que rater.
    return valeur.every((e) => typeof e === "string") ? [{ chemin: prefixe, valeur: valeur }] : [];
  }
  if (valeur !== null && typeof valeur === "object") {
    return Object.entries(valeur).flatMap(([cle, sous]) =>
      aplatir(sous, prefixe === "" ? cle : `${prefixe}.${cle}`),
    );
  }
  if (typeof valeur === "string" || typeof valeur === "number" || typeof valeur === "boolean") {
    return [{ chemin: prefixe, valeur }];
  }
  return [];
}

/** Convertit la saisie selon le TYPE DE LA VALEUR EN PLACE. `undefined` = refus. */
export function convertir(brut: string, modele: Feuille): Feuille | undefined {
  if (Array.isArray(modele)) {
    const elements = brut
      .split(",")
      .map((e) => e.trim())
      .filter((e) => e !== "");
    return elements.length === 0 ? undefined : elements;
  }
  if (typeof modele === "boolean") {
    if (["true", "oui", "1"].includes(brut.toLowerCase())) return true;
    if (["false", "non", "0"].includes(brut.toLowerCase())) return false;
    return undefined;
  }
  if (typeof modele === "number") {
    const nombre = Number(brut.trim());
    // `Number("")` vaut 0 et `Number("12ab")` vaut NaN : les deux doivent être refusés, et
    // seul un test explicite de finitude les attrape tous les deux.
    return brut.trim() !== "" && Number.isFinite(nombre) ? nombre : undefined;
  }
  return brut;
}

/** Rend une COPIE avec la feuille remplacée — la configuration chargée n'est pas mutée. */
function poser(config: BookForgeConfig, chemin: string, valeur: Feuille): unknown {
  const segments = chemin.split(".");
  const recurse = (noeud: unknown, index: number): unknown => {
    const segment = segments[index];
    if (segment === undefined) return valeur;
    const objet =
      noeud !== null && typeof noeud === "object" ? (noeud as Record<string, unknown>) : {};
    return { ...objet, [segment]: recurse(objet[segment], index + 1) };
  };
  return recurse(config, 0);
}

const memeValeur = (a: Feuille, b: Feuille): boolean => afficher(a) === afficher(b);

export function afficher(valeur: Feuille): string {
  return Array.isArray(valeur) ? valeur.join(", ") : String(valeur);
}

const decrire = (valeur: Feuille): string =>
  Array.isArray(valeur) ? "liste" : typeof valeur === "boolean" ? "oui/non" : typeof valeur;

const attendu = (valeur: Feuille): string =>
  Array.isArray(valeur)
    ? "une liste séparée par des virgules"
    : typeof valeur === "boolean"
      ? "un oui/non (true, false, oui, non, 1, 0)"
      : typeof valeur === "number"
        ? "un nombre"
        : "une chaîne";
