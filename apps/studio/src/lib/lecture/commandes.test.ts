import { describe, expect, it } from "vitest";
import { commandeSchema, empreintePerimee } from "@bookforge/shared";
import { termine } from "../../../../../packages/shared/src/console/exemples";
import { preparerCommentaire, preparerRefaire, preparerRemplacement } from "./commandes";

const EMP = "a".repeat(64);
const base = { id: "cmd-0001", livre: "ex-termine", numero: 1, empreinte: EMP };
const TEXTE = "Le sol doit rester humide. Arrose le soir. Il dit « C’est l’été\u00a0! ».";

describe("preparerCommentaire", () => {
  it("porte le passage exact, l'empreinte du chapitre et passe commandeSchema", () => {
    const r = preparerCommentaire({
      ...base,
      texte: TEXTE,
      selection: "« C’est l’été\u00a0! »",
      commentaire: "Trop familier ?",
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(commandeSchema.safeParse(r.commande).success).toBe(true);
    expect(r.commande).toMatchObject({
      type: "commenter",
      chapitre: 1,
      passage: "« C’est l’été\u00a0! »",
      commentaire: "Trop familier ?",
      empreinte: EMP,
    });
  });
  it("refuse un commentaire vide et dit pourquoi", () => {
    const r = preparerCommentaire({
      ...base,
      texte: TEXTE,
      selection: "Arrose le soir.",
      commentaire: "  ",
    });
    expect(r).toEqual({ ok: false, raison: "Écris ta remarque avant d'envoyer." });
  });
  it("refuse un passage répété en demandant d'élargir", () => {
    const r = preparerCommentaire({
      ...base,
      texte: "Arrose. Puis arrose. Arrose.",
      selection: "Arrose.",
      commentaire: "x",
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.raison).toMatch(/élargis/i);
  });
  it("nomme le dépassement d'un commentaire trop long", () => {
    const r = preparerCommentaire({
      ...base,
      texte: TEXTE,
      selection: "Arrose le soir.",
      commentaire: "x".repeat(5003),
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.raison).toContain("3 caractères de trop");
  });
  it("refuse sans empreinte : chapitre pas lu", () => {
    const r = preparerCommentaire({
      ...base,
      empreinte: null,
      texte: TEXTE,
      selection: "Arrose le soir.",
      commentaire: "x",
    });
    expect(r.ok).toBe(false);
  });
  it("la commande est refusée comme périmée si l'empreinte du chapitre a changé", () => {
    const r = preparerCommentaire({
      id: "cmd-0002",
      livre: termine.id,
      numero: 1,
      empreinte: "f".repeat(64),
      texte: TEXTE,
      selection: "Arrose le soir.",
      commentaire: "x",
    });
    if (!r.ok) throw new Error("attendu ok");
    expect(empreintePerimee(r.commande, termine)).toBe(true);
  });
});

describe("preparerRefaire", () => {
  it("exige une remarque", () => {
    expect(preparerRefaire({ ...base, remarque: "" }).ok).toBe(false);
  });
  it("produit refaire_chapitre", () => {
    const r = preparerRefaire({ ...base, remarque: "Plus court." });
    expect(r.ok && r.commande).toMatchObject({
      type: "refaire_chapitre",
      chapitre: 1,
      empreinte: EMP,
    });
  });
});

describe("preparerRemplacement", () => {
  it("garde avant et après tels quels", () => {
    const r = preparerRemplacement({
      ...base,
      texte: TEXTE,
      avant: "Arrose le soir.",
      apres: "Arrose à la fraîche.",
    });
    expect(r.ok && r.commande).toMatchObject({
      type: "remplacer_phrase",
      avant: "Arrose le soir.",
      apres: "Arrose à la fraîche.",
    });
  });
  it("refuse un après identique à l'avant ou vide", () => {
    expect(
      preparerRemplacement({
        ...base,
        texte: TEXTE,
        avant: "Arrose le soir.",
        apres: "Arrose le soir.",
      }).ok,
    ).toBe(false);
    expect(
      preparerRemplacement({ ...base, texte: TEXTE, avant: "Arrose le soir.", apres: " " }).ok,
    ).toBe(false);
  });
  it("refuse un avant absent du chapitre", () => {
    expect(preparerRemplacement({ ...base, texte: TEXTE, avant: "Inconnu.", apres: "x" }).ok).toBe(
      false,
    );
  });
});

describe("refus de sélection, un par un", () => {
  const e = { ...base, commentaire: "x" };
  it("sélection vide, trop longue, absente", () => {
    const r1 = preparerCommentaire({ ...e, texte: TEXTE, selection: " " });
    const r2 = preparerCommentaire({ ...e, texte: "a".repeat(2100), selection: "a".repeat(2100) });
    const r3 = preparerCommentaire({ ...e, texte: TEXTE, selection: "Absent" });
    expect(r1.ok ? "" : r1.raison).toMatch(/Sélectionne/);
    expect(r2.ok ? "" : r2.raison).toContain("100 caractères de trop");
    expect(r3.ok ? "" : r3.raison).toMatch(/n'est pas dans le chapitre/);
  });
  it("un caractère de trop est au singulier", () => {
    const r = preparerCommentaire({
      ...e,
      texte: TEXTE,
      selection: "Arrose le soir.",
      commentaire: "x".repeat(5001),
    });
    expect(r.ok ? "" : r.raison).toContain("1 caractère de trop");
  });
  it("chapitre non lu : refaire et remplacer refusent aussi", () => {
    expect(preparerRefaire({ ...base, empreinte: null, remarque: "x" }).ok).toBe(false);
    expect(
      preparerRemplacement({
        ...base,
        empreinte: null,
        texte: TEXTE,
        avant: "Arrose le soir.",
        apres: "x",
      }).ok,
    ).toBe(false);
  });
  it("remarque trop longue pour « refaire »", () => {
    expect(preparerRefaire({ ...base, remarque: "x".repeat(5002) }).ok).toBe(false);
  });
  it("un identifiant invalide est refusé par le contrat", () => {
    const r = preparerRefaire({ ...base, id: "!", remarque: "x" });
    expect(r).toEqual({ ok: false, raison: "Cette demande n'est pas valide." });
  });
});
