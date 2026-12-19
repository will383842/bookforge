import { describe, expect, it, vi } from "vitest";
import type { ResultatEnvoi } from "../source/types";
import { soumettre, type Demande, type RelireChapitre } from "./soumission";

const EMP = "a".repeat(64);
const base = { id: "cmd-0001", livre: "ex-termine", numero: 1, empreinte: EMP };
const TEXTE = "Le sol doit rester humide. Arrose le soir.";
const envoyee: ResultatEnvoi = { statut: "envoyee", id: "cmd-0001" };
/** Le serveur relit le chapitre : le texte vient d'ici, jamais du navigateur. */
const relire =
  (texte: string = TEXTE, empreinte: string = EMP): RelireChapitre =>
  async () => ({ texte, empreinte });

describe("soumettre", () => {
  it("construit la commande validée et la remet à l'envoi, une seule fois", async () => {
    const envoyer = vi.fn(async (_commande: unknown) => envoyee);
    const r = await soumettre(
      {
        ...base,
        mode: "commenter",
        selection: "Arrose le soir.",
        commentaire: "Plus court.",
      },
      envoyer,
      relire(),
    );
    expect(r).toEqual({ etape: "envoi", resultat: envoyee });
    expect(envoyer).toHaveBeenCalledTimes(1);
    expect(envoyer.mock.calls[0]?.[0]).toMatchObject({
      type: "commenter",
      passage: "Arrose le soir.",
      empreinte: EMP,
    });
  });
  it("transmet un remplacement et un « refaire »", async () => {
    const envoyer = vi.fn(async (_commande: unknown) => envoyee);
    await soumettre(
      { ...base, mode: "remplacer", avant: "Arrose le soir.", apres: "Arrose tôt." },
      envoyer,
      relire(),
    );
    await soumettre({ ...base, mode: "refaire", remarque: "Trop long." }, envoyer, relire());
    expect(envoyer.mock.calls.map((c) => (c[0] as { type: string }).type)).toEqual([
      "remplacer_phrase",
      "refaire_chapitre",
    ]);
  });
  it("n'envoie rien quand la demande est invalide, et dit pourquoi", async () => {
    const envoyer = vi.fn(async (_commande: unknown) => envoyee);
    const r = await soumettre(
      { ...base, mode: "commenter", selection: "Arrose le soir.", commentaire: " " },
      envoyer,
      relire(),
    );
    expect(r).toEqual({ etape: "invalide", raison: "Écris ta remarque avant d'envoyer." });
    expect(envoyer).not.toHaveBeenCalled();
  });
  it.each([
    ["mode inconnu", { ...base, mode: "x" }],
    ["champ du mode manquant", { ...base, mode: "refaire" }],
    [
      "identifiant absent",
      { mode: "refaire", remarque: "x", livre: "l", numero: 1, empreinte: EMP },
    ],
    ["numéro non numérique", { ...base, numero: "1", mode: "refaire", remarque: "x" }],
    ["rien du tout", null],
  ])("refuse une forme inattendue : %s", async (_nom, demande) => {
    const envoyer = vi.fn(async (_commande: unknown) => envoyee);
    const r = await soumettre(demande as unknown as Demande, envoyer, relire());
    expect(r).toEqual({ etape: "invalide", raison: "Demande invalide." });
    expect(envoyer).not.toHaveBeenCalled();
  });

  it.each([
    [
      "commentaire trop long pour un champ chaîne",
      { ...base, mode: "refaire", remarque: "x".repeat(100_001) },
    ],
    ["selection non texte", { ...base, mode: "commenter", selection: 4, commentaire: "x" }],
    ["avant non texte", { ...base, mode: "remplacer", avant: null, apres: "x" }],
    ["identifiant trop long", { ...base, id: "i".repeat(101), mode: "refaire", remarque: "x" }],
  ])("refuse un champ de mauvais type ou trop long : %s", async (_nom, demande) => {
    const envoyer = vi.fn(async (_commande: unknown) => envoyee);
    const r = await soumettre(demande as unknown as Demande, envoyer, relire());
    expect(r).toEqual({ etape: "invalide", raison: "Demande invalide." });
    expect(envoyer).not.toHaveBeenCalled();
  });
  it("valide le passage contre le texte relu par le serveur, pas contre celui du navigateur", async () => {
    const envoyer = vi.fn(async (_commande: unknown) => envoyee);
    const r = await soumettre(
      {
        ...base,
        mode: "commenter",
        selection: "Phrase inventée par le navigateur.",
        commentaire: "x",
      },
      envoyer,
      relire(),
    );
    expect(r).toEqual({
      etape: "invalide",
      raison: "Ce passage n'est pas dans le chapitre affiché. Sélectionne-le à nouveau.",
    });
    expect(envoyer).not.toHaveBeenCalled();
  });
  it("refuse avec la phrase d'empreinte périmée quand le chapitre a changé depuis la lecture", async () => {
    const envoyer = vi.fn(async (_commande: unknown) => envoyee);
    const r = await soumettre(
      { ...base, mode: "commenter", selection: "Arrose le soir.", commentaire: "x" },
      envoyer,
      relire(TEXTE, "b".repeat(64)),
    );
    expect(r.etape).toBe("invalide");
    if (r.etape === "invalide") expect(r.raison).toMatch(/^Le texte a changé/);
    expect(envoyer).not.toHaveBeenCalled();
  });
  it("dit que le chapitre ne peut pas être relu quand le serveur n'y arrive pas", async () => {
    const envoyer = vi.fn(async (_commande: unknown) => envoyee);
    const r = await soumettre(
      { ...base, mode: "commenter", selection: "Arrose le soir.", commentaire: "x" },
      envoyer,
      async () => null,
    );
    expect(r).toEqual({
      etape: "invalide",
      raison: "Ce chapitre ne peut pas être relu pour le moment. Réessaie plus tard.",
    });
    expect(envoyer).not.toHaveBeenCalled();
  });
  it("un « refaire » n'a pas besoin du texte, mais vérifie l'empreinte si le chapitre est relu", async () => {
    const envoyer = vi.fn(async (_commande: unknown) => envoyee);
    const r = await soumettre(
      { ...base, mode: "refaire", remarque: "Trop long." },
      envoyer,
      relire(TEXTE, "c".repeat(64)),
    );
    expect(r.etape).toBe("invalide");
  });
  it("envoie le texte SOURCE exact d'un bloc en gras sélectionné en entier", async () => {
    const envoyer = vi.fn(async (_commande: unknown) => envoyee);
    const source = "Une phrase avec du **gras** ici.\n\nUne autre.";
    const r = await soumettre(
      { ...base, mode: "commenter", selection: "Une phrase avec du gras ici.", commentaire: "x" },
      envoyer,
      relire(source),
    );
    expect(r.etape).toBe("envoi");
    expect(envoyer.mock.calls[0]?.[0]).toMatchObject({
      passage: "Une phrase avec du **gras** ici.",
    });
  });
  it("refuse une sélection qui traverse du gras, avec la phrase claire", async () => {
    const envoyer = vi.fn(async (_commande: unknown) => envoyee);
    const r = await soumettre(
      { ...base, mode: "commenter", selection: "phrase avec du gras", commentaire: "x" },
      envoyer,
      relire("Une phrase avec du **gras** ici.\n\nUne autre."),
    );
    expect(r.etape).toBe("invalide");
    if (r.etape === "invalide") expect(r.raison).toMatch(/mise en forme/);
    expect(envoyer).not.toHaveBeenCalled();
  });
});
