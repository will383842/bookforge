/**
 * `etatPourDecision` : l'état d'un livre RECALCULÉ depuis la base (3.3-b b1, D-203 §2 et §3 point 3).
 *
 * C'est lui, et jamais la branche de lecture, que `versCommandeMoteur` compare à une demande :
 * une réponse « accord » ou « refaire ce chapitre » qui porte l'empreinte d'un texte que le livre a
 * quitté est refusée (`empreintePerimee`).
 *
 * Il sert à TRANCHER une commande, pas à être publié : la dépense n'est pas ventilée par étape ni
 * par compte (seuls le total et les langues comptent ici) et les défauts du rapport qualité ne sont
 * pas relus (liste vide : une décision sur un défaut est donc refusée comme périmée). La
 * publication (b2) complète ces champs ; les EMPREINTES, elles, viennent d'ici et d'ici seulement :
 *   - chapitre : SHA-256 du texte (NFC) de sa version courante, `null` sans texte ;
 *   - sommaire : promesse = SHA-256 {titre, sous-titre, promesse} ; sommaire = SHA-256 de la liste
 *     {position, nature, titre} ; l'accord = SHA-256 des deux ;
 *   - début : le chapitre 1 ; livre fini : SHA-256 des empreintes des pièces, dans l'ordre.
 */
import type { PrismaClient } from "@bookforge/db";
import type { EtatLivre } from "@bookforge/shared";
import { depenseParLangue } from "../../../apps/worker/src/garde-depense";
import { portesFranchissables } from "../../../apps/worker/src/commands";
import { loadRun } from "../../../apps/worker/src/run";
import { POSITION_PREMIER_CHAPITRE } from "../../../apps/worker/src/persist";
import { plafondsLanguesDuRun } from "../../../apps/worker/src/plafond";
import { codeDeRaison } from "../ecrire-livre/raisons";
import { sha256 } from "./commun";

const NANO_PAR_CENTIME = 10_000_000n;
const PLAFOND_LANGUE_PAR_DEFAUT_CENTIMES = 2000;
const CENTIMES_PAR_USD = 100;

/** Le numéro du chapitre dans la console (1..n) ↔ `Chapter.position` (2..n+1) : une seule règle. */
export const numeroDuChapitre = (position: number): number =>
  position - POSITION_PREMIER_CHAPITRE + 1;
export const positionDuChapitre = (numero: number): number =>
  numero + POSITION_PREMIER_CHAPITRE - 1;

const empreinteTexte = (texte: string): string => sha256(texte.normalize("NFC"));

type EtatGeneral = EtatLivre["etat"];

/** Un run `paused_quota` : le code de la raison dit si le livre repart seul ou attend l'auteur. */
function etatDeLaPauseQuota(raison: string | null): EtatGeneral {
  switch (codeDeRaison(raison)) {
    case "credits":
      return "credits_epuises";
    case "plafond":
    case "plafond_absent":
      return "plafond_atteint";
    case "echeance_sans_relais":
    case "sauvegarde_impossible":
    case "fenetre_fermee":
    case "reserve_impossible":
    case "modele_sans_prix":
      return "arrete";
    default:
      // Échéance, demande en attente, ou raison sans code : un passage ou un relais continue.
      return "en_cours";
  }
}

export interface OptionsEtat {
  /**
   * Dans un passage d'écriture il n'existe qu'UN pilote par livre : un run « running » est donc
   * orphelin (passage tué net). Il se reprend et s'arrête comme après une panne, jamais refusé
   * comme « en cours ». Hors passage (publication), il reste « en cours ».
   */
  enPassage?: boolean;
}

export async function etatPourDecision(
  prisma: PrismaClient,
  livre: string,
  options: OptionsEtat = {},
): Promise<EtatLivre> {
  const book = await prisma.book.findUniqueOrThrow({
    where: { id: livre },
    include: { persona: { select: { penName: true } }, mold: { select: { key: true } } },
  });
  const run = await prisma.pipelineRun.findFirst({
    where: { bookId: livre },
    orderBy: { createdAt: "desc" },
    select: { id: true, status: true, pausedReason: true, maxCostUsd: true, costTokens: true },
  });

  // Les pièces du français, avec le texte de leur version courante.
  const pieces = await prisma.chapter.findMany({
    where: { bookId: livre, language: "fr" },
    orderBy: { position: "asc" },
    select: {
      position: true,
      kind: true,
      title: true,
      currentVersion: { select: { content: true, wordCount: true } },
    },
  });
  const empreintes = pieces.map((p) =>
    p.currentVersion === null ? null : empreinteTexte(p.currentVersion.content),
  );

  // L'accord attendu : la porte humaine franchissable du run en pause.
  let porte: string | undefined;
  if (run !== null && run.status === "paused_user") {
    const instantane = await loadRun(prisma, run.id);
    porte = portesFranchissables(instantane.plan, instantane.states)[0];
  }
  const brief = (book.launchBrief ?? null) as {
    promesse?: string;
    style?: { cle?: string };
    biographie?: { versionFiche?: string };
  } | null;
  const empreintePromesse = sha256(
    JSON.stringify({
      titre: book.title,
      sousTitre: book.subtitle,
      promesse: brief?.promesse ?? null,
    }),
  );
  const empreinteSommaire = sha256(
    JSON.stringify(pieces.map((p) => ({ position: p.position, kind: p.kind, title: p.title }))),
  );
  const premierChapitre = pieces.findIndex((p) => p.kind === "chapitre");
  const empreinteDebut = premierChapitre < 0 ? null : (empreintes[premierChapitre] ?? null);
  const termine = run?.status === "completed";
  const toutesPresentes = empreintes.length > 0 && empreintes.every((e) => e !== null);
  const empreinteLivre = termine && toutesPresentes ? sha256(empreintes.join("")) : null;

  let accordAttendu: EtatLivre["accordAttendu"] = null;
  if (porte === "CHECKPOINT-1") {
    accordAttendu = {
      accord: "sommaire",
      empreinte: sha256(`${empreintePromesse}${empreinteSommaire}`),
      parties: [
        {
          cle: "promesse",
          titre: "La promesse",
          chemin: "promesse.md",
          empreinte: empreintePromesse,
        },
        {
          cle: "sommaire",
          titre: "Le sommaire",
          chemin: "sommaire.md",
          empreinte: empreinteSommaire,
        },
      ],
    };
  } else if (porte === "CHECKPOINT-DEBUT" && empreinteDebut !== null) {
    accordAttendu = { accord: "debut", empreinte: empreinteDebut, parties: [] };
  } else if (porte === "CHECKPOINT-FINAL" && toutesPresentes) {
    accordAttendu = { accord: "livre_fini", empreinte: sha256(empreintes.join("")), parties: [] };
  }

  let etat: EtatGeneral;
  if (run === null) etat = "brouillon";
  else if (run.status === "running") etat = options.enPassage === true ? "en_panne" : "en_cours";
  else if (run.status === "completed") etat = "termine";
  else if (run.status === "failed") etat = "en_panne";
  else if (run.status === "cancelled") etat = "arrete";
  else if (run.status === "paused_quota") etat = etatDeLaPauseQuota(run.pausedReason);
  else etat = accordAttendu === null ? "arrete" : "a_toi_de_jouer";

  // Argent : français = plafond du run ; les autres langues = leur valeur stockée, sinon 20 $.
  const parLangueNano =
    run === null ? new Map<string, bigint>() : await depenseParLangue(prisma, livre);
  const centimes = (nano: bigint): number =>
    Number((nano + NANO_PAR_CENTIME - 1n) / NANO_PAR_CENTIME);
  const totalNano = [...parLangueNano.values()].reduce((s, v) => s + v, 0n);
  const plafondsLangues = plafondsLanguesDuRun(run?.costTokens);
  const codesLangues = book.locales.filter((l) => l !== "fr");
  const plafondFrancais = Math.round(Number(run?.maxCostUsd ?? 0) * CENTIMES_PAR_USD);
  const langues = codesLangues.map((code) => ({
    code,
    nom: code,
    etat: "pas_commencee" as const,
    titreTraduit: null,
    empreinteFrancaisTraduit: null,
    avancement: 0,
    depenseCentimes: centimes(parLangueNano.get(code) ?? 0n),
    plafondCentimes: plafondsLangues[code] ?? PLAFOND_LANGUE_PAR_DEFAUT_CENTIMES,
    estimationMiseAJourCentimes: null,
    ficheAmazon: null,
  }));
  const plafondTotal = plafondFrancais + langues.reduce((s, l) => s + l.plafondCentimes, 0);

  const iso = (d: Date): string => d.toISOString();
  const etatLivre = {
    version: 1,
    id: book.id,
    titre: book.title,
    sousTitre: book.subtitle,
    auteur: {
      nom: book.persona.penName,
      versionFiche: Number(brief?.biographie?.versionFiche ?? 0) || 0,
    },
    type: book.bookType ?? book.mold.key,
    style: brief?.style?.cle ?? "voix-de-l-auteur",
    creeLe: iso(book.createdAt),
    misAJourLe: iso(book.updatedAt),
    longueurVisee: book.targetWords,
    formatPapier: book.trimFormat ?? "6x9",
    etat,
    phraseEtat: "",
    derniereNouvelle: null,
    etapes: [],
    controles: [],
    chapitres: pieces.flatMap((p, i) =>
      p.kind === "chapitre"
        ? [
            {
              numero: numeroDuChapitre(p.position),
              titre: p.title,
              etat: empreintes[i] === null ? ("a_ecrire" as const) : ("pret" as const),
              empreinte: empreintes[i] ?? null,
              mots: p.currentVersion?.wordCount ?? 0,
              chemin: null,
            },
          ]
        : [],
    ),
    accordAttendu,
    defauts: [],
    empreinteLivre,
    depense: {
      totalCentimes: centimes(totalNano),
      plafondCentimes: plafondTotal,
      parEtape: [],
      parLangue: [
        { langue: "fr", centimes: centimes(parLangueNano.get("fr") ?? 0n) },
        ...langues.map((l) => ({ langue: l.code, centimes: l.depenseCentimes })),
      ],
      parCompte: [],
    },
    schemas: [],
    couverture: null,
    ficheAmazon: null,
    demandeImage: null,
    fichiersPublies: [],
    commandesTraitees: [],
    causePanne: null,
    langues,
  };
  return etatLivre as unknown as EtatLivre;
}
