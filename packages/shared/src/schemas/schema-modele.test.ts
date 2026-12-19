import { describe, expect, it } from "vitest";
import { LIMITES_MODELE, schemaModeleSchema, textesDuModele } from "./schema-modele";

const t = (id: string, texte: string) => ({ id, texte });
const tete = {
  titre: t("titre", "Écrire un message difficile"),
  message: t("message", "Tu choisis mieux quand tu pars d'un essai."),
  altText: t("alt", "Comparaison de deux façons d'écrire."),
  legende: t("legende", "Figure 1."),
};
const comparaison = () => ({
  modele: "comparaison" as const,
  ...tete,
  colonnes: [t("c1", "Seul"), t("c2", "Avec l'IA")],
  lignes: [
    { cellules: [t("l1a", "Page blanche"), t("l1b", "Premier essai")] },
    { cellules: [t("l2a", "Tes mots"), t("l2b", "Plusieurs formules")] },
  ],
});
const etapes = (n: number) => ({
  modele: "etapes" as const,
  ...tete,
  etapes: Array.from({ length: n }, (_, i) => ({ titre: t(`e${i}`, `Étape ${i + 1}`) })),
});
const arbre = (n: number) => ({
  modele: "arbre" as const,
  ...tete,
  libelleOui: t("oui", "Oui"),
  libelleNon: t("non", "Non"),
  reponseQuiContinue: "non" as const,
  questions: Array.from({ length: n }, (_, i) => ({
    question: t(`q${i}`, `Question ${i + 1} ?`),
    issue: t(`i${i}`, `Issue ${i + 1}`),
  })),
  issueFinale: t("fin", "Fais-le"),
});
const liste = (n: number) => ({
  modele: "liste" as const,
  ...tete,
  cases: Array.from({ length: n }, (_, i) => t(`k${i}`, `Case ${i + 1}`)),
});

const ok = (d: unknown) => schemaModeleSchema.safeParse(d).success;

describe("schemaModeleSchema", () => {
  it("accepte un exemple valide de chaque modèle", () => {
    expect(ok(comparaison())).toBe(true);
    expect(ok(etapes(4))).toBe(true);
    expect(ok(arbre(2))).toBe(true);
    expect(ok(liste(5))).toBe(true);
  });
  it("respecte les bornes de nombre", () => {
    expect(ok(etapes(2))).toBe(false);
    expect(ok(etapes(3))).toBe(true);
    expect(ok(etapes(6))).toBe(true);
    expect(ok(etapes(7))).toBe(false);
    expect(ok(arbre(3))).toBe(true);
    expect(ok(arbre(4))).toBe(false);
    expect(ok(arbre(0))).toBe(false);
    expect(ok(liste(2))).toBe(false);
    expect(ok(liste(3))).toBe(true);
    expect(ok(liste(7))).toBe(true);
    expect(ok(liste(8))).toBe(false);
    const c = comparaison();
    const six = { ...c, lignes: Array.from({ length: 6 }, () => c.lignes[0]) };
    expect(ok(six)).toBe(false);
    const trois = { ...c, colonnes: [...c.colonnes, t("c3", "Tiers")] };
    expect(ok(trois)).toBe(false);
  });
  it("refuse un texte trop long, vide ou avec caractère de contrôle", () => {
    const c = comparaison();
    expect(ok({ ...c, titre: t("titre", "x".repeat(LIMITES_MODELE.titre + 1)) })).toBe(false);
    expect(ok({ ...c, titre: t("titre", "x".repeat(LIMITES_MODELE.titre)) })).toBe(true);
    expect(ok({ ...c, titre: t("titre", "   ") })).toBe(false);
    expect(ok({ ...c, titre: t("titre", "a\u0000b") })).toBe(false);
  });
  it("refuse un message de deux phrases", () => {
    expect(ok({ ...comparaison(), message: t("message", "Tu pars. Tu finis.") })).toBe(false);
  });
  it("refuse les identifiants en double et mal formés", () => {
    const c = comparaison();
    expect(ok({ ...c, legende: t("titre", "Figure 1.") })).toBe(false);
    expect(ok({ ...c, legende: t("../x", "Figure 1.") })).toBe(false);
  });
  it("refuse une clé inconnue et un modèle inconnu", () => {
    expect(ok({ ...comparaison(), extra: 1 })).toBe(false);
    expect(ok({ ...comparaison(), modele: "camembert" })).toBe(false);
  });
  it("liste tous les textes dans l'ordre de lecture", () => {
    const ids = textesDuModele(schemaModeleSchema.parse(etapes(3))).map((x) => x.id);
    expect(ids).toEqual(["titre", "message", "alt", "legende", "e0", "e1", "e2"]);
  });
  it("normalise en NFC à l'entrée : un accent décomposé devient un seul signe", () => {
    const decompose = "Cafe\u0301 du matin";
    const r = schemaModeleSchema.parse({ ...comparaison(), titre: t("titre", decompose) });
    expect(r.titre.texte).toBe("Caf\u00e9 du matin");
    expect(r.titre.texte.length).toBe(decompose.length - 1);
  });
  it("mesure la longueur maximale après normalisation, pas avant", () => {
    // 70 « é » décomposés = 140 unités avant NFC, 70 après : doit passer.
    const d = "e\u0301".repeat(LIMITES_MODELE.titre);
    expect(ok({ ...comparaison(), titre: t("titre", d) })).toBe(true);
  });
  it("accepte « M. » et « Dr. » dans un message d'une seule phrase", () => {
    const m = (x: string) => ok({ ...comparaison(), message: t("message", x) });
    expect(m("M. Martin relit toujours son texte.")).toBe(true);
    expect(m("Le Dr. Durand conseille de relire.")).toBe(true);
    expect(m("Mme Roux et M. Petit relisent ensemble.")).toBe(true);
  });
  it("refuse toujours deux vraies phrases, même avec une abréviation", () => {
    const m = (x: string) => ok({ ...comparaison(), message: t("message", x) });
    expect(m("M. Martin relit. Il corrige ensuite.")).toBe(false);
    expect(m("Tu pars. Tu finis.")).toBe(false);
    expect(m("Relis-toi ! Corrige ensuite.")).toBe(false);
  });
  it("compte les identifiants générés par le dessin dans les doublons (étapes)", () => {
    const e = etapes(3);
    // le dessinateur écrit le numéro de l'étape avec l'identifiant « num-e0 »
    const clash = {
      ...e,
      legende: t("num-e0", "Figure 1."),
    };
    expect(ok(clash)).toBe(false);
    expect(ok(e)).toBe(true);
  });
  it("compte les identifiants générés par le dessin dans les doublons (arbre)", () => {
    const a = arbre(2);
    // le dessinateur écrit l'étiquette « Non » de la question 0 avec l'identifiant « non-0 »
    // (réponseQuiContinue = non : l'étiquette du bas est « non », celle du côté est « oui »)
    expect(ok({ ...a, legende: t("oui-0", "Figure 1.") })).toBe(false);
    expect(ok({ ...a, legende: t("non-1", "Figure 1.") })).toBe(false);
    expect(ok(a)).toBe(true);
  });
});
