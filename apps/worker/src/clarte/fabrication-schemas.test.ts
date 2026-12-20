/**
 * Fabrication en `clarte-1` (6.2-B2, D-197) : l'EPUB ne reçoit que les images approuvées, et une
 * figure retirée n'est plus une figure attendue — sans quoi la validation EPUB bloquerait un livre
 * pourtant fabriqué sans l'image, sans balise.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createLogger } from "@bookforge/shared";
import { validateEpubReport } from "@bookforge/fabrication";
import type { PrismaClient } from "@bookforge/db";
import type { ExecutorDeps } from "../execute";
import type { RunContext } from "../context";
import { figKeysAttendues, imagesPourEpub } from "../fabrication";
import { figKeysRetirees } from "./schemas-livre";

let dossier: string;
let png: string;
beforeAll(async () => {
  dossier = mkdtempSync(join(tmpdir(), "bf-fab-schemas-"));
  png = join(dossier, "a.png");
  writeFileSync(
    png,
    await sharp({ create: { width: 8, height: 8, channels: 3, background: "#fff" } })
      .png()
      .toBuffer(),
  );
});
afterAll(() => rmSync(dossier, { recursive: true, force: true }));

const asset = (figKey: string, type: string, approved: boolean) => ({
  id: figKey,
  bookId: "b",
  figKey,
  type,
  approved,
  filePath: png,
  altText: "alt",
  caption: "légende",
});

function deps(assets: ReturnType<typeof asset>[]): ExecutorDeps {
  const prisma = {
    asset: {
      findMany: async ({ where }: { where: { type: { in: string[] } } }) =>
        assets.filter((a) => where.type.in.includes(a.type)),
    },
  } as unknown as PrismaClient;
  return { prisma, log: createLogger({ name: "t", level: "error" }) } as unknown as ExecutorDeps;
}
const ctx = (chaine?: "clarte-1") =>
  ({ bookId: "b", options: { chaine } }) as unknown as RunContext;

describe("imagesPourEpub", () => {
  const assets = () => [
    asset("a", "schema", true),
    asset("b", "schema", false),
    asset("c", "schema_ecarte", false),
    asset("d", "chart", true),
  ];
  it("clarte-1 : seulement les images approuvées, jamais une écartée", async () => {
    const r = await imagesPourEpub(deps(assets()), ctx("clarte-1"));
    expect(r.images.map((i) => i.figKey).sort()).toEqual(["a", "d"]);
    expect(r.approvedFigKeys.sort()).toEqual(["a", "d"]);
  });
  it("ancienne chaîne : comportement d'avant, les non approuvées sont aussi posées", async () => {
    const r = await imagesPourEpub(deps(assets()), ctx());
    expect(r.images.map((i) => i.figKey).sort()).toEqual(["a", "b", "d"]);
    expect(r.approvedFigKeys.sort()).toEqual(["a", "d"]);
  });
});

describe("figures attendues et validation EPUB", () => {
  const visuels = [
    { figKey: "a", type: "schema" },
    { figKey: "b", type: "schema" },
    { figKey: "i", type: "illustration" },
  ];
  it("une figure retirée n'est plus attendue ; les illustrations ne l'ont jamais été", () => {
    expect(figKeysAttendues(visuels as never, ["b"])).toEqual(["a"]);
    expect(figKeysAttendues(visuels as never, [])).toEqual(["a", "b"]);
  });
  it("sans le retrait, la validation bloque ; avec, le livre sans l'image passe", () => {
    const report = {
      bytes: 1_000,
      figuresUsed: ["a"],
      lexiqueLinked: 0,
      lexiqueTermsUsed: [],
      malformedXhtml: [],
      unconsumedTags: [],
      tagsConsumed: 0,
    } as never;
    const base = { approvedFigKeys: ["a"], glossaryTerms: [] as string[] };
    const sans = validateEpubReport(report, { ...base, plannedFigKeys: ["a", "b"] });
    expect(sans.some((c) => !c.ok && c.blocking)).toBe(true);
    const avec = validateEpubReport(report, {
      ...base,
      plannedFigKeys: figKeysAttendues(visuels as never, ["b"]),
    });
    expect(avec.filter((c) => c.check.includes("planifiées")).every((c) => c.ok)).toBe(true);
  });
});

describe("figKeysRetirees : base ET sorties d'étapes (refus d'I2, au-delà du plafond)", () => {
  it("réunit les assets écartés, les rendus retirés et les listes d'I5 et du contrôle", async () => {
    const prisma = {
      asset: {
        findMany: async () => [{ figKey: "ecarte-en-base" }, { figKey: null }],
      },
    } as unknown as PrismaClient;
    const sorties = new Map<string, unknown>([
      ["RENDU:visuel:2", { sansObjet: true, retire: true, figKey: "refuse-par-i2" }],
      ["RENDU:visuel:3", { sansObjet: false, figKey: "garde" }],
      ["I5", { retires: ["de-i5"] }],
      ["CONTROLE-SCHEMAS", { retires: ["du-controle", "de-i5"] }],
    ]);
    expect((await figKeysRetirees(prisma, "b", sorties)).sort()).toEqual([
      "de-i5",
      "du-controle",
      "ecarte-en-base",
      "refuse-par-i2",
    ]);
  });
});
