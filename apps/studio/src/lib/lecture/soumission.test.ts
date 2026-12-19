import { describe, expect, it, vi } from "vitest";
import type { ResultatEnvoi } from "../source/types";
import { soumettre, type Demande } from "./soumission";

const EMP = "a".repeat(64);
const base = { id: "cmd-0001", livre: "ex-termine", numero: 1, empreinte: EMP };
const TEXTE = "Le sol doit rester humide. Arrose le soir.";
const envoyee: ResultatEnvoi = { statut: "envoyee", id: "cmd-0001" };

describe("soumettre", () => {
  it("construit la commande validée et la remet à l'envoi, une seule fois", async () => {
    const envoyer = vi.fn(async (_commande: unknown) => envoyee);
    const r = await soumettre(
      {
        ...base,
        mode: "commenter",
        texte: TEXTE,
        selection: "Arrose le soir.",
        commentaire: "Plus court.",
      },
      envoyer,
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
      { ...base, mode: "remplacer", texte: TEXTE, avant: "Arrose le soir.", apres: "Arrose tôt." },
      envoyer,
    );
    await soumettre({ ...base, mode: "refaire", remarque: "Trop long." }, envoyer);
    expect(envoyer.mock.calls.map((c) => (c[0] as { type: string }).type)).toEqual([
      "remplacer_phrase",
      "refaire_chapitre",
    ]);
  });
  it("n'envoie rien quand la demande est invalide, et dit pourquoi", async () => {
    const envoyer = vi.fn(async (_commande: unknown) => envoyee);
    const r = await soumettre(
      { ...base, mode: "commenter", texte: TEXTE, selection: "Arrose le soir.", commentaire: " " },
      envoyer,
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
    const r = await soumettre(demande as unknown as Demande, envoyer);
    expect(r).toEqual({ etape: "invalide", raison: "Demande invalide." });
    expect(envoyer).not.toHaveBeenCalled();
  });
});
