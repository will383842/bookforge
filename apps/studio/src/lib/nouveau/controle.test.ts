import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { controlerPourLancer, phraseBrouillonsAbimes } from "./controle";
import { creerBrouillon, enregistrerReponses } from "./depot";

let dossier: string;
beforeEach(async () => {
  dossier = await mkdtemp(join(tmpdir(), "nouveau-ctl-"));
  process.env.BOOKFORGE_CONSOLE_DIR = dossier;
});
afterEach(async () => {
  delete process.env.BOOKFORGE_CONSOLE_DIR;
  await rm(dossier, { recursive: true, force: true });
});

const complet = {
  titre: "Le prix du silence",
  auteurNom: "Camille Essai",
  sujet: "Apprendre à négocier.",
  lecteur: "Un indépendant.",
  typeCle: "histoires-et-lecons",
  styleCle: "voix-de-l-auteur",
};

describe("contrôle du contrat avant « Ton livre est prêt »", () => {
  it("accepte un brouillon complet : la commande lancer est valide", async () => {
    const b = await creerBrouillon();
    await enregistrerReponses(b.id, b.version, complet);
    expect(await controlerPourLancer(b.id)).toEqual({ ok: true });
  });

  it("refuse, avec la raison, une réponse que l'écran accepte mais que le contrat refuse", async () => {
    const b = await creerBrouillon();
    // 20 histoires de 4 000 caractères : chacune est permise, l'ensemble dépasse la commande.
    const histoires = Array.from({ length: 20 }, () => "a".repeat(4000));
    await enregistrerReponses(b.id, b.version, { ...complet, histoires });
    const r = await controlerPourLancer(b.id);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.raison).toMatch(/histoires/i);
    expect(r.raison).not.toMatch(/reprends les réponses une par une/);
  });

  it("brouillon incomplet : refus avec l'écran à reprendre", async () => {
    const b = await creerBrouillon();
    const r = await controlerPourLancer(b.id);
    expect(!r.ok && r.raison).toMatch(/Titre/);
  });

  it("brouillon introuvable : refus clair", async () => {
    const r = await controlerPourLancer("b-inconnu0001");
    expect(!r.ok && r.raison).toMatch(/n'existe/);
  });
});

describe("phrase des brouillons illisibles", () => {
  it("accorde au singulier et au pluriel", () => {
    expect(phraseBrouillonsAbimes(1)).toBe(
      "Un brouillon était illisible, il a été mis de côté sans être effacé.",
    );
    expect(phraseBrouillonsAbimes(2)).toBe(
      "2 brouillons étaient illisibles, ils ont été mis de côté sans être effacés.",
    );
  });
});
