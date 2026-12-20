/**
 * Un FAUX client Prisma EN MÉMOIRE, juste assez large pour jouer `runChapterTribunal`,
 * `arbitrateVerdicts`, `buildContext` et `upsertPiece` sans base (PR 64, 5e passage, point 1).
 *
 * Il n'est PAS un remplaçant de Prisma : il sert au banc de parcours en mémoire
 * (`parcours.memoire.test.ts`), dont les assertions sont les mêmes que celles du banc PostgreSQL.
 * Tout ce qu'il ne sait pas faire LÈVE (opérateur de filtre inconnu, méthode absente) : un faux
 * qui répondrait « à peu près » ferait mentir le banc.
 *
 * Modèles tenus : `verdict`, `llmCall`, `chapter`, `chapterVersion`, `pipelineRun`, `stepState`,
 * `book`. Les lectures de contexte du livre (moule, persona, juges) viennent des seeds, comme
 * en base après `runSeeds`.
 */
import type { PrismaClient } from "@bookforge/db";
import { JUDGE_SEEDS, MOLD_SEEDS, PERSONA_SEEDS } from "@bookforge/db/seed";

type Ligne = Record<string, unknown>;
type Filtre = Record<string, unknown>;

interface Args {
  where?: Filtre;
  orderBy?: Record<string, "asc" | "desc"> | Record<string, "asc" | "desc">[];
  take?: number;
  select?: Record<string, unknown>;
  include?: Record<string, unknown>;
  data?: Ligne;
  create?: Ligne;
  update?: Ligne;
}

function egal(a: unknown, b: unknown): boolean {
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  return a === b;
}

function correspond(ligne: Ligne, where: Filtre | undefined): boolean {
  if (where === undefined) return true;
  for (const [champ, attendu] of Object.entries(where)) {
    const valeur = ligne[champ];
    if (attendu !== null && typeof attendu === "object" && !(attendu instanceof Date)) {
      const op = attendu as Record<string, unknown>;
      const cles = Object.keys(op);
      for (const cle of cles) {
        if (cle === "in") {
          if (!(op.in as unknown[]).includes(valeur)) return false;
        } else if (cle === "startsWith") {
          if (typeof valeur !== "string" || !valeur.startsWith(op.startsWith as string)) {
            return false;
          }
        } else if (cle === "not") {
          if (egal(valeur, op.not)) return false;
        } else {
          throw new Error(`faux Prisma : opérateur de filtre inconnu « ${cle} » sur ${champ}`);
        }
      }
    } else if (!egal(valeur, attendu)) {
      return false;
    }
  }
  return true;
}

function trier(lignes: Ligne[], orderBy: Args["orderBy"]): Ligne[] {
  if (orderBy === undefined) return lignes;
  const criteres = Array.isArray(orderBy) ? orderBy : [orderBy];
  return [...lignes].sort((a, b) => {
    for (const critere of criteres) {
      for (const [champ, sens] of Object.entries(critere)) {
        const x = a[champ] as number | string | Date;
        const y = b[champ] as number | string | Date;
        if (x === y) continue;
        const cmp = x < y ? -1 : 1;
        return sens === "desc" ? -cmp : cmp;
      }
    }
    return 0;
  });
}

const copie = <T>(valeur: T): T => structuredClone(valeur);

export interface FauxPrisma {
  client: PrismaClient;
  /** Les lignes d'une table, pour l'amorçage et la lecture directe des tests. */
  table: (nom: string) => Ligne[];
  /** Un compteur d'identifiants et de dates, strictement croissant. */
  prochainId: (prefixe: string) => string;
}

export function creerFauxPrisma(): FauxPrisma {
  const tables = new Map<string, Ligne[]>();
  let compteur = 0;
  const table = (nom: string): Ligne[] => {
    let t = tables.get(nom);
    if (t === undefined) {
      t = [];
      tables.set(nom, t);
    }
    return t;
  };
  const prochainId = (prefixe: string): string => `${prefixe}-${(compteur += 1)}`;
  const maintenant = (): Date => new Date(1_800_000_000_000 + (compteur += 1));

  /** Les jointures dont les lectures du tribunal ont besoin. */
  const hydrate = (nom: string, ligne: Ligne, args: Args): Ligne => {
    const sortie: Ligne = copie(ligne);
    const demande = { ...(args.select ?? {}), ...(args.include ?? {}) } as Record<string, unknown>;
    if (nom === "pipelineRun") {
      if ("steps" in demande) {
        sortie.steps = table("stepState")
          .filter((s) => s.runId === ligne.id)
          .map((s) => ({ stepKey: s.stepKey, status: s.status }));
      }
      if ("book" in demande) {
        const livre = table("book").find((b) => b.id === ligne.bookId);
        if (livre === undefined) throw new Error("faux Prisma : livre du run introuvable");
        sortie.book = hydrate("book", livre, {
          include: { mold: true, persona: true, narration: true, series: true, glossary: true },
        });
      }
    }
    if (nom === "book") {
      if ("mold" in demande) sortie.mold = copie(table("mold").find((m) => m.id === ligne.moldId));
      if ("persona" in demande) {
        sortie.persona = copie(table("persona").find((p) => p.id === ligne.personaId));
      }
      if ("narration" in demande) sortie.narration = null;
      if ("series" in demande) sortie.series = null;
      if ("glossary" in demande) sortie.glossary = [];
    }
    if (nom === "chapter") {
      const versions = trier(
        table("chapterVersion").filter((v) => v.chapterId === ligne.id),
        { number: "desc" },
      );
      if ("currentVersion" in demande) {
        const courante = versions.find((v) => v.id === ligne.currentVersionId);
        sortie.currentVersion = courante === undefined ? null : copie(courante);
      }
      if ("versions" in demande) {
        const spec = demande.versions as { orderBy?: Args["orderBy"]; take?: number };
        const triees = trier(versions, spec.orderBy);
        sortie.versions = copie(spec.take === undefined ? triees : triees.slice(0, spec.take));
      }
    }
    return sortie;
  };

  const cle = (champ: string, ligne: Ligne, where: Filtre): boolean => {
    // Clés uniques composées de Prisma : `bookId_language_position`, `runId_stepKey`.
    const aplati: Filtre = {};
    for (const [k, v] of Object.entries(where)) {
      if (k.includes("_") && v !== null && typeof v === "object" && champ !== "") {
        Object.assign(aplati, v);
      } else {
        aplati[k] = v;
      }
    }
    return correspond(ligne, aplati);
  };

  function modele(nom: string, defauts: () => Ligne = () => ({})) {
    const lire = (args: Args = {}): Ligne[] => {
      const trouvees = trier(
        table(nom).filter((l) => cle(nom, l, args.where ?? {})),
        args.orderBy,
      );
      return args.take === undefined ? trouvees : trouvees.slice(0, args.take);
    };
    return {
      findMany: (args: Args = {}) => Promise.resolve(lire(args).map((l) => hydrate(nom, l, args))),
      findFirst: (args: Args = {}) => {
        const l = lire(args)[0];
        return Promise.resolve(l === undefined ? null : hydrate(nom, l, args));
      },
      findFirstOrThrow: (args: Args = {}) => {
        const l = lire(args)[0];
        if (l === undefined) return Promise.reject(new Error(`faux Prisma : ${nom} introuvable`));
        return Promise.resolve(hydrate(nom, l, args));
      },
      findUnique: (args: Args = {}) => {
        const l = lire(args)[0];
        return Promise.resolve(l === undefined ? null : hydrate(nom, l, args));
      },
      findUniqueOrThrow: (args: Args = {}) => {
        const l = lire(args)[0];
        if (l === undefined) return Promise.reject(new Error(`faux Prisma : ${nom} introuvable`));
        return Promise.resolve(hydrate(nom, l, args));
      },
      create: (args: Args) => {
        const ligne: Ligne = {
          id: prochainId(nom),
          createdAt: maintenant(),
          updatedAt: maintenant(),
          ...defauts(),
          ...copie(args.data ?? {}),
        };
        table(nom).push(ligne);
        return Promise.resolve(hydrate(nom, ligne, args));
      },
      update: (args: Args) => {
        const l = lire(args)[0];
        if (l === undefined) return Promise.reject(new Error(`faux Prisma : ${nom} à modifier`));
        Object.assign(l, copie(args.data ?? {}), { updatedAt: maintenant() });
        return Promise.resolve(hydrate(nom, l, args));
      },
      updateMany: (args: Args) => {
        const lues = lire(args);
        for (const l of lues) Object.assign(l, copie(args.data ?? {}), { updatedAt: maintenant() });
        return Promise.resolve({ count: lues.length });
      },
      deleteMany: (args: Args = {}) => {
        const t = table(nom);
        const gardees = t.filter((l) => !cle(nom, l, args.where ?? {}));
        const compte = t.length - gardees.length;
        tables.set(nom, gardees);
        return Promise.resolve({ count: compte });
      },
      upsert: (args: Args) => {
        const l = lire(args)[0];
        if (l !== undefined) {
          Object.assign(l, copie(args.update ?? {}), { updatedAt: maintenant() });
          return Promise.resolve(hydrate(nom, l, args));
        }
        const ligne: Ligne = {
          id: prochainId(nom),
          createdAt: maintenant(),
          updatedAt: maintenant(),
          ...defauts(),
          ...copie(args.create ?? {}),
        };
        table(nom).push(ligne);
        return Promise.resolve(hydrate(nom, ligne, args));
      },
    };
  }

  const juges = JUDGE_SEEDS.map((seed, i) => ({
    id: `juge-${i}`,
    key: seed.key,
    language: seed.language,
    name: seed.name,
    rubric: copie(seed.rubric),
    blocking: seed.blocking,
    version: 1,
  }));
  for (const j of juges) table("judgeDefinition").push(j);

  const client = {
    verdict: modele("verdict", () => ({ humanOverride: false, textHash: null })),
    llmCall: modele("llmCall"),
    chapter: modele("chapter", () => ({ currentVersionId: null, brief: null })),
    chapterVersion: modele("chapterVersion"),
    pipelineRun: modele("pipelineRun"),
    stepState: modele("stepState"),
    book: modele("book"),
    mold: modele("mold"),
    judgeDefinition: modele("judgeDefinition"),
    // 6.2-B2 : les schémas lisent et écrivent les visuels du livre.
    asset: modele("asset"),
  };

  // Le moule « guide » et la persona des seeds, comme en base après `runSeeds`.
  const moule = MOLD_SEEDS.find((m) => m.key === "guide");
  const persona = PERSONA_SEEDS[0];
  if (moule === undefined || persona === undefined) {
    throw new Error("faux Prisma : seeds « guide » ou persona introuvables");
  }
  table("mold").push({
    id: "moule-guide",
    key: moule.key,
    name: moule.name,
    config: copie(moule.config),
  });
  table("persona").push({
    id: "persona-1",
    ...copie(persona),
    pageUrl: (persona as { pageUrl?: string | null }).pageUrl ?? null,
    sameAs: (persona as { sameAs?: unknown }).sameAs ?? [],
  });

  return { client: client as unknown as PrismaClient, table, prochainId };
}
