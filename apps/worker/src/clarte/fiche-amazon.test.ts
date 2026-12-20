import { describe, expect, it } from "vitest";
import { analyserFiche } from "../../../studio/src/lib/amazon-console/fiche";
import {
  cheminFicheAmazon,
  composerFicheAmazon,
  type EntreeFicheAmazon,
  type PrixFiche,
} from "./fiche-amazon";

const prixFr: PrixFiche = {
  marketplace: "fr",
  listPrice: 6.99,
  currency: "EUR",
  royaltyRate: 0.7,
  deliveryCost: 0,
  netRoyalty: 4.89,
};
const prixCom: PrixFiche = {
  marketplace: "com",
  listPrice: 7.5,
  currency: "USD",
  royaltyRate: 0.7,
  deliveryCost: 0,
  netRoyalty: 5.25,
};

const MOTS = ["jardin", "potager", "semis", "compost", "saison", "outils", "terre"];
const CATS = ["Jardinage", "Maison, jardin et bricolage", "Nature et animaux"];

function entree(sur: Partial<EntreeFicheAmazon> = {}): EntreeFicheAmazon {
  return {
    titre: "Un potager pour débutants",
    sousTitre: "Cultiver sans se tromper",
    auteur: "Camille Exemple",
    descriptionHtml: "<p>Premier paragraphe.</p>\n<p>Second paragraphe avec <b>gras</b>.</p>",
    motsCles: MOTS,
    categories: CATS,
    prix: [prixFr],
    nomsInspiration: [],
    ...sur,
  };
}

function composerOk(e: EntreeFicheAmazon): { markdown: string; avertissements: string[] } {
  const r = composerFicheAmazon(e);
  if (!r.ok) throw new Error(`refus inattendu : ${r.erreurs.join(" | ")}`);
  return r;
}

function erreurs(e: EntreeFicheAmazon): string[] {
  const r = composerFicheAmazon(e);
  if (r.ok) throw new Error("accepté à tort");
  return r.erreurs;
}

const valeur = (md: string, cle: string) =>
  analyserFiche(md).champs.find((c) => c.cle === cle)?.valeur;

describe("fiche Amazon : aller-retour avec le lecteur de la console", () => {
  it("le lecteur rend les mêmes valeurs, sans manque ni avertissement", () => {
    const e = entree();
    const { markdown, avertissements } = composerOk(e);
    expect(avertissements).toEqual([]);
    const lue = analyserFiche(markdown);
    expect(lue.manquants).toEqual([]);
    expect(lue.avertissements).toEqual([]);
    expect(lue.champs.map((c) => c.cle)).toEqual([
      "titre",
      "sous-titre",
      "auteur",
      "description",
      "mots-cles",
      "categories",
      "prix",
    ]);
    expect(valeur(markdown, "titre")).toBe(e.titre);
    expect(valeur(markdown, "sous-titre")).toBe(e.sousTitre);
    expect(valeur(markdown, "auteur")).toBe(e.auteur);
    expect(valeur(markdown, "description")).toBe(e.descriptionHtml);
    expect(lue.champs.find((c) => c.cle === "mots-cles")?.elements).toEqual(MOTS);
    expect(lue.champs.find((c) => c.cle === "categories")?.elements).toEqual(CATS);
    expect(valeur(markdown, "prix")).toBe("Amazon.fr, ebook : 6,99 EUR");
  });

  it("un seul mot-clé : relu tel quel", () => {
    const { markdown } = composerOk(entree({ motsCles: ["jardin"] }));
    expect(analyserFiche(markdown).champs.find((c) => c.cle === "mots-cles")?.elements).toEqual([
      "jardin",
    ]);
  });

  it("une seule catégorie avec virgule : relue telle quelle", () => {
    const { markdown } = composerOk(entree({ categories: ["Santé, forme et diététique"] }));
    expect(analyserFiche(markdown).champs.find((c) => c.cle === "categories")?.elements).toEqual([
      "Santé, forme et diététique",
    ]);
  });

  it("description HTML sur plusieurs lignes rendue au caractère près", () => {
    const d = "<p>Ligne un.</p>\n\n<ul>\n<li>un</li>\n  <li>deux</li>\n</ul>";
    const { markdown } = composerOk(entree({ descriptionHtml: d }));
    expect(valeur(markdown, "description")).toBe(d);
  });

  it("retours Windows ramenés à \\n et bords vides retirés", () => {
    const { markdown } = composerOk(
      entree({ descriptionHtml: "\r\n<p>a</p>\r\n<p>b</p>\r\n\r\n" }),
    );
    expect(markdown).not.toContain("\r");
    expect(valeur(markdown, "description")).toBe("<p>a</p>\n<p>b</p>");
  });

  it("sans sous-titre : section absente, avertissement, aucun remplissage", () => {
    const { markdown, avertissements } = composerOk(entree({ sousTitre: null }));
    expect(markdown).not.toMatch(/^## Sous-titre/m);
    expect(avertissements.join(" ")).toMatch(/sous-titre/i);
    const lue = analyserFiche(markdown);
    expect(lue.manquants).toEqual(["Sous-titre"]);
  });

  it("deux marchés : une ligne chacun, dans l'ordre reçu, deux décimales", () => {
    const { markdown } = composerOk(entree({ prix: [prixCom, prixFr] }));
    expect(valeur(markdown, "prix")).toBe(
      "Amazon.com, ebook : 7,50 USD\nAmazon.fr, ebook : 6,99 EUR",
    );
  });
});

describe("fiche Amazon : nom d'inspiration coupé par du HTML", () => {
  const avec = (descriptionHtml: string) =>
    erreurs(entree({ descriptionHtml, nomsInspiration: ["Alba Voisin"] })).join(" ");
  it.each([
    ["balise en ligne au milieu", "<p>Méthode Alba <b>Voisin</b> en pratique.</p>"],
    ["espace insécable", "<p>Méthode Alba&nbsp;Voisin en pratique.</p>"],
    ["saut de ligne", "<p>Méthode Alba<br>Voisin en pratique.</p>"],
    ["saut de ligne fermé", "<p>Méthode Alba<br/>Voisin en pratique.</p>"],
    ["balise en ligne dans un mot", "<p>Méthode Al<b>ba</b> Voisin en pratique.</p>"],
    ["entité décimale", "<p>Méthode Alba&#32;Voisin, Al&#98;a Voisin.</p>"],
    ["entité hexadécimale", "<p>Méthode Alba&#x20;Voisin.</p>"],
    ["entité nommée de lettre", "<p>Méthode Alba Vois&#x69;n.</p>"],
    ["blocs voisins", "<p>Alba</p><p>Voisin</p>"],
    ["espace demi-cadratin", "<p>Alba&ensp;Voisin</p>"],
    ["espace fine", "<p>Alba&thinsp;Voisin</p>"],
    ["insécable sans point-virgule", "<p>Alba&nbspVoisin</p>"],
    ["entité décimale sans point-virgule", "<p>Alba&#32Voisin</p>"],
    ["signe invisible", "<p>Al\u200bba Voisin</p>"],
    ["trait d'union conditionnel", "<p>Al\u00adba Voisin</p>"],
    ["signe invisible en entité décimale", "<p>Al&#8203;ba Voisin</p>"],
    ["trait conditionnel en entité décimale", "<p>Al&#173;ba Voisin</p>"],
    ["antiliant nommé", "<p>Alba&zwnj; Voisin</p>"],
    ["isolant de sens", "<p>Al\u2066ba Voisin</p>"],
  ])("%s : refusé", (_nom, html) => {
    expect(avec(html)).toMatch(/Alba Voisin/);
  });

  it.each([
    "&Eacute;lodie Noël",
    "Élodie No&euml;l",
    "&#201;lodie No&#235;l",
    "&eacutelodie No&euml;l",
    "&Eacute;lodie <b>No&euml;l</b>",
  ])("lettres accentuées en entités, %s : refusé", (nom) => {
    const r = erreurs(
      entree({ descriptionHtml: `<p>Comme ${nom}.</p>`, nomsInspiration: ["Élodie Noël"] }),
    );
    expect(r.join(" ")).toMatch(/Élodie Noël/);
  });

  it("ligature en entité : refusée", () => {
    const r = erreurs(
      entree({ descriptionHtml: "<p>C&oelig;ur Voisin</p>", nomsInspiration: ["Cœur Voisin"] }),
    );
    expect(r.join(" ")).toMatch(/Cœur Voisin/);
  });

  it("signe invisible dans le titre ou un mot-clé : refusé", () => {
    const noms = { nomsInspiration: ["Alba Voisin"] };
    expect(erreurs(entree({ titre: "Al\u200bba Voisin", ...noms })).join(" ")).toMatch(/Alba/);
    expect(
      erreurs(entree({ motsCles: ["Alba Voi\u00adsin", ...MOTS.slice(1)], ...noms })).join(" "),
    ).toMatch(/Alba/);
  });

  it("un autre nom ne déclenche rien", () => {
    expect(
      composerFicheAmazon(
        entree({ descriptionHtml: "<p>Alba <b>Martin</b>.</p>", nomsInspiration: ["Alba Voisin"] }),
      ).ok,
    ).toBe(true);
  });
});

describe("fiche Amazon : balisage strict", () => {
  const desc = (d: string) => erreurs(entree({ descriptionHtml: d })).join(" ");
  it.each([
    ["script non fermé", "<p>a</p><script src=x"],
    ["balise à espace de noms", "<p>a<o:p>b</o:p></p>"],
    ["balise à tiret bas", "<p>a<my_tag>b</p>"],
    ["doctype", "<!DOCTYPE html><p>a</p>"],
    ["cdata", "<p>a</p><![CDATA[x]]>"],
    ["attribut sur balise permise", '<p onclick="x()">a</p>'],
    ["instruction", "<?xml version='1.0'?><p>a</p>"],
    ["balise permise non fermée", "<p>a</p><b"],
    ["barre finale hors br", "<p/>a"],
  ])("%s : refusé", (_n, d) => {
    expect(desc(d).length).toBeGreaterThan(0);
  });

  it.each([
    "<p>a<br/>b</p>",
    "<p>a<br />b</p>",
    "<p>a<br>b</p>",
    "<p>a < b et 5 <6</p>",
    "<p>1 < 2</p>",
  ])("%s : accepté", (d) => {
    expect(composerFicheAmazon(entree({ descriptionHtml: d })).ok).toBe(true);
  });
});

describe("fiche Amazon : champs d'une ligne", () => {
  it("aucune balise dans titre, sous-titre, auteur, mots-clés, catégories, même permise", () => {
    expect(erreurs(entree({ titre: "Un <b>potager</b>" })).join(" ")).toMatch(/titre/i);
    expect(erreurs(entree({ sousTitre: "a<br>b" })).join(" ")).toMatch(/sous-titre/i);
    expect(erreurs(entree({ auteur: "<i>Camille</i>" })).join(" ")).toMatch(/auteur/i);
    expect(erreurs(entree({ motsCles: ["<b>x</b>", ...MOTS.slice(1)] })).join(" ")).toMatch(/mot/i);
    expect(erreurs(entree({ categories: ["<u>Jardin</u>", "Autre"] })).join(" ")).toMatch(/cat/i);
  });

  it("un chevron suivi d'un chiffre ou d'une espace reste du texte", () => {
    expect(composerFicheAmazon(entree({ titre: "Moins de 5 <6 minutes, a < b" })).ok).toBe(true);
  });

  it.each(["\u0085", "\u2028", "\u2029"])("séparateur de ligne %j refusé dans un champ", (c) => {
    expect(erreurs(entree({ titre: `a${c}b` })).join(" ")).toMatch(/titre/i);
    expect(erreurs(entree({ motsCles: [`a${c}b`, ...MOTS.slice(1)] })).join(" ")).toMatch(/mot/i);
  });

  it("un champ fait seulement de signes invisibles est vide", () => {
    for (const v of [
      "\u200b",
      "\ufeff\u200b",
      "\u200b \u2060",
      "\u2066",
      "\u180e",
      "\u3164",
      "\u2800",
      "&nbsp;",
      "&#8203;",
    ]) {
      expect(erreurs(entree({ titre: v })).join(" ")).toMatch(/titre : vide/i);
      expect(erreurs(entree({ auteur: v })).join(" ")).toMatch(/auteur : vide/i);
      expect(erreurs(entree({ motsCles: [v, ...MOTS.slice(1)] })).join(" ")).toMatch(/vide/i);
    }
    expect(composerFicheAmazon(entree({ sousTitre: "\u200b" })).ok).toBe(true);
  });

  it.each(["<p></p>", "&nbsp;", "<p>&nbsp;</p>\n<p>\u200b</p>"])(
    "description %j sans texte visible : vide",
    (d) => {
      expect(erreurs(entree({ descriptionHtml: d })).join(" ")).toMatch(/description : vide/i);
    },
  );

  it("doublon caché par un signe invisible", () => {
    expect(erreurs(entree({ motsCles: ["semis", "se\u200bmis", "a"] })).join(" ")).toMatch(
      /doublon/i,
    );
  });

  it("doublons après réduction des espaces multiples et insécables", () => {
    expect(
      erreurs(entree({ motsCles: ["semis  de   printemps", "semis de\u00a0printemps", "a"] })).join(
        " ",
      ),
    ).toMatch(/doublon/i);
    expect(
      erreurs(entree({ categories: ["Maison  jardin", "maison\u00a0jardin"] })).join(" "),
    ).toMatch(/doublon/i);
  });
});

describe("fiche Amazon : longueurs à confirmer", () => {
  it("description de plus de 4 000 signes : avertissement, pas d'erreur", () => {
    const d = `<p>${"a".repeat(4001)}</p>`;
    const { avertissements } = composerOk(entree({ descriptionHtml: d }));
    expect(avertissements.join(" ")).toMatch(/limite à confirmer chez Amazon/);
    expect(avertissements.join(" ")).toMatch(/description/i);
  });
  it("description à 4 000 signes : rien", () => {
    const d = `<p>${"a".repeat(3993)}</p>`;
    expect(d).toHaveLength(4000);
    expect(composerOk(entree({ descriptionHtml: d })).avertissements).toEqual([]);
  });
  it("mot-clé de plus de 50 signes : avertissement", () => {
    const { avertissements } = composerOk(entree({ motsCles: ["a".repeat(51), ...MOTS.slice(1)] }));
    expect(avertissements.join(" ")).toMatch(/limite à confirmer chez Amazon/);
    expect(avertissements.join(" ")).toMatch(/mots-clés/i);
    expect(
      composerOk(entree({ motsCles: ["a".repeat(50), ...MOTS.slice(1)] })).avertissements,
    ).toEqual([]);
  });
});

describe("fiche Amazon : refus", () => {
  it("titre, auteur et description vides", () => {
    const e = erreurs(entree({ titre: "  ", auteur: "", descriptionHtml: null }));
    expect(e.length).toBeGreaterThanOrEqual(3);
    expect(e.join(" ")).toMatch(/titre/i);
    expect(e.join(" ")).toMatch(/auteur/i);
    expect(e.join(" ")).toMatch(/description/i);
  });

  it("description vide (chaîne) refusée", () => {
    expect(erreurs(entree({ descriptionHtml: "  \n " })).join(" ")).toMatch(/description/i);
  });

  it("## dans la description : refusé", () => {
    expect(erreurs(entree({ descriptionHtml: "<p>a</p>\n## Titre\n<p>b</p>" })).join(" ")).toMatch(
      /##/,
    );
  });

  it("balise script, commentaire et balise inconnue : refusés", () => {
    expect(erreurs(entree({ descriptionHtml: "<p>a</p><script>x()</script>" })).join(" ")).toMatch(
      /script/i,
    );
    expect(erreurs(entree({ descriptionHtml: "<p>a</p><!-- note -->" })).join(" ")).toMatch(
      /commentaire/i,
    );
    expect(erreurs(entree({ descriptionHtml: "<div>a</div>" })).join(" ")).toMatch(/div/i);
  });

  it("balises permises acceptées, majuscules comprises", () => {
    expect(composerFicheAmazon(entree({ descriptionHtml: "<P>a</P><BR/><h4>t</h4>" })).ok).toBe(
      true,
    );
  });

  it("200 signes acceptés, 201 refusés, emoji compté pour un", () => {
    const base = "é".repeat(198);
    expect(composerFicheAmazon(entree({ titre: `${base}😀x` })).ok).toBe(true); // 200
    const e = erreurs(entree({ titre: `${base}😀xy` })); // 201
    expect(e.join(" ")).toMatch(/200/);
    expect(composerFicheAmazon(entree({ sousTitre: "a".repeat(200) })).ok).toBe(true);
    expect(erreurs(entree({ sousTitre: "a".repeat(201) })).join(" ")).toMatch(/sous-titre/i);
  });

  it("retour à la ligne ou caractère de contrôle dans un champ d'une ligne", () => {
    expect(erreurs(entree({ titre: "a\nb" })).join(" ")).toMatch(/titre/i);
    expect(erreurs(entree({ auteur: "a\u0007b" })).join(" ")).toMatch(/auteur/i);
    expect(erreurs(entree({ motsCles: ["a\tb", ...MOTS.slice(1)] })).join(" ")).toMatch(/mot/i);
  });

  it("## en tête d'un champ d'une ligne", () => {
    expect(erreurs(entree({ sousTitre: "## Auteur" })).join(" ")).toMatch(/##/);
  });

  it("trop de mots-clés ou de catégories", () => {
    expect(erreurs(entree({ motsCles: [...MOTS, "huit"] })).join(" ")).toMatch(/7/);
    expect(erreurs(entree({ categories: [...CATS, "Quatre"] })).join(" ")).toMatch(/3/);
  });

  it("doublon sans casse ni accents", () => {
    expect(erreurs(entree({ motsCles: ["Été", "ete", "a"] })).join(" ")).toMatch(/doublon/i);
    expect(erreurs(entree({ categories: ["Jardin", "JARDIN"] })).join(" ")).toMatch(/doublon/i);
  });

  it("élément contenant · • ou |", () => {
    for (const c of ["a·b", "a•b", "a|b"]) {
      expect(erreurs(entree({ motsCles: [c, "b"] })).join(" ")).toMatch(/séparateur|coup/i);
    }
  });

  it("élément commençant par une puce : refusé", () => {
    expect(erreurs(entree({ motsCles: ["- a", "b"] })).join(" ")).toMatch(/puce/i);
  });

  it("zéro mot-clé ou zéro catégorie : erreur ; moins que le plein : avertissement", () => {
    expect(erreurs(entree({ motsCles: [] })).join(" ")).toMatch(/mot/i);
    expect(erreurs(entree({ categories: [] })).join(" ")).toMatch(/cat/i);
    const { avertissements } = composerOk(entree({ motsCles: ["a", "b"], categories: ["Jardin"] }));
    expect(avertissements.join(" ")).toMatch(/2 mots-clés/);
    expect(avertissements.join(" ")).toMatch(/1 cat/);
  });

  it("aucun prix, prix invalide, deux prix pour un marché", () => {
    expect(erreurs(entree({ prix: [] })).join(" ")).toMatch(/prix/i);
    const mauvais: PrixFiche = { ...prixFr, currency: "USD" };
    expect(erreurs(entree({ prix: [mauvais] })).join(" ")).toMatch(/prix/i);
    const trop: PrixFiche = { ...prixFr, listPrice: 0.5 };
    expect(erreurs(entree({ prix: [trop] })).join(" ")).toMatch(/prix/i);
    expect(erreurs(entree({ prix: [prixFr, { ...prixFr, listPrice: 7.99 }] })).join(" ")).toMatch(
      /deux prix|plusieurs prix|un seul prix/i,
    );
  });

  it("nom d'inspiration dans un mot-clé : refusé", () => {
    const e = erreurs(
      entree({ motsCles: ["méthode Alba Voisin", "b"], nomsInspiration: ["Alba Voisin"] }),
    );
    expect(e.join(" ")).toMatch(/Alba Voisin/);
  });

  it("liste d'inspirations indéfinie : refusé", () => {
    expect(erreurs(entree({ nomsInspiration: undefined })).join(" ")).toMatch(/inspiration/i);
  });

  it("plusieurs erreurs rendues d'un coup", () => {
    const e = erreurs(
      entree({ titre: "", motsCles: [], prix: [], descriptionHtml: "<script></script>" }),
    );
    expect(e.length).toBeGreaterThanOrEqual(4);
  });

  it("entrées non modifiées", () => {
    const e = entree({ descriptionHtml: "\r\n<p>x</p>\r\n" });
    const copie = JSON.parse(JSON.stringify(e)) as EntreeFicheAmazon;
    composerFicheAmazon(e);
    expect(e).toEqual(copie);
  });

  it("même entrée, même sortie", () => {
    const e = entree();
    expect(composerFicheAmazon(e)).toEqual(composerFicheAmazon(e));
  });
});

describe("cheminFicheAmazon", () => {
  it("fr et pt-BR acceptés", () => {
    expect(cheminFicheAmazon("fr")).toBe("amazon/fiche-fr.md");
    expect(cheminFicheAmazon("pt-BR")).toBe("amazon/fiche-pt-BR.md");
  });
  it("code invalide refusé", () => {
    expect(() => cheminFicheAmazon("../x")).toThrow();
    expect(() => cheminFicheAmazon("")).toThrow();
    expect(() => cheminFicheAmazon("fr/../x")).toThrow();
  });
});
