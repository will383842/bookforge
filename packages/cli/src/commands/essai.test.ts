/**
 * `bookforge essai` — tout en MODE SIMULÉ : aucun test ne touche au quota ni au réseau.
 */

import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMockGateway, type LlmGateway } from "@bookforge/llm";
import { jugesDuTribunal, runEssai } from "./essai";
import { echapper } from "../lib/essai/page";
import { creerPasserelleSimulee } from "../lib/essai/simule";
import { contientMotsEntiers, controleInspiration } from "../lib/essai/controles";
import {
  Budget,
  PasserelleBornee,
  CONTINUATIONS_MAX,
  SORTIE_RELANCE_JETONS,
  coutEnvoiPireCas,
  coutMesure,
  pireCasAppel,
  validerPlafond,
} from "../lib/essai/plafond";
import { chargerEssai } from "../lib/essai/description";

const reelle = vi.hoisted(() => ({ creer: vi.fn() }));
vi.mock("../lib/essai/passerelle-reelle", () => ({ creerPasserelleReelle: reelle.creer }));

const EXEMPLE = fileURLToPath(new URL("../../essai/exemple", import.meta.url));

let tmp: string;
let dossier: string;
const lignes: string[] = [];
const write = (l: string): void => void lignes.push(l);

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "essai-"));
  dossier = join(tmp, "exemple");
  cpSync(EXEMPLE, dossier, { recursive: true });
  lignes.length = 0;
  reelle.creer.mockReset();
});
afterEach(() => rmSync(tmp, { recursive: true, force: true }));

const lire = (chemin: string): string => readFileSync(chemin, "utf8");

describe("essai complet, simulé", () => {
  it("produit la page, les trois textes, et ne touche pas aux originaux", async () => {
    const avant = ["introduction.md", "chapitre-1.md", "milieu.md", "description.json"].map((f) =>
      lire(join(dossier, f)),
    );
    const r = await runEssai({ dossier, reel: false, write });
    expect(r.code).toBe(0);
    expect(r.sortie).toBeDefined();
    const page = lire(join(r.sortie ?? "", "essai.html"));
    expect(page).toContain("Mode SIMULÉ");
    expect(page).toContain("De quoi ça parle ?");
    expect(page).toContain("Qu&#39;as-tu appris ?");
    expect(page).toContain("Que ferais-tu demain ?");
    expect(page).toContain("chapitre du milieu, seul");
    expect(page).toContain("Juge Enfant");
    expect(existsSync(join(r.sortie ?? "", "milieu.apres.md"))).toBe(true);
    const apres = ["introduction.md", "chapitre-1.md", "milieu.md", "description.json"].map((f) =>
      lire(join(dossier, f)),
    );
    expect(apres).toEqual(avant);
    // La sortie est dans un NOUVEAU dossier, pas par-dessus les originaux.
    expect(readdirSync(dossier).sort()).toEqual(
      ["chapitre-1.md", "description.json", "introduction.md", "milieu.md", "sorties"].sort(),
    );
    expect(r.controles.every((c) => c.etat === "reussi")).toBe(true);
  });

  it("deux essais de suite donnent deux dossiers distincts", async () => {
    const now = (): Date => new Date("2026-12-19T21:48:00Z");
    const a = await runEssai({ dossier, reel: false, write, now });
    const b = await runEssai({ dossier, reel: false, write, now });
    expect(a.sortie).not.toBe(b.sortie);
    expect(a.sortie).toContain("essai-2026-12-19-214800");
  });
});

describe("garde-fous de dépense", () => {
  it("--reel sans plafond est refusé, sans rien lancer", async () => {
    const r = await runEssai({ dossier, reel: true, write });
    expect(r.code).toBe(1);
    expect(r.sortie).toBeUndefined();
    expect(lignes.join("\n")).toContain("--reel ET un plafond");
    expect(existsSync(join(dossier, "sorties"))).toBe(false);
  });

  it("--reel avec un plafond nul ou négatif est refusé", async () => {
    for (const plafond of [0, -1, Number.NaN]) {
      const r = await runEssai({ dossier, reel: true, plafond, write });
      expect(r.code).toBe(1);
      expect(r.sortie).toBeUndefined();
    }
  });

  it("plafond trop bas pour le pire cas du premier appel : rien n'est lancé, tout est « non fait »", async () => {
    const r = await runEssai({ dossier, reel: false, plafond: 0.03, write });
    expect(r.arrete).toBe(true);
    expect(r.code).toBe(1);
    const sortie = r.sortie ?? "";
    expect(existsSync(join(sortie, "introduction.apres.md"))).toBe(false);
    const page = lire(join(sortie, "essai.html"));
    expect(page).toContain("plafond");
    expect(page).toContain("non fait");
    const titre = r.controles.find((c) => c.nom.startsWith("Titre inchangé — Chapitre 1"));
    expect(titre?.etat).toBe("non fait");
    expect(r.depense).toBe(0);
  });

  it("un appel qui coûte plus que prévu arrête l'essai avant l'appel suivant, coût compris", async () => {
    const interieure = creerPasserelleSimulee(jugesDuTribunal());
    let appels = 0;
    const gateway: LlmGateway = {
      run: async (request) => {
        appels += 1;
        const res = await interieure.run(request);
        // Premier appel (un juge, opus) : 1 000 000 de jetons de sortie = 75 $ réellement mesurés.
        return {
          ...res,
          usage: { ...res.usage, inputTokens: 1000, outputTokens: 1_000_000 },
        } as never;
      },
    };
    const r = await runEssai({ dossier, reel: false, plafond: 80, gateway, write });
    expect(appels).toBe(1);
    expect(r.arrete).toBe(true);
    expect(r.depense).toBeCloseTo(75.015, 3);
    const page = lire(join(r.sortie ?? "", "essai.html"));
    expect(page).toContain("75.0150");
    expect(page).toContain("mesurée");
    expect(lignes.join("\n")).toContain("ARRÊT");
  });

  it("sans mesure, le pire cas est gardé et la dépense est dite « estimée »", async () => {
    const r = await runEssai({ dossier, reel: false, plafond: 100_000, write });
    expect(r.depense).toBeGreaterThan(1);
    expect(lire(join(r.sortie ?? "", "essai.html"))).toContain("estimée");
  });

  it("une exception levée par la passerelle ne perd ni la page ni la ligne de dépense", async () => {
    let n = 0;
    const casse: LlmGateway = {
      run: async () => {
        n += 1;
        throw new Error("réseau coupé");
      },
    };
    const r = await runEssai({ dossier, reel: false, plafond: 100_000, gateway: casse, write });
    expect(n).toBeGreaterThan(0);
    expect(r.code).toBe(1);
    expect(r.sortie).toBeDefined();
    const page = lire(join(r.sortie ?? "", "essai.html"));
    expect(page).toContain("non fait");
    expect(page).toContain("réseau coupé");
    // L'appel a pu partir : sans mesure, le pire cas est gardé et la dépense est « estimée ».
    expect(r.depense).toBeGreaterThan(0);
    expect(lignes.join("\n")).toMatch(/Dépense estimée : \d/);
  });

  it("un plafond infini ou non numérique est refusé aussi par la fonction", async () => {
    for (const plafond of [Number.POSITIVE_INFINITY, Number.NaN, 0, -2]) {
      expect(() => new Budget(plafond)).toThrow(/plafond/);
      const r = await runEssai({ dossier, reel: false, plafond, write });
      expect(r.code).toBe(1);
      expect(r.sortie).toBeUndefined();
    }
    expect(() => validerPlafond("2")).toThrow();
    expect(validerPlafond(2)).toBe(2);
  });

  it("un échec simple n'est pas annoncé « plafond atteint » ; un quota épuisé arrête la boucle", async () => {
    const simple: LlmGateway = {
      run: async (request) => ({
        ok: false,
        failure: { kind: "schema_error", message: "sortie non conforme" },
        usage: {
          durationMs: 1,
          resolvedModel: "x",
          fellBack: false,
          schemaRetries: 1,
          networkRetries: 0,
          inputTokens: 1,
          outputTokens: 1,
          ...(request ? {} : {}),
        },
      }),
    };
    const a = await runEssai({ dossier, reel: false, plafond: 100_000, gateway: simple, write });
    expect(a.arrete).toBe(false);
    expect(a.code).toBe(1);
    expect(lire(join(a.sortie ?? "", "essai.html"))).not.toContain("Arrêt");

    let n = 0;
    const quota: LlmGateway = {
      run: async () => {
        n += 1;
        return {
          ok: false,
          failure: { kind: "quota_exhausted", message: "fenêtre fermée" },
          usage: {
            durationMs: 1,
            resolvedModel: "x",
            fellBack: false,
            schemaRetries: 0,
            networkRetries: 0,
          },
        };
      },
    };
    const b = await runEssai({ dossier, reel: false, plafond: 100_000, gateway: quota, write });
    expect(n).toBe(1);
    expect(b.arrete).toBe(true);
    const page = lire(join(b.sortie ?? "", "essai.html"));
    expect(page).toContain("quota épuisé");
    expect(page).not.toContain("Arrêt : plafond");
  });
});

describe("simulé et réel", () => {
  it("sans --reel, la passerelle réelle n'est jamais créée ; le rapport dit « simulé »", async () => {
    const r = await runEssai({ dossier, reel: false, write });
    expect(reelle.creer).not.toHaveBeenCalled();
    const page = lire(join(r.sortie ?? "", "essai.html"));
    expect(page).toContain("simulé, rien n'est prouvé");
    expect(page).not.toMatch(/réussi/);
    expect(lignes.join("\n")).toContain("Simulé, rien n'est prouvé");
  });

  it("--reel sans plafond ne crée pas non plus la passerelle réelle", async () => {
    await runEssai({ dossier, reel: true, write });
    expect(reelle.creer).not.toHaveBeenCalled();
  });

  it("les juges passent d'abord, W3 reçoit leurs vrais verdicts, le rapport dit ce qui manque", async () => {
    const interieure = creerPasserelleSimulee(jugesDuTribunal());
    const ordre: string[] = [];
    let consigneW3 = "";
    let effort: string | undefined;
    const gateway: LlmGateway = {
      run: async (request) => {
        ordre.push(request.promptKey);
        if (request.promptKey.startsWith("W3") && consigneW3 === "") {
          consigneW3 = request.compiled;
          effort = request.effort;
        }
        return interieure.run(request);
      },
    };
    const r = await runEssai({ dossier, reel: false, gateway, write });
    expect(ordre.indexOf("W3-simplificateur-radical")).toBe(9);
    expect(consigneW3).toContain("Reproche simulé");
    expect(consigneW3).not.toContain("Aucune phrase n'a été signalée");
    expect(effort).toBe("medium");
    const page = lire(join(r.sortie ?? "", "essai.html"));
    expect(page).toContain("Banque d&#39;analogies : non fournie");
  });
});

describe("contrôles mécaniques", () => {
  /** Passerelle qui recopie l'original et y ajoute une phrase. */
  function passerelleQui(ajout: (texte: string) => string): LlmGateway {
    const mock = createMockGateway({
      loadFromDisk: false,
      fixtures: {
        "W3-simplificateur-radical": (r: { compiled: string }) => {
          const i = r.compiled.indexOf("Texte actuel du chapitre :\n");
          const texte = r.compiled
            .slice(i + "Texte actuel du chapitre :\n".length)
            .split("\n\nCe texte compte ")[0] as string;
          return {
            content: ajout(texte),
            wordCountBefore: 1,
            wordCountAfter: 1,
            tagsBefore: { fig: 0, encadre: 0, aretenir: 0, lexique: 0, action: 0 },
            tagsAfter: { fig: 0, encadre: 0, aretenir: 0, lexique: 0, action: 0 },
            averageSentenceWordsAfter: 10,
          };
        },
      },
    });
    return mock;
  }

  it("un nom d'inspiration dans le texte produit est signalé en échec", async () => {
    // Les juges ne sont pas simulés ici : on ne regarde que les contrôles mécaniques.
    const gateway = passerelleQui(
      (t) => `${t}\nComme l'écrit hector valmont-pierrat, c'est simple.`,
    );
    const r = await runEssai({ dossier, reel: false, gateway, write });
    const echecs = r.controles.filter((c) => c.etat === "echec");
    expect(echecs.length).toBeGreaterThan(0);
    expect(echecs[0]?.nom).toContain("inspiration");
    expect(r.code).toBe(1);
  });

  it("un titre modifié est signalé en échec", async () => {
    const gateway = passerelleQui((t) => t.replace("# Introduction", "# Préface"));
    const r = await runEssai({ dossier, reel: false, gateway, write });
    const echec = r.controles.find((c) => c.etat === "echec");
    expect(echec?.nom).toContain("Titre inchangé — Introduction");
    expect(echec?.detail).toContain("Préface");
  });
});

describe("page HTML", () => {
  it("neutralise une balise présente dans un texte", async () => {
    writeFileSync(
      join(dossier, "milieu.md"),
      "# Chapitre 6. Test\n\nUn texte avec <script>alert('x')</script> et <img src=x onerror=1> dedans.\n",
    );
    const r = await runEssai({ dossier, reel: false, write });
    const page = lire(join(r.sortie ?? "", "essai.html"));
    expect(page).not.toContain("<script>alert");
    expect(page).not.toContain("<img src=x");
    expect(page).toContain("&lt;script&gt;alert(&#39;x&#39;)&lt;/script&gt;");
  });

  it("échapper traite les cinq caractères dangereux", () => {
    expect(echapper(`<a href="x">&'`)).toBe("&lt;a href=&quot;x&quot;&gt;&amp;&#39;");
  });
});

describe("contrôle d'inspiration : mots entiers", () => {
  it("« Marc » ne se trouve pas dans « marché »", () => {
    expect(contientMotsEntiers("le marche du soir", "marc")).toBe(false);
    expect(contientMotsEntiers("dit marc, puis part", "marc")).toBe(true);
    expect(controleInspiration("x", "Le marché du soir.", ["Marc"]).etat).toBe("reussi");
    expect(controleInspiration("x", "Comme Marc le dit.", ["Marc"]).etat).toBe("echec");
  });
});

describe("estimation", () => {
  it("le pire cas croît avec la consigne réelle et vaut six envois", () => {
    expect(pireCasAppel("opus", 20_000)).toBeGreaterThan(pireCasAppel("opus", 2_000));
    expect(pireCasAppel("opus", 1000)).toBeGreaterThan(pireCasAppel("sonnet", 1000));
  });
  it("compte le vrai pire cas du transport par clé API : relance à 128 000 et 5 continuations", () => {
    expect(SORTIE_RELANCE_JETONS).toBe(128_000);
    expect(CONTINUATIONS_MAX).toBe(5);
    // Sortie seule, sonnet à 15 $/M : au moins (1 + 5) appels à 128 000 jetons, soit 11,52 $
    // par envoi, en plus du premier passage à 16 000 jetons.
    const sortieSeule = (6 * 128_000 * 15) / 1_000_000;
    expect(coutEnvoiPireCas("sonnet", 0)).toBeGreaterThan(sortieSeule);
    // L'ancien calcul (un seul appel à 16 000 jetons) valait ~0,24 $ : très en dessous.
    expect(pireCasAppel("sonnet", 1000)).toBeGreaterThan(6 * sortieSeule);
  });
  it("D-171 : sans outil serveur, aucune continuation ; la relance à 128 000 reste comptée", () => {
    // Avec outil serveur : calcul inchangé (6 continuations par passage au pire).
    const avecOutil = coutEnvoiPireCas("sonnet", 1000, undefined, true);
    expect(avecOutil).toBe(coutEnvoiPireCas("sonnet", 1000));
    // Un juge n'a aucun outil : un seul appel par passage, 16 000 puis 128 000 de sortie.
    const sansOutil = coutEnvoiPireCas("sonnet", 1000, undefined, false);
    const sortieSeule = ((16_000 + SORTIE_RELANCE_JETONS) * 15) / 1_000_000;
    expect(sansOutil).toBeGreaterThan(sortieSeule);
    expect(sansOutil).toBeLessThan(sortieSeule + 1);
    expect(sansOutil).toBeLessThan(avecOutil / 5);
    expect(pireCasAppel("sonnet", 1000, false)).toBe(6 * sansOutil);
    expect(pireCasAppel("sonnet", 1000)).toBe(pireCasAppel("sonnet", 1000, true));
  });
  it("la passerelle bornée ne compte aucune continuation pour une requête sans outil", async () => {
    const vue: number[] = [];
    const interieure: LlmGateway = {
      run: async () =>
        ({ ok: false, failure: { kind: "refused", message: "t" }, usage: {} }) as never,
    };
    const bornee = new PasserelleBornee(interieure, new Budget(100));
    // 100 $ passent sans outil (pire cas ~13 $ en sonnet), pas avec un outil serveur (~118 $).
    const base = { promptKey: "x", compiled: "abc", model: "sonnet", meta: { context: "t" } };
    await bornee.run({ ...base, outputSchema: {} } as never);
    vue.push(bornee.appels);
    const avec = new PasserelleBornee(interieure, new Budget(100));
    await avec.run({ ...base, outputSchema: {}, tools: [{ type: "web_search" }] } as never);
    expect(vue).toEqual([1]);
    expect(avec.appels).toBe(0);
    expect(avec.arret).toBeDefined();
  });
  it("un plafond de 2 $ refuse tout appel : le pire cas réel dépasse largement", async () => {
    const r = await runEssai({ dossier, reel: false, plafond: 2, write });
    expect(r.arrete).toBe(true);
    expect(r.depense).toBe(0);
  });
  it("sans jetons mesurés ou avec sortie estimée, pas de mesure", () => {
    expect(coutMesure("sonnet", {})).toBeUndefined();
    expect(
      coutMesure("sonnet", { inputTokens: 1, outputTokens: 1, sortieEstimee: true }),
    ).toBeUndefined();
    expect(coutMesure("sonnet", { inputTokens: 1_000_000, outputTokens: 0 })).toBeCloseTo(3);
  });
});

describe("description", () => {
  it("un nom de fichier « .. » donne un message clair", () => {
    writeFileSync(
      join(dossier, "description.json"),
      lire(join(dossier, "description.json")).replace('"milieu.md"', '".."'),
    );
    expect(() => chargerEssai(dossier)).toThrow(/ne sont pas des noms de fichier/);
  });

  it("un dossier sans description est refusé clairement", async () => {
    const r = await runEssai({ dossier: join(tmp, "vide"), reel: false, write });
    expect(r.code).toBe(1);
    expect(lignes.join("\n")).toContain("introuvable");
  });
});
