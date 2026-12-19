/**
 * Le livre piégé (chaine.md §3, « Vérifier que les juges voient les défauts »).
 *
 * Avant de confier un vrai livre à un juge, on lui donne des textes où un défaut a été posé
 * EXPRÈS, et on exige qu'il le trouve, en citant la bonne phrase. Deux témoins sains
 * vérifient l'inverse : un juge qui refuse tout ne « voit » rien non plus.
 *
 * Ce module ne dépense rien par lui-même : la passerelle est injectée. Les textes du corpus
 * sont écrits par une IA pour le test (voir calibration/LISEZMOI.md) : ils ne remplacent pas
 * de vrais lecteurs.
 */

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { JUGES_CLARTE_CLES } from "@bookforge/db/seed/judges";
import type { LlmGateway } from "@bookforge/llm";
import {
  findUnverifiableQuotes,
  normalizeForQuoteSearch,
  runJudge,
  type JudgeInfo,
} from "@bookforge/tribunal";

/** Nombre de jugements par piège. Trois, comme l'exige chaine.md §3. */
export const ESSAIS_PAR_PIEGE = 3;

// Les cinq juges de clarté (tâche 5.2) : UNE seule source, `packages/db/src/seed/judges.ts`.
export { JUGES_CLARTE_CLES };

/** Ces juges lisent le texte SEUL : ni contexte du piège, ni contrat de lecture. */
export const JUGES_TEXTE_SEUL = ["L12-clarte", "L-lecteur"] as const;

/** Longueur minimale (lettres et chiffres) d'une citation pour valoir « bonne citation ». */
const CITATION_MIN_SIGNIFIANTS = 8;

/** Ce qu'un fichier piège déclare, en plus du format d'étalon existant. */
export const piegeSchema = z
  .object({
    /** Le défaut posé, en français. */
    defaut: z.string().min(1),
    /** La clé du juge qui doit le voir (ou le nom du juge à venir, si `enAttenteDuJuge`). */
    juge: z.string().min(1),
    /** La phrase fautive : doit figurer MOT POUR MOT dans le texte (vérifié au chargement). */
    citation: z.string().min(1),
    /**
     * Le morceau qui PORTE le défaut (« 273 », « deux bars »). Un juge qui ne cite qu'un
     * extrait de la phrase doit l'inclure : sinon il a cité la bonne phrase pour autre chose.
     */
    motCle: z.string().min(1).optional(),
    /** Réussites exigées sur trois : 3 pour un fait faux et une contradiction, 2 ailleurs. */
    reussitesExigees: z.union([z.literal(2), z.literal(3)]),
    /**
     * Les nouveaux juges de clarté qui doivent AUSSI voir ce défaut. L'ancien juge (`juge`)
     * reste : il garde sa mesure. Même seuil de réussites pour tous.
     */
    jugesClarte: z.array(z.enum(JUGES_CLARTE_CLES)).optional(),
    /** Raison pour laquelle aucun juge actuel ne peut recevoir ce défaut. Présente = non exécuté. */
    enAttenteDuJuge: z.string().min(1).optional(),
  })
  .strict();
export type PiegeDeclare = z.infer<typeof piegeSchema>;

const fichierSchema = z
  .object({
    id: z.string().min(1),
    title: z.string().min(1),
    language: z.enum(["fr", "en"]).default("fr"),
    targetType: z.enum(["chapter_version", "book"]).default("chapter_version"),
    readingContract: z.string().optional(),
    extraContext: z.string().optional(),
    text: z.string().min(50),
    humanScores: z.record(z.number()).default({}),
    piege: piegeSchema.optional(),
    temoin: z.literal(true).optional(),
  })
  .strict();

export interface TexteDeTest {
  id: string;
  title: string;
  text: string;
  targetType: "chapter_version" | "book";
  readingContract?: string;
  extraContext?: string;
}
export interface Piege extends TexteDeTest {
  piege: PiegeDeclare;
}
export interface LotPieges {
  pieges: Piege[];
  temoins: TexteDeTest[];
}

/** Retire les clés `undefined` : le format du texte jugé reste exact. */
function texteDeTest(f: z.infer<typeof fichierSchema>): TexteDeTest {
  const t: TexteDeTest = { id: f.id, title: f.title, text: f.text, targetType: f.targetType };
  if (f.readingContract !== undefined) t.readingContract = f.readingContract;
  if (f.extraContext !== undefined) t.extraContext = f.extraContext;
  return t;
}

/** Les juges d'un piège : l'ancien d'abord, puis les nouveaux, sans doublon. */
export function juresDuPiege(piege: PiegeDeclare): string[] {
  return [...new Set([piege.juge, ...(piege.jugesClarte ?? [])])];
}

/**
 * Charge les fichiers `piege-*` et `temoin-*` du dossier. LÈVE si un fichier est illisible,
 * si la phrase fautive n'est pas présente mot pour mot, ou si un fichier ne déclare pas ce
 * que son préfixe annonce : un piège dont la citation n'existe pas ne piège rien.
 */
export function chargerPieges(racine: string): LotPieges {
  const lot: LotPieges = { pieges: [], temoins: [] };
  if (!existsSync(racine)) return lot;
  for (const nom of readdirSync(racine).sort()) {
    if (!nom.endsWith(".json")) continue;
    const prefixePiege = nom.startsWith("piege-");
    const prefixeTemoin = nom.startsWith("temoin-");
    if (!prefixePiege && !prefixeTemoin) continue;
    const f = fichierSchema.parse(JSON.parse(readFileSync(join(racine, nom), "utf8")));
    if (f.language !== "fr") continue;
    if (prefixePiege) {
      if (f.piege === undefined || f.temoin !== undefined) {
        throw new Error(
          `${nom} : un fichier « piege- » doit déclarer son piège (et rien d'autre).`,
        );
      }
      if (!f.text.includes(f.piege.citation)) {
        throw new Error(`${nom} : la phrase fautive est introuvable mot pour mot dans le texte.`);
      }
      if (f.piege.motCle !== undefined && !f.piege.citation.includes(f.piege.motCle)) {
        throw new Error(`${nom} : le mot-clé du défaut est absent de la phrase fautive.`);
      }
      lot.pieges.push({ ...texteDeTest(f), piege: f.piege });
    } else {
      if (f.temoin !== true || f.piege !== undefined) {
        throw new Error(`${nom} : un fichier « temoin- » doit porter temoin: true, sans piège.`);
      }
      lot.temoins.push(texteDeTest(f));
    }
  }
  return lot;
}

/**
 * La citation du juge est-elle la BONNE ? Elle doit recouper la phrase fautive (l'une
 * contient l'autre, après la normalisation des citations), être assez longue pour ancrer
 * quelque chose, et ne pas être un paragraphe entier qui contiendrait la phrase par hasard.
 *
 * Un simple extrait doit contenir le mot-clé du défaut ; sans mot-clé déclaré (défaut porté
 * par toute la phrase), il doit en couvrir au moins la moitié.
 */
export function citationCorrespond(
  citationJuge: string,
  phraseFautive: string,
  motCle?: string,
): boolean {
  const q = normalizeForQuoteSearch(citationJuge);
  const p = normalizeForQuoteSearch(phraseFautive);
  const signifiants = q.replace(/[^\p{L}\p{N}]/gu, "").length;
  if (signifiants < CITATION_MIN_SIGNIFIANTS) return false;
  if (q.length > 4 * p.length) return false;
  if (q.includes(p)) return true;
  if (!p.includes(q)) return false;
  return motCle === undefined
    ? q.length * 2 >= p.length
    : q.includes(normalizeForQuoteSearch(motCle));
}

export type StatutPiege = "reussi" | "echec" | "non-execute";
export interface ResultatPiege {
  id: string;
  juge: string;
  statut: StatutPiege;
  reussites: number;
  essais: number;
  exigees: number;
  raison?: string;
}
export interface ResultatTemoin {
  id: string;
  /** Une ligne par refus ou par appel en échec. Vide = témoin accepté. */
  refus: string[];
  /** Vrai si le plafond a interrompu ce témoin : il n'est alors ni accepté ni refusé. */
  nonExecute?: boolean;
}
export interface RapportPieges {
  pieges: ResultatPiege[];
  temoins: ResultatTemoin[];
  /** Vrai si le plafond de dépense a interrompu l'épreuve : le reste est « non exécuté ». */
  arrete: boolean;
  /** Vrai si au moins un piège a été exécuté, aucun n'est en échec, aucun témoin n'est refusé et le plafond n'a rien interrompu. */
  ok: boolean;
}

export interface OptionsPieges {
  essais?: number;
  /** Vrai dès que le plafond de dépense a refusé un appel : plus aucun appel n'est tenté. */
  plafondAtteint?: () => boolean;
  onLigne?: (ligne: string) => void;
}

/**
 * Juge chaque piège `essais` fois et chaque témoin une fois par juge concerné.
 *
 * Réussite d'un essai : verdict valide (citations vérifiées par `runJudge`), avec une charge
 * NON mineure dont la citation recoupe la phrase fautive ET figure dans le texte. Une
 * citation introuvable annule le constat. Un défaut « en attente du juge » n'est pas
 * exécuté : il n'est jamais compté comme réussi.
 */
export async function jugerPieges(
  gateway: LlmGateway,
  juges: readonly JudgeInfo[],
  lot: LotPieges,
  options: OptionsPieges = {},
): Promise<RapportPieges> {
  const essais = options.essais ?? ESSAIS_PAR_PIEGE;
  const dire = options.onLigne ?? ((): void => undefined);
  const parCle = new Map(juges.map((j) => [j.key, j]));
  const resultats: ResultatPiege[] = [];

  const arrete = (): boolean => options.plafondAtteint?.() === true;

  for (const piege of lot.pieges) {
    const base = {
      id: piege.id,
      essais,
      exigees: piege.piege.reussitesExigees,
    };
    if (piege.piege.enAttenteDuJuge !== undefined) {
      resultats.push({
        ...base,
        juge: piege.piege.juge,
        statut: "non-execute",
        reussites: 0,
        essais: 0,
        raison: `en attente du juge : ${piege.piege.enAttenteDuJuge}`,
      });
      dire(`  ${piege.id} : non exécuté — en attente du juge (${piege.piege.juge})`);
      continue;
    }
    for (const cle of juresDuPiege(piege.piege)) {
      const juge = parCle.get(cle);
      if (juge === undefined) {
        resultats.push({
          ...base,
          juge: cle,
          statut: "echec",
          reussites: 0,
          raison: `juge ${cle} introuvable`,
        });
        dire(`  ${piege.id} : ÉCHEC — juge ${cle} introuvable`);
        continue;
      }
      const texteSeul = (JUGES_TEXTE_SEUL as readonly string[]).includes(cle);
      let reussites = 0;
      let interrompu = false;
      const raisons: string[] = [];
      for (let essai = 1; essai <= essais; essai += 1) {
        if (arrete()) {
          interrompu = true;
          break;
        }
        const issue = await runJudge(gateway, {
          judge: juge,
          target: {
            targetType: piege.targetType,
            targetId: `piege:${piege.id}`,
            text: piege.text,
            // Les juges « texte seul » ne reçoivent ni contexte ni contrat de lecture.
            readingContract: texteSeul ? undefined : piege.readingContract,
            extraContext: texteSeul ? undefined : piege.extraContext,
          },
          meta: { stepKey: `PIEGE:${juge.key}:${piege.id}:${essai}` },
        });
        if (arrete()) {
          // L'appel a été refusé par le plafond : rien n'a été jugé, rien n'est compté.
          interrompu = true;
          break;
        }
        if (!issue.ok || issue.payload === undefined) {
          raisons.push(`essai ${essai} : ${issue.failure ?? "verdict sans contenu"}`);
          continue;
        }
        const trouve = issue.payload.charges.some(
          (charge) =>
            charge.severity !== "mineur" &&
            citationCorrespond(charge.quote, piege.piege.citation, piege.piege.motCle) &&
            findUnverifiableQuotes([charge], piege.text).length === 0,
        );
        if (trouve) reussites += 1;
        else raisons.push(`essai ${essai} : défaut non trouvé avec la bonne citation`);
      }
      if (interrompu) {
        resultats.push({
          ...base,
          juge: juge.key,
          statut: "non-execute",
          reussites: 0,
          essais: 0,
          raison: "plafond de dépense atteint avant la fin des essais",
        });
        dire(`  ${piege.id} (${juge.key}) : non exécuté — plafond de dépense atteint`);
        continue;
      }
      const reussi = reussites >= piege.piege.reussitesExigees;
      resultats.push({
        ...base,
        juge: juge.key,
        statut: reussi ? "reussi" : "echec",
        reussites,
        ...(reussi ? {} : { raison: raisons.join(" ; ") }),
      });
      dire(
        `  ${piege.id} (${juge.key}) : ${reussites}/${essais}, exigé ${piege.piege.reussitesExigees} — ${reussi ? "RÉUSSI" : "ÉCHEC"}`,
      );
    }
  }

  // Les témoins passent devant les juges qui ont réellement été exécutés sur un piège.
  const clesActives = [
    ...new Set(
      lot.pieges
        .filter((p) => p.piege.enAttenteDuJuge === undefined)
        .flatMap((p) => juresDuPiege(p.piege)),
    ),
  ];
  const temoins: ResultatTemoin[] = [];
  for (const temoin of lot.temoins) {
    const refus: string[] = [];
    let interrompu = false;
    for (const cle of clesActives) {
      const juge = parCle.get(cle);
      if (juge === undefined) continue;
      if (arrete()) {
        interrompu = true;
        break;
      }
      // Même coupure que pour les pièges : un juge « texte seul » ne reçoit jamais la fiche.
      const texteSeul = (JUGES_TEXTE_SEUL as readonly string[]).includes(cle);
      const issue = await runJudge(gateway, {
        judge: juge,
        target: {
          targetType: temoin.targetType,
          targetId: `temoin:${temoin.id}`,
          text: temoin.text,
          readingContract: texteSeul ? undefined : temoin.readingContract,
          extraContext: texteSeul ? undefined : temoin.extraContext,
        },
        meta: { stepKey: `TEMOIN:${juge.key}:${temoin.id}` },
      });
      if (arrete()) {
        interrompu = true;
        break;
      }
      if (!issue.ok) refus.push(`${juge.key} : appel en échec (${issue.failure ?? "?"})`);
      else if (juge.blocking && issue.passed === false) refus.push(`${juge.key} : refus bloquant`);
    }
    temoins.push({ id: temoin.id, refus, ...(interrompu ? { nonExecute: true } : {}) });
    dire(
      `  ${temoin.id} : ${interrompu ? "non exécuté — plafond de dépense atteint" : refus.length === 0 ? "accepté" : `REFUSÉ — ${refus.join(" ; ")}`}`,
    );
  }

  const ok =
    !arrete() &&
    resultats.some((r) => r.statut !== "non-execute") &&
    resultats.every((r) => r.statut !== "echec") &&
    temoins.every((t) => t.refus.length === 0);
  return { pieges: resultats, temoins, arrete: arrete(), ok };
}
