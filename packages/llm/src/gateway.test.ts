/**
 * Tests d'intégration de la passerelle — les quatre exigences du gate du lot 2
 * (docs/17 §4) : schéma, retry, pause quota simulée, appel hors-run. Plus la
 * journalisation (ADR-7) et la résolution de modèle (docs/05 §3).
 *
 * Aucun réseau, aucun quota consommé : le transport est injecté (ADR-8).
 */

import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createGateway, delaiDeLAppel, extractJson, type LlmTransport } from "./gateway";
import type { LlmCallRecord } from "./journal";
import { LlmQueue } from "./queue";
import type { LlmRequest } from "./types";

const SCHEMA = z.object({ titre: z.string().min(1), mots: z.number().int().positive() }).strict();
const VALIDE = { titre: "Un titre", mots: 1200 };
const T0 = new Date("2026-08-04T10:00:00.000Z");

function requete(overrides: Partial<LlmRequest> = {}): LlmRequest {
  return {
    promptKey: "E3-redacteur-chapitre",
    compiled: "Rédige le chapitre 3.",
    model: "sonnet",
    outputSchema: SCHEMA,
    meta: { runId: "run_1", stepKey: "E3", context: "test" },
    ...overrides,
  };
}

/** Transport scriptable : chaque appel consomme la réponse suivante. */
function transportScript(
  reponses: (string | Error)[],
): LlmTransport & { corrections: (string | undefined)[] } {
  const corrections: (string | undefined)[] = [];
  let index = 0;
  return {
    name: "script",
    corrections,
    send: (input) => {
      corrections.push(input.correction);
      const reponse = reponses[Math.min(index, reponses.length - 1)];
      index += 1;
      if (reponse instanceof Error) return Promise.reject(reponse);
      return Promise.resolve({ text: reponse ?? "", approxTokens: 42 });
    },
  };
}

function journalEspion(): {
  journal: (r: LlmCallRecord) => Promise<void>;
  lignes: LlmCallRecord[];
} {
  const lignes: LlmCallRecord[] = [];
  return {
    lignes,
    journal: (record) => {
      lignes.push(record);
      return Promise.resolve();
    },
  };
}

const sansSommeil = () => Promise.resolve();

/* --------------------------------------------------------------- sortie structurée */

describe("sortie structurée : validation et relance UNIQUE (docs/05 §2)", () => {
  it("rend l'objet validé quand la réponse est conforme", async () => {
    const gateway = createGateway({ transport: transportScript([JSON.stringify(VALIDE)]) });
    const result = await gateway.run(requete());

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data).toEqual(VALIDE);
    expect(result.usage.schemaRetries).toBe(0);
  });

  it("tolère un JSON encadré de ```json ou précédé d'une phrase", async () => {
    // Refuser ces réponses gâcherait une relance — donc du quota — pour une sortie
    // parfaitement exploitable.
    for (const enrobage of [
      "```json\n" + JSON.stringify(VALIDE) + "\n```",
      "Voici le résultat :\n" + JSON.stringify(VALIDE),
      "```\n" + JSON.stringify(VALIDE) + "\n```",
    ]) {
      const gateway = createGateway({ transport: transportScript([enrobage]) });
      const result = await gateway.run(requete());
      expect(result.ok, enrobage.slice(0, 20)).toBe(true);
    }
  });

  it("RELANCE UNE FOIS en citant l'erreur de validation, puis réussit", async () => {
    const transport = transportScript(['{"titre":"","mots":-3}', JSON.stringify(VALIDE)]);
    const gateway = createGateway({ transport });
    const result = await gateway.run(requete());

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.usage.schemaRetries).toBe(1);
    // La correction doit NOMMER les champs fautifs : sans cela, le modèle reproduit la
    // même sortie et la relance est du quota jeté par la fenêtre (docs/05 §2).
    expect(transport.corrections[0]).toBeUndefined();
    expect(transport.corrections[1]).toMatch(/titre/);
    expect(transport.corrections[1]).toMatch(/mots/);
  });

  it("une clé INVENTÉE seule est retirée, pas relancée — la réponse valide est gardée", async () => {
    /**
     * Vu en production le 2026-08-10 (S5, run tué en 3/3) puis le 2026-08-12 (T4:en:tour:2,
     * jugement complet perdu) : le modèle ajoute une clé décorative — `beliefBefore_note`,
     * puis `level: "high"` — à côté de champs tous présents et tous valides. La parade
     * d'alors nommait le geste attendu dans la relance ; elle coûtait un appel entier et
     * échouait quand même une fois sur deux, le modèle RENOMMANT la clé au lieu de la
     * supprimer.
     *
     * Une clé que personne ne lit ne justifie pas de jeter un jugement de 50 000 caractères.
     * Elle est retirée, la réponse est validée, et rien n'est repayé. Le reste du contrat ne
     * bouge pas : un champ manquant ou invalide reste une non-conformité.
     */
    const transport = transportScript([JSON.stringify({ ...VALIDE, titre_note: "commentaire" })]);
    const gateway = createGateway({ transport });
    const result = await gateway.run(requete());

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // AUCUNE relance : c'est tout l'intérêt.
    expect(result.usage.schemaRetries).toBe(0);
    expect(transport.corrections).toHaveLength(1);
    // Et la clé inventée n'entre pas dans les données.
    expect(Object.keys(result.data as object)).not.toContain("titre_note");
  });

  it("une clé inventée AVEC une vraie erreur reste une non-conformité relancée", async () => {
    // Le retrait ne blanchit pas une réponse fautive : si le schéma a d'autres reproches que
    // des clés en trop, la relance a lieu et cite tout — sans quoi on accepterait un livre
    // au titre vide parce qu'il portait aussi une annotation.
    const transport = transportScript([
      JSON.stringify({ ...VALIDE, titre: "", titre_note: "commentaire" }),
      JSON.stringify(VALIDE),
    ]);
    const gateway = createGateway({ transport });
    const result = await gateway.run(requete());

    expect(result.ok).toBe(true);
    expect(transport.corrections[1]).toMatch(/titre/);
  });

  it("échoue en `schema_error` après la relance, sans boucler", async () => {
    // docs/05 §4 : « interdiction absolue de boucler stupidement ». Deux passages, pas trois.
    const transport = transportScript(['{"titre":"","mots":-3}']);
    const gateway = createGateway({ transport });
    const result = await gateway.run(requete());

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.failure.kind).toBe("schema_error");
    expect(transport.corrections).toHaveLength(2);
  });

  it("traite une réponse sans aucun JSON comme une non-conformité, pas comme un crash", async () => {
    const gateway = createGateway({ transport: transportScript(["je ne peux pas répondre"]) });
    const result = await gateway.run(requete());
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.failure.kind).toBe("schema_error");
  });
});

/* ------------------------------------------------------------------------ retries */

describe("retries réseau (docs/05 §4)", () => {
  it("absorbe deux erreurs transitoires puis réussit", async () => {
    const transport = transportScript([
      new Error("ECONNRESET"),
      new Error("socket hang up"),
      JSON.stringify(VALIDE),
    ]);
    const gateway = createGateway({ transport, sleep: sansSommeil });
    const result = await gateway.run(requete());

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.usage.networkRetries).toBe(2);
  });

  it("rend un échec typé `network_error` après trois tentatives, sans planter le worker", async () => {
    const gateway = createGateway({
      transport: transportScript([new Error("ECONNRESET")]),
      sleep: sansSommeil,
    });
    const result = await gateway.run(requete());

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.failure.kind).toBe("network_error");
  });

  it("rend `timeout` quand l'appel dépasse son délai, et abandonne proprement", async () => {
    const gateway = createGateway({
      transport: {
        name: "lent",
        send: () => new Promise(() => {}),
      },
      timeoutMs: 5,
      sleep: sansSommeil,
    });
    const result = await gateway.run(requete());

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.failure.kind).toBe("timeout");
  });

  it("laisse BEAUCOUP plus de temps à une étape OUTILLÉE : elle ouvre des pages", () => {
    // `R3-recoupement` et `R4-chasseur-histoires` sont mortes trois fois chacune le
    // 2026-08-10 sur le plafond de tours. Le relever sans toucher au délai n'aurait fait que
    // déplacer l'échec de quelques minutes — et l'aurait rendu plus cher : un abandon à la
    // quinzième minute jette tout le travail des quatorze précédentes.
    //
    // La règle est testée en PUR. J'ai d'abord voulu la prouver en lançant deux vrais appels
    // et en regardant lequel abandonne ; le second, avec ses quarante-cinq minutes, retenait
    // la boucle d'événements et suspendait la suite du fichier — le défaut que `retry.ts`
    // documente depuis un lot (« un `setTimeout` non nettoyé retient la boucle »). Un test
    // qui doit attendre le délai qu'il mesure ne prouve rien qu'on puisse attendre.
    expect(delaiDeLAppel(15 * 60_000, requete())).toBe(15 * 60_000);
    expect(delaiDeLAppel(15 * 60_000, requete({ tools: ["web_search"] }))).toBe(45 * 60_000);
  });

  it("laisse TRENTE minutes à un prompt long même SANS outil — la réécriture n'est pas une réponse courte", () => {
    /**
     * `W1-chirurgien-du-fond` est mort le 2026-08-11 : « abandonné après 900 s ». Aucun
     * outil — donc le délai par défaut — mais un prompt de ~80 000 caractères dont la
     * sortie attendue est un chapitre entier retravaillé. La règle « sans outil, quinze
     * minutes suffisent » refaisait l'erreur de `maxTurns` : un chiffre posé sur la forme
     * de l'appel (outillé ou non), pas sur son TRAVAIL. La taille du prompt compilé est le
     * seul indice de travail dont la passerelle dispose ; au-delà de 40 000 caractères, la
     * sortie est presque toujours un texte long, et l'abandon à la quinzième minute jette
     * quatorze minutes payées.
     */
    const long = "x".repeat(40_000);
    expect(delaiDeLAppel(15 * 60_000, requete({ compiled: long }))).toBe(30 * 60_000);
    // Les deux règles ne s'additionnent pas : outillé ET long → le plus grand des deux.
    expect(delaiDeLAppel(15 * 60_000, requete({ compiled: long, tools: ["web_search"] }))).toBe(
      45 * 60_000,
    );
  });

  it("ne RÉDUIT jamais un délai que l'appelant a voulu plus long", () => {
    // Le plancher est un plancher. Un exploitant qui pose une heure pour tout le monde ne
    // doit pas voir ses étapes de recherche ramenées à quarante-cinq minutes par une règle
    // censée leur en donner davantage.
    expect(delaiDeLAppel(90 * 60_000, requete({ tools: ["web_search"] }))).toBe(90 * 60_000);
  });
});

/* -------------------------------------------------------------------- pause quota */

describe("pause quota simulée (docs/05 §3, docs/06 §5)", () => {
  it("publie `quota_exhausted` avec l'heure de reprise que l'UI affiche", async () => {
    const gateway = createGateway({
      transport: transportScript([new Error("Claude AI usage limit reached")]),
      now: () => T0,
      sleep: sansSommeil,
    });
    const result = await gateway.run(requete());

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.failure.kind).toBe("quota_exhausted");
    expect(result.failure.retryAt?.toISOString()).toBe("2026-08-04T10:15:00.000Z");
  });

  it("NE RELANCE PAS un quota : la fenêtre est fermée, marteler serait un contournement", async () => {
    // ADR-10 : « pas de parallélisme agressif visant à contourner les quotas ». Trois
    // relances immédiates sur un quota atteint sont exactement ce que la règle interdit.
    const send = vi.fn().mockRejectedValue(new Error("usage limit reached"));
    const gateway = createGateway({
      transport: { name: "quota", send },
      now: () => T0,
      sleep: sansSommeil,
    });
    await gateway.run(requete());
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("fait progresser la reprise 15 → 30 → 60 sur quotas consécutifs", async () => {
    const gateway = createGateway({
      transport: transportScript([new Error("usage limit reached")]),
      now: () => T0,
      sleep: sansSommeil,
    });
    const premier = await gateway.run(requete());
    const deuxieme = await gateway.run(requete());
    const troisieme = await gateway.run(requete());

    const heure = (r: Awaited<ReturnType<typeof gateway.run>>): string | undefined =>
      r.ok ? undefined : r.failure.retryAt?.toISOString();

    expect(heure(premier)).toBe("2026-08-04T10:15:00.000Z");
    expect(heure(deuxieme)).toBe("2026-08-04T10:30:00.000Z");
    expect(heure(troisieme)).toBe("2026-08-04T11:00:00.000Z");
  });

  it("REMET la progression à zéro dès qu'un appel repasse", async () => {
    // Une limite atteinte hier ne doit pas faire attendre une heure aujourd'hui.
    const transport = transportScript([
      new Error("usage limit reached"),
      JSON.stringify(VALIDE),
      new Error("usage limit reached"),
    ]);
    const gateway = createGateway({ transport, now: () => T0, sleep: sansSommeil });

    await gateway.run(requete());
    const succes = await gateway.run(requete());
    expect(succes.ok).toBe(true);

    const apres = await gateway.run(requete());
    expect(apres.ok).toBe(false);
    if (apres.ok) return;
    expect(apres.failure.retryAt?.toISOString()).toBe("2026-08-04T10:15:00.000Z");
  });

  it("préfère l'heure ANNONCÉE par le service à la progression aveugle", async () => {
    const gateway = createGateway({
      transport: transportScript([
        new Error("usage limit reached, resets at 2026-08-04T12:00:00Z"),
      ]),
      now: () => T0,
      sleep: sansSommeil,
    });
    const result = await gateway.run(requete());
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.failure.retryAt?.toISOString()).toBe("2026-08-04T12:00:00.000Z");
  });
});

/* ------------------------------------------------------------------ appel hors-run */

describe("appel HORS-RUN (docs/05 §1)", () => {
  it("passe et se journalise sans `runId` ni `stepKey`", async () => {
    // Édition interactive, `calibrate`, analyse de narrateur, suggestions du wizard : ces
    // appels n'appartiennent à aucun `PipelineRun`. C'est précisément pourquoi `LlmCall`
    // est découplé des clés étrangères en base (docs/04, ADR-7).
    const { journal, lignes } = journalEspion();
    const gateway = createGateway({
      transport: transportScript([JSON.stringify(VALIDE)]),
      journal,
    });

    const result = await gateway.run(
      requete({ meta: { context: "édition interactive d'un paragraphe" } }),
    );

    expect(result.ok).toBe(true);
    expect(lignes).toHaveLength(1);
    expect(lignes[0]?.runId).toBeUndefined();
    expect(lignes[0]?.stepKey).toBeUndefined();
    expect(lignes[0]?.outcome).toBe("ok");
  });
});

/* ------------------------------------------------------------------ journalisation */

describe("journalisation de CHAQUE appel (ADR-7)", () => {
  it("écrit le prompt exact, le modèle résolu et la durée", async () => {
    const { journal, lignes } = journalEspion();
    const gateway = createGateway({
      transport: transportScript([JSON.stringify(VALIDE)]),
      journal,
    });
    await gateway.run(requete());

    expect(lignes[0]?.request).toBe("Rédige le chapitre 3.");
    expect(lignes[0]?.model).toBe("claude-sonnet-5");
    expect(lignes[0]?.promptKey).toBe("E3-redacteur-chapitre");
    expect(typeof lignes[0]?.durationMs).toBe("number");
  });

  it("journalise AUSSI les échecs — ce sont eux qu'on veut diagnostiquer", async () => {
    const { journal, lignes } = journalEspion();
    const gateway = createGateway({
      transport: transportScript([new Error("usage limit reached")]),
      journal,
      sleep: sansSommeil,
    });
    await gateway.run(requete());

    expect(lignes).toHaveLength(1);
    expect(lignes[0]?.outcome).toBe("quota_paused");
  });

  it("marque `schema_retry` quand une relance a été nécessaire", async () => {
    const { journal, lignes } = journalEspion();
    const gateway = createGateway({
      transport: transportScript(['{"titre":""}', JSON.stringify(VALIDE)]),
      journal,
    });
    await gateway.run(requete());
    expect(lignes[0]?.outcome).toBe("schema_retry");
  });
});

/* --------------------------------------------------------------- modèle et file */

describe("résolution de modèle et sérialisation", () => {
  it("résout l'INTENTION vers un modèle réel, sans jamais la laisser fuiter", async () => {
    const gateway = createGateway({ transport: transportScript([JSON.stringify(VALIDE)]) });
    const result = await gateway.run(requete({ model: "opus" }));
    expect(result.usage.resolvedModel).toBe("claude-opus-5");
    expect(result.usage.fellBack).toBe(false);
  });

  it("DÉCLARE un repli quand le modèle nominal est indisponible", async () => {
    // Un repli silencieux serait pire que l'échec : le livre serait écrit par un autre
    // modèle que celui qu'annonce le journal (docs/05 §3).
    const gateway = createGateway({
      transport: transportScript([JSON.stringify(VALIDE)]),
      availableModels: ["claude-sonnet-5"],
    });
    const result = await gateway.run(requete({ model: "opus" }));
    expect(result.usage.resolvedModel).toBe("claude-sonnet-5");
    expect(result.usage.fellBack).toBe(true);
  });

  it("sérialise réellement les appels : la file est traversée (ADR-10)", async () => {
    let enCours = 0;
    let max = 0;
    const gateway = createGateway({
      transport: {
        name: "compteur",
        send: async () => {
          enCours += 1;
          max = Math.max(max, enCours);
          await Promise.resolve();
          enCours -= 1;
          return { text: JSON.stringify(VALIDE) };
        },
      },
      queue: new LlmQueue(),
    });

    await Promise.all([gateway.run(requete()), gateway.run(requete()), gateway.run(requete())]);
    expect(max).toBe(1);
  });
});

describe("extractJson", () => {
  it("ne lève jamais autre chose qu'une erreur du domaine", () => {
    expect(() => extractJson("")).toThrow(/JSON/);
    expect(extractJson('  {"a":1}  ')).toEqual({ a: 1 });
    expect(extractJson("[1,2]")).toEqual([1, 2]);
  });
});

/* ------------------------------------------- non-régressions de la relecture (lot 2) */

describe("robustesse du journal (ADR-7, docs/19 R1)", () => {
  it("une PANNE du journal ne transforme pas un appel réussi en exception", async () => {
    // L'appel a déjà été payé sur le quota. Le faire échouer parce que Postgres est tombé
    // perdrait le résultat ET ferait relancer l'appelant : double paiement.
    const gateway = createGateway({
      transport: transportScript([JSON.stringify(VALIDE)]),
      journal: () => Promise.reject(new Error("base indisponible (P1001)")),
    });

    const result = await gateway.run(requete());
    expect(result.ok).toBe(true);
  });

  it("une panne du journal ne fait pas PERDRE un `quota_exhausted`", async () => {
    // Le pire cas : la pause quota correctement détectée puis effacée par l'échec du
    // journal. La machine à états ne passerait jamais en `paused_quota` et l'appelant
    // relancerait — exactement le martèlement qu'ADR-10 interdit.
    const gateway = createGateway({
      transport: transportScript([new Error("usage limit reached")]),
      journal: () => Promise.reject(new Error("base indisponible")),
      now: () => T0,
      sleep: sansSommeil,
    });

    const result = await gateway.run(requete());
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.failure.kind).toBe("quota_exhausted");
    expect(result.failure.retryAt).toBeDefined();
  });
});

describe("recherche web : exiger des sources sans faire payer pour rien", () => {
  it("n'exige RIEN quand le schéma du prompt ne prévoit pas de `sources`", async () => {
    // Exiger un champ que le schéma ne peut pas porter condamnait l'appel : deux passes
    // réellement payées pour zéro résultat, à chaque exécution.
    const transport = transportScript([JSON.stringify(VALIDE)]);
    const gateway = createGateway({ transport });

    const result = await gateway.run(requete({ tools: ["web_search"] }));
    expect(result.ok).toBe(true);
    expect(transport.corrections).toHaveLength(1);
  });

  it("exige des sources NON VIDES quand le schéma en déclare", async () => {
    const schema = z.object({ titre: z.string(), sources: z.array(z.string()) });
    const transport = transportScript([
      '{"titre":"t","sources":[]}',
      '{"titre":"t","sources":["https://insee.fr/x"]}',
    ]);
    const gateway = createGateway({ transport });

    const result = await gateway.run(requete({ tools: ["web_search"], outputSchema: schema }));
    expect(result.ok).toBe(true);
    expect(transport.corrections[1]).toMatch(/sources/);
  });
});

describe("extraction du JSON dans une réponse bavarde", () => {
  it("trouve le PREMIER objet équilibré même si une accolade traîne ensuite", () => {
    // Cas fréquent : le modèle commente sa sortie. La stratégie « première { … dernière } »
    // échouait et faisait payer une relance pour un JSON parfaitement exploitable.
    expect(extractJson('Résultat :\n{"a":1}\nRemarque : { voir plus haut }')).toEqual({ a: 1 });
    expect(extractJson('{"a":1} puis un autre {"a":2}')).toEqual({ a: 1 });
  });

  it("ne se laisse pas tromper par une accolade DANS une chaîne", () => {
    expect(extractJson('Voici {"note":"utilise } pour fermer"} fin')).toEqual({
      note: "utilise } pour fermer",
    });
  });

  /**
   * D-114. Le cas RÉEL du 2026-08-15, réduit à sa forme minimale : le modèle est coupé au
   * milieu d'un objet, après avoir refermé un tableau interne. L'extraction rendait ce
   * tableau, zod annonçait « Expected object, received array », et la relance ordonnait au
   * modèle de corriger une faute qu'il n'avait pas commise. Trois tentatives, run mort.
   */
  it("une réponse COUPÉE ne se rattrape jamais en tableau interne", () => {
    const tronquee = '{"signatureConcepts":[{"name":"A"}],"centralMantra":{"statement":"x"';
    expect(() => extractJson(tronquee)).toThrow(/COUPÉE/);
  });

  it("le refus d'une réponse coupée dit sa LONGUEUR et ordonne d'abréger, pas de changer de forme", () => {
    const tronquee = '{"a":[1,2],"b":{"c":"' + "x".repeat(50);
    // Le message part au modèle dans la consigne de relance : c'est lui qui décide si la
    // tentative suivante aboutit ou répète la même erreur.
    expect(() => extractJson(tronquee)).toThrow(/abrégeant/);
  });

  it("un vrai tableau racine reste extrait, même précédé d'une phrase", () => {
    // Le correctif choisit la forme qui S'OUVRE EN PREMIER : il ne doit pas avoir rendu
    // les réponses en tableau inextractibles au passage.
    expect(extractJson('Voici la liste :\n[{"a":1},{"a":2}]')).toEqual([{ a: 1 }, { a: 2 }]);
  });

  it("ne lève qu'une erreur du domaine, même sur une entrée absurde", () => {
    // `undefined` levait un `TypeError` sur `.trim()` : la garantie « ne lève qu'une
    // BookForgeError » était fausse au premier appelant distrait.
    for (const entree of [undefined, null, "", "rien du tout"]) {
      expect(() => extractJson(entree as unknown as string)).toThrow(/JSON/);
    }
    // `42` EST du JSON valide : l'extraction le rend, et c'est au schéma de le refuser.
    expect(extractJson(42 as unknown as string)).toBe(42);
  });
});
