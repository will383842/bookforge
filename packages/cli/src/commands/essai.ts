/**
 * `bookforge essai <dossier>` — voir si BookForge écrit clairement AVANT d'écrire un livre.
 *
 * Réécrit l'introduction, le chapitre 1 et un chapitre du milieu avec la VRAIE consigne du
 * dépôt (gabarit W3, compilé tel quel, aucune copie), puis les fait juger par les vrais
 * juges de clarté (J1, J2, J6). Le chapitre du milieu est aussi jugé SEUL. Sortie dans un
 * nouveau dossier daté : les originaux ne sont jamais touchés.
 *
 * Simulé par défaut. Un vrai appel exige `--reel` ET `--plafond <dollars>`.
 */

import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { judgeRubricSchema, plainLanguageRevisionSchema } from "@bookforge/shared";
import type { LlmGateway } from "@bookforge/llm";
import { compilePrompt, loadTemplates } from "@bookforge/prompts";
import { runJudge, type JudgeInfo } from "@bookforge/tribunal";
import { JUDGE_SEEDS } from "@bookforge/db/seed";
import {
  chargerEssai,
  CLES_PASSAGES,
  NOMS_PASSAGES,
  type ClePassage,
} from "../lib/essai/description";
import { controleInspiration, controleTitre, type Controle } from "../lib/essai/controles";
import { Budget, estimerCout } from "../lib/essai/plafond";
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

function jugesDuTribunal(): JudgeInfo[] {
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

  if (options.reel && (options.plafond === undefined || !(options.plafond > 0))) {
    write("  Refus : un vrai appel exige --reel ET un plafond en dollars (--plafond 2).");
    write("  Rien n'a été lancé, rien n'a été dépensé.");
    return { code: 1, ...vide };
  }
  if (options.plafond !== undefined && !(options.plafond > 0)) {
    write("  Refus : le plafond doit être un nombre de dollars supérieur à zéro.");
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
  let gateway = options.gateway;
  if (gateway === undefined) {
    if (options.reel) {
      const { creerPasserelleReelle } = await import("../lib/essai/passerelle-reelle");
      gateway = await creerPasserelleReelle();
      write("  Mode RÉEL : chaque appel consomme du quota ou de l'argent.");
    } else {
      gateway = creerPasserelleSimulee(juges);
      write("  Mode SIMULÉ : aucun appel payant. Pour de vrai : --reel --plafond <dollars>.");
    }
  }

  const budget = new Budget(options.plafond);
  const reecrits: Partial<Record<ClePassage, string>> = {};
  const avis: AvisJuge[] = [];
  let arret: string | undefined;

  /** Vrai si l'appel peut partir ; sinon note l'arrêt (une seule fois). */
  const peutAppeler = (nom: string, estimation: number): boolean => {
    if (arret !== undefined) return false;
    if (budget.tient(estimation)) return true;
    arret =
      `plafond de ${budget.plafond?.toFixed(2)} $ atteint avant « ${nom} » ` +
      `(dépensé ${budget.depense.toFixed(4)} $, appel estimé ${estimation.toFixed(4)} $). ` +
      `Les textes déjà faits sont gardés ; le reste est « non fait ».`;
    write(`  ARRÊT : ${arret}`);
    return false;
  };

  /* --- 1. Réécriture avec la vraie consigne W3 --- */
  for (const cle of CLES_PASSAGES) {
    const original = originaux[cle];
    const p = description.passages[cle];
    const compile = compilePrompt(modele, {
      values: {
        identityCard:
          `Titre : ${description.titre}\nSujet : ${description.sujet}\n` +
          `Lecteur visé : ${description.lecteur}\nPlace du passage : ${p.place}\nIdée du passage : ${p.idee}`,
        styleGuide: description.style,
        chapterText: original,
        wordCountBefore: mots(original),
        verdicts: "Aucune phrase n'a été signalée : repère toi-même celles qui coincent.",
        readability: "Non mesurée dans l'essai.",
        analogies: "Aucune banque d'analogies : invente-les, simples et concrètes.",
        forbidden: "Ne change jamais le titre. Ne cite jamais un livre ou un auteur d'inspiration.",
      },
    });
    if (compile.unresolved.length > 0) {
      write(`  Consigne W3 non résolue (${compile.unresolved.join(", ")}) : essai interrompu.`);
      return { code: 1, ...vide };
    }
    const estimation = estimerCout(
      "sonnet",
      compile.content.length,
      Math.ceil((original.length / 3.5) * 1.3) + 400,
    );
    if (!peutAppeler(`réécriture — ${NOMS_PASSAGES[cle]}`, estimation)) continue;
    const res = await gateway.run<{ content: string }>({
      promptKey: modele.key,
      compiled: compile.content,
      model: modele.model,
      outputSchema: plainLanguageRevisionSchema,
      meta: { stepKey: `essai:${cle}`, context: `Essai — réécriture de ${NOMS_PASSAGES[cle]}` },
      priority: "interactive",
    });
    budget.ajouter(estimation);
    if (!res.ok) {
      write(`  Réécriture de « ${NOMS_PASSAGES[cle]} » refusée : ${res.failure.message}`);
      arret = `réécriture de « ${NOMS_PASSAGES[cle]} » en échec (${res.failure.kind}).`;
      continue;
    }
    reecrits[cle] = res.data.content;
    write(`  Réécrit : ${NOMS_PASSAGES[cle]}.`);
  }

  /* --- 2. Jugement : l'ensemble, puis le chapitre du milieu SEUL --- */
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
      if (cible.texte === undefined) {
        avis.push({
          juge: juge.name,
          portee: cible.portee,
          etat: "non fait",
          reproches: [],
          raison: "Texte à juger absent (réécriture non faite).",
        });
        continue;
      }
      const estimation = estimerCout("opus", cible.texte.length + 6000, 1800);
      if (!peutAppeler(`${juge.key} sur ${cible.portee}`, estimation)) {
        avis.push({
          juge: juge.name,
          portee: cible.portee,
          etat: "non fait",
          reproches: [],
          raison: "Plafond atteint avant cet appel.",
        });
        continue;
      }
      const sortie = await runJudge(gateway, {
        judge: juge,
        target: {
          targetType: cible.type,
          targetId: `essai:${cible.portee}`,
          text: cible.texte,
          readingContract: `${description.sujet} Lecteur : ${description.lecteur}`,
        },
        meta: { stepKey: `essai:${juge.key}:${cible.type}` },
      });
      budget.ajouter(estimation);
      if (!sortie.ok || sortie.payload === undefined) {
        avis.push({
          juge: juge.name,
          portee: cible.portee,
          etat: "non fait",
          reproches: [],
          raison: `Le juge n'a pas rendu de verdict : ${sortie.failure ?? "raison inconnue"}.`,
        });
        continue;
      }
      avis.push({
        juge: juge.name,
        portee: cible.portee,
        etat: "fait",
        note: sortie.score,
        resume: sortie.payload.summary,
        reproches: sortie.payload.charges.map((c) => ({
          citation: c.quote,
          explication: c.explanation,
        })),
      });
      write(`  Jugé : ${juge.key} sur ${cible.portee} — ${sortie.score ?? "?"}/10.`);
    }
  }

  /* --- 3. Contrôles mécaniques --- */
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

  /* --- 4. Sortie, dans un NOUVEAU dossier daté --- */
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
    }),
    "utf8",
  );
  write(`  Page : ${join(sortie, "essai.html")}`);
  write(`  Dépense estimée : ${budget.depense.toFixed(4)} $.`);
  for (const c of controles.filter((x) => x.etat !== "reussi")) {
    write(`  ${c.etat === "echec" ? "ÉCHEC" : "non fait"} — ${c.nom} : ${c.detail}`);
  }

  const echec = controles.some((c) => c.etat === "echec");
  return {
    code: echec || arret !== undefined ? 1 : 0,
    sortie,
    arrete: arret !== undefined,
    depense: budget.depense,
    controles,
  };
}
