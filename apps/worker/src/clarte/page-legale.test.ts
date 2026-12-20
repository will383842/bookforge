import { describe, expect, it } from "vitest";
import { markdownToXhtml } from "@bookforge/fabrication";
import {
  composerPageLegale,
  echapperMarkdown,
  isbnValide,
  type DonneesLegales,
} from "./page-legale.js";

const MENTION =
  "Texte généré avec l'assistance d'une intelligence artificielle, sous supervision humaine.";
const complet: DonneesLegales = {
  support: "papier",
  langue: "fr",
  titre: "Le Chemin clair",
  auteur: "Camille Dupont",
  annee: 2026,
  editeur: { nom: "Éditions Exemple", adresse: "12 rue des Lilas, 75000 Paris" },
  isbn: "978-2-07-036822-8",
  depotLegal: { mois: 12, annee: 2026 },
  prix: "14,90 €",
  impressionALaDemande: true,
  imprimeur: "Imprimerie Exemple",
  paysImpression: "France",
  achevementTirage: { mois: 12, annee: 2026 },
  mentionIa: MENTION,
};
const nul = (r: ReturnType<typeof composerPageLegale>) => {
  if (r.page === null) throw new Error(`page nulle : ${r.erreurs.join("|")}`);
  return r.page;
};
const occurrences = (t: string, m: string) => t.split(m).length - 1;

describe("composerPageLegale", () => {
  it("tout fourni (papier) : toutes les lignes, rien d'absent", () => {
    const r = composerPageLegale(complet);
    expect(r.erreurs).toEqual([]);
    expect(r.absents).toEqual([]);
    const p = nul(r);
    expect(p.kind).toBe("copyright");
    expect(p.titre).toBe("Copyright");
    for (const t of [
      "© 2026 Camille Dupont",
      "Éditions Exemple",
      "12 rue des Lilas",
      "978-2-07-036822-8",
      "Dépôt légal : décembre 2026",
      "14,90 €",
      "Impression à la demande",
    ])
      expect(p.contenu).toContain(t);
  });

  it("tout absent (papier) : lignes non imprimées, noms dans absents, aucun « à venir »", () => {
    const r = composerPageLegale({
      ...complet,
      editeur: { nom: "Éditions Exemple" },
      isbn: undefined,
      depotLegal: undefined,
      prix: undefined,
      impressionALaDemande: false,
      imprimeur: undefined,
      paysImpression: undefined,
      achevementTirage: undefined,
    });
    expect(r.erreurs).toEqual([]);
    expect(r.absents).toEqual([
      "adresse de l'éditeur",
      "ISBN",
      "dépôt légal",
      "prix",
      "imprimeur ou pays d'impression",
      "date d'achèvement du tirage",
    ]);
    const c = nul(r).contenu;
    expect(c).not.toMatch(/ISBN|Dépôt légal|Prix|à venir|adresse|demande/i);
    expect(c).toContain("Éditions Exemple");
  });

  it("ebook : adresse et ISBN signalés s'ils manquent, dépôt légal et prix non exigés", () => {
    const r = composerPageLegale({
      ...complet,
      support: "ebook",
      editeur: { nom: "Éditions Exemple" },
      isbn: undefined,
      depotLegal: undefined,
      prix: undefined,
    });
    expect(r.absents).toEqual(["adresse de l'éditeur", "ISBN"]);
    expect(nul(r).contenu).not.toMatch(/demande/i);
  });

  it("ISBN-13 et ISBN-10 valides acceptés, avec ou sans tirets", () => {
    for (const isbn of ["9782070368228", "978-2-07-036822-8", "2-07-036822-X", "207036822X"]) {
      const r = composerPageLegale({ ...complet, isbn });
      expect(r.erreurs).toEqual([]);
      expect(nul(r).contenu).toContain(isbn);
    }
  });

  it("ISBN faux : erreur, pas de page", () => {
    for (const isbn of ["978-2-07-036822-9", "2070368229", "12345", "978207036822X", "abc"]) {
      const r = composerPageLegale({ ...complet, isbn });
      expect(r.page).toBeNull();
      expect(r.erreurs.join(" ")).toMatch(/ISBN/);
    }
  });

  it("une seule mention IA, sans ajout de « traduction » si elle n'en parle pas", () => {
    for (const support of ["papier", "ebook"] as const) {
      const c = nul(composerPageLegale({ ...complet, support })).contenu;
      expect(occurrences(c, "intelligence artificielle")).toBe(1);
      expect(c).not.toMatch(/traduction/i);
    }
  });

  it("mention IA vide : aucune ligne, et ce n'est pas une donnée absente", () => {
    const r = composerPageLegale({ ...complet, mentionIa: "  " });
    expect(r.absents).toEqual([]);
    expect(nul(r).contenu).not.toMatch(/intelligence/i);
  });

  it("n'écrit jamais où le livre est imprimé", () => {
    expect(nul(composerPageLegale(complet)).contenu).not.toMatch(/imprimé en|printed in/i);
  });

  it("anglais : textes anglais, jamais de français", () => {
    const c = nul(
      composerPageLegale({ ...complet, langue: "en", mentionIa: "AI-assisted text." }),
    ).contenu;
    expect(c).toContain("All rights reserved");
    expect(c).toContain("Legal deposit: December 2026");
    expect(c).toContain("Print on demand");
    expect(c).not.toMatch(/Tous droits|Éditeur|Dépôt/);
  });

  it("langue sans texte prévu : erreur claire, pas de repli vers le français", () => {
    const r = composerPageLegale({ ...complet, langue: "de" });
    expect(r.page).toBeNull();
    expect(r.erreurs.join(" ")).toMatch(/de/);
  });

  it("données invalides : erreurs, pas de page", () => {
    for (const d of [
      { depotLegal: { mois: 13, annee: 2026 } },
      { depotLegal: { mois: 0, annee: 2026 } },
      { annee: 26 },
      { titre: " " },
      { auteur: "" },
      { editeur: { nom: "" } },
    ]) {
      const r = composerPageLegale({ ...complet, ...d });
      expect(r.page).toBeNull();
      expect(r.erreurs.length).toBeGreaterThan(0);
    }
  });

  it("titre avec Markdown ou accolades : échappé", () => {
    const c = nul(
      composerPageLegale({ ...complet, titre: "**Gras** {{fig:x}} [lien](u) <b>", auteur: "A_B" }),
    ).contenu;
    expect(c).not.toContain("{{");
    expect(c).not.toContain("**Gras**");
    expect(c).toContain("\\*\\*Gras\\*\\*");
    expect(c).toContain("\\{\\{fig:x\\}\\}");
    expect(c).toContain("A\\_B");
  });

  it("une valeur contenant $& reste littérale", () => {
    const c = nul(composerPageLegale({ ...complet, prix: "$& 10 $1" })).contenu;
    expect(c).toContain("$\\& 10 $1");
  });

  it("déterministe", () => {
    expect(composerPageLegale(complet)).toEqual(composerPageLegale({ ...complet }));
  });

  it("papier : imprimeur/pays et date d'achèvement absents sont signalés, sans bloquer", () => {
    const r = composerPageLegale({
      ...complet,
      imprimeur: undefined,
      paysImpression: undefined,
      achevementTirage: undefined,
    });
    expect(r.page).not.toBeNull();
    expect(r.absents).toEqual(["imprimeur ou pays d'impression", "date d'achèvement du tirage"]);
    expect(composerPageLegale({ ...complet, paysImpression: undefined }).absents).toEqual([]);
    expect(composerPageLegale({ ...complet, imprimeur: undefined }).absents).toEqual([]);
  });

  it("ebook : imprimeur et achèvement ne sont pas exigés", () => {
    const r = composerPageLegale({
      ...complet,
      support: "ebook",
      imprimeur: undefined,
      paysImpression: undefined,
      achevementTirage: undefined,
    });
    expect(r.absents).toEqual([]);
  });

  it("ISBN-13 : préfixe 978 ou 979 exigé", () => {
    expect(isbnValide("9782070368228")).toBe(true);
    expect(isbnValide("9791032305058")).toBe(true);
    // clé de contrôle correcte mais préfixe 123
    expect(isbnValide("1234567890128")).toBe(false);
    expect(composerPageLegale({ ...complet, isbn: "1234567890128" }).page).toBeNull();
  });
});

describe("échappement Markdown : le texte affiché reste identique", () => {
  const ENTITES: Record<string, string> = {
    "&amp;": "&",
    "&lt;": "<",
    "&gt;": ">",
    "&quot;": '"',
    "&#39;": "'",
  };
  // Un seul passage : jamais de double décodage.
  const texte = (md: string): string =>
    markdownToXhtml(md)
      .replace(/<[^>]+>/g, "")
      .replace(/&(?:amp|lt|gt|quot|#39);/g, (m) => ENTITES[m] ?? m)
      .trim();
  it.each([
    "Tom & Jerry",
    "&amp; littéral",
    "&lt;b&gt;",
    "# Titre qui ressemble à un titre",
    "## Deux",
    "- tiret en début",
    "+ plus en début",
    "1. numéroté",
    "12) numéroté",
    "> citation",
    "a * b _ c ` d",
    "Fin # normale - normale",
  ])("« %s »", (brut) => {
    const affiche = texte(echapperMarkdown(brut));
    expect(affiche).toBe(brut);
  });
});
