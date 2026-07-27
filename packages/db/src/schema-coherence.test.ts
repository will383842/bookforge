/**
 * REVUE DE COHÉRENCE INTER-DOCS, MÉCANISÉE (docs/16 §2) :
 * « l'agent vérifie que ce qui a été codé n'a pas contredit un doc voisin
 *   (ex. un champ ajouté en base sans son schéma zod) ».
 *
 * Ce fichier fait ce travail sans agent : il lit `schema.prisma`, en extrait la
 * structure, et confronte le résultat au registre zod et aux exigences de docs/04.
 * Ajouter un champ `Json` sans son schéma miroir rend donc le gate rouge.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { JSON_FIELD_SCHEMAS, registeredJsonFields, type JsonFieldKey } from "@bookforge/shared";
import { ACTIVE_RUN_STATUSES } from "@bookforge/shared";
import { dbPackageRoot } from "./testing";

const SCHEMA_PATH = join(dbPackageRoot(), "prisma", "schema.prisma");
const schemaSource = readFileSync(SCHEMA_PATH, "utf8");

/** Les 26 modèles exigés par docs/04, dans l'ordre du document. */
const EXPECTED_MODELS = [
  "AuthorPersona",
  "NarrationProfile",
  "Mold",
  "PromptTemplate",
  "JudgeDefinition",
  "Book",
  "Series",
  "Edition",
  "Chapter",
  "ChapterVersion",
  "GlossaryEntry",
  "Fact",
  "PipelineRun",
  "StepState",
  "LlmCall",
  "PromptSnapshot",
  "TemplateSuggestion",
  "CompiledPrompt",
  "Verdict",
  "Asset",
  "CoverDesign",
  "BookArtifact",
  "ArtifactTest",
  "Export",
  "CommandQueue",
  "AppEvent",
] as const;

interface ParsedField {
  model: string;
  name: string;
  type: string;
  optional: boolean;
  attributes: string;
}

/**
 * Analyseur minimal de `schema.prisma` : suffisant pour les vérifications structurelles,
 * et volontairement indépendant de Prisma (le test doit détecter une régression du
 * schéma, pas dépendre de l'outil qui l'a produit).
 */
function parsePrismaSchema(source: string): { models: string[]; fields: ParsedField[] } {
  const models: string[] = [];
  const fields: ParsedField[] = [];
  let current: string | undefined;

  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === "" || line.startsWith("//") || line.startsWith("///")) continue;

    const modelStart = /^model\s+(\w+)\s*\{$/.exec(line);
    if (modelStart?.[1]) {
      current = modelStart[1];
      models.push(current);
      continue;
    }
    if (line === "}") {
      current = undefined;
      continue;
    }
    if (!current || line.startsWith("@@")) continue;

    const field = /^(\w+)\s+([\w[\]]+)(\?)?\s*(.*)$/.exec(line);
    if (!field?.[1] || !field[2]) continue;
    fields.push({
      model: current,
      name: field[1],
      type: field[2],
      optional: field[3] === "?",
      attributes: (field[4] ?? "").replace(/\/\/.*$/, "").trim(),
    });
  }
  return { models, fields };
}

const parsed = parsePrismaSchema(schemaSource);
const jsonFields = parsed.fields.filter((field) => field.type === "Json");

describe("schéma Prisma ↔ docs/04 (transcription normative)", () => {
  it("déclare exactement les 26 modèles du document, sans en ajouter ni en oublier", () => {
    expect([...parsed.models].sort()).toEqual([...EXPECTED_MODELS].sort());
  });

  it("pose les 5 index exigés par docs/04 « Points de conception » §5", () => {
    // Ces index conditionnent les performances des écrans les plus consultés ;
    // les perdre ne casse aucun test fonctionnel, d'où ce contrôle explicite.
    for (const index of [
      "@@index([runId, status])", // StepState
      "@@index([runId, targetType, targetId])", // Verdict
      "@@index([runId])", // LlmCall
      "@@index([bookId, language, position])", // Chapter
      "@@index([bookId, critical])", // Fact
    ]) {
      expect(schemaSource, `index manquant : ${index}`).toContain(index);
    }
  });

  it("réserve la suppression douce à Book, AuthorPersona et Edition (docs/04)", () => {
    const withSoftDelete = parsed.fields
      .filter((field) => field.name === "deletedAt")
      .map((field) => field.model)
      .sort();
    expect(withSoftDelete).toEqual(["AuthorPersona", "Book", "Edition"]);
  });

  it("horodate tous les modèles (docs/04 : createdAt/updatedAt partout)", () => {
    for (const model of parsed.models) {
      const names = parsed.fields.filter((f) => f.model === model).map((f) => f.name);
      expect(names, `${model} sans createdAt`).toContain("createdAt");
      expect(names, `${model} sans updatedAt`).toContain("updatedAt");
    }
  });

  it("laisse LlmCall volontairement découplé, et lui seul (ADR-7, docs/04)", () => {
    // « TOUTE clé étrangère est une vraie relation, sauf LlmCall volontairement découplé ».
    const llmCallRelations = parsed.fields.filter(
      (field) => field.model === "LlmCall" && field.attributes.includes("@relation"),
    );
    expect(llmCallRelations).toEqual([]);

    // Partout ailleurs, un champ `<x>Id` doit avoir sa relation en regard.
    const exempt = new Set([
      "LlmCall.runId",
      // Référence polymorphe : `targetType` décide de la table visée (docs/04 Verdict).
      "Verdict.targetId",
      // Identifiant d'une voix du moteur TTS (docs/04 : « voix TTS (V1.1) ») : une
      // référence EXTERNE, pas une clé étrangère vers une table BookForge.
      "AuthorPersona.voiceId",
    ]);
    for (const field of parsed.fields) {
      if (!/^\w+Id$/.test(field.name) || field.name === "id") continue;
      const key = `${field.model}.${field.name}`;
      if (exempt.has(key)) continue;
      const relationName = field.name.replace(/Id$/, "");
      const hasRelation = parsed.fields.some(
        (candidate) =>
          candidate.model === field.model &&
          candidate.attributes.includes(`fields: [${field.name}]`),
      );
      expect(hasRelation, `${key} n'a pas de relation « ${relationName} » en regard`).toBe(true);
    }
  });
});

describe("champs Json ↔ registre de schémas zod (docs/04, docs/16 §2)", () => {
  it("trouve des champs Json à vérifier (le test lui-même doit avoir du sens)", () => {
    // Garde-fou : si l'analyseur cassait, la boucle suivante passerait à vide et le
    // test deviendrait un faux vert — exactement ce que docs/16 cherche à éviter.
    expect(jsonFields.length).toBeGreaterThanOrEqual(20);
  });

  it("associe un schéma zod à CHAQUE champ Json du schéma Prisma", () => {
    const missing = jsonFields
      .map((field) => `${field.model}.${field.name}` as JsonFieldKey)
      .filter((key) => JSON_FIELD_SCHEMAS[key] === undefined);

    expect(
      missing,
      `Champs Json sans schéma zod miroir : ${missing.join(", ")}. ` +
        "Ajouter le schéma dans packages/shared/src/schemas/ puis l'enregistrer dans JSON_FIELD_SCHEMAS.",
    ).toEqual([]);
  });

  it("n'enregistre aucun schéma orphelin (champ disparu du schéma Prisma)", () => {
    const actual = new Set(jsonFields.map((field) => `${field.model}.${field.name}`));
    const orphans = registeredJsonFields().filter((key) => !actual.has(key));
    expect(orphans, `Schémas zod sans champ Json correspondant : ${orphans.join(", ")}`).toEqual(
      [],
    );
  });

  it("expose des schémas zod réellement utilisables (parse d'un objet vide ou refus net)", () => {
    for (const [key, schema] of Object.entries(JSON_FIELD_SCHEMAS)) {
      const result = schema.safeParse({});
      // Un schéma doit soit accepter l'objet vide (tout est optionnel/défaut), soit le
      // refuser avec des `issues` exploitables. Un schéma qui explose n'est pas utilisable.
      expect(typeof result.success, `${key} : safeParse n'a pas renvoyé de résultat`).toBe(
        "boolean",
      );
      if (!result.success) {
        expect(result.error.issues.length, `${key} : refus sans motif`).toBeGreaterThan(0);
      }
    }
  });
});

describe("migration de l'index unique partiel (docs/04 §3)", () => {
  const migrationPath = join(
    dbPackageRoot(),
    "prisma",
    "migrations",
    "20260726231000_run_actif_unique_par_livre",
    "migration.sql",
  );
  const migrationSql = readFileSync(migrationPath, "utf8");

  it("crée bien un index UNIQUE PARTIEL sur PipelineRun(bookId)", () => {
    expect(migrationSql).toMatch(/CREATE UNIQUE INDEX/i);
    expect(migrationSql).toMatch(/ON "PipelineRun"\s*\(\s*"bookId"\s*\)/i);
    expect(migrationSql).toMatch(/WHERE/i);
  });

  it("couvre exactement les statuts actifs déclarés dans le code", () => {
    // Si quelqu'un ajoute un statut « actif » côté code sans toucher à la migration,
    // deux runs simultanés redeviendraient possibles sur le même livre — corruption
    // silencieuse du manuscrit. Ce test lie les deux sources.
    for (const status of ACTIVE_RUN_STATUSES) {
      expect(migrationSql, `statut actif absent de la migration : ${status}`).toContain(
        `'${status}'`,
      );
    }
    const quoted = migrationSql.match(/'[a-z_]+'/g) ?? [];
    expect(new Set(quoted).size).toBe(ACTIVE_RUN_STATUSES.length);
  });
});
