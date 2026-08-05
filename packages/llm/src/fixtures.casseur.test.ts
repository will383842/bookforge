/**
 * RELECTURE ADVERSARIALE — FIXTURES ET RÉSOLUTION DU MOCK (docs/17 §5, rôle « casseur »).
 *
 * ADR-8 : « toute la chaîne doit tourner SANS Claude ». Tout ce qui est vert dans ce dépôt
 * l'est donc contre ces fichiers-là. Une fixture qui en écrase silencieusement une autre ne
 * casse rien : elle rend le Livre d'Or vert avec un contenu que personne n'a choisi, et
 * c'est la pire panne possible pour un socle de test — celle qui ne se voit pas.
 *
 * Les attaques portent sur les trois points où deux clés peuvent se confondre : le disque
 * (deux fichiers), la normalisation (`:` → `-`) et la résolution en deux temps du transport.
 */

import { afterEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BookForgeError } from "@bookforge/shared";
import { z } from "zod";
import { loadFixtures } from "./fixtures";
import { createMockGateway, fixtureKey, MockTransport } from "./mock";
import type { LlmRequest } from "./types";

/* ------------------------------------------------------------------ outillage */

const racines: string[] = [];

function racineTemporaire(): string {
  const racine = mkdtempSync(join(tmpdir(), "bookforge-casseur-fixtures-"));
  racines.push(racine);
  return racine;
}

function ecrire(racine: string, chemin: string, contenu: unknown): void {
  const complet = join(racine, chemin);
  mkdirSync(join(complet, ".."), { recursive: true });
  writeFileSync(complet, JSON.stringify(contenu), "utf8");
}

afterEach(() => {
  for (const racine of racines.splice(0)) rmSync(racine, { recursive: true, force: true });
});

function requete(overrides: Partial<LlmRequest> = {}): LlmRequest {
  return {
    promptKey: "E3-redacteur-chapitre",
    compiled: "corps du prompt",
    model: "opus",
    outputSchema: z.unknown(),
    meta: { context: "test du casseur" },
    ...overrides,
  };
}

/* ================================================== deux fichiers, une seule clé */

describe("deux fichiers pour une même clé (docs/05 §5)", () => {
  it("refuse le doublon quand le sous-dossier est lu AVANT le fichier", () => {
    // Cas nominal du contrôle existant : `readdirSync` rend `a-jeu/` avant `z-cle.json`,
    // donc la clé est déjà posée quand le fichier arrive.
    const racine = racineTemporaire();
    ecrire(racine, join("a-jeu", "z-cle.json"), { source: "sous-dossier" });
    ecrire(racine, "z-cle.json", { source: "racine" });
    expect(() => loadFixtures(racine)).toThrow(BookForgeError);
  });

  it("refuse AUSSI le doublon quand le fichier est lu avant le sous-dossier", () => {
    // DÉFAUT TROUVÉ (important) : la descente récursive fait
    // `Object.assign(fixtures, loadFixtures(sousDossier))`, ce qui ÉCRASE sans passer par
    // le contrôle de doublon — lequel ne regarde que le `Record` en cours de construction.
    // Le refus dépend donc de l'ORDRE ALPHABÉTIQUE : `a-jeu/z-cle.json` + `z-cle.json` est
    // refusé (test précédent), `a-cle.json` + `z-jeu/a-cle.json` passe en silence, et c'est
    // la fixture du sous-dossier qui gagne. « Le second écraserait le premier en silence, et
    // le Livre d'Or partirait avec un contenu que personne n'a choisi » — c'est le
    // commentaire du code, et c'est ce qui se produit une fois sur deux.
    const racine = racineTemporaire();
    ecrire(racine, "a-cle.json", { source: "racine" });
    ecrire(racine, join("z-jeu", "a-cle.json"), { source: "sous-dossier" });
    expect(() => loadFixtures(racine)).toThrow(BookForgeError);
  });

  it("refuse une fixture illisible au lieu de la sauter", () => {
    const racine = racineTemporaire();
    writeFileSync(join(racine, "casse.json"), "{ ceci n'est pas du JSON", "utf8");
    expect(() => loadFixtures(racine)).toThrow(BookForgeError);
  });

  it("ignore les fichiers qui ne sont pas des fixtures, et le dossier absent", () => {
    const racine = racineTemporaire();
    writeFileSync(join(racine, "README.md"), "# notes", "utf8");
    expect(loadFixtures(racine)).toEqual({});
    expect(loadFixtures(join(racine, "nulle-part"))).toEqual({});
  });
});

/* ============================================== normalisation des clés d'étape */

describe("clé de fixture par étape — `:` remplacé par `-`", () => {
  it("normalise les deux-points des clés d'étape (nom de fichier Windows)", () => {
    expect(fixtureKey("E3-redacteur-chapitre", "E3:chapitre:2")).toBe(
      "E3-redacteur-chapitre@E3-chapitre-2",
    );
    expect(fixtureKey("T2-traducteur-chapitre", "T2:en:chapitre:1")).toBe(
      "T2-traducteur-chapitre@T2-en-chapitre-1",
    );
  });

  it("confond deux étapes distinctes dont les clés ne diffèrent que par un `:`", () => {
    // Constaté, non échoué : la normalisation n'est pas INJECTIVE. Les clés du plan
    // d'aujourd'hui ne se percutent pas, mais un gabarit de moule nommé `P1:fiche` produirait
    // `MOULE:P1:fiche` et `MOULE:P1-fiche` — deux étapes différentes, UNE seule fixture, donc
    // deux étapes servies par la même réponse sans que rien ne le signale. C'est exactement
    // la panne que la résolution par `stepKey` a été introduite pour supprimer (trois
    // chapitres identiques). Un séparateur qui ne peut pas apparaître dans une clé d'étape
    // (`__`) ou un refus explicite des clés ambiguës supprimerait le cas.
    expect(fixtureKey("MOULE", "MOULE:P1:fiche")).toBe(fixtureKey("MOULE", "MOULE:P1-fiche"));
  });
});

/* ================================================ résolution et fixture absente */

describe("résolution des fixtures par le transport (docs/05 §5)", () => {
  it("préfère la fixture de l'ÉTAPE à celle du gabarit", () => {
    // Sans ce classement, les trois chapitres du Livre d'Or recevraient la même réponse et
    // le test passerait en ne prouvant rien.
    const transport = new MockTransport({
      fixtures: {
        "E3-redacteur-chapitre": { content: "générique" },
        "E3-redacteur-chapitre@E3-chapitre-2": { content: "chapitre deux" },
      },
    });
    return Promise.all([
      transport.send({
        request: requete({ meta: { context: "c", stepKey: "E3:chapitre:2" } }),
        model: "claude-opus",
      }),
      transport.send({
        request: requete({ meta: { context: "c", stepKey: "E3:chapitre:1" } }),
        model: "claude-opus",
      }),
    ]).then(([deux, un]) => {
      expect(JSON.parse(deux.text)).toEqual({ content: "chapitre deux" });
      expect(JSON.parse(un.text)).toEqual({ content: "générique" });
    });
  });

  it("dit exactement quel fichier ajouter quand la fixture manque", async () => {
    // Un mock qui inventerait une réponse rendrait tous les tests menteurs. Le message doit
    // porter les DEUX clés acceptables et le dossier où les déposer, sans quoi le lecteur
    // doit relire `mock.ts` pour comprendre ce qu'on attend de lui.
    const transport = new MockTransport({ fixtures: {} });
    await expect(
      transport.send({
        request: requete({ meta: { context: "c", stepKey: "E3:chapitre:2" } }),
        model: "claude-opus",
      }),
    ).rejects.toThrow(BookForgeError);

    const erreur = await transport
      .send({
        request: requete({ meta: { context: "c", stepKey: "E3:chapitre:2" } }),
        model: "claude-opus",
      })
      .catch((error: unknown) => error);
    const message = erreur instanceof Error ? erreur.message : String(erreur);
    expect(message).toContain("E3-redacteur-chapitre@E3-chapitre-2");
    expect(message).toContain("E3-redacteur-chapitre");
    expect(message).toContain("packages/llm/fixtures");
  });

  it("compte les appels par GABARIT, jamais par étape", () => {
    // Constaté, non échoué, mais lourd de conséquences pour les scénarios d'échec : les
    // compteurs — donc `quotaOnce`, `timeoutOnce`, `schemaErrorOnce` et `transientFailures` —
    // sont indexés par `promptKey`. Il est donc IMPOSSIBLE de demander au mock « tombe en
    // panne de quota pendant le chapitre 2 » : le scénario frappe toujours le premier appel
    // du gabarit, c'est-à-dire le chapitre 1. Éprouver une pause quota au pire moment exige
    // aujourd'hui d'écrire son propre transport, ce que le casseur a dû faire
    // (`drive.casseur.test.ts`). Un `scenarios` indexable par clé d'étape rendrait le mock
    // capable de décrire le cas que docs/06 §5 juge contractuel.
    const gateway = createMockGateway({
      loadFromDisk: false,
      fixtures: { "E3-redacteur-chapitre": { content: "peu importe" } },
    });
    expect(gateway.transport.callCount("E3-redacteur-chapitre")).toBe(0);
    return gateway
      .run({ ...requete(), meta: { context: "c", stepKey: "E3:chapitre:1" } })
      .then(() => gateway.run({ ...requete(), meta: { context: "c", stepKey: "E3:chapitre:2" } }))
      .then(() => {
        // Deux étapes distinctes, un seul compteur : le mock ne sait pas les distinguer.
        expect(gateway.transport.callCount("E3-redacteur-chapitre")).toBe(2);
      });
  });
});
