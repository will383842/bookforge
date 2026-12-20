import { describe, expect, it } from "vitest";
import { construireBlocs, texteBrut, type Bloc } from "./blocs";

const premier = (b: Bloc[]): Bloc => {
  const x = b[0];
  if (x === undefined) throw new Error("aucun bloc");
  return x;
};

describe("construireBlocs", () => {
  it("rend un titre, des paragraphes et une liste", () => {
    const { blocs } = construireBlocs(
      "## Le sol\n\nUn premier paragraphe.\n\n- bêche\n- arrosoir\n",
    );
    expect(blocs.map((b) => b.type)).toEqual(["titre", "paragraphe", "liste"]);
  });

  it("affiche du HTML hostile comme du texte, sans jamais le transformer en balise", () => {
    const hostile = `<script>alert(1)</script> <img src=x onerror=alert(1)> <b>gras</b>`;
    const { blocs } = construireBlocs(hostile);
    expect(texteBrut(blocs)).toBe(hostile);
    expect(JSON.stringify(blocs)).not.toContain('"type":"html"');
  });

  it("ne garde que les liens https", () => {
    const { blocs } = construireBlocs(
      "[sûr](https://exemple.fr/a) [js](javascript:alert(1)) [http](http://exemple.fr) [data](data:text/html,x)",
    );
    const b = premier(blocs);
    if (b.type !== "paragraphe") throw new Error("paragraphe attendu");
    const liens = b.enligne.filter((e) => e.t === "lien");
    expect(liens).toHaveLength(1);
    expect(liens[0]).toMatchObject({ href: "https://exemple.fr/a" });
    expect(texteBrut(blocs)).toContain("javascript:alert(1)");
  });

  it("met les schémas à leur place et ne montre aucune balise du moteur", () => {
    const { blocs } = construireBlocs(
      "Avant.\n\n{{fig:calendrier-semis}}\n\n{{aretenir}}Arrose le soir.{{/aretenir}}\n\n{{encadre:exemple}}Une tomate.{{/encadre}}\n\n{{action}}Plante.{{/action}}\n\nLe {{lexique:paillis}} protège.",
    );
    expect(blocs.some((b) => b.type === "schema" && b.cle === "calendrier-semis")).toBe(true);
    const brut = texteBrut(blocs);
    expect(brut).not.toMatch(/\{\{|\}\}/);
    expect(brut).toContain("Arrose le soir.");
    expect(brut).toContain("Le paillis protège.");
    expect(blocs.filter((b) => b.type === "encadre")).toHaveLength(3);
  });

  it("garde le texte quand une balise est cassée, sans montrer de balise", () => {
    const r = construireBlocs("Début.\n\n{{aretenir}}jamais fermée\n\n{{inconnue}} fin.");
    expect(r.simplifie).toBe(true);
    expect(texteBrut(r.blocs)).not.toMatch(/\{\{|\}\}/);
    expect(texteBrut(r.blocs)).toContain("jamais fermée");
  });

  it("garde accents, guillemets et espaces insécables", () => {
    const t = "Il a dit : « C’est l’été\u00a0! » — “oui”.";
    expect(texteBrut(construireBlocs(t).blocs)).toBe(t);
  });

  it("rend gras et italique sans les astérisques", () => {
    expect(texteBrut(construireBlocs("un **mot** et *un autre*").blocs)).toBe("un mot et un autre");
  });

  it("rend citation, séparation, liste numérotée, code et titres de tous niveaux", () => {
    const { blocs } = construireBlocs(
      "# Un\n\n### Trois\n\n> Une phrase\n> sur deux lignes\n\n---\n\n1. un\n2) deux\n\n`code` ici",
    );
    expect(blocs.map((b) => b.type)).toEqual([
      "titre",
      "titre",
      "citation",
      "separation",
      "liste",
      "paragraphe",
    ]);
    const liste = blocs.find((b) => b.type === "liste");
    expect(liste).toMatchObject({ ordonnee: true });
    expect(texteBrut(blocs)).toContain("Une phrase sur deux lignes");
    expect(texteBrut(blocs)).toContain("code ici");
  });

  it("sépare deux listes de sortes différentes et ferme la liste avant un paragraphe", () => {
    const { blocs } = construireBlocs("- a\n1. b\ntexte\n> cite\ntexte");
    expect(blocs.map((b) => b.type)).toEqual([
      "liste",
      "liste",
      "paragraphe",
      "citation",
      "paragraphe",
    ]);
  });

  it("refuse un lien sans identifiant seulement et une adresse invalide", () => {
    const { blocs } = construireBlocs(
      "[a](https://user:mdp@exemple.fr) [b](https://%) [c](pas une adresse)",
    );
    expect(JSON.stringify(blocs)).not.toContain('"t":"lien"');
  });

  it("donne un titre aux encadrés et aux blocs imbriqués", () => {
    const { blocs } = construireBlocs(
      "{{encadre:attention}}A{{/encadre}}{{encadre:exercice}}B{{/encadre}}",
    );
    expect(blocs.map((b) => (b.type === "encadre" ? b.titre : ""))).toEqual([
      "Attention",
      "Exercice",
    ]);
  });

  it("ne rend rien pour un texte vide", () => {
    expect(construireBlocs("   \n").blocs).toEqual([]);
  });
});
