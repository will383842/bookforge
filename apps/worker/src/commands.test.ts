/**
 * LE CONTRAT DU CONSOMMATEUR DE COMMANDES, en pur (docs/02 §3, docs/04).
 *
 * Tout ce qui se décide AVANT de toucher la base est ici : la couverture des neuf noms du
 * contrat partagé, et les refus. Ces refus sont le cœur du sujet — « une commande dont la
 * charge utile ne passe pas le schéma est marquée `failed` AVEC SA CAUSE, jamais ignorée en
 * silence ». Une commande ignorée, c'est un bouton du Studio qui ne fait rien et ne laisse
 * aucune trace : la panne la plus difficile à diagnostiquer qui soit.
 *
 * La base n'est jamais atteinte dans ce fichier : chaque cas testé échoue à la validation ou
 * sur un champ manquant, c'est-à-dire avant la première requête. Le client Prisma passé aux
 * dépendances est donc un objet qui LÈVE si on l'appelle — si un de ces tests venait à
 * toucher la base, il deviendrait rouge au lieu de devenir lent.
 */

import { describe, expect, it } from "vitest";
import { COMMAND_NAMES, createLogger, type CommandName } from "@bookforge/shared";
import type { PrismaClient } from "@bookforge/db";
import { HANDLERS, executerCommande, type CommandDeps, type CommandRow } from "./commands";

/** Un client qui refuse d'être utilisé : aucun de ces tests ne doit atteindre la base. */
const PRISMA_INTERDIT = new Proxy(
  {},
  {
    get: (_cible, propriete) => {
      throw new Error(
        `Ce test ne doit pas toucher la base (accès à « ${String(propriete)} »). ` +
          `S'il en a besoin, sa place est dans commands.integration.test.ts.`,
      );
    },
  },
) as PrismaClient;

const deps: CommandDeps = {
  prisma: PRISMA_INTERDIT,
  log: createLogger({ name: "commands-test", level: "fatal" }),
};

function ligne(command: string, payload: unknown): CommandRow {
  return { id: `cmd_${command}`, command, payload };
}

/* ------------------------------------------------------ couverture des neuf noms */

describe("les commandes de COMMAND_NAMES (docs/04, D-032 §1)", () => {
  it("chacune a son gestionnaire, et il n'y en a pas une de plus", () => {
    // Le Studio n'écrit QUE ces noms. Un nom sans gestionnaire serait une ligne prise puis
    // abandonnée ; un gestionnaire sans nom serait du code mort qu'aucun écran n'atteint.
    // `Record<CommandName, CommandHandler>` le rend obligatoire à la compilation ; ce test
    // le rend visible au moment où on ajoute un nom.
    expect(Object.keys(HANDLERS).sort()).toEqual([...COMMAND_NAMES].sort());
  });

  it("aucune n'est un bouchon : toutes sont des fonctions", () => {
    for (const nom of COMMAND_NAMES) {
      expect(typeof HANDLERS[nom]).toBe("function");
    }
  });
});

/* -------------------------------------------------- refus de la charge utile */

describe("charge utile refusée — jamais ignorée en silence", () => {
  it("REND la cause, pas seulement l'échec", async () => {
    const outcome = await executerCommande(
      deps,
      ligne("start-run", { command: "start-run", inconnu: 1 }),
    );
    expect(outcome.status).toBe("failed");
    // `.strict()` sur le schéma partagé : un champ inconnu est une UI qui parle un autre
    // vocabulaire, et le message doit permettre de corriger l'UI.
    expect(outcome.message).toMatch(/charge utile refusée/i);
    expect(outcome.message).toContain("inconnu");
  });

  it("refuse un nom de commande hors du contrat partagé", async () => {
    const outcome = await executerCommande(deps, ligne("run.start", { command: "run.start" }));
    expect(outcome.status).toBe("failed");
    expect(outcome.message).toMatch(/charge utile refusée/i);
  });

  it("refuse une charge utile qui n'est pas un objet", async () => {
    for (const brut of [null, "start-run", 42, []]) {
      const outcome = await executerCommande(deps, ligne("start-run", brut));
      expect(outcome.status).toBe("failed");
    }
  });

  it("refuse `targets: []` — cibler sans rien cibler relancerait le livre entier", async () => {
    const outcome = await executerCommande(
      deps,
      ligne("approve-checkpoint", {
        command: "approve-checkpoint",
        editionId: "ed_1",
        decision: "reject",
        targets: [],
      }),
    );
    expect(outcome.status).toBe("failed");
    expect(outcome.message).toMatch(/charge utile refusée/i);
  });

  it("refuse un `runKind` inventé plutôt que de le traduire en run complet", async () => {
    // Traduire un type inconnu par « full » ferait payer le livre entier pour une mise à
    // jour d'un chapitre — l'inverse exact de la promesse chiffrée de docs/15 §2.
    const outcome = await executerCommande(
      deps,
      ligne("start-run", { command: "start-run", bookId: "b1", runKind: "update-tout" }),
    );
    expect(outcome.status).toBe("failed");
    expect(outcome.message).toMatch(/charge utile refusée/i);
  });
});

describe("incohérence entre la colonne et la charge utile", () => {
  it("refuse une ligne rangée sous un nom et portant l'autre", async () => {
    // La file est INDEXÉE sur `command` : une annulation rangée sous « resume-run » serait
    // invisible à toute enquête, et exécutée sans que personne ne l'ait vue passer.
    const outcome = await executerCommande(
      deps,
      ligne("resume-run", { command: "cancel-run", runId: "run_1" }),
    );
    expect(outcome.status).toBe("failed");
    expect(outcome.message).toMatch(/incohérence de commande/i);
    expect(outcome.message).toContain("resume-run");
    expect(outcome.message).toContain("cancel-run");
  });
});

/* ------------------------------------------------------- champs indispensables */

describe("champs indispensables — refusés AVANT toute écriture", () => {
  const cas: { nom: CommandName; payload: Record<string, unknown>; attendu: RegExp }[] = [
    { nom: "start-run", payload: {}, attendu: /bookId/ },
    { nom: "pause-run", payload: {}, attendu: /runId ou un bookId/ },
    { nom: "resume-run", payload: {}, attendu: /runId ou un bookId/ },
    { nom: "cancel-run", payload: {}, attendu: /runId ou un bookId/ },
    { nom: "retry-step", payload: { runId: "r1" }, attendu: /stepKey/ },
    { nom: "regenerate-chapter", payload: {}, attendu: /bookId/ },
    { nom: "approve-checkpoint", payload: {}, attendu: /editionId/ },
    { nom: "arbitrate-verdict", payload: {}, attendu: /verdictId/ },
    { nom: "rebuild-exports", payload: {}, attendu: /bookId ou un editionId/ },
    { nom: "import-cover-background", payload: {}, attendu: /bookId ou un editionId/ },
  ];

  for (const { nom, payload, attendu } of cas) {
    it(`« ${nom} » dit ce qui lui manque`, async () => {
      const outcome = await executerCommande(deps, ligne(nom, { command: nom, ...payload }));
      expect(outcome.status).toBe("failed");
      expect(outcome.message).toMatch(attendu);
    });
  }

  it("« regenerate-chapter » sans position refuse plutôt que de relancer le livre", async () => {
    const outcome = await executerCommande(
      deps,
      ligne("regenerate-chapter", { command: "regenerate-chapter", bookId: "b1" }),
    );
    expect(outcome.status).toBe("failed");
    expect(outcome.message).toMatch(/aucun chapitre/i);
  });
});

/* ------------------------------------------- import-cover-background (docs/11 §3) */

/**
 * LES QUATRE REFUS DE L'IMPORT DE FOND, tous AVANT le moindre lancement de run.
 *
 * La commande ne compose rien elle-même : elle lance un run partiel de deux minutes. Ce qui
 * se décide ici, c'est s'il y a quelque chose à recomposer — et chaque « non » coûte zéro,
 * là où un « oui » à tort recompose la couverture PRÉCÉDENTE, annonce « c'est fait », et
 * perd le geste de l'utilisateur sans une trace.
 *
 * Le client Prisma est un bouchon minimal : ces quatre chemins s'arrêtent avant
 * `refuserSiRunActif` et avant `launchUpdateRun`. Le chemin nominal, lui, exige une vraie
 * base et vit dans `commands.integration.test.ts` — un run lancé pour de bon ne se prouve
 * pas contre un objet maison.
 */
describe("« import-cover-background » — ce qu'il refuse de recomposer (docs/11 §3)", () => {
  interface Faux {
    design: { id: string; chosenBgAssetId: string | null; editionId: string } | null;
    asset?: { id: string; bookId: string; filePath: string } | null;
  }
  const depsAvec = (faux: Faux): CommandDeps => ({
    log: deps.log,
    prisma: {
      coverDesign: { findFirst: async () => faux.design },
      asset: { findUnique: async () => faux.asset ?? null },
    } as unknown as PrismaClient,
  });
  const commande = (payload: Record<string, unknown> = {}): CommandRow =>
    ligne("import-cover-background", {
      command: "import-cover-background",
      bookId: "b1",
      ...payload,
    });

  it("refuse un livre sans aucun dessin de couverture", async () => {
    const outcome = await executerCommande(depsAvec({ design: null }), commande());
    expect(outcome.status).toBe("failed");
    expect(outcome.message).toMatch(/aucun dessin de couverture/i);
  });

  it("refuse quand aucun fond n'est retenu — sinon l'import serait perdu en silence", async () => {
    const outcome = await executerCommande(
      depsAvec({ design: { id: "cd1", chosenBgAssetId: null, editionId: "ed1" } }),
      commande({ assetId: "as1" }),
    );
    expect(outcome.status).toBe("failed");
    expect(outcome.message).toMatch(/chosenBgAssetId/);
  });

  it("refuse quand la commande et la base ne nomment pas le même fond", async () => {
    // Deux vérités qui divergent : l'écran a posé la commande pour une image, la base en
    // retient une autre. Recomposer donnerait un livre dont la couverture n'est pas celle
    // qu'on a vue à l'écran.
    const outcome = await executerCommande(
      depsAvec({ design: { id: "cd1", chosenBgAssetId: "as2", editionId: "ed1" } }),
      commande({ assetId: "as1" }),
    );
    expect(outcome.status).toBe("failed");
    expect(outcome.message).toContain("as1");
    expect(outcome.message).toContain("as2");
  });

  it("refuse un fond qui appartient à un AUTRE livre", async () => {
    const outcome = await executerCommande(
      depsAvec({
        design: { id: "cd1", chosenBgAssetId: "as1", editionId: "ed1" },
        asset: { id: "as1", bookId: "b2", filePath: "/fond.png" },
      }),
      commande({ assetId: "as1" }),
    );
    expect(outcome.status).toBe("failed");
    expect(outcome.message).toMatch(/n'est pas un asset de ce livre/i);
  });
});
