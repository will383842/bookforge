import { describe, expect, it } from "vitest";
import {
  AUDIENCES,
  CHAPTER_KINDS,
  MODEL_INTENTS,
  MOLD_KEYS,
  PROMPT_PHASES,
  audienceSchema,
  chapterKindSchema,
  jsonSchemaDocumentSchema,
  jsonValueSchema,
  localeSchema,
  modelIntentSchema,
  moldKeySchema,
  promptPhaseSchema,
  scoreSchema,
  sliderSchema,
  sourceRefSchema,
} from "./common";

describe("localeSchema (docs/12 : FR source, EN cible native)", () => {
  it("accepte les deux langues du produit", () => {
    // La langue est une DIMENSION (docs/04 §2) : elle est fermée, pas libre.
    expect(localeSchema.safeParse("fr").success).toBe(true);
    expect(localeSchema.safeParse("en").success).toBe(true);
  });

  it("refuse une langue hors périmètre produit", () => {
    // `de` est une langue réelle mais non supportée : l'accepter ferait entrer en base
    // une ligne qu'aucun pipeline ne sait fabriquer.
    expect(localeSchema.safeParse("de").success).toBe(false);
  });

  it("refuse une variante régionale et une casse fantaisiste", () => {
    // Les codes viennent de LOCALES tels quels ; `fr-FR` ou `FR` créeraient deux
    // identités pour une même langue et casseraient les jointures par locale.
    expect(localeSchema.safeParse("fr-FR").success).toBe(false);
    expect(localeSchema.safeParse("FR").success).toBe(false);
  });
});

describe("scoreSchema (grilles des juges, docs/08 §1)", () => {
  it("accepte les bornes exactes 0 et 10", () => {
    // Un juge peut légitimement mettre 0 ou 10 : les bornes sont incluses.
    expect(scoreSchema.safeParse(0).success).toBe(true);
    expect(scoreSchema.safeParse(10).success).toBe(true);
  });

  it("accepte une note décimale dans l'intervalle", () => {
    expect(scoreSchema.safeParse(7.5).success).toBe(true);
  });

  it("refuse une note au-dessus du plafond (10.1)", () => {
    // Cas réel : un juge — ou un LLM — qui « déborde » la grille. Une note > 10
    // fausserait toute moyenne pondérée du Tribunal.
    expect(scoreSchema.safeParse(10.1).success).toBe(false);
  });

  it("refuse une note négative", () => {
    expect(scoreSchema.safeParse(-0.1).success).toBe(false);
  });

  it("refuse une note transmise sous forme de chaîne", () => {
    // Sortie LLM fréquente : `"8"` au lieu de `8`. Pas de coercition volontaire ici,
    // sinon `""` deviendrait 0 et une absence de note passerait pour un zéro.
    expect(scoreSchema.safeParse("8").success).toBe(false);
  });

  it("refuse NaN et l'infini", () => {
    // `z.number()` seul accepte NaN dans certaines versions ; on verrouille le cas car
    // une moyenne contaminée par NaN rend tout le verdict illisible.
    expect(scoreSchema.safeParse(Number.NaN).success).toBe(false);
    expect(scoreSchema.safeParse(Number.POSITIVE_INFINITY).success).toBe(false);
  });
});

describe("sliderSchema (curseur du wizard 0-100, docs/10 §1)", () => {
  it("accepte les bornes exactes 0 et 100", () => {
    expect(sliderSchema.safeParse(0).success).toBe(true);
    expect(sliderSchema.safeParse(100).success).toBe(true);
  });

  it("refuse -1 et 101, juste au-delà des bornes", () => {
    // Cas réel : un curseur piloté au clavier ou une valeur recopiée d'un autre barème.
    expect(sliderSchema.safeParse(-1).success).toBe(false);
    expect(sliderSchema.safeParse(101).success).toBe(false);
  });

  it("refuse une valeur non entière", () => {
    // Le curseur est cranté : 50.5 n'existe pas dans l'UI, sa présence signale un bug
    // de conversion (pourcentage calculé, pas choisi).
    expect(sliderSchema.safeParse(50.5).success).toBe(false);
  });

  it("refuse une valeur absente ou nulle", () => {
    expect(sliderSchema.safeParse(null).success).toBe(false);
    expect(sliderSchema.safeParse(undefined).success).toBe(false);
  });
});

describe("AUDIENCES / audienceSchema (annexe 99 L.2bis)", () => {
  it("fige la liste des publics cibles", () => {
    // `Book.audience` (docs/04) est un `String` en base : la liste zod EST le contrôle.
    expect(AUDIENCES).toEqual(["dirigeants", "grand-public", "debutants", "experts", "tous"]);
  });

  it("accepte chaque public de la liste", () => {
    for (const audience of AUDIENCES) {
      expect(audienceSchema.safeParse(audience).success).toBe(true);
    }
  });

  it("refuse un public inexistant et une orthographe accentuée", () => {
    // `débutants` (accentué) est la faute la plus probable : les slugs sont sans accent,
    // sinon le seed du wizard et la ligne en base ne se rejoindraient jamais.
    expect(audienceSchema.safeParse("debutant").success).toBe(false);
    expect(audienceSchema.safeParse("débutants").success).toBe(false);
    expect(audienceSchema.safeParse("enfants").success).toBe(false);
  });
});

describe("MOLD_KEYS / moldKeySchema (docs/04 `Mold.key`, annexe 99 L.2)", () => {
  it("compte exactement 9 moules éditoriaux", () => {
    // Le chiffre est fixé par les docs : un 10e moule ajouté sans mise à jour des specs
    // doit faire tomber ce test.
    expect(MOLD_KEYS).toHaveLength(9);
  });

  it("contient les 9 clés attendues, sans doublon", () => {
    expect(MOLD_KEYS).toEqual([
      "essai",
      "guide",
      "marque",
      "technique",
      "prompts",
      "skills",
      "automatisations",
      "workbook",
      "fiction",
    ]);
    expect(new Set(MOLD_KEYS).size).toBe(MOLD_KEYS.length);
  });

  it("accepte chaque clé de moule", () => {
    for (const key of MOLD_KEYS) {
      expect(moldKeySchema.safeParse(key).success).toBe(true);
    }
  });

  it("refuse une clé de moule inconnue ou mal orthographiée", () => {
    // `essais` au pluriel et `roman` (nom courant du moule `fiction`) sont les deux
    // erreurs attendues d'une config de moule écrite à la main.
    expect(moldKeySchema.safeParse("essais").success).toBe(false);
    expect(moldKeySchema.safeParse("roman").success).toBe(false);
  });
});

describe("PROMPT_PHASES / promptPhaseSchema (docs/04 `PromptTemplate.phase`)", () => {
  it("contient la phase `moule` ajoutée par la décision D-011", () => {
    // Sans cette phase, les gabarits propres à un moule seraient indiscernables des
    // 57 gabarits cœur et le comptage de docs/10 §4 serait impossible.
    expect(PROMPT_PHASES).toContain("moule");
  });

  it("conserve les neuf phases de docs/04 dans l'ordre, `moule` en supplément", () => {
    expect(PROMPT_PHASES).toEqual([
      "strategie",
      "recherche",
      "architecture",
      "ecriture",
      "reecriture",
      "images",
      "audio",
      "traduction",
      "buzz",
      "moule",
    ]);
    expect(PROMPT_PHASES).toHaveLength(10);
  });

  it("accepte chaque phase du catalogue", () => {
    for (const phase of PROMPT_PHASES) {
      expect(promptPhaseSchema.safeParse(phase).success).toBe(true);
    }
  });

  it("refuse une phase inconnue ou accentuée", () => {
    // `stratégie` accentué et `moules` au pluriel : deux typos plausibles dans un
    // fichier de catalogue rédigé en français.
    expect(promptPhaseSchema.safeParse("stratégie").success).toBe(false);
    expect(promptPhaseSchema.safeParse("moules").success).toBe(false);
    expect(promptPhaseSchema.safeParse("relecture").success).toBe(false);
  });
});

describe("MODEL_INTENTS / modelIntentSchema (docs/05 §3)", () => {
  it("n'expose que des INTENTIONS, jamais des identifiants de modèle", () => {
    // La passerelle résout l'intention en modèle : coder `claude-3-opus-…` ici
    // reviendrait à figer une version dans le domaine.
    expect(MODEL_INTENTS).toEqual(["opus", "sonnet"]);
  });

  it("accepte les deux intentions", () => {
    expect(modelIntentSchema.safeParse("opus").success).toBe(true);
    expect(modelIntentSchema.safeParse("sonnet").success).toBe(true);
  });

  it("refuse un identifiant de modèle complet et un modèle tiers", () => {
    expect(modelIntentSchema.safeParse("claude-3-opus-20240229").success).toBe(false);
    expect(modelIntentSchema.safeParse("haiku").success).toBe(false);
    expect(modelIntentSchema.safeParse("gpt").success).toBe(false);
  });
});

describe("CHAPTER_KINDS / chapterKindSchema (docs/04 `Chapter.kind`, docs/09 §1)", () => {
  it("compte exactement 7 types de pièces", () => {
    expect(CHAPTER_KINDS).toHaveLength(7);
  });

  it("liste les 7 types dans l'ordre de fabrication du manuscrit", () => {
    // L'ordre porte du sens (docs/09 §1) : préambule avant introduction, annexes en fin.
    expect(CHAPTER_KINDS).toEqual([
      "preambule",
      "introduction",
      "chapitre",
      "conclusion",
      "essentiel",
      "lexique",
      "annexe",
    ]);
  });

  it("accepte chaque type de pièce", () => {
    for (const kind of CHAPTER_KINDS) {
      expect(chapterKindSchema.safeParse(kind).success).toBe(true);
    }
  });

  it("refuse un type inconnu, un pluriel et une forme accentuée", () => {
    // `préambule` accentué, `annexes` au pluriel, `avant-propos` (synonyme non retenu) :
    // trois façons réalistes de rater le `kind` en écrivant un plan à la main.
    expect(chapterKindSchema.safeParse("préambule").success).toBe(false);
    expect(chapterKindSchema.safeParse("annexes").success).toBe(false);
    expect(chapterKindSchema.safeParse("avant-propos").success).toBe(false);
  });
});

describe("sourceRefSchema (une source sans URL n'est pas une source, N.1)", () => {
  const source = {
    url: "https://www.insee.fr/fr/statistiques/1234567",
    title: "Statistiques de l'édition 2025",
    quote: "Le marché du livre progresse de 2,1 %.",
    date: "2025-03-14",
    reliability: 4,
  };

  it("accepte une source complète", () => {
    expect(sourceRefSchema.safeParse(source).success).toBe(true);
  });

  it("accepte une source minimale : `quote` et `date` sont optionnels", () => {
    // Une source citée sans extrait reste vérifiable par son URL.
    expect(
      sourceRefSchema.safeParse({ url: source.url, title: source.title, reliability: 3 }).success,
    ).toBe(true);
  });

  it("accepte les bornes exactes 1 et 5 de `reliability`", () => {
    expect(sourceRefSchema.safeParse({ ...source, reliability: 1 }).success).toBe(true);
    expect(sourceRefSchema.safeParse({ ...source, reliability: 5 }).success).toBe(true);
  });

  it("refuse une fiabilité hors de l'échelle 1-5", () => {
    // 0 = « pas encore noté » et 6 = échelle d'un autre barème : les deux doivent être
    // rejetés, sinon la pondération des sources devient incomparable d'un run à l'autre.
    expect(sourceRefSchema.safeParse({ ...source, reliability: 0 }).success).toBe(false);
    expect(sourceRefSchema.safeParse({ ...source, reliability: 6 }).success).toBe(false);
  });

  it("refuse une fiabilité non entière", () => {
    // L'échelle est ordinale : 3.5 n'a pas de sens et signale une moyenne calculée.
    expect(sourceRefSchema.safeParse({ ...source, reliability: 3.5 }).success).toBe(false);
  });

  it("refuse une URL qui n'en est pas une", () => {
    // Cas réel : un LLM qui renvoie « voir le rapport annuel » à la place d'un lien.
    expect(sourceRefSchema.safeParse({ ...source, url: "insee.fr/statistiques" }).success).toBe(
      false,
    );
    expect(sourceRefSchema.safeParse({ ...source, url: "voir le rapport annuel" }).success).toBe(
      false,
    );
    expect(sourceRefSchema.safeParse({ ...source, url: "" }).success).toBe(false);
  });

  it("refuse un titre vide", () => {
    // Un titre vide rend la source inexploitable en bibliographie ; `.min(1)` le dit.
    expect(sourceRefSchema.safeParse({ ...source, title: "" }).success).toBe(false);
  });

  it("refuse une source amputée d'un champ requis", () => {
    const { url: _url, ...sansUrl } = source;
    const { title: _title, ...sansTitre } = source;
    const { reliability: _reliability, ...sansFiabilite } = source;
    expect(sourceRefSchema.safeParse(sansUrl).success).toBe(false);
    expect(sourceRefSchema.safeParse(sansTitre).success).toBe(false);
    expect(sourceRefSchema.safeParse(sansFiabilite).success).toBe(false);
  });

  it("refuse une source qui n'est pas un objet", () => {
    // Une chaîne d'URL nue est la régression la plus probable si le format change.
    expect(sourceRefSchema.safeParse(source.url).success).toBe(false);
    expect(sourceRefSchema.safeParse(null).success).toBe(false);
  });
});

describe("jsonValueSchema (valeur JSON récursive)", () => {
  it("accepte les feuilles scalaires et `null`", () => {
    // `null` est une valeur JSON à part entière — le confondre avec « absent » ferait
    // disparaître des clés d'un document externe.
    expect(jsonValueSchema.safeParse("texte").success).toBe(true);
    expect(jsonValueSchema.safeParse(42).success).toBe(true);
    expect(jsonValueSchema.safeParse(false).success).toBe(true);
    expect(jsonValueSchema.safeParse(null).success).toBe(true);
  });

  it("accepte une structure imbriquée objet → tableau → objet", () => {
    // C'est le cas d'usage réel : un JSON Schema de sortie de prompt, dont la
    // profondeur n'est pas connue à l'avance. La récursion via `z.lazy` doit tenir.
    const document = {
      type: "object",
      required: ["chapitres"],
      properties: {
        chapitres: {
          type: "array",
          items: [{ titre: "Chapitre 1", mots: 1500, notes: null }],
        },
      },
    };
    const result = jsonValueSchema.safeParse(document);
    expect(result.success).toBe(true);
  });

  it("accepte un tableau vide et un objet vide", () => {
    expect(jsonValueSchema.safeParse([]).success).toBe(true);
    expect(jsonValueSchema.safeParse({}).success).toBe(true);
  });

  it("refuse `undefined`, à la racine comme en profondeur", () => {
    // `undefined` n'existe pas en JSON : le laisser passer produirait un document qui
    // ne survit pas à un aller-retour `JSON.stringify` / `JSON.parse`.
    expect(jsonValueSchema.safeParse(undefined).success).toBe(false);
    expect(jsonValueSchema.safeParse({ titre: undefined }).success).toBe(false);
    expect(jsonValueSchema.safeParse([undefined]).success).toBe(false);
  });

  it("refuse une fonction, y compris imbriquée", () => {
    // Un objet portant une fonction vient forcément du code, pas d'un document externe :
    // le sérialiser en base perdrait silencieusement la valeur.
    const fonction = (): number => 1;
    expect(jsonValueSchema.safeParse(fonction).success).toBe(false);
    expect(jsonValueSchema.safeParse({ transformer: fonction }).success).toBe(false);
    expect(jsonValueSchema.safeParse([{ transformer: fonction }]).success).toBe(false);
  });

  it("refuse NaN, qui n'a pas de représentation JSON", () => {
    expect(jsonValueSchema.safeParse(Number.NaN).success).toBe(false);
  });
});

describe("jsonSchemaDocumentSchema (docs/04 `PromptTemplate.outputSchema`)", () => {
  it("accepte un JSON Schema minimal, tous les champs connus étant optionnels", () => {
    expect(jsonSchemaDocumentSchema.safeParse({}).success).toBe(true);
    expect(
      jsonSchemaDocumentSchema.safeParse({
        type: "object",
        properties: { titre: { type: "string" } },
        required: ["titre"],
      }).success,
    ).toBe(true);
  });

  it("CONSERVE les clés inconnues (`.passthrough()`), au lieu de les supprimer", () => {
    // Un JSON Schema réel porte `$schema`, `$defs`, `additionalProperties`… que ce
    // schéma ne modélise pas. Les « nettoyer » (comportement `strip` par défaut de zod)
    // renverrait au moteur de prompts un document mutilé, donc invalide.
    const document = {
      $schema: "https://json-schema.org/draft/2020-12/schema",
      type: "object",
      properties: { titre: { type: "string" } },
      required: ["titre"],
      additionalProperties: false,
      $defs: { mot: { type: "string", minLength: 1 } },
    };
    const result = jsonSchemaDocumentSchema.safeParse(document);
    expect(result.success).toBe(true);
    if (!result.success) return;
    // La preuve : les clés inconnues sont présentes DANS LA SORTIE, pas seulement
    // tolérées à l'entrée.
    expect(result.data).toEqual(document);
    expect(result.data["$schema"]).toBe("https://json-schema.org/draft/2020-12/schema");
    expect(result.data["additionalProperties"]).toBe(false);
    expect(result.data["$defs"]).toEqual({ mot: { type: "string", minLength: 1 } });
  });

  it("refuse un `type` non textuel", () => {
    // Confusion classique entre le JSON Schema et la valeur qu'il décrit.
    expect(jsonSchemaDocumentSchema.safeParse({ type: 42 }).success).toBe(false);
  });

  it("refuse un `required` qui n'est pas un tableau de chaînes", () => {
    // Sortie LLM fréquente : `required: "titre"` au singulier.
    expect(jsonSchemaDocumentSchema.safeParse({ required: "titre" }).success).toBe(false);
    expect(jsonSchemaDocumentSchema.safeParse({ required: [1, 2] }).success).toBe(false);
  });

  it("refuse des `properties` non sérialisables en JSON", () => {
    // `.passthrough()` ouvre les clés INCONNUES ; il n'affaiblit pas les clés connues.
    expect(
      jsonSchemaDocumentSchema.safeParse({ properties: { titre: (): number => 1 } }).success,
    ).toBe(false);
  });

  it("refuse une racine qui n'est pas un objet", () => {
    expect(jsonSchemaDocumentSchema.safeParse([]).success).toBe(false);
    expect(jsonSchemaDocumentSchema.safeParse("object").success).toBe(false);
    expect(jsonSchemaDocumentSchema.safeParse(null).success).toBe(false);
  });
});
