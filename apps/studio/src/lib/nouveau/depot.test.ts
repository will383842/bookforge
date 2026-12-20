import { mkdtemp, rm, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { listerIdentifiants } from "../depot-local";
import type { Brouillon } from "./brouillon";
import {
  creerBrouillon,
  creerBrouillonAvecAvis,
  enregistrerReponses,
  lireBrouillon,
  listerBrouillons,
  supprimerBrouillon,
} from "./depot";
import { enregistrerReglages, REGLAGES_PAR_DEFAUT } from "../reglages-console/reglages";
import { mkdir, writeFile } from "node:fs/promises";

/** Le brouillon lu, ou une erreur claire si le fichier manque ou est abîmé. */
function lu(r: Awaited<ReturnType<typeof lireBrouillon>>): Brouillon {
  if (typeof r === "string") throw new Error(`brouillon ${r}`);
  return r;
}

let dossier: string;
beforeEach(async () => {
  dossier = await mkdtemp(join(tmpdir(), "nouveau-"));
  process.env.BOOKFORGE_CONSOLE_DIR = dossier;
});
afterEach(async () => {
  delete process.env.BOOKFORGE_CONSOLE_DIR;
  await rm(dossier, { recursive: true, force: true });
});

describe("dépôt des brouillons", () => {
  it("crée un brouillon vide avec un identifiant de commande déjà fixé", async () => {
    const b = await creerBrouillon();
    expect(b.id).toMatch(/^b-/);
    expect(b.idCommande).toMatch(/^c-/);
    expect(b.etape).toBe(0);
    expect(await lireBrouillon(b.id)).toEqual(b);
  });

  it("garde chaque réponse sur le disque et la retrouve après « fermeture »", async () => {
    const b = await creerBrouillon();
    const r = await enregistrerReponses(b.id, b.version, { titre: "Le prix du silence", etape: 1 });
    expect(r.ok).toBe(true);
    const relu = await lireBrouillon(b.id);
    expect(lu(relu).titre).toBe("Le prix du silence");
    expect(lu(relu).etape).toBe(1);
  });

  it("garde le titre au caractère près, y compris texte trop long", async () => {
    const b = await creerBrouillon();
    const titre = "É".repeat(260) + " « 7 » ";
    await enregistrerReponses(b.id, b.version, { titre });
    const relu = await lireBrouillon(b.id);
    expect(lu(relu).titre).toBe(titre);
  });

  it("ne change jamais l'identifiant de commande, même si on essaie", async () => {
    const b = await creerBrouillon();
    const r = await enregistrerReponses(b.id, b.version, { idCommande: "c-autre0001" } as never);
    expect(r.ok).toBe(false);
    const relu = await lireBrouillon(b.id);
    expect(lu(relu).idCommande).toBe(b.idCommande);
  });

  it("monte la version à chaque enregistrement et refuse une version périmée sans rien perdre", async () => {
    const b = await creerBrouillon();
    const a = await enregistrerReponses(b.id, b.version, { sujet: "Premier" });
    expect(a.ok && a.brouillon.version).toBe(b.version + 1);
    const perime = await enregistrerReponses(b.id, b.version, { sujet: "Second onglet" });
    expect(perime.ok).toBe(false);
    expect(!perime.ok && perime.conflit).toBe(true);
    const relu = await lireBrouillon(b.id);
    expect(lu(relu).sujet).toBe("Premier");
  });

  it("refuse un champ inconnu et une valeur du mauvais type", async () => {
    const b = await creerBrouillon();
    expect((await enregistrerReponses(b.id, b.version, { evil: 1 } as never)).ok).toBe(false);
    expect((await enregistrerReponses(b.id, b.version, { longueur: "x" } as never)).ok).toBe(false);
  });

  it("refuse un identifiant douteux sans toucher au disque", async () => {
    expect(await lireBrouillon("../x")).toBe("absent");
    const r = await enregistrerReponses("../x", 1, { titre: "a" });
    expect(r.ok).toBe(false);
  });

  it("garde plusieurs brouillons, du plus récent au plus ancien", async () => {
    const a = await creerBrouillon();
    await new Promise((r) => setTimeout(r, 5));
    const b = await creerBrouillon();
    // Même milliseconde = même date : sans cette attente, l'ordre dépendrait du hasard.
    await new Promise((r) => setTimeout(r, 5));
    await enregistrerReponses(a.id, a.version, { titre: "Ancien mais retouché" });
    const { brouillons } = await listerBrouillons();
    expect(brouillons.map((x) => x.id)).toEqual([a.id, b.id]);
  });

  it("signale un brouillon illisible sans le perdre ni cacher les autres", async () => {
    const b = await creerBrouillon();
    const { writeFile } = await import("node:fs/promises");
    await writeFile(join(dossier, "brouillons", "b-casse0001.json"), "{pas du json");
    const { brouillons, abimes } = await listerBrouillons();
    expect(brouillons.map((x) => x.id)).toEqual([b.id]);
    expect(abimes).toHaveLength(1);
    const fichiers = await readdir(join(dossier, "brouillons"));
    expect(fichiers.some((f) => f.includes("abime"))).toBe(true);
  });

  it("supprime un brouillon, et seulement celui-là", async () => {
    const a = await creerBrouillon();
    const b = await creerBrouillon();
    expect(await supprimerBrouillon(a.id)).toBe(true);
    expect(await lireBrouillon(a.id)).toBe("absent");
    expect(await listerIdentifiants("brouillons")).toEqual([b.id]);
  });
});

describe("dépôt des brouillons : cas limites", () => {
  it("dit « absent » pour un identifiant correct mais sans fichier, « abime » pour un fichier cassé", async () => {
    expect(await lireBrouillon("b-inconnu0001")).toBe("absent");
    const { mkdir, writeFile } = await import("node:fs/promises");
    await mkdir(join(dossier, "brouillons"), { recursive: true });
    await writeFile(join(dossier, "brouillons", "b-casse0002.json"), "{ceci n'est pas du json");
    expect(await lireBrouillon("b-casse0002")).toBe("abime");
  });

  it("refuse d'enregistrer sur un brouillon qui n'existe plus", async () => {
    const r = await enregistrerReponses("b-inconnu0001", 1, { titre: "x" });
    expect(!r.ok && !r.conflit && r.erreur).toMatch(/n'existe plus/);
  });

  it("refuse d'enregistrer sur un brouillon illisible, sans l'écraser", async () => {
    const { mkdir, writeFile, readFile } = await import("node:fs/promises");
    await mkdir(join(dossier, "brouillons"), { recursive: true });
    const chemin = join(dossier, "brouillons", "b-casse0003.json");
    await writeFile(chemin, '{"schema":99}');
    const r = await enregistrerReponses("b-casse0003", 1, { titre: "x" });
    expect(!r.ok && !r.conflit && r.erreur).toMatch(/illisible/);
    // Le contenu invalide n'a pas été remplacé par une écriture : il est mis de côté, jamais perdu.
    const restants = await readdir(join(dossier, "brouillons"));
    expect(restants.filter((f) => f.startsWith("b-casse0003.json.abime-"))).toHaveLength(1);
    expect(
      await readFile(
        join(
          dossier,
          "brouillons",
          restants.find((f) => f.includes("abime"))!,
        ),
        "utf8",
      ),
    ).toBe('{"schema":99}');
  });

  it("supprime sans erreur un brouillon qui n'existe pas, et refuse un identifiant douteux", async () => {
    expect(await supprimerBrouillon("b-inconnu0001")).toBe(false);
    expect(await supprimerBrouillon("../hors")).toBe(false);
  });

  it("liste vide quand le dossier n'existe pas encore", async () => {
    expect(await listerBrouillons()).toEqual({
      brouillons: [],
      abimes: [],
      indisponibles: [],
    });
  });
});

describe("dépôt des brouillons : valeur refusée et disque", () => {
  it("une valeur refusée n'empêche pas d'enregistrer les autres, et elle est nommée", async () => {
    const b = await creerBrouillon();
    const r = await enregistrerReponses(b.id, b.version, { longueur: -5, titre: "Un bon titre" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.refus.longueur).toMatch(/longueur/i);
    expect(lu(await lireBrouillon(b.id)).titre).toBe("Un bon titre");
    expect(lu(await lireBrouillon(b.id)).longueur).toBe(b.longueur);
  });

  it("un texte de plus de 20 fois la limite est refusé seul, par son nom", async () => {
    const b = await creerBrouillon();
    const r = await enregistrerReponses(b.id, b.version, {
      titre: "x".repeat(200 * 20 + 1),
      sujet: "Un sujet",
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(Object.keys(r.refus)).toEqual(["titre"]);
    expect(r.refus.titre).toMatch(/titre/i);
    expect(lu(await lireBrouillon(b.id)).sujet).toBe("Un sujet");
  });

  it("un champ inconnu est refusé par son nom, sans bloquer le reste", async () => {
    const b = await creerBrouillon();
    const r = await enregistrerReponses(b.id, b.version, { idCommande: "pirate", titre: "Ok" });
    expect(r.ok && Object.keys(r.refus)).toEqual(["idCommande"]);
    expect(lu(await lireBrouillon(b.id)).idCommande).toBe(b.idCommande);
    expect(lu(await lireBrouillon(b.id)).titre).toBe("Ok");
  });

  it("tout accepté : aucun refus", async () => {
    const b = await creerBrouillon();
    const r = await enregistrerReponses(b.id, b.version, { titre: "Ok" });
    expect(r.ok && r.refus).toEqual({});
  });

  it("une lecture qui échoue sur le disque n'est PAS « absent » : « indisponible »", async () => {
    const { mkdir } = await import("node:fs/promises");
    await mkdir(join(dossier, "brouillons", "b-disque0001.json"), { recursive: true });
    expect(await lireBrouillon("b-disque0001")).toBe("indisponible");
    expect(await lireBrouillon("b-vraimentabsent")).toBe("absent");
  });

  it("la liste signale un brouillon illisible pour l'instant, sans le dire abîmé", async () => {
    const { mkdir } = await import("node:fs/promises");
    const b = await creerBrouillon();
    await mkdir(join(dossier, "brouillons", "b-disque0003.json"), { recursive: true });
    const l = await listerBrouillons();
    expect(l.brouillons.map((x) => x.id)).toEqual([b.id]);
    expect(l.indisponibles).toEqual(["b-disque0003"]);
    expect(l.abimes).toEqual([]);
  });

  it("un brouillon mis de côté reste signalé au chargement suivant", async () => {
    const { mkdir, writeFile } = await import("node:fs/promises");
    await mkdir(join(dossier, "brouillons"), { recursive: true });
    await writeFile(join(dossier, "brouillons", "b-casse0009.json"), "{cassé");
    expect((await listerBrouillons()).abimes).toHaveLength(1);
    expect((await listerBrouillons()).abimes).toHaveLength(1);
  });

  it("enregistrer sur une lecture indisponible dit de réessayer, pas « n'existe plus »", async () => {
    const { mkdir } = await import("node:fs/promises");
    await mkdir(join(dossier, "brouillons", "b-disque0002.json"), { recursive: true });
    const r = await enregistrerReponses("b-disque0002", 1, { titre: "x" });
    expect(!r.ok && !r.conflit && r.erreur).toMatch(/réessaie/);
    expect(!r.ok && !r.conflit && r.erreur).not.toMatch(/n'existe plus/);
  });
});

describe("nouveau brouillon et réglages", () => {
  it("réglages absents : les valeurs actuelles, sans message", async () => {
    const r = await creerBrouillonAvecAvis();
    expect(r.avis).toBeNull();
    expect(r.brouillon.plafondCentimes).toBe(6000);
    expect(r.brouillon.formatPapier).toBe("5.5x8.5");
  });

  it("réglage changé puis nouveau livre : la nouvelle valeur; l'ancien brouillon ne bouge pas", async () => {
    const ancien = await creerBrouillon();
    const e = await enregistrerReglages(
      {
        ...REGLAGES_PAR_DEFAUT,
        plafondCentimes: 4550,
        papier: "6x9",
        paiement: "forfait_max",
        auteurNom: "Will J.",
      },
      0,
    );
    expect(e.ok).toBe(true);
    const r = await creerBrouillonAvecAvis();
    expect(r.avis).toBeNull();
    expect(r.brouillon).toMatchObject({
      plafondCentimes: 4550,
      formatPapier: "6x9",
      paiement: "forfait_max",
      auteurNom: "Will J.",
      longueur: 25_000,
    });
    expect(lu(await lireBrouillon(ancien.id)).plafondCentimes).toBe(6000);
  });

  it("réglages illisibles : valeurs actuelles ET message simple", async () => {
    await mkdir(join(dossier, "reglages"), { recursive: true });
    await writeFile(join(dossier, "reglages", "console.json"), "{pas du json");
    const r = await creerBrouillonAvecAvis();
    expect(r.brouillon.plafondCentimes).toBe(6000);
    expect(r.avis).toMatch(/réglages/i);
    expect(r.avis).not.toMatch(/ENOENT|json|Error|\//i);
  });
});

describe("anciens brouillons : clé de style d'avant", () => {
  async function brouillonAvecStyle(cle: string): Promise<string> {
    const b = await creerBrouillon();
    const chemin = join(dossier, "brouillons", `${b.id}.json`);
    const { readFile, writeFile: ecrire } = await import("node:fs/promises");
    const brut = JSON.parse(await readFile(chemin, "utf8")) as Record<string, unknown>;
    brut.styleCle = cle;
    await ecrire(chemin, JSON.stringify(brut));
    return b.id;
  }
  it.each([
    ["williams-jullin", "voix-de-l-auteur"],
    ["direct-et-chiffre", "frontal-provocateur"],
    ["dialogue-qui-enseigne", "fable-a-deux-mentors"],
    ["chaleureux", "anecdotes-bienveillantes"],
  ])("%s devient %s, à la lecture et dans la liste", async (ancienne, nouvelle) => {
    const id = await brouillonAvecStyle(ancienne);
    expect(lu(await lireBrouillon(id)).styleCle).toBe(nouvelle);
    const liste = await listerBrouillons();
    expect(liste.brouillons.find((b) => b.id === id)?.styleCle).toBe(nouvelle);
  });
  it("franc-qui-bouscule : lisible, rien de perdu, choix à refaire", async () => {
    const id = await brouillonAvecStyle("franc-qui-bouscule");
    const b = lu(await lireBrouillon(id));
    expect(b.styleCle).toBe("franc-qui-bouscule");
    expect(b.titre).toBe("");
  });
});
