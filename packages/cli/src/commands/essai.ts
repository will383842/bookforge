/**
 * `bookforge essai <dossier>` — voir si BookForge écrit clairement AVANT d'écrire un livre.
 *
 * Réécrit l'introduction, le chapitre 1 et un chapitre du milieu avec la VRAIE consigne du
 * dépôt (gabarit W3, compilé tel quel, aucune copie), puis les fait juger par les vrais
 * juges de clarté (J1, J2, J6). Le chapitre du milieu est aussi jugé SEUL. Sortie dans un
 * nouveau dossier daté : les originaux ne sont jamais touchés.
 *
 * Ordre : les juges lisent d'abord l'ORIGINAL ; W3 reçoit leurs vrais verdicts ; puis les
 * juges lisent le texte réécrit. Chaque appel passe par une enveloppe qui refuse l'appel si la
 * dépense connue + son pire cas dépasse le plafond, puis remplace le pire cas par la mesure.
 *
 * Simulé par défaut. Un vrai appel exige `--reel` ET `--plafond <dollars>`.
 */

import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { judgeRubricSchema, plainLanguageRevisionSchema } from "@bookforge/shared";
import type { LlmGateway } from "@bookforge/llm";
import { compilePrompt, loadTemplates } from "@bookforge/prompts";
import { measureReadability, runJudge, type JudgeInfo } from "@bookforge/tribunal";
import { JUDGE_SEEDS } from "@bookforge/db/seed";
import {
  chargerEssai,
  CLES_PASSAGES,
  NOMS_PASSAGES,
  type ClePassage,
} from "../lib/essai/description";
import { controleInspiration, controleTitre, type Controle } from "../lib/essai/controles";
import { Budget, EFFORT_REECRITURE, PasserelleBornee } from "../lib/essai/plafond";
import { rendrePage, type AvisJuge, type PassagePage } from "../lib/essai/page";
import { creerPasserelleSimulee } from "../lib/essai/simule";

/** Les juges de clarté de l'essai (clés des seeds). */
export const JUGES_ESSAI = ["J1-enfant", "J2-anti-jargon", "J6-ennui"] as const;

export interface EssaiOptions {
  dossier: string;
  reel: boolean;
  /** Plafond en dollars. Obligatoire avec `reel`. */
  plafond?: number;
  /** Dossier parent des sorties (défaut : `<dossier>/sorties`). */
  sortieBase?: string;
  gateway?: LlmGateway;
  now?: () => Date;
  write?: (ligne: string) => void;
}

export interface EssaiResultat {
  code: number;
  sortie?: string;
  /** Vrai si le plafond a interrompu l'essai. */
  arrete: boolean;
  depense: number;
  controles: Controle[];
}

export function jugesDuTribunal(): JudgeInfo[] {
  return JUGES_ESSAI.map((cle) => {
    const seed = JUDGE_SEEDS.find((s) => s.key === cle && s.language === "fr");
    if (!seed) throw new Error(`Juge introuvable dans les seeds : ${cle}`);
    return {
      key: seed.key,
      language: seed.language,
      name: seed.name,
      rubric: judgeRubricSchema.parse(seed.rubric),
      blocking: seed.blocking,
    };
  });
}

const messageErreur = (e: unknown): string => (e instanceof Error ? e.message : String(e));

const mots = (t: string): number => t.split(/\s+/).filter(Boolean).length;

/** Horodatage sûr pour un nom de dossier : 2026-12-19-214800. */
function horodatage(d: Date): string {
  return d
    .toISOString()
    .replace(/\.\d+Z$/, "")
    .replace("T", "-")
    .replace(/[:]/g, "");
}

export async function runEssai(options: EssaiOptions): Promise<EssaiResultat> {
  const write = options.write ?? ((l: string) => process.stdout.write(`${l}\n`));
  const vide = { arrete: false, depense: 0, controles: [] as Controle[] };

  if (options.reel && options.plafond === undefined) {
    write("  Refus : un vrai appel exige --reel ET un plafond en dollars (--plafond 2).");
    write("  Rien n'a été lancé, rien n'a été dépensé.");
    return { code: 1, ...vide };
  }
  let budget: Budget;
  try {
    budget = new Budget(options.plafond);
  } catch (error) {
    write(`  Refus : ${error instanceof Error ? error.message : String(error)}`);
    write("  Rien n'a été lancé, rien n'a été dépensé.");
    return { code: 1, ...vide };
  }

  let essai;
  try {
    essai = chargerEssai(resolve(options.dossier));
  } catch (error) {
    write(`  ${error instanceof Error ? error.message : String(error)}`);
    return { code: 1, ...vide };
  }
  const { description, originaux } = essai;

  const modele = loadTemplates().find((t) => t.key === "W3-simplificateur-radical");
  if (!modele) {
    write("  Gabarit W3-simplificateur-radical introuvable dans packages/prompts.");
    return { code: 1, ...vide };
  }

  const juges = jugesDuTribunal();
  let interieure = options.gateway;
  if (interieure === undefined) {
    if (options.reel) {
      const { creerPasserelleReelle } = await import("../lib/essai/passerelle-reelle");
      interieure = await creerPasserelleReelle();
      write("  Mode RÉEL : chaque appel consomme du quota ou de l'argent.");
    } else {
      interieure = creerPasserelleSimulee(juges);
      write("  Mode SIMULÉ : aucun appel payant. Pour de vrai : --reel --plafond <dollars>.");
    }
  }
  const gateway = new PasserelleBornee(interieure, budget);

  const reecrits: Partial<Record<ClePassage, string>> = {};
  const avis: AvisJuge[] = [];
  const limites: string[] = [
    "Banque d'analogies : non fournie (aucune n'existe pour cet essai) ; le modèle invente ses analogies.",
    "Verdicts : seuls les trois juges de clarté (J1, J2, J6) ont lu le passage, pas le tribunal complet.",
    "Effort des juges : non borné, car l'appel de jugement du tribunal ne permet pas de le fixer.",
  ];
  let arret: string | undefined;
  let incomplet = false;

  /** Note l'arrêt dû au plafond, une seule fois. Vrai si l'essai doit s'arrêter. */
  const verifierArret = (): boolean => {
    if (arret === undefined && gateway.arret !== undefined) {
      arret =
        `plafond de ${budget.plafond?.toFixed(2)} $ : appel « ${gateway.arret.appel} » non lancé ` +
        `(déjà dépensé ${gateway.arret.depense.toFixed(4)} $, pire cas de l'appel ` +
        `${gateway.arret.pireCas.toFixed(4)} $). Les textes déjà faits sont gardés ; le reste est « non fait ».`;
      write(`  ARRÊT : ${arret}`);
    }
    return arret !== undefined;
  };
  const arreterQuota = (qui: string): void => {
    arret = `quota épuisé chez ${qui} : la fenêtre est fermée, reprends plus tard. Aucun autre appel n'est lancé.`;
    write(`  ARRÊT : ${arret}`);
  };

  const jugerUn = async (
    juge: JudgeInfo,
    portee: string,
    texte: string,
    type: "book" | "chapter_version",
  ): Promise<AvisJuge & { charges: Charge[] }> => {
    let sortie: Awaited<ReturnType<typeof runJudge>>;
    try {
      sortie = await runJudge(gateway, {
        judge: juge,
        target: {
          targetType: type,
          targetId: `essai:${portee}`,
          text: texte,
          readingContract: `${description.sujet} Lecteur : ${description.lecteur}`,
        },
        meta: { stepKey: `essai:${juge.key}:${type}` },
      });
    } catch (erreur) {
      // Une exception de la passerelle ne doit ni perdre la page ni cacher la dépense.
      incomplet = true;
      return {
        juge: juge.name,
        portee,
        etat: "non fait",
        reproches: [],
        raison: `Le juge n'a pas rendu de verdict : ${messageErreur(erreur)}.`,
        charges: [],
      };
    }
    if (!sortie.ok || sortie.payload === undefined) {
      if (!verifierArret() && sortie.failureKind === "quota_exhausted") arreterQuota(juge.name);
      else if (arret === undefined) incomplet = true;
      return {
        juge: juge.name,
        portee,
        etat: "non fait",
        reproches: [],
        raison: `Le juge n'a pas rendu de verdict : ${sortie.failure ?? "raison inconnue"}.`,
        charges: [],
      };
    }
    write(`  Jugé : ${juge.key} sur ${portee} — ${sortie.score ?? "?"}/10.`);
    const charges: Charge[] = sortie.payload.charges.map((c) => ({
      citation: c.quote,
      explication: c.explanation,
      grave: c.severity === "majeur",
    }));
    return {
      juge: juge.name,
      portee,
      etat: "fait",
      note: sortie.score,
      resume: sortie.payload.summary,
      reproches: charges.map((c) => ({ citation: c.citation, explication: c.explication })),
      charges,
    };
  };

  /* --- 1. Les juges lisent d'abord l'ORIGINAL --- */
  const verdictsParPassage: Record<ClePassage, { juge: string; charges: Charge[] }[]> = {
    introduction: [],
    chapitre1: [],
    milieu: [],
  };
  for (const cle of CLES_PASSAGES) {
    const portee = `avant réécriture — ${NOMS_PASSAGES[cle]}`;
    for (const juge of juges) {
      if (arret !== undefined) {
        avis.push({
          juge: juge.name,
          portee,
          etat: "non fait",
          reproches: [],
          raison: "Essai arrêté avant cet appel.",
        });
        continue;
      }
      const { charges, ...a } = await jugerUn(juge, portee, originaux[cle], "chapter_version");
      avis.push(a);
      if (a.etat === "fait") verdictsParPassage[cle].push({ juge: juge.name, charges });
    }
  }

  /* --- 2. Réécriture avec la vraie consigne W3 et les vrais verdicts --- */
  for (const cle of CLES_PASSAGES) {
    if (arret !== undefined) break;
    const original = originaux[cle];
    const p = description.passages[cle];
    const verdicts = verdictsParPassage[cle];
    if (verdicts.length < juges.length) {
      limites.push(
        `${NOMS_PASSAGES[cle]} : ${verdicts.length} verdict(s) sur ${juges.length} fournis à la réécriture.`,
      );
    }
    const compile = compilePrompt(modele, {
      values: {
        identityCard:
          `Titre : ${description.titre}\nSujet : ${description.sujet}\n` +
          `Lecteur visé : ${description.lecteur}\nPlace du passage : ${p.place}\nIdée du passage : ${p.idee}`,
        styleGuide: description.style,
        chapterText: original,
        wordCountBefore: mots(original),
        verdicts: texteVerdicts(verdicts),
        readability: JSON.stringify(
          measureReadability({
            content: original,
            chapterPosition: cle === "introduction" ? 0 : 1,
          }),
          null,
          2,
        ),
        analogies: "Aucune banque d'analogies : invente-les, simples et concrètes.",
        forbidden: "Ne change jamais le titre. Ne cite jamais un livre ou un auteur d'inspiration.",
      },
    });
    if (compile.unresolved.length > 0) {
      write(`  Consigne W3 non résolue (${compile.unresolved.join(", ")}) : essai interrompu.`);
      return { code: 1, ...vide };
    }
    let res: Awaited<ReturnType<typeof gateway.run<{ content: string }>>>;
    try {
      res = await gateway.run<{ content: string }>({
        promptKey: modele.key,
        compiled: compile.content,
        model: modele.model,
        outputSchema: plainLanguageRevisionSchema,
        meta: { stepKey: `essai:${cle}`, context: `Essai — réécriture de ${NOMS_PASSAGES[cle]}` },
        priority: "interactive",
        effort: EFFORT_REECRITURE,
      });
    } catch (erreur) {
      write(`  Réécriture de « ${NOMS_PASSAGES[cle]} » en exception : ${messageErreur(erreur)}`);
      limites.push(
        `${NOMS_PASSAGES[cle]} : exception de la passerelle (${messageErreur(erreur)}).`,
      );
      incomplet = true;
      continue;
    }
    if (!res.ok) {
      if (verifierArret()) continue;
      write(`  Réécriture de « ${NOMS_PASSAGES[cle]} » refusée : ${res.failure.message}`);
      if (res.failure.kind === "quota_exhausted") arreterQuota("la réécriture");
      else incomplet = true;
      continue;
    }
    reecrits[cle] = res.data.content;
    write(`  Réécrit : ${NOMS_PASSAGES[cle]}.`);
  }

  /* --- 3. Les juges lisent le texte réécrit : l'ensemble, puis le milieu SEUL --- */
  const toutFait = CLES_PASSAGES.every((c) => reecrits[c] !== undefined);
  const ensemble = CLES_PASSAGES.map((c) => reecrits[c] ?? "").join("\n\n");
  const cibles: { portee: string; type: "book" | "chapter_version"; texte: string | undefined }[] =
    [
      {
        portee: "les trois passages ensemble",
        type: "book",
        texte: toutFait ? ensemble : undefined,
      },
      { portee: "chapitre du milieu, seul", type: "chapter_version", texte: reecrits.milieu },
    ];
  for (const cible of cibles) {
    for (const juge of juges) {
      if (cible.texte === undefined || arret !== undefined) {
        avis.push({
          juge: juge.name,
          portee: cible.portee,
          etat: "non fait",
          reproches: [],
          raison:
            arret !== undefined
              ? "Essai arrêté avant cet appel."
              : "Texte à juger absent (réécriture non faite).",
        });
        continue;
      }
      const { charges: _charges, ...a } = await jugerUn(
        juge,
        cible.portee,
        cible.texte,
        cible.type,
      );
      avis.push(a);
    }
  }

  /* --- 4. Contrôles mécaniques --- */
  const controles: Controle[] = [];
  for (const cle of CLES_PASSAGES) {
    const nom = NOMS_PASSAGES[cle];
    controles.push(
      controleTitre(`Titre inchangé — ${nom}`, originaux[cle], reecrits[cle], description.titre),
      controleInspiration(
        `Aucune inspiration citée — ${nom}`,
        reecrits[cle],
        description.inspiration,
      ),
    );
  }
  for (const a of avis.filter((x) => x.etat === "non fait")) {
    controles.push({
      nom: `Jugement — ${a.juge} (${a.portee})`,
      etat: "non fait",
      detail: a.raison ?? "",
    });
  }

  /* --- 5. Sortie, dans un NOUVEAU dossier daté --- */
  const date = (options.now ?? (() => new Date()))();
  const base = resolve(options.sortieBase ?? join(options.dossier, "sorties"));
  let sortie = join(base, `essai-${horodatage(date)}`);
  for (let n = 2; existsSync(sortie); n += 1) {
    sortie = join(base, `essai-${horodatage(date)}-${n}`);
  }
  mkdirSync(sortie, { recursive: true });
  const passages: PassagePage[] = CLES_PASSAGES.map((cle) => ({
    nom: NOMS_PASSAGES[cle],
    place: description.passages[cle].place,
    idee: description.passages[cle].idee,
    avant: originaux[cle],
    apres: reecrits[cle],
  }));
  for (const cle of CLES_PASSAGES) {
    const texte = reecrits[cle];
    if (texte !== undefined) writeFileSync(join(sortie, `${cle}.apres.md`), texte, "utf8");
  }
  writeFileSync(
    join(sortie, "essai.html"),
    rendrePage({
      titre: description.titre,
      simule: !options.reel,
      date: date.toISOString().slice(0, 10),
      passages,
      avis,
      controles,
      depense: budget.depense,
      plafond: budget.plafond,
      arret,
      depenseEstimee: budget.estimee,
      limites,
    }),
    "utf8",
  );
  write(`  Page : ${join(sortie, "essai.html")}`);
  write(
    `  Dépense ${budget.estimee ? "estimée" : "mesurée"} : ${budget.depense.toFixed(4)} $` +
      (budget.estimee
        ? ` (dont ${budget.dontEstime.toFixed(4)} $ au pire cas, faute de mesure).`
        : "."),
  );
  if (!options.reel) write("  Simulé, rien n'est prouvé : aucun modèle n'a été appelé.");
  for (const c of controles.filter((x) => x.etat !== "reussi")) {
    write(`  ${c.etat === "echec" ? "ÉCHEC" : "non fait"} — ${c.nom} : ${c.detail}`);
  }

  const echec = controles.some((c) => c.etat === "echec");
  return {
    code: echec || arret !== undefined || incomplet ? 1 : 0,
    sortie,
    arrete: arret !== undefined,
    depense: budget.depense,
    controles,
  };
}

interface Charge {
  citation: string;
  explication: string;
  grave: boolean;
}

/** Au plus trois reproches par juge, les « majeur » d'abord (comme `chargesDesVerdicts`). */
function texteVerdicts(verdicts: readonly { juge: string; charges: Charge[] }[]): string {
  if (verdicts.length === 0) {
    return "Aucun verdict de juge n'a pu être fourni pour ce passage : repère toi-même les phrases qui coincent.";
  }
  return verdicts
    .map(({ juge, charges }) => {
      const gardees = [...charges].sort((a, b) => Number(b.grave) - Number(a.grave)).slice(0, 3);
      const lignes = gardees.map((c) => `  - « ${c.citation} » — ${c.explication}`);
      return `${juge} :\n${lignes.length > 0 ? lignes.join("\n") : "  (aucun reproche)"}`;
    })
    .join("\n");
}
