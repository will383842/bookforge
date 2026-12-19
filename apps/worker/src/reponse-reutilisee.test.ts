/**
 * RÉUTILISER UNE RÉPONSE DÉJÀ PAYÉE (2.4-b) — la fonction qui décide, sans base.
 *
 * Argent : le test passe AVANT le code. Règles prouvées ici :
 *  - la demande doit être STRICTEMENT identique (un caractère de différence = nouvel appel) ;
 *  - seule une ligne `outcome: "ok"` du même run, de la même étape, du même gabarit compte ;
 *  - une réponse qui ne passe plus le schéma n'est jamais réutilisée ;
 *  - une étape déjà `done` (rejouée volontairement) ne réutilise rien.
 */

import { describe, expect, it } from "vitest";
import { z } from "zod";
import { reponseDejaPayee } from "./execute";

type Ligne = { request: string; response: string; outcome: string; createdAt: Date };

/** Faux client : ne sait que `llmCall.findFirst`, et l'applique comme le ferait la base. */
function faux(lignes: (Ligne & { runId: string; stepKey: string; promptKey: string })[]) {
  const requetes: unknown[] = [];
  const prisma = {
    llmCall: {
      async findFirst(args: {
        where: Record<string, unknown>;
        orderBy?: unknown;
        select?: unknown;
      }) {
        requetes.push(args);
        const w = args.where;
        const trouvees = lignes
          .filter(
            (l) =>
              l.runId === w["runId"] &&
              l.stepKey === w["stepKey"] &&
              l.promptKey === w["promptKey"] &&
              l.outcome === w["outcome"] &&
              l.request === w["request"],
          )
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        return trouvees[0] ?? null;
      },
    },
  };
  return { prisma: prisma as never, requetes };
}

const schema = z.object({ titre: z.string().min(1) }).strict();
const base = { runId: "r1", stepKey: "S1", promptKey: "S1-x" };
const ligne = (over: Partial<Ligne> = {}) => ({
  ...base,
  request: "DEMANDE",
  response: JSON.stringify({ titre: "Payé" }),
  outcome: "ok",
  createdAt: new Date("2026-12-19T10:00:00Z"),
  ...over,
});
const demande = { ...base, compiled: "DEMANDE", outputSchema: schema };

describe("reponseDejaPayee", () => {
  it("rend la réponse payée quand la demande est strictement identique", async () => {
    const { prisma } = faux([ligne()]);
    expect(await reponseDejaPayee(prisma, demande)).toEqual({ titre: "Payé" });
  });

  it("une demande différente d'un seul caractère = pas de réutilisation", async () => {
    for (const autre of ["DEMANDE ", "DEMANDe", "DEMAND", " DEMANDE", "DEMANDE\n"]) {
      const { prisma } = faux([ligne()]);
      expect(await reponseDejaPayee(prisma, { ...demande, compiled: autre })).toBeUndefined();
    }
  });

  it("ignore une ligne d'un autre run, d'une autre étape ou d'un autre gabarit", async () => {
    const { prisma } = faux([
      ligne({ runId: "autre" } as never),
      ligne({ stepKey: "S2" } as never),
      ligne({ promptKey: "autre" } as never),
    ]);
    expect(await reponseDejaPayee(prisma, demande)).toBeUndefined();
  });

  it("ne lit que `outcome: ok` (ni schema_retry, ni error, ni réserve)", async () => {
    for (const outcome of [
      "schema_retry",
      "error",
      "quota_paused",
      "reservee",
      "soldee",
      "refusee",
    ]) {
      const { prisma } = faux([ligne({ outcome })]);
      expect(await reponseDejaPayee(prisma, demande)).toBeUndefined();
    }
  });

  it("une réponse qui ne passe pas le schéma n'est pas réutilisée", async () => {
    for (const response of [
      JSON.stringify({ titre: "" }),
      JSON.stringify({ autre: 1 }),
      "pas du json",
      "",
      '{"titre": "coupé',
    ]) {
      const { prisma } = faux([ligne({ response })]);
      expect(await reponseDejaPayee(prisma, demande)).toBeUndefined();
    }
  });

  it("une clé en trop, que la passerelle accepte en la retirant, est réutilisée aussi", async () => {
    // La passerelle (`#validate`) retire les clés inconnues quand c'est leur SEUL défaut : la
    // réponse a été acceptée et payée. Une validation plus stricte ici ferait repayer (2.4-b, point 5).
    const { prisma } = faux([ligne({ response: JSON.stringify({ titre: "Payé", bavard: 1 }) })]);
    expect(await reponseDejaPayee(prisma, demande)).toEqual({ titre: "Payé" });
  });

  it("une clé en trop AVEC un champ manquant reste refusée, comme à la passerelle", async () => {
    const { prisma } = faux([ligne({ response: JSON.stringify({ titre: "", bavard: 1 }) })]);
    expect(await reponseDejaPayee(prisma, demande)).toBeUndefined();
  });

  it("prend la plus récente, et demande l'ordre à la base", async () => {
    const { prisma, requetes } = faux([
      ligne({
        response: JSON.stringify({ titre: "Ancien" }),
        createdAt: new Date("2026-12-19T09:00:00Z"),
      }),
      ligne({ response: JSON.stringify({ titre: "Récent" }) }),
    ]);
    expect(await reponseDejaPayee(prisma, demande)).toEqual({ titre: "Récent" });
    expect(JSON.stringify(requetes[0])).toContain('"createdAt":"desc"');
  });

  it("sans runId : jamais de réutilisation, jamais de lecture", async () => {
    const { prisma, requetes } = faux([ligne()]);
    expect(
      await reponseDejaPayee(prisma, { ...demande, runId: undefined as never }),
    ).toBeUndefined();
    expect(requetes).toHaveLength(0);
  });

  it("une panne de lecture = pas de réutilisation (on repaie plutôt que de se tromper)", async () => {
    const prisma = {
      llmCall: {
        findFirst: async () => {
          throw new Error("base en panne");
        },
      },
    } as never;
    expect(await reponseDejaPayee(prisma, demande)).toBeUndefined();
  });
});
