/**
 * Le gel du PromptSet (docs/07 §4, « Traçabilité »).
 *
 * « Le `PromptSet` exact (contenus compilés + versions des gabarits) est figé au lancement
 * du run et archivé avec l'édition — un livre est toujours re-générable/diagnosticable avec
 * ses prompts d'époque. »
 *
 * Trois opérations, et une seule idée derrière : un livre écrit il y a six mois doit pouvoir
 * être rejoué, expliqué et comparé, même si les 57 gabarits ont bougé depuis.
 *
 * 1. `buildSnapshot` — fige. Ce qui n'a pas pu être figé fait ÉCHOUER le gel.
 * 2. `snapshotDiff` — compare deux gels ; c'est ce qu'affiche l'écran Prompts (docs/07 §5 :
 *    « le diff entre versions et quels livres ont utilisé quoi »).
 * 3. `verifySnapshot` — confronte un gel au catalogue d'aujourd'hui et dit CE QUI diverge.
 *
 * Le vice que ce module traque partout : **une absence n'est jamais un succès silencieux**.
 * Un gel auquel il manque un gabarit, un diff qui rate un changement parce qu'une clé était
 * en double, une vérification qui rend « tout va bien » parce qu'elle n'a rien pu lire —
 * chacun de ces cas produit un livre qu'on croit re-générable et qui ne l'est pas. Tous
 * lèvent une `BookForgeError` ou sont rendus explicitement comme un écart.
 */

import { BookForgeError, promptSnapshotContentSchema } from "@bookforge/shared";
import type { ModelIntent, PromptSnapshotContent } from "@bookforge/shared";
import type { CompiledPrompt } from "./compiler";
import type { JudgeResult } from "./judge";
import type { LintReport } from "./linter";
import type { PromptTemplate } from "./template";

/** Une entrée du gel, telle que le schéma la stocke. */
export type SnapshotPrompt = PromptSnapshotContent["prompts"][number];

/**
 * Un gabarit ET son numéro de version. Le `PromptTemplate` lu sur disque ne porte PAS de
 * version : elle naît en base (`PromptTemplate.version`, docs/04 et docs/07 §5 — « toute
 * édition d'un gabarit maître crée une version »). L'appelant, qui a chargé le gabarit
 * depuis la base ou depuis le seed, est le seul à la connaître ; il la fournit ici plutôt
 * que ce module ne l'invente — une version devinée rendrait le gel faux sans le dire.
 */
export interface VersionedTemplate {
  template: PromptTemplate;
  version: number;
}

/** Ce qu'il faut pour figer un prompt : son gabarit versionné et son texte compilé. */
export interface SnapshotEntry extends VersionedTemplate {
  compiled: CompiledPrompt;
}

export interface BuildSnapshotOptions {
  /**
   * Rapport de VÉRIF-PROMPTS niveau 1. **Obligatoire** : le champ `verification` du schéma
   * est optionnel, mais un gel qui l'omettrait affirmerait implicitement « rien à signaler »
   * alors qu'il veut dire « rien n'a été vérifié ». Les deux ne se confondent pas.
   */
  lint: LintReport;
  /** Rapport de VÉRIF-PROMPTS niveau 2, quand le juge a tourné (docs/07 §4). */
  judge?: JudgeResult;
  /** Instant du gel — celui du lancement du run. Par défaut : maintenant. */
  frozenAt?: Date | string;
  /**
   * Clés que le gel DOIT contenir (typiquement `PROMPT_KEYS`, les 57). Toute clé attendue et
   * absente fait échouer le gel : c'est exactement le cas « figé sans un gabarit », qui ne se
   * verrait qu'au moment de rejouer le livre, six mois trop tard.
   */
  expectedKeys?: readonly string[];
}

function fail(message: string, details: Record<string, unknown> = {}): never {
  throw new BookForgeError("CONFIG_INVALID", message, details);
}

/** Rend les défauts zod lisibles par un humain plutôt qu'un objet à déplier. */
function formatIssues(error: {
  issues: readonly { path: PropertyKey[]; message: string }[];
}): string {
  return error.issues
    .map(
      (issue) => `${issue.path.length > 0 ? issue.path.join(".") : "(racine)"} : ${issue.message}`,
    )
    .join(" | ");
}

/**
 * Frontière zod du gel. Le contenu vient d'une colonne `Json` (`PromptSnapshot.content`) :
 * rien ne garantit qu'il ait été écrit par la version courante du code. On le valide donc à
 * l'entrée comme à la sortie, et on refuse bruyamment — un gel à demi lisible ferait un
 * diagnostic à demi faux.
 */
export function parseSnapshotContent(value: unknown, where = "gel"): PromptSnapshotContent {
  const result = promptSnapshotContentSchema.safeParse(value);
  if (!result.success) {
    fail(`${where} : refusé par promptSnapshotContentSchema — ${formatIssues(result.error)}`, {
      issues: result.error.issues,
    });
  }
  return result.data;
}

/**
 * Indexe les prompts d'un gel par clé. Une clé en double LÈVE : la `Map` garderait
 * silencieusement la dernière, et toute comparaison ultérieure porterait sur un gel dont on
 * ne sait plus lequel des deux textes a réellement écrit le livre (le linter refuse déjà les
 * doublons en amont, mais un gel archivé peut venir d'un code plus ancien).
 */
function indexByKey(content: PromptSnapshotContent, where: string): Map<string, SnapshotPrompt> {
  const index = new Map<string, SnapshotPrompt>();
  for (const prompt of content.prompts) {
    if (index.has(prompt.templateKey)) {
      fail(
        `${where} : le gabarit « ${prompt.templateKey} » figure deux fois dans le gel — impossible de savoir lequel a servi.`,
        { templateKey: prompt.templateKey },
      );
    }
    index.set(prompt.templateKey, prompt);
  }
  return index;
}

/** Une version de gabarit est un entier ≥ 1 (contrainte du schéma, et du bon sens). */
function assertVersion(version: number, key: string, where: string): void {
  if (!Number.isInteger(version) || version < 1) {
    fail(
      `${where} : version « ${String(version)} » invalide pour le gabarit « ${key} » — attendu un entier ≥ 1.`,
      { templateKey: key, version },
    );
  }
}

/** Normalise l'instant du gel en ISO-8601 UTC, la seule forme que le schéma accepte. */
function normalizeFrozenAt(value: Date | string | undefined): string {
  if (value === undefined) return new Date().toISOString();
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    fail(`Gel refusé : « ${String(value)} » n'est pas une date exploitable pour \`frozenAt\`.`, {
      frozenAt: String(value),
    });
  }
  return date.toISOString();
}

/**
 * Fige le PromptSet d'un run (docs/07 §4).
 *
 * Le résultat est PARSÉ par `promptSnapshotContentSchema` avant d'être rendu, pas seulement
 * typé : ce qui part en base doit être conforme au moment où on l'écrit, pas au moment où on
 * essaiera de le relire. Les contrôles qui précèdent le parse existent pour donner un message
 * qui NOMME le gabarit fautif, là où zod ne dirait qu'un indice de tableau.
 */
export function buildSnapshot(
  entries: readonly SnapshotEntry[],
  options: BuildSnapshotOptions,
): PromptSnapshotContent {
  const seen = new Set<string>();

  for (const entry of entries) {
    const key = entry.template.key;
    if (key.length === 0) fail("Gel refusé : un gabarit sans clé ne peut pas être retrouvé.");

    // Le texte compilé et le gabarit doivent parler du même prompt. Un décalage ici figerait
    // le contenu de E3 sous la clé de E1 : le livre resterait « re-générable », mais faux.
    if (entry.compiled.key !== key) {
      fail(
        `Gel refusé : le prompt compilé « ${entry.compiled.key} » ne correspond pas au gabarit « ${key} ».`,
        { templateKey: key, compiledKey: entry.compiled.key },
      );
    }

    assertVersion(entry.version, key, "Gel refusé");

    if (seen.has(key)) {
      fail(
        `Gel refusé : le gabarit « ${key} » est fourni deux fois — le gel ne saurait plus lequel a écrit le livre.`,
        { templateKey: key },
      );
    }
    seen.add(key);
  }

  const missing = (options.expectedKeys ?? []).filter((key) => !seen.has(key));
  if (missing.length > 0) {
    fail(
      `Gel refusé : ${missing.length} gabarit(s) attendu(s) manquant(s) — ${missing.join(", ")}. Un run figé incomplet ne serait pas rejouable.`,
      { missing },
    );
  }

  // Ordre stable par clé : deux gels du même jeu de prompts doivent être comparables tels
  // quels, y compris octet à octet dans l'archive. L'ordre de compilation n'est pas une
  // information du gel — l'ordre d'exécution, lui, vient du DAG (docs/06).
  const prompts = [...entries]
    .sort((a, b) => a.template.key.localeCompare(b.template.key))
    .map((entry) => ({
      templateKey: entry.template.key,
      templateVersion: entry.version,
      model: entry.template.model,
      content: entry.compiled.content,
      editedByUser: entry.compiled.editedByUser,
    }));

  return parseSnapshotContent(
    {
      frozenAt: normalizeFrozenAt(options.frozenAt),
      prompts,
      verification: buildVerification(options),
    },
    "Gel construit",
  );
}

/**
 * Assemble la trace de VÉRIF-PROMPTS.
 *
 * Deux partis pris, tous deux dictés par « une absence n'est jamais un succès » :
 *
 * - **Juge absent ⇒ `judgePassed: false`.** Le champ est un booléen obligatoire ; le mettre à
 *   `true` faute de rapport ferait dire au gel que le niveau 2 a été franchi alors qu'il n'a
 *   pas eu lieu. Un juge qui n'a pas tourné n'a rien approuvé.
 * - **Ce qui a échoué est écrit noir sur blanc.** `corrections` est le seul champ libre du
 *   schéma ; un gel qui porterait `linterPassed: false` sans dire POURQUOI serait une impasse
 *   de diagnostic, alors que le gel existe précisément pour diagnostiquer (docs/07 §4).
 */
function buildVerification(options: BuildSnapshotOptions): PromptSnapshotContent["verification"] {
  const corrections: string[] = [];

  for (const issue of options.lint.errors) {
    corrections.push(`linter ${issue.code} (${issue.promptKey}) : ${issue.message}`);
  }
  for (const issue of options.lint.warnings) {
    corrections.push(
      `linter (avertissement) ${issue.code} (${issue.promptKey}) : ${issue.message}`,
    );
  }

  const judge = options.judge;
  if (judge?.report) {
    for (const finding of judge.report.findings) {
      corrections.push(
        `juge ${finding.severity} (${finding.promptKeys.join(", ")}) : ${finding.fix}`,
      );
    }
  } else if (judge) {
    // Le juge a été sollicité et n'a pas pu se prononcer (`judgePrompts` distingue ce cas de
    // « le juge a trouvé des défauts »). Sans cette ligne, l'échec disparaîtrait du gel.
    corrections.push(`juge non concluant : ${judge.error ?? "aucun rapport rendu"}`);
  }

  return {
    linterPassed: options.lint.ok,
    judgePassed: judge?.ok === true && judge.report !== undefined,
    corrections,
  };
}

/** Un gabarit dont le numéro de version a bougé entre deux gels. */
export interface SnapshotVersionChange {
  templateKey: string;
  before: number;
  after: number;
  /**
   * Version qui DIMINUE : le catalogue est censé n'aller que vers l'avant (docs/07 §5).
   * Signalé plutôt qu'interdit — c'est un gel archivé, on constate, on ne corrige pas.
   */
  regressed: boolean;
}

/** Un gabarit dont le TEXTE compilé a bougé entre deux gels. */
export interface SnapshotContentChange {
  templateKey: string;
  beforeVersion: number;
  afterVersion: number;
  beforeContent: string;
  afterContent: string;
  /**
   * Le texte a changé sans que la version bouge. C'est une anomalie de versionnement : deux
   * livres se réclameraient de la « même » version de gabarit avec des prompts différents.
   */
  sameVersion: boolean;
}

export interface SnapshotDiff {
  /** Aucun écart d'aucune sorte. Le seul cas où l'on peut dire « rien n'a changé ». */
  identical: boolean;
  frozenAtBefore: string;
  frozenAtAfter: string;
  /** Gabarits présents seulement dans `after`. */
  added: SnapshotPrompt[];
  /** Gabarits présents seulement dans `before` — le livre d'avant s'en servait. */
  removed: SnapshotPrompt[];
  versionChanged: SnapshotVersionChange[];
  contentChanged: SnapshotContentChange[];
  /** Intention de modèle changée (opus ⇄ sonnet) : même texte, autre résultat attendu. */
  modelChanged: { templateKey: string; before: ModelIntent; after: ModelIntent }[];
  /** Passage à (ou retour de) l'édition manuelle (docs/07 §1). */
  editedByUserChanged: { templateKey: string; before: boolean; after: boolean }[];
  /** Clés rigoureusement identiques des deux côtés. */
  unchanged: string[];
}

/**
 * Ce qui a changé entre deux gels — la matière de l'écran Prompts (docs/07 §5).
 *
 * La comparaison porte sur TOUS les champs archivés, pas seulement la version : un gel dont
 * seule l'intention de modèle a bougé produit un autre livre, et un diff qui l'ignorerait
 * laisserait croire à un changement neutre. Un axe non regardé est un changement perdu.
 */
export function snapshotDiff(
  before: PromptSnapshotContent,
  after: PromptSnapshotContent,
): SnapshotDiff {
  const gelAvant = parseSnapshotContent(before, "Gel « avant »");
  const gelApres = parseSnapshotContent(after, "Gel « après »");

  const avant = indexByKey(gelAvant, "Gel « avant »");
  const apres = indexByKey(gelApres, "Gel « après »");

  const diff: SnapshotDiff = {
    identical: false,
    frozenAtBefore: gelAvant.frozenAt,
    frozenAtAfter: gelApres.frozenAt,
    added: [],
    removed: [],
    versionChanged: [],
    contentChanged: [],
    modelChanged: [],
    editedByUserChanged: [],
    unchanged: [],
  };

  for (const [key, ancien] of avant) {
    const nouveau = apres.get(key);
    if (!nouveau) {
      diff.removed.push(ancien);
      continue;
    }

    let bouge = false;

    if (ancien.templateVersion !== nouveau.templateVersion) {
      diff.versionChanged.push({
        templateKey: key,
        before: ancien.templateVersion,
        after: nouveau.templateVersion,
        regressed: nouveau.templateVersion < ancien.templateVersion,
      });
      bouge = true;
    }

    if (ancien.content !== nouveau.content) {
      diff.contentChanged.push({
        templateKey: key,
        beforeVersion: ancien.templateVersion,
        afterVersion: nouveau.templateVersion,
        beforeContent: ancien.content,
        afterContent: nouveau.content,
        sameVersion: ancien.templateVersion === nouveau.templateVersion,
      });
      bouge = true;
    }

    if (ancien.model !== nouveau.model) {
      diff.modelChanged.push({ templateKey: key, before: ancien.model, after: nouveau.model });
      bouge = true;
    }

    if (ancien.editedByUser !== nouveau.editedByUser) {
      diff.editedByUserChanged.push({
        templateKey: key,
        before: ancien.editedByUser,
        after: nouveau.editedByUser,
      });
      bouge = true;
    }

    if (!bouge) diff.unchanged.push(key);
  }

  for (const [key, nouveau] of apres) {
    if (!avant.has(key)) diff.added.push(nouveau);
  }

  diff.identical =
    diff.added.length === 0 &&
    diff.removed.length === 0 &&
    diff.versionChanged.length === 0 &&
    diff.contentChanged.length === 0 &&
    diff.modelChanged.length === 0 &&
    diff.editedByUserChanged.length === 0;

  return diff;
}

/** Nature d'un écart entre un gel et le catalogue d'aujourd'hui. */
export const SNAPSHOT_DIVERGENCE_CODES = [
  /** Le gabarit figé n'existe plus au catalogue : rien à confronter au texte archivé. */
  "GABARIT_DISPARU",
  /** Le gabarit existe, mais plus dans la version qui a écrit le livre. */
  "VERSION_DIFFERENTE",
  /** Même version, autre intention de modèle : le rejeu ne passerait pas par le même modèle. */
  "MODELE_DIFFERENT",
  /** Gabarit du catalogue actuel absent du gel — informatif, il n'empêche pas le rejeu. */
  "GABARIT_HORS_GEL",
] as const;
export type SnapshotDivergenceCode = (typeof SNAPSHOT_DIVERGENCE_CODES)[number];

export interface SnapshotDivergence {
  templateKey: string;
  code: SnapshotDivergenceCode;
  message: string;
  /** Vrai si l'écart empêche de rejouer le livre à l'identique. */
  blocking: boolean;
}

export interface SnapshotVerification {
  /** Aucun écart bloquant : le gel peut être rejoué tel quel. */
  replayable: boolean;
  divergences: SnapshotDivergence[];
  /** Gabarits du gel retrouvés à l'identique — de quoi dire l'ampleur réelle des écarts. */
  matched: string[];
}

/**
 * Un gel est-il encore rejouable avec le catalogue actuel ? (docs/07 §4 et §5)
 *
 * Rend la LISTE des écarts, jamais un booléen nu : « non rejouable » sans dire lequel des 57
 * gabarits a bougé n'aide personne à réparer quoi que ce soit.
 *
 * Le cas « la vérification n'a rien pu lire » ne peut pas passer pour un succès : le schéma
 * impose au moins un prompt au gel (`prompts.min(1)`), et un catalogue vide fait donc
 * remonter autant de `GABARIT_DISPARU` qu'il y a de prompts figés.
 */
export function verifySnapshot(
  content: PromptSnapshotContent,
  currentTemplates: readonly VersionedTemplate[],
): SnapshotVerification {
  const gel = parseSnapshotContent(content, "Gel à vérifier");

  const catalogue = new Map<string, VersionedTemplate>();
  for (const entry of currentTemplates) {
    const key = entry.template.key;
    assertVersion(entry.version, key, "Catalogue actuel invalide");
    if (catalogue.has(key)) {
      // Deux versions actives de la même clé : la comparaison serait arbitraire, donc le
      // verdict le serait aussi. On refuse plutôt que de tirer au sort.
      fail(
        `Catalogue actuel invalide : le gabarit « ${key} » y figure deux fois — impossible de dire à quelle version comparer le gel.`,
        { templateKey: key },
      );
    }
    catalogue.set(key, entry);
  }

  const divergences: SnapshotDivergence[] = [];
  const matched: string[] = [];
  const fige = indexByKey(gel, "Gel à vérifier");

  for (const [key, prompt] of fige) {
    const actuel = catalogue.get(key);
    if (!actuel) {
      divergences.push({
        templateKey: key,
        code: "GABARIT_DISPARU",
        message: `Le gabarit « ${key} » (version ${prompt.templateVersion} au gel) n'existe plus au catalogue.`,
        blocking: true,
      });
      continue;
    }

    let conforme = true;

    if (actuel.version !== prompt.templateVersion) {
      divergences.push({
        templateKey: key,
        code: "VERSION_DIFFERENTE",
        message: `Le gabarit « ${key} » était figé en version ${prompt.templateVersion} ; le catalogue est en version ${actuel.version}.`,
        blocking: true,
      });
      conforme = false;
    }

    if (actuel.template.model !== prompt.model) {
      divergences.push({
        templateKey: key,
        code: "MODELE_DIFFERENT",
        message: `Le gabarit « ${key} » visait « ${prompt.model} » au gel ; le catalogue vise « ${actuel.template.model} ».`,
        blocking: true,
      });
      conforme = false;
    }

    if (conforme) matched.push(key);
  }

  for (const [key, entry] of catalogue) {
    if (fige.has(key)) continue;
    divergences.push({
      templateKey: key,
      code: "GABARIT_HORS_GEL",
      message: `Le gabarit « ${key} » (version ${entry.version}) existe au catalogue mais n'était pas figé : il n'a pas servi à ce livre.`,
      blocking: false,
    });
  }

  divergences.sort(
    (a, b) => a.templateKey.localeCompare(b.templateKey) || a.code.localeCompare(b.code),
  );

  return {
    replayable: divergences.every((divergence) => !divergence.blocking),
    divergences,
    matched: matched.sort((a, b) => a.localeCompare(b)),
  };
}
