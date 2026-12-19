import { describe, expect, it } from "vitest";
import { analyserFiche, compterCaracteres } from "./fiche";

const FICHE = `# Fiche Amazon

## Titre
La clé sous le paillasson

## Sous-titre
Reprendre la main sur son argent

## Auteur
Williams Jullin

## Description
Tu gagnes ta vie. Pourtant, « à la fin du mois », tu ne sais pas où l'argent est passé.

Ce livre raconte comment une famille ordinaire a repris la main.

## 7 mots-clés
- gérer son argent
- budget famille
- épargner facilement

## 3 catégories
Finances personnelles · Développement personnel · Vie pratique

## Prix conseillé
Broché 16,90 € · Numérique 9,99 €
`;

describe("analyserFiche", () => {
  it("rend les champs dans l'ordre du formulaire d'Amazon", () => {
    const { champs } = analyserFiche(FICHE);
    expect(champs.map((c) => c.cle)).toEqual([
      "titre",
      "sous-titre",
      "auteur",
      "description",
      "mots-cles",
      "categories",
      "prix",
    ]);
  });

  it("garde la valeur au caractère près (guillemets, accents, ligne vide interne)", () => {
    const { champs } = analyserFiche(FICHE);
    const d = champs.find((c) => c.cle === "description");
    expect(d?.valeur).toBe(
      "Tu gagnes ta vie. Pourtant, « à la fin du mois », tu ne sais pas où l'argent est passé.\n\nCe livre raconte comment une famille ordinaire a repris la main.",
    );
    expect(champs.find((c) => c.cle === "titre")?.valeur).toBe("La clé sous le paillasson");
  });

  it("remet l'ordre du formulaire même si la fiche est dans un autre ordre", () => {
    const { champs } = analyserFiche("## Auteur\nA\n\n## Titre\nT\n");
    expect(champs.map((c) => c.cle)).toEqual(["titre", "auteur"]);
  });

  it("signale les champs absents au lieu de les inventer", () => {
    const { champs, manquants } = analyserFiche("## Titre\nT\n");
    expect(champs).toHaveLength(1);
    expect(manquants).toEqual([
      "Sous-titre",
      "Auteur",
      "Description",
      "Mots-clés",
      "Catégories",
      "Prix conseillé",
    ]);
  });

  it("compte les caractères, pas les unités UTF-16", () => {
    expect(compterCaracteres("é")).toBe(1);
    expect(compterCaracteres("a😀b")).toBe(3);
    expect(compterCaracteres("e\u0301")).toBe(2);
  });

  it("limite connue : 200 pour le titre et le sous-titre ; dépassement signalé", () => {
    const long = "x".repeat(201);
    const { champs } = analyserFiche(`## Titre\n${long}\n\n## Sous-titre\ncourt\n`);
    const t = champs[0]!;
    expect(t.limite).toEqual({ statut: "confirmee", max: 200 });
    expect(t.nombre).toBe(201);
    expect(t.depasse).toBe(true);
    expect(champs[1]!.depasse).toBe(false);
  });

  it("limite non confirmée dans le dépôt : « à confirmer », jamais un chiffre inventé", () => {
    const { champs } = analyserFiche(FICHE);
    for (const cle of ["description", "mots-cles", "auteur", "categories", "prix"]) {
      const c = champs.find((x) => x.cle === cle)!;
      expect(c.limite, cle).toEqual({ statut: "a_confirmer" });
      expect(c.depasse, cle).toBe(false);
    }
  });

  it("sépare mots-clés et catégories en éléments copiables, sans toucher à la valeur entière", () => {
    const { champs } = analyserFiche(FICHE);
    const k = champs.find((c) => c.cle === "mots-cles")!;
    expect(k.elements).toEqual(["gérer son argent", "budget famille", "épargner facilement"]);
    expect(k.attendu).toBe(7);
    const c = champs.find((x) => x.cle === "categories")!;
    expect(c.elements).toEqual([
      "Finances personnelles",
      "Développement personnel",
      "Vie pratique",
    ]);
    expect(c.attendu).toBe(3);
    expect(c.valeur).toBe("Finances personnelles · Développement personnel · Vie pratique");
  });

  it("normalise les fins de ligne Windows", () => {
    const { champs } = analyserFiche("## Titre\r\nT\r\n\r\n## Auteur\r\nA\r\n");
    expect(champs[0]!.valeur).toBe("T");
  });

  it("une section inconnue est gardée après les autres, sans limite connue", () => {
    const { champs } = analyserFiche("## Titre\nT\n\n## Public visé\nTout le monde\n");
    expect(champs.map((c) => c.cle)).toEqual(["titre", "autre-1"]);
    expect(champs[1]!.nom).toBe("Public visé");
    expect(champs[1]!.limite).toEqual({ statut: "a_confirmer" });
  });

  it("un texte vide ou sans section donne zéro champ", () => {
    expect(analyserFiche("").champs).toEqual([]);
    expect(analyserFiche("juste du texte").champs).toEqual([]);
  });

  it("ignore les balises : le texte reste du texte", () => {
    const { champs } = analyserFiche("## Titre\n<script>alert(1)</script>\n");
    expect(champs[0]!.valeur).toBe("<script>alert(1)</script>");
  });
});
