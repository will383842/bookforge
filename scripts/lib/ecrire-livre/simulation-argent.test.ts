/**
 * SIMULATION PAR SUITES TIRÉES AU HASARD (PR 63, 2e passage, point 7).
 *
 * Principe : après une coupure, l'argent connu n'est jamais inférieur à l'argent dépensé. Ce test
 * tire 2 000 suites (graine fixe) d'événements : appel réservé, appel soldé (parfois pendant la copie
 * de la base), sauvegarde périodique, échec d'envoi, mort après l'envoi, marque refusée, relecture
 * impossible, archive récente illisible, coupure, fin propre, fin sans appel, reprise. Après CHAQUE
 * reprise, il vérifie : argent connu (base restaurée, provisions comprises) >= argent réel cumulé
 * (appel soldé : son coût ; appel en vol à la coupure : toute sa réserve).
 *
 * Les VRAIS morceaux tournent : le branchement `creerSauvegardeLivre`, la garde d'argent
 * `creerGardeDepense` (enveloppe de 6 $ comprise), `ouverturesAProvisionner`, `ajouterProvisions`, la
 * rotation et le choix de la reprise du dépôt. Seuls sont remplacés la base (une base en mémoire qui
 * comprend les requêtes de la garde) et le dump/la restauration (un instantané JSON de cette base).
 * Retirer le point 1 (marque avant l'envoi), 2 (base de l'enveloppe) ou 3 (une provision par archive
 * présente) fait rougir ce test.
 */
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ErreurGarde, decimalVersNano, nanoVersDecimal } from "@bookforge/llm";
import { DepotMemoire, backupId, type BackupOptions } from "@bookforge/db";
import {
  creerGardeDepense,
  depenseTotaleNano,
  type GardeDepenseAvecEnveloppe,
} from "../../../apps/worker/src/garde-depense";
import { creerSauvegardeLivre, type SauvegardeLivre } from "./sauvegarde-livre";

interface Ligne {
  id: string;
  runId: string;
  promptKey: string;
  stepKey: string | null;
  outcome: string;
  reserve: string;
  cout: string | null;
}
interface Instantane {
  livre: string;
  commit: string;
  passage: number;
  lignes: Ligne[];
  runs: { id: string; bookId: string }[];
}

/** Le pont entre les doubles de `@bookforge/db` (hissés) et le monde simulé du test. */
const pont = vi.hoisted(() => ({
  sauvegarder: null as
    | null
    | ((p: {
        livre: string;
        commit: string;
        passage: number;
        finale: boolean;
        options: { now?: Date };
      }) => Promise<{ fichier: string }>),
  restaurer: null as
    null | ((p: { fichier: string; livre: string }) => Promise<{ commit: string }>),
  verifier: null as null | ((fichier: string) => Promise<{ commit: string }>),
}));
vi.mock("@bookforge/db", async (importOriginal) => {
  const reel = await importOriginal<Record<string, unknown>>();
  return {
    ...reel,
    sauvegarderLivre: (p: Parameters<NonNullable<typeof pont.sauvegarder>>[0]) =>
      pont.sauvegarder!(p),
    restaurerLivreDepuisSauvegarde: (p: Parameters<NonNullable<typeof pont.restaurer>>[0]) =>
      pont.restaurer!(p),
    verifierArchiveLivre: (f: string) => pont.verifier!(f),
  };
});

const D = 1_000_000_000n;
const LIVRE = "livre-sim";
const RUN = "run-sim";
const COMMIT = "a".repeat(40);
const SUITES = 2_000;

/** Générateur à graine fixe (mulberry32). */
function hasard(graine: number): () => number {
  let a = graine >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Une base en mémoire qui comprend ce que la garde et la sauvegarde lui demandent. */
function creerBase() {
  const base = {
    lignes: new Map<string, Ligne>(),
    runs: [] as { id: string; bookId: string }[],
    livres: [] as { id: string }[],
    compteur: 0,
    vider() {
      base.lignes.clear();
      base.runs = [];
      base.livres = [];
    },
    neuf() {
      base.vider();
      base.livres = [{ id: LIVRE }];
      base.runs = [{ id: RUN, bookId: LIVRE }];
    },
  };
  const montant = (l: Ligne): string => l.cout ?? l.reserve;
  const prisma = {
    $queryRaw: async (chaines: TemplateStringsArray): Promise<unknown[]> => {
      const sql = chaines.join("?");
      if (sql.includes("FOR UPDATE")) return [];
      if (sql.includes("_prisma_migrations")) return [];
      if (sql.includes('AS "stepKey"')) {
        return [...base.lignes.values()].map((l) => ({
          stepKey: l.stepKey,
          language: null,
          montant: montant(l),
        }));
      }
      if (sql.includes('AS "id"')) {
        return [...base.lignes.values()].map((l) => ({ id: l.id, montant: montant(l) }));
      }
      throw new Error(`requête inconnue du faux client : ${sql.slice(0, 60)}`);
    },
    $transaction: async (fn: (tx: unknown) => Promise<unknown>): Promise<unknown> => fn(prisma),
    book: {
      findMany: async () => base.livres.map((l) => ({ ...l })),
      count: async () => base.livres.length,
    },
    pipelineRun: {
      findFirst: async (a: { where: { id?: string; bookId: string } }) => {
        const r = base.runs.find(
          (x) => x.bookId === a.where.bookId && (a.where.id === undefined || x.id === a.where.id),
        );
        return r === undefined ? null : { id: r.id, maxCostUsd: { toString: () => "1000.00" } };
      },
      findMany: async (a: { where: { bookId: string } }) =>
        base.runs.filter((x) => x.bookId === a.where.bookId).map((x) => ({ id: x.id })),
    },
    llmCall: {
      findFirst: async (a: { where: { promptKey: string; outcome: string } }) => {
        const l = [...base.lignes.values()].find(
          (x) => x.promptKey === a.where.promptKey && x.outcome === a.where.outcome,
        );
        return l === undefined ? null : { id: l.id };
      },
      count: async () => base.lignes.size,
      create: async (a: {
        data: {
          runId: string;
          promptKey: string;
          stepKey?: string | null;
          outcome: string;
          reservedUsd: string;
        };
      }) => {
        base.compteur += 1;
        const id = `c${base.compteur}`;
        base.lignes.set(id, {
          id,
          runId: a.data.runId,
          promptKey: a.data.promptKey,
          stepKey: a.data.stepKey ?? null,
          outcome: a.data.outcome,
          reserve: a.data.reservedUsd,
          cout: null,
        });
        return { id };
      },
      update: async (a: {
        where: { id: string };
        data: { outcome?: string; costUsd?: string };
      }) => {
        const l = base.lignes.get(a.where.id);
        if (l === undefined) throw new Error("ligne inconnue");
        if (a.data.outcome !== undefined) l.outcome = a.data.outcome;
        if (a.data.costUsd !== undefined) l.cout = a.data.costUsd;
        return { id: l.id };
      },
    },
  };
  return { base, prisma };
}

type Pannes = {
  envoi: number;
  mortApresEnvoi: number;
  marque: number;
  relecture: number;
  illisibles: Set<string>;
};

describe("simulation : argent connu >= argent dépensé après chaque reprise", () => {
  let tmp = "";
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-20T00:00:00Z"));
    tmp = await mkdtemp(join(tmpdir(), "bookforge-simulation-"));
  });
  afterAll(async () => {
    vi.useRealTimers();
    await rm(tmp, { recursive: true, force: true });
  });

  async function suite(graine: number): Promise<{ reprises: number }> {
    const rng = hasard(graine);
    const entier = (a: number, b: number): number => a + Math.floor(rng() * (b - a + 1));
    const { base, prisma } = creerBase();
    base.neuf();
    const pannes: Pannes = {
      envoi: 0,
      mortApresEnvoi: 0,
      marque: 0,
      relecture: 0,
      illisibles: new Set(),
    };
    // Horloge du dépôt strictement croissante : deux dépôts n'ont jamais la même date de création.
    let tic = 0;
    const brut = new DepotMemoire({ now: () => new Date(Date.now() + (tic += 1)) });
    const depot = new Proxy(brut, {
      get(cible, cle, recepteur) {
        if (cle === "deposer") {
          return async (...a: Parameters<DepotMemoire["deposer"]>) => {
            if (pannes.envoi > 0) {
              pannes.envoi -= 1;
              throw new Error("envoi coupé");
            }
            const r = await cible.deposer(...a);
            if (pannes.mortApresEnvoi > 0) {
              pannes.mortApresEnvoi -= 1;
              throw new Error("la machine meurt");
            }
            return r;
          };
        }
        if (cle === "marquerOuverture") {
          return async (...a: Parameters<DepotMemoire["marquerOuverture"]>) => {
            if (pannes.marque > 0) {
              pannes.marque -= 1;
              throw new Error("marque refusée");
            }
            return cible.marquerOuverture(...a);
          };
        }
        if (cle === "telecharger") {
          return async (l: string, nom: string, dest: string) => {
            if (pannes.relecture > 0) {
              pannes.relecture -= 1;
              throw new Error("relecture impossible");
            }
            if (pannes.illisibles.has(nom)) return writeFile(dest, "pas une archive");
            return cible.telecharger(l, nom, dest);
          };
        }
        const v = Reflect.get(cible, cle, recepteur) as unknown;
        return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(cible) : v;
      },
    }) as DepotMemoire;

    const hooks: { pendantCopie: (() => Promise<void>) | null } = { pendantCopie: null };
    pont.sauvegarder = async (p) => {
      await hooks.pendantCopie?.();
      hooks.pendantCopie = null;
      const instantane: Instantane = {
        livre: p.livre,
        commit: p.commit,
        passage: p.passage,
        lignes: [...base.lignes.values()].map((l) => ({ ...l })),
        runs: base.runs.map((r) => ({ ...r })),
      };
      const nom = `${p.finale ? "finale" : "sauvegarde"}-${p.livre}-${backupId(p.options.now ?? new Date())}-p${p.passage}.tar.gz`;
      // Le dépôt prend le nom du fichier : on le range sous son vrai nom.
      const vrai = join(tmp, nom);
      await writeFile(vrai, JSON.stringify(instantane));
      return { fichier: vrai };
    };
    pont.verifier = async (fichier) => {
      const i = JSON.parse(await readFile(fichier, "utf8")) as Instantane;
      return { commit: i.commit };
    };
    pont.restaurer = async (p) => {
      if (base.livres.length > 0) throw new Error("la base contient déjà un livre");
      const i = JSON.parse(await readFile(p.fichier, "utf8")) as Instantane;
      base.vider();
      base.livres = [{ id: i.livre }];
      base.runs = i.runs.map((r) => ({ ...r }));
      for (const l of i.lignes) base.lignes.set(l.id, { ...l });
      return { commit: i.commit };
    };

    const options: BackupOptions = {
      paths: {} as never,
      databaseUrl: "postgresql://sim",
      repoRoot: "/sim",
      exec: async () => ({ ok: true, stdout: "", stderr: "" }),
    };

    interface Processus {
      glue: SauvegardeLivre;
      garde: GardeDepenseAvecEnveloppe;
      passage: number;
      enVol: Map<string, bigint>;
      actif: boolean;
    }
    let passage = 0;
    let reel = 0n;
    let reprises = 0;
    let grosseReserve = false;
    // Bornes hautes et non-empilement (PR 63, finitions point 3).
    let connuFinReprise: bigint | null = null;
    let reprisePropre = false;
    let appelPossibleDepuis = true;
    const trace: string[] = [];
    // Le temps ne recule jamais, d'une suite à l'autre non plus (les noms d'archives le portent).
    let horloge = Math.max(Date.now(), Date.parse("2026-12-20T00:00:00Z")) + 3_600_000;
    vi.setSystemTime(new Date(horloge));

    const monter = (
      n: number,
      extra: { derniere?: string | null; commitEnregistre?: string | null },
    ): Processus => {
      const lien: { garde?: GardeDepenseAvecEnveloppe } = {};
      const glue = creerSauvegardeLivre({
        prisma: prisma as never,
        livre: LIVRE,
        passage: n,
        commit: COMMIT,
        commitEnregistre: extra.commitEnregistre ?? null,
        derniere: extra.derniere ?? null,
        depot,
        options,
        paiement: async () => "api",
        noterSauvegarde: (x) => lien.garde?.noterSauvegarde(x),
        appelsLances: () => lien.garde?.appelsLances() ?? null,
        attendre: async () => {},
        pause: async () => {},
        programmer: () => () => {},
      });
      const garde = (lien.garde = creerGardeDepense(prisma as never, {
        bookId: LIVRE,
        sauvegarde: {
          demander: async () => (await glue.sauvegardeur.demanderPourGarde()) === true,
        },
      }));
      return { glue, garde, passage: n, enVol: new Map(), actif: true };
    };

    const nouveauJob = async (
      proc: Processus | null,
      sortie: { final?: boolean } = {},
    ): Promise<Processus | null> => {
      // Ce qui était en vol à la fin du job est perdu : au pire, toute sa réserve a été dépensée.
      if (proc !== null) for (const m of proc.enVol.values()) reel += m;
      // Une relance du MÊME job (même numéro de passage) arrive dans un cas sur cinq.
      const memePassage = !sortie.final && passage >= 1 && rng() < 0.2;
      trace.push(memePassage ? `JOB${passage}bis` : `JOB${passage + 1}`);
      horloge += 3_600_000;
      vi.setSystemTime(new Date(horloge));
      pannes.envoi = pannes.mortApresEnvoi = pannes.marque = pannes.relecture = 0;
      hooks.pendantCopie = null;
      base.vider();
      if (!memePassage) passage += 1;
      // Pannes pendant `reprendre` (envoi coupé, mort après l'envoi, marque refusée, relecture).
      let panneReprise = false;
      if (!sortie.final && rng() < 0.25) {
        panneReprise = true;
        const t = rng();
        if (t < 0.35) pannes.envoi = entier(1, 2);
        else if (t < 0.6) pannes.mortApresEnvoi = 1;
        else if (t < 0.85) pannes.marque = entier(1, 2);
        else pannes.relecture = 1;
        trace.push("panne-pendant-reprendre");
      }
      // Parfois, l'archive la plus récente est illisible (si une plus ancienne existe).
      const liste = await brut.lister(LIVRE);
      // Limite écrite (D-194) : une réserve unique > 6 $ ET l'archive d'après illisible ne sont pas
      // cumulées (la provision d'une marque vaut 6 $, pas la plus grande réserve).
      if (!grosseReserve && liste.length >= 2 && rng() < 0.3) pannes.illisibles.add(liste[0]!.nom);
      const plusRecenteIllisible = liste.length > 0 && pannes.illisibles.has(liste[0]!.nom);
      // Bornes : combien de provisions l'état du dépôt autorise-t-il, au plus ? Une provision par
      // MARQUE (passage + archive) sur une archive présente : deux passages ouverts au-dessus de la
      // même archive ont chacun pu dépenser, et leur dépense n'est dans aucune archive restaurable.
      const marquesAvant = await brut.listerOuvertures(LIVRE);
      const presentes = new Set(liste.map((x) => x.nom));
      const marquesPresentes = marquesAvant.filter((m) => presentes.has(m.sauvegarde));
      const nbMarques = new Set(marquesPresentes.map((m) => `${m.passage}|${m.sauvegarde}`)).size;
      const nbOuvertes = new Set(
        marquesPresentes.filter((m) => !m.fermee).map((m) => `${m.passage}|${m.sauvegarde}`),
      ).size;
      const rep = monter(passage, {});
      let rr: Awaited<ReturnType<SauvegardeLivre["reprendre"]>>;
      try {
        rr = await rep.glue.reprendre({ dejaCommence: true });
        const marquesTxt = (await brut.listerOuvertures(LIVRE))
          .map((o) => `${o.passage}:${o.sauvegarde.slice(-24, -7)}${o.fermee ? "F" : "O"}`)
          .join(",");
        trace.push(
          `[restaure ${rr.nom?.slice(-24, -7)} prov=${rr.provisions} reel=${nanoVersDecimal(reel)} liste=${(await brut.lister(LIVRE)).map((x) => x.nom.slice(-24, -7)).join("|")} marques=${marquesTxt}]`,
        );
      } catch {
        return null; // aucune archive valide : le livre s'arrête, rien à comparer
      }
      reprises += 1;
      pannes.envoi = pannes.mortApresEnvoi = pannes.marque = pannes.relecture = 0;
      const connu = await depenseTotaleNano(prisma as never, LIVRE);
      // Borne haute du surcoût : au plus une provision par marque ouverte sur une archive présente
      // quand on restaure la plus récente ; en repli (plus récente illisible), les marques fermées
      // comptent aussi (D-194), jamais plus d'une provision par marque présente.
      const plafondProvisions =
        liste.length > 0 && rr.nom === liste[0]!.nom ? nbOuvertes : nbMarques;
      if (rr.provisions > plafondProvisions) {
        throw new Error(
          `graine ${graine}, reprise ${reprises} : ${rr.provisions} provisions pour ${plafondProvisions} marque(s) présente(s) autorisée(s) — suite : ${trace.join(" > ")}`,
        );
      }
      // Pas d'empilement : une relance qui suit une relance sortie avant `ouvrir` (aucun appel
      // possible entre les deux), sans panne ni archive illisible, n'ajoute rien à l'argent connu.
      if (
        connuFinReprise !== null &&
        !appelPossibleDepuis &&
        reprisePropre &&
        !panneReprise &&
        !plusRecenteIllisible &&
        connu > connuFinReprise
      ) {
        throw new Error(
          `graine ${graine}, reprise ${reprises} : les provisions s'empilent (${nanoVersDecimal(connuFinReprise)} -> ${nanoVersDecimal(connu)}) sans aucun appel — suite : ${trace.join(" > ")}`,
        );
      }
      connuFinReprise = connu;
      reprisePropre = !panneReprise && !plusRecenteIllisible;
      appelPossibleDepuis = false;
      if (connu < reel) {
        throw new Error(
          `graine ${graine}, reprise ${reprises} : argent connu ${nanoVersDecimal(connu)} < argent dépensé ${nanoVersDecimal(reel)} — suite : ${trace.join(" > ")}`,
        );
      }
      const ecr = monter(passage, {
        derniere: rep.glue.derniere,
        commitEnregistre: rep.glue.commitDuLivre(),
      });
      // Un quart des relances sort avant `ouvrir` (aucun appel, aucune nouvelle archive du livre) ;
      // `final` : la machine ne repart plus, on ne vérifie que la reprise.
      if (sortie.final || rng() < 0.25) {
        ecr.actif = false;
        return ecr;
      }
      // Pannes pendant `ouvrir` : envoi coupé, mort après l'envoi, marque refusée.
      if (rng() < 0.2) {
        const t = rng();
        if (t < 0.4) pannes.envoi = 1;
        else if (t < 0.7) pannes.mortApresEnvoi = 1;
        else pannes.marque = 1;
        trace.push("panne-pendant-ouvrir");
      }
      appelPossibleDepuis = true;
      try {
        await ecr.glue.ouvrir();
      } catch {
        ecr.actif = false; // ouverture impossible : aucun appel ne part
      }
      pannes.envoi = pannes.mortApresEnvoi = pannes.marque = 0;
      return ecr;
    };

    // Premier passage : livre neuf.
    passage = 1;
    let proc: Processus | null = monter(1, {});
    try {
      await proc.glue.ouvrir();
    } catch {
      return { reprises };
    }

    const solder = async (p: Processus, id: string, cout: bigint): Promise<void> => {
      await p.garde.solder(id, {
        cout,
        jetons: {
          inputTokens: 1,
          outputTokens: 1,
          cacheCreationTokens: 0,
          cacheReadTokens: 0,
        } as never,
        recherchesWeb: 0,
        dureeMs: 1,
      });
      reel += cout;
      trace.push(`solde${nanoVersDecimal(cout)}`);
      p.enVol.delete(id);
    };

    const etapes = entier(10, 40);
    for (let k = 0; k < etapes && proc !== null; k += 1) {
      const tirage = rng();
      const p: Processus = proc;
      if (!p.actif || p.glue.abandonnee()) {
        proc = await nouveauJob(p);
        continue;
      }
      if (tirage < 0.28) {
        const m = [1, 2, 3, 5, 7, 8][entier(0, 5)]!;
        if (m > 6) grosseReserve = true;
        try {
          const id = await p.garde.reserver({
            runId: RUN,
            stepKey: "E3:chapitre:1",
            promptKey: "E3-sim",
            compte: "A",
            model: "claude-sonnet-5-5",
            montantMax: BigInt(m) * D,
          });
          p.enVol.set(id, BigInt(m) * D);
          trace.push(`réserve${m}$`);
        } catch (e) {
          if (!(e instanceof ErreurGarde)) throw e;
          trace.push(`réserve${m}$-refusée`);
        }
      } else if (tirage < 0.5) {
        const ids = [...p.enVol.keys()];
        if (ids.length > 0) {
          const id = ids[entier(0, ids.length - 1)]!;
          const max = p.enVol.get(id)!;
          const cout = (BigInt(entier(0, 2 * Number(max / D))) * D) / 2n;
          await solder(p, id, cout > max ? max : cout);
        }
      } else if (tirage < 0.62) {
        trace.push(`save=${await p.glue.sauvegardeur.demander()}`);
      } else if (tirage < 0.68) {
        pannes.envoi = entier(1, 3);
        trace.push(`panne-envoi${pannes.envoi}`);
      } else if (tirage < 0.72) {
        pannes.mortApresEnvoi = 1;
        trace.push("panne-mort");
      } else if (tirage < 0.78) {
        pannes.marque = entier(1, 2);
        trace.push(`panne-marque${pannes.marque}`);
      } else if (tirage < 0.82) {
        pannes.relecture = 1;
        trace.push("panne-relecture");
      } else if (tirage < 0.87) {
        trace.push("solde-pendant-copie");
        hooks.pendantCopie = async () => {
          const ids = [...p.enVol.keys()];
          if (ids.length === 0) return;
          const id = ids[0]!;
          await solder(p, id, (p.enVol.get(id)! * BigInt(entier(0, 2))) / 4n);
        };
      } else if (tirage < 0.93) {
        // Coupure : la machine est perdue, les appels en vol aussi.
        trace.push("COUPURE");
        proc = await nouveauJob(p);
      } else if (tirage < 0.96) {
        // Fin propre : tout est soldé, sauvegarde de fin, marques fermées.
        for (const id of [...p.enVol.keys()]) await solder(p, id, p.enVol.get(id)! / 2n);
        trace.push(
          `finPropre=${await p.glue.sauvegarderFin({ finale: rng() < 0.3, propre: true })}`,
        );
        proc = await nouveauJob(p);
      } else if (tirage < 0.98) {
        // Fin sans fin propre (arrêt forcé, relais en échec) : sauvegarde de fin au mieux.
        trace.push(`finImpropre=${await p.glue.sauvegarderFin({ finale: false, propre: false })}`);
        proc = await nouveauJob(p);
      } else {
        // VRAI ARRÊT : plus aucune opération ensuite. Ce qui est en vol est perdu.
        trace.push("ARRÊT");
        break;
      }
    }
    // Quoi qu'il arrive (arrêt compris), une dernière relance hypothétique doit retrouver au moins
    // l'argent réellement dépensé.
    if (proc !== null) await nouveauJob(proc, { final: true });
    return { reprises };
  }

  it(`${SUITES} suites à graine fixe : l'argent connu couvre toujours l'argent dépensé`, async () => {
    let reprises = 0;
    for (let i = 0; i < SUITES; i += 1) {
      reprises += (await suite(20_261_220 + i)).reprises;
    }
    // La simulation exerce vraiment les reprises (sinon elle ne prouverait rien).
    expect(reprises).toBeGreaterThan(SUITES);
    void decimalVersNano;
  }, 600_000);
});
