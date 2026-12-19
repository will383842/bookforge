/**
 * LE COMPTAGE CONTRACTUEL DES GABARITS, ET L'HONNÊTETÉ DU SEED FACE À UN FICHIER ABSENT.
 *
 * docs/10 §4, littéralement : « le catalogue cœur compte 57 gabarits (référentiel des
 * tests) ; les gabarits de moule sont des `PromptTemplate` supplémentaires de phase
 * `moule`, déclarés par la config du moule qui les possède — les tests vérifient
 * « 57 + somme des gabarits déclarés par les moules seedés ». Ajouter un moule = ajouter
 * un fichier de config + ses gabarits + seeds, AUCUN code nouveau. »
 *
 * D'où la règle d'écriture de ce fichier : **aucun total n'est écrit en dur**. Le nombre
 * attendu est recalculé ici depuis `MOLD_SEEDS`, par une expression DIFFÉRENTE de celle du
 * code de production — sinon le test ne vérifierait que sa propre copie. Un total figé
 * (« 69 ») ferait rougir le gate au premier moule ajouté, quelqu'un mettrait le chiffre à
 * jour à la main, et ce geste EST le « code nouveau » que docs/10 §4 interdit.
 *
 * Ces tests sont PURS : aucune base de données. Le comportement en base est vérifié par
 * `seed.integration.test.ts`.
 */

import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { jsonSchemaDocumentSchema, knownOutputSchemaNames, PROMPT_PHASES } from "@bookforge/shared";
import { templatesRoot } from "@bookforge/prompts";
import { MOLD_SEEDS } from "./seed/molds";
import {
  CORE_PROMPT_COUNT,
  EMPTY_TEMPLATE_MARKER,
  MOLD_PROMPT_TEMPLATE_SEEDS,
  PROMPT_TEMPLATE_SEEDS,
  SEEDED_TEMPLATE_VERSION,
  checkSeedInvariants,
  declaredPromptTemplates,
  expectedPromptTemplateCount,
  resolvePromptTemplates,
  unknownOutputSchemaRefs,
} from "./seed";

/**
 * Le total attendu, recalculé DEPUIS LES CONFIGS. C'est la formule de docs/10 §4 écrite
 * telle quelle, et c'est le seul endroit de ce fichier qui a le droit de la connaître.
 */
function totalAttenduDepuisLesConfigs(): number {
  const gabaritsDeMoules = MOLD_SEEDS.reduce(
    (total, mold) => total + mold.config.templates.length,
    0,
  );
  return CORE_PROMPT_COUNT + gabaritsDeMoules;
}

/* ------------------------------------------------------------------ comptage contractuel */

describe("comptage des gabarits : 57 + somme des gabarits de moule (docs/10 §4)", () => {
  it("compte 57 gabarits au catalogue cœur (docs/07 §1)", () => {
    expect(PROMPT_TEMPLATE_SEEDS).toHaveLength(CORE_PROMPT_COUNT);
    expect(new Set(PROMPT_TEMPLATE_SEEDS.map((t) => t.key)).size).toBe(CORE_PROMPT_COUNT);
  });

  it("dérive les gabarits de moule des configs, sans en oublier ni en inventer", () => {
    // Reconstruit la liste par une autre voie que `MOLD_PROMPT_TEMPLATE_SEEDS` : si la
    // dérivation du code de production saute un moule, les deux listes divergent.
    const attendues = MOLD_SEEDS.flatMap((mold) => mold.config.templates.map((t) => t.key)).sort();
    const obtenues = [...MOLD_PROMPT_TEMPLATE_SEEDS.map((t) => t.key)].sort();
    expect(obtenues).toEqual(attendues);

    // Garde-fou : un référentiel de moules sans aucun gabarit rendrait tout le reste de ce
    // fichier vrai pour rien.
    expect(attendues.length).toBeGreaterThan(0);
  });

  it("attend « 57 + somme des gabarits déclarés par les moules », jamais un nombre figé", () => {
    expect(expectedPromptTemplateCount()).toBe(totalAttenduDepuisLesConfigs());
    expect(declaredPromptTemplates()).toHaveLength(totalAttenduDepuisLesConfigs());
  });

  it("rattache chaque gabarit de moule à son moule, en phase « moule »", () => {
    const clesDeMoules = new Set(MOLD_SEEDS.map((mold) => mold.key));
    for (const template of MOLD_PROMPT_TEMPLATE_SEEDS) {
      expect(template.phase, `${template.key} : phase attendue « moule »`).toBe("moule");
      expect(clesDeMoules.has(template.moldKey), `${template.key} : moule inconnu`).toBe(true);
      expect(template.role.length, `${template.key} : rôle vide`).toBeGreaterThan(0);
    }
  });

  it("sépare le cœur du moule dans la liste des gabarits déclarés", () => {
    const declared = declaredPromptTemplates();
    expect(declared.filter((t) => t.origin === "coeur")).toHaveLength(CORE_PROMPT_COUNT);
    expect(declared.filter((t) => t.origin === "moule")).toHaveLength(
      MOLD_PROMPT_TEMPLATE_SEEDS.length,
    );
    // Aucun gabarit cœur ne porte la phase « moule » : c'est ce qui rend le décompte des
    // 57 mesurable en base par `phase != 'moule'` (DECISIONS D-011).
    for (const template of declared.filter((t) => t.origin === "coeur")) {
      expect(
        template.phase,
        `${template.key} : un gabarit cœur ne peut être de phase moule`,
      ).not.toBe("moule");
    }
  });
});

/* ------------------------------------------------------------------------- invariants */

describe("checkSeedInvariants (docs/03 §3, docs/07 §1, docs/10 §4)", () => {
  it("ne remonte AUCUN problème sur le référentiel du dépôt", () => {
    expect(checkSeedInvariants()).toEqual([]);
  });

  it("interdit toute collision entre une clé de moule et le catalogue cœur", () => {
    const coeur = new Set(PROMPT_TEMPLATE_SEEDS.map((t) => t.key));
    const collisions = MOLD_PROMPT_TEMPLATE_SEEDS.filter((t) => coeur.has(t.key));
    // Une collision passerait inaperçue au comptage : `upsert` sur `key_version` écraserait
    // un des 57 au lieu d'ajouter une ligne, et le total resterait « juste ».
    expect(collisions.map((t) => t.key)).toEqual([]);
  });

  it("interdit une même clé de gabarit déclarée par deux moules", () => {
    const cles = MOLD_PROMPT_TEMPLATE_SEEDS.map((t) => t.key);
    expect(new Set(cles).size).toBe(cles.length);
  });

  it("n'utilise que des phases connues (docs/04, D-011)", () => {
    const connues = new Set<string>(PROMPT_PHASES);
    for (const template of declaredPromptTemplates()) {
      expect(connues.has(template.phase), `${template.key} : phase « ${template.phase} »`).toBe(
        true,
      );
    }
  });
});

/* -------------------------------------------------- résolution depuis le disque (docs/07 §1) */

describe("résolution des gabarits depuis packages/prompts/templates (docs/07 §1)", () => {
  const catalogue = resolvePromptTemplates();

  it("résout exactement le nombre contractuel de gabarits", () => {
    expect(catalogue.templates).toHaveLength(totalAttenduDepuisLesConfigs());
  });

  it("charge le VRAI texte des 57 gabarits cœur — aucun placeholder résiduel", () => {
    const coeur = catalogue.templates.filter((t) => t.origin === "coeur");
    expect(coeur).toHaveLength(CORE_PROMPT_COUNT);

    for (const template of coeur) {
      expect(template.missing, `${template.key} : fichier .md absent du dépôt`).toBe(false);
      expect(template.template, `${template.key} : texte encore vide`).not.toContain(
        EMPTY_TEMPLATE_MARKER,
      );
      expect(template.template.length, `${template.key} : texte trop court`).toBeGreaterThan(200);
      // Le corps seul est stocké : l'en-tête YAML a déjà ses colonnes (`phase`, `model`,
      // `outputSchema`) et le compilateur ne lit que le corps.
      expect(template.template.startsWith("---"), `${template.key} : en-tête YAML en base`).toBe(
        false,
      );
      expect(template.version).toBe(SEEDED_TEMPLATE_VERSION);
    }
  });

  it("donne à chaque gabarit un outputSchema conforme au miroir zod de la colonne", () => {
    for (const template of catalogue.templates) {
      const parsed = jsonSchemaDocumentSchema.safeParse(template.outputSchema);
      expect(parsed.success, `${template.key} : outputSchema non conforme`).toBe(true);
    }
  });

  it("renvoie vers un schéma de sortie nommé pour chaque gabarit rédigé (docs/07 §2)", () => {
    expect(knownOutputSchemaNames().length).toBeGreaterThan(0);
    for (const template of catalogue.templates.filter((t) => !t.missing)) {
      expect(template.outputSchema.$ref, `${template.key} : aucun schéma référencé`).toBeDefined();
      expect(template.outputSchema.$ref).toMatch(/Schema$/);
    }
  });

  it("marque explicitement l'absence de schéma quand le gabarit manque", () => {
    for (const template of catalogue.templates.filter((t) => t.missing)) {
      expect(template.outputSchema.$ref).toBeUndefined();
      expect(template.outputSchema["x-bookforge-template-missing"]).toBe(true);
    }
  });

  it("ne laisse traîner aucun fichier de gabarit que personne ne déclare", () => {
    expect(catalogue.orphanKeys).toEqual([]);
  });
});

/* ------------------------------------------- une absence n'est JAMAIS un succès silencieux */

describe("gabarit sans fichier : placeholder explicite et absence déclarée", () => {
  const temporaires: string[] = [];

  afterAll(() => {
    for (const dir of temporaires) rmSync(dir, { recursive: true, force: true });
  });

  it("déclare TOUS les gabarits manquants quand la racine n'existe pas", () => {
    const catalogue = resolvePromptTemplates(join(tmpdir(), "bookforge-racine-inexistante"));

    expect(catalogue.templates).toHaveLength(totalAttenduDepuisLesConfigs());
    expect(catalogue.missingKeys).toHaveLength(totalAttenduDepuisLesConfigs());
    for (const template of catalogue.templates) {
      expect(template.missing, `${template.key} : absence non signalée`).toBe(true);
      expect(template.template).toContain(EMPTY_TEMPLATE_MARKER);
      // Le placeholder porte le RÔLE : même vide, la ligne dit à quoi elle sert.
      expect(template.template).toContain("Rôle :");
    }
  });

  it("ne signale QUE ce qui manque quand une partie des gabarits est là", () => {
    const racine = mkdtempSync(join(tmpdir(), "bookforge-gabarits-"));
    temporaires.push(racine);
    mkdirSync(join(racine, "ecriture"), { recursive: true });
    cpSync(
      join(templatesRoot(), "ecriture", "E1-voix-auteur.md"),
      join(racine, "ecriture", "E1-voix-auteur.md"),
    );

    const catalogue = resolvePromptTemplates(racine);
    const present = catalogue.templates.find((t) => t.key === "E1-voix-auteur");

    expect(present?.missing).toBe(false);
    expect(present?.outputSchema.$ref).toBe("voiceGuideSchema");
    expect(catalogue.missingKeys).toHaveLength(totalAttenduDepuisLesConfigs() - 1);
    expect(catalogue.missingKeys).not.toContain("E1-voix-auteur");
    // Les gabarits de moule non encore rédigés en font partie, nommément.
    for (const template of MOLD_PROMPT_TEMPLATE_SEEDS) {
      expect(catalogue.missingKeys).toContain(template.key);
    }
  });

  it("signale un fichier de gabarit que le référentiel ne déclare pas", () => {
    const racine = mkdtempSync(join(tmpdir(), "bookforge-orphelin-"));
    temporaires.push(racine);
    mkdirSync(join(racine, "ecriture"), { recursive: true });

    // Un gabarit syntaxiquement parfait, mais dont la clé n'est déclarée ni par le
    // catalogue cœur ni par une config de moule : il ne sera JAMAIS écrit en base. Le
    // silence sur ce cas ferait croire à son auteur que son travail est branché.
    writeFileSync(
      join(racine, "ecriture", "X99-gabarit-fantome.md"),
      [
        "---",
        "key: X99-gabarit-fantome",
        "phase: ecriture",
        "model: sonnet",
        "outputSchema: voiceGuideSchema",
        "---",
        "",
        "RÔLE : gabarit que personne ne déclare.",
      ].join("\n"),
      "utf8",
    );

    expect(resolvePromptTemplates(racine).orphanKeys).toEqual(["X99-gabarit-fantome"]);
  });

  it("nomme les schémas de sortie référencés mais introuvables (docs/07 §2, §4)", () => {
    const racine = mkdtempSync(join(tmpdir(), "bookforge-schema-mort-"));
    temporaires.push(racine);
    mkdirSync(join(racine, "ecriture"), { recursive: true });

    // Un gabarit du catalogue cœur qui renvoie vers un schéma zod qui n'existe pas. Le
    // refus appartient à VÉRIF-PROMPTS niveau 1 (docs/07 §4, `packages/prompts/linter.ts`) :
    // le seed, lui, charge — mais il ne peut pas se taire là-dessus, sinon la panne
    // n'apparaîtrait qu'à l'instant du lancement d'un livre.
    writeFileSync(
      join(racine, "ecriture", "E1-voix-auteur.md"),
      [
        "---",
        "key: E1-voix-auteur",
        "phase: ecriture",
        "model: opus",
        "outputSchema: schemaQuiNExistePasSchema",
        "---",
        "",
        "RÔLE : gabarit dont le schéma de sortie est mort.",
      ].join("\n"),
      "utf8",
    );

    const inconnus = unknownOutputSchemaRefs(resolvePromptTemplates(racine));
    expect(inconnus).toContain("E1-voix-auteur → « schemaQuiNExistePasSchema »");

    // Et un gabarit ABSENT ne compte pas comme un renvoi mort : il n'en porte aucun.
    expect(inconnus).toHaveLength(1);
  });
});

/** Noms d'auteurs et de livres d'inspiration : jamais dans une recette (4a.3-A). */
const NOMS_INTERDITS = [
  "Hormozi",
  "Kiyosaki",
  "Carnegie",
  "Père riche",
  "Comment se faire des amis",
  "autoroute du millionnaire",
  "DeMarco",
];

function normaliser(texte: string): string {
  return texte.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/** Rend les noms interdits trouvés (normalisés) dans le texte. */
function nomsInterditsDansTexte(
  texte: string,
  interdits: readonly string[] = NOMS_INTERDITS,
): string[] {
  const t = normaliser(texte);
  return interdits.map(normaliser).filter((n) => n.length > 0 && t.includes(n));
}

/* ------------------------------------------------------- plan de clarté 1.5 à 1.7 */

describe("profils de narration et juges (plan de clarté)", () => {
  it("seede 5 profils, dont « Williams Jullin » et la voix frontale neutre, sans retirer les autres", async () => {
    const { NARRATION_SEEDS } = await import("./seed");
    const noms = NARRATION_SEEDS.map((profil) => profil.name);
    expect(noms).toHaveLength(5);
    expect(noms).toEqual(
      expect.arrayContaining([
        "Fable à deux mentors",
        "Frontal provocateur",
        "Anecdotes en rafale bienveillantes",
        "Williams Jullin",
        "Voix frontale qui démonte les idées reçues",
      ]),
    );
  });

  it("D-171 : H-harmonie, X-exactitude et V-voix s'abstiennent quand leur contexte est vide", async () => {
    const { JUDGE_SEEDS } = await import("./seed");
    for (const cle of ["H-harmonie", "X-exactitude", "V-voix"]) {
      for (const j of JUDGE_SEEDS.filter((x) => x.key === cle)) {
        const marque = j.language === "fr" ? "NON JUGÉ" : "NOT JUDGED";
        expect(j.rubric.mission, `${cle} ${j.language}`).toContain(marque);
        expect(j.rubric.mission, `${cle} ${j.language}`).toMatch(
          j.language === "fr" ? /vide|absent/ : /empty|missing/,
        );
      }
    }
  });

  it("D-171 : les juges texte seul n'ont pas de règle d'abstention (ils n'ont aucun contexte à lire)", async () => {
    const { JUDGE_SEEDS } = await import("./seed");
    for (const j of JUDGE_SEEDS.filter((x) => x.key === "L12-clarte" || x.key === "L-lecteur")) {
      expect(j.rubric.mission).not.toContain("NON JUGÉ");
    }
  });

  it("compte 56 définitions de juges : 28 clés × 2 langues (23 anciennes + 5 de clarté)", async () => {
    const { JUDGE_SEEDS } = await import("./seed");
    expect(JUDGE_SEEDS).toHaveLength(56);
    expect(new Set(JUDGE_SEEDS.map((j) => j.key)).size).toBe(28);
  });

  it("garde les 23 juges anciens, intacts, dans leur ordre", async () => {
    const { JUDGE_SEEDS, JUDGE_SEEDS_CLARTE } = await import("./seed/judges");
    const anciens = JUDGE_SEEDS.filter((j) => !JUDGE_SEEDS_CLARTE.some((n) => n.key === j.key));
    expect(anciens).toHaveLength(46);
    expect(new Set(anciens.map((j) => j.key)).size).toBe(23);
    expect(anciens.some((j) => j.key.startsWith("J1-"))).toBe(true);
  });

  it("ajoute les cinq juges de clarté en français ET en anglais, grilles ancrées valides", async () => {
    const { JUDGE_SEEDS } = await import("./seed");
    const { judgeRubricSchema } = await import("@bookforge/shared");
    for (const cle of ["L12-clarte", "H-harmonie", "X-exactitude", "V-voix", "L-lecteur"]) {
      for (const langue of ["fr", "en"]) {
        const j = JUDGE_SEEDS.find((x) => x.key === cle && x.language === langue);
        expect(j, `${cle}/${langue}`).toBeDefined();
        const rubrique = judgeRubricSchema.parse(j?.rubric);
        for (const critere of rubrique.criteria) {
          expect(critere.anchors.length, `${cle}/${critere.key}`).toBeGreaterThanOrEqual(3);
        }
      }
    }
  });

  it("L-lecteur conseille sans bloquer ; les quatre autres bloquent", async () => {
    const { JUDGE_SEEDS } = await import("./seed");
    for (const j of JUDGE_SEEDS.filter((x) => x.key === "L-lecteur"))
      expect(j.blocking).toBe(false);
    for (const cle of ["L12-clarte", "H-harmonie", "X-exactitude", "V-voix"]) {
      for (const j of JUDGE_SEEDS.filter((x) => x.key === cle)) expect(j.blocking, cle).toBe(true);
    }
  });

  it("L12-clarte lit le texte seul : sa grille ne parle ni de fiche ni de bible", async () => {
    const { JUDGE_SEEDS_CLARTE } = await import("./seed/judges");
    for (const j of JUDGE_SEEDS_CLARTE.filter(
      (x) => x.key === "L12-clarte" || x.key === "L-lecteur",
    )) {
      expect(JSON.stringify(j.rubric).toLowerCase(), j.language).not.toMatch(/fiche|bible|brief/);
    }
  });

  it("ne nomme aucun auteur ni livre d'inspiration dans les profils", async () => {
    const { NARRATION_SEEDS } = await import("./seed");
    for (const profil of NARRATION_SEEDS) {
      expect(profil.inspiredBy, profil.name).toBeUndefined();
    }
  });

  it("les juges portent la même règle de répétition que les gabarits", async () => {
    const { JUDGE_SEEDS } = await import("./seed");
    const j5 = JSON.stringify(JUDGE_SEEDS.filter((j) => j.key.startsWith("J5-")));
    expect(j5).toContain("revient environ trois fois");
    expect(j5).not.toContain("DOIT revenir");
    expect(j5).not.toContain("MUST recur");
  });

  it("J5 : la phrase clé voulue et la réexplication d'un mot maison ne sont pas des redites", async () => {
    const { JUDGE_SEEDS } = await import("./seed");
    for (const j of JUDGE_SEEDS.filter((x) => x.key.startsWith("J5-"))) {
      const texte = JSON.stringify(j.rubric);
      if (j.language === "fr") {
        expect(texte, j.key).toContain(
          "la courte réexplication d'un mot maison n'est pas une redite",
        );
        expect(texte, j.key).toContain("la phrase clé voulue n'est pas une redite");
      } else {
        expect(texte, j.key).toContain("a short re-explanation of a house word is not redundancy");
        expect(texte, j.key).toContain("the intended key sentence is not redundancy");
      }
    }
  });

  it("J6 : aucun nombre de mots écrit en dur, tout renvoie au seuil reçu de S6", async () => {
    const { JUDGE_SEEDS } = await import("./seed");
    for (const j of JUDGE_SEEDS.filter((x) => x.key.startsWith("J6-"))) {
      const texte = JSON.stringify(j.rubric);
      expect(texte, `${j.key} ${j.language}`).not.toMatch(/\b(600|400|800|1[ ,]?000)\b/);
      expect(texte, `${j.key} ${j.language}`).toContain(
        j.language === "fr" ? "seuil" : "threshold",
      );
    }
  });

  it("chaque profil porte une recette de style valide (4a.3-A)", async () => {
    const { NARRATION_SEEDS } = await import("./seed");
    const { narrationMechanicsSchema } = await import("@bookforge/shared");
    for (const profil of NARRATION_SEEDS) {
      const parsed = narrationMechanicsSchema.parse(profil.mechanics);
      const recette = parsed.recette;
      expect(recette, profil.name).toBeDefined();
      if (recette === undefined) continue;
      for (const champ of ["ouverture", "moteur", "placeDuPrincipe", "fin"] as const) {
        expect(recette[champ].length, `${profil.name} ${champ}`).toBeGreaterThan(10);
      }
      expect(recette.histoiresParChapitre.min, profil.name).toBeGreaterThanOrEqual(0);
      expect(recette.histoiresParChapitre.max, profil.name).toBeGreaterThanOrEqual(
        recette.histoiresParChapitre.min,
      );
    }
  });

  it("le contrôle des noms interdits attrape un nom d'auteur ou de livre (insensible à la casse et aux accents)", () => {
    expect(nomsInterditsDansTexte("dans l'esprit d'Alex HORMOZI")).toContain("hormozi");
    expect(nomsInterditsDansTexte("comme « Père riche, père pauvre »")).toContain("pere riche");
    expect(nomsInterditsDansTexte("L'Autoroute du Millionnaire")).toContain(
      "autoroute du millionnaire",
    );
    expect(nomsInterditsDansTexte("Une histoire puis une règle simple.")).toEqual([]);
  });

  it("aucun nom d'auteur ni de livre dans une recette, ni le nom ou la source du profil", async () => {
    const { NARRATION_SEEDS } = await import("./seed");
    for (const profil of NARRATION_SEEDS) {
      const mecaniques = profil.mechanics as { recette?: unknown; inspiredBy?: string };
      const recette = JSON.stringify(mecaniques.recette ?? "");
      const interdits = [
        ...NOMS_INTERDITS,
        ...(mecaniques.inspiredBy !== undefined ? [mecaniques.inspiredBy] : []),
        ...(profil.name === "Williams Jullin" ? [] : [profil.name]),
      ];
      expect(nomsInterditsDansTexte(recette, interdits), profil.name).toEqual([]);
    }
  });

  it("la voix frontale neutre ne porte ni titre ni auteur d'inspiration", async () => {
    const { NARRATION_SEEDS } = await import("./seed");
    const profil = NARRATION_SEEDS.find(
      (p) => p.name === "Voix frontale qui démonte les idées reçues",
    );
    expect(profil).toBeDefined();
    const texte = JSON.stringify(profil);
    expect(nomsInterditsDansTexte(texte)).toEqual([]);
    expect(normaliser(texte)).not.toMatch(/autoroute|millionnaire|route/);
  });

  it("une recette ne demande jamais plus de 6 histoires par chapitre", async () => {
    const { NARRATION_SEEDS } = await import("./seed");
    for (const profil of NARRATION_SEEDS) {
      const r = (profil.mechanics as { recette: { histoiresParChapitre: { max: number } } })
        .recette;
      expect(r.histoiresParChapitre.max, profil.name).toBeLessThanOrEqual(6);
    }
  });

  it("Williams Jullin : l'inaction est dite sans peur ni urgence artificielle", async () => {
    const { NARRATION_SEEDS } = await import("./seed");
    const profil = NARRATION_SEEDS.find((p) => p.name === "Williams Jullin");
    const texte = JSON.stringify(profil);
    expect(texte).not.toContain("Ce que l'inaction coûte, dit simplement");
    expect(texte).toContain("Ce que l'inaction coûte, dit sans peur ni urgence artificielle");
  });
});
