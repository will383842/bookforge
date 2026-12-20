import { describe, expect, it } from "vitest";
import { composerPageSources, type FaitPourSources } from "./page-sources.js";

const fait = (id: string, o: Partial<FaitPourSources> = {}): FaitPourSources => ({
  id,
  sourceUrl: `https://www.exemple.test/${id}`,
  sourceTitle: `Titre ${id}`,
  sourceDate: "2024-05-01",
  verdict: "confirme",
  chapitres: [1],
  ...o,
});
const page = (r: ReturnType<typeof composerPageSources>) => {
  if (r.page === null) throw new Error(`page nulle : ${r.erreurs.join("|")}`);
  return r.page;
};

describe("composerPageSources", () => {
  it("aucun fait utilisé : page nulle, sans erreur", () => {
    expect(composerPageSources([], "fr")).toEqual({ page: null, absents: [], erreurs: [] });
    const r = composerPageSources(
      [fait("a", { chapitres: [] }), fait("b", { verdict: "refute", chapitres: [] })],
      "fr",
    );
    expect(r).toEqual({ page: null, absents: [], erreurs: [] });
  });

  it("un fait utilisé : titre, date, adresse", () => {
    const p = page(composerPageSources([fait("a")], "fr"));
    expect(p.kind).toBe("sources");
    expect(p.titre).toBe("Sources");
    expect(p.contenu).toContain("Titre a");
    expect(p.contenu).toContain("2024-05-01");
    expect(p.contenu).toContain("https://www.exemple.test/a");
  });

  it("titre anglais en anglais ; langue inconnue : erreur, pas de repli", () => {
    expect(page(composerPageSources([fait("a")], "en")).titre).toBe("Sources");
    const r = composerPageSources([fait("a")], "de");
    expect(r.page).toBeNull();
    expect(r.erreurs.join(" ")).toMatch(/de/);
  });

  it("deux faits avec la même source : une seule ligne", () => {
    const u = "https://exemple.test/commun";
    const p = page(
      composerPageSources(
        [fait("a", { sourceUrl: u, chapitres: [2] }), fait("b", { sourceUrl: u, chapitres: [1] })],
        "fr",
      ),
    );
    expect(p.contenu.split("https://exemple.test/commun").length - 1).toBe(1);
  });

  it("fait non utilisé : absent de la page", () => {
    const p = page(composerPageSources([fait("a"), fait("z", { chapitres: [] })], "fr"));
    expect(p.contenu).not.toContain("/z");
  });

  it("titre absent : nom de domaine ; date absente : rien", () => {
    const p = page(
      composerPageSources(
        [
          fait("a", {
            sourceTitle: null,
            sourceDate: null,
            sourceUrl: "https://www.exemple.test/x",
          }),
        ],
        "fr",
      ),
    );
    expect(p.contenu).toContain("exemple.test");
    expect(p.contenu).not.toMatch(/null|undefined|\(\)/);
  });

  it("adresse absente ou non HTTP : fait listé dans absents, pas dans la page", () => {
    const r = composerPageSources(
      [
        fait("a"),
        fait("b", { sourceUrl: null }),
        fait("c", { sourceUrl: "ftp://exemple.test/c" }),
        fait("d", { sourceUrl: "pas une adresse" }),
        fait("e", { sourceUrl: "javascript:alert(1)" }),
      ],
      "fr",
    );
    expect(r.erreurs).toEqual([]);
    expect(r.absents.length).toBe(4);
    for (const id of ["b", "c", "d", "e"]) expect(r.absents.join("\n")).toContain(id);
    expect(page(r).contenu).not.toMatch(/javascript|ftp:/);
  });

  it("seulement des faits sans adresse : page nulle, absents renseignés", () => {
    const r = composerPageSources([fait("b", { sourceUrl: null })], "fr");
    expect(r.page).toBeNull();
    expect(r.absents.length).toBe(1);
    expect(r.erreurs).toEqual([]);
  });

  it("fait réfuté ou sans verdict encore utilisé : erreur bloquante", () => {
    for (const verdict of ["refute", null] as const) {
      const r = composerPageSources([fait("a"), fait("b", { verdict })], "fr");
      expect(r.page).toBeNull();
      expect(r.erreurs.join(" ")).toContain("b");
    }
  });

  it("précaution : acceptée", () => {
    expect(composerPageSources([fait("a", { verdict: "precaution" })], "fr").erreurs).toEqual([]);
  });

  it("même fait en double avec deux verdicts : le plus sévère l'emporte, quel que soit l'ordre", () => {
    for (const ordre of [
      [fait("a", { verdict: "confirme" }), fait("a", { verdict: "refute" })],
      [fait("a", { verdict: "refute" }), fait("a", { verdict: "confirme" })],
    ]) {
      const r = composerPageSources(ordre, "fr");
      expect(r.page).toBeNull();
      expect(r.erreurs.length).toBe(1);
    }
  });

  it("titre avec Markdown ou accolades : échappé ; adresse avec accolades neutralisée", () => {
    const p = page(
      composerPageSources(
        [
          fait("a", {
            sourceTitle: "**Gras** {{fig:x}} [l](u) <i> $&",
            sourceUrl: "https://e.test/a?q={x}",
          }),
        ],
        "fr",
      ),
    );
    expect(p.contenu).not.toMatch(/(?<!\\)\{/);
    expect(p.contenu).not.toContain("**Gras**");
    expect(p.contenu).toContain("\\*\\*Gras\\*\\*");
    expect(p.contenu).toContain("$\\&");
  });

  it("ordre : chapitre puis adresse, indépendant de l'ordre d'entrée", () => {
    const faits = [
      fait("a", { sourceUrl: "https://e.test/z", chapitres: [3] }),
      fait("b", { sourceUrl: "https://e.test/b", chapitres: [1] }),
      fait("c", { sourceUrl: "https://e.test/a", chapitres: [1, 5] }),
      fait("d", { sourceUrl: "https://e.test/m", chapitres: [2] }),
    ];
    const attendu = page(composerPageSources(faits, "fr")).contenu;
    const i = (s: string) => attendu.indexOf(s);
    expect(i("e.test/a")).toBeLessThan(i("e.test/b"));
    expect(i("e.test/b")).toBeLessThan(i("e.test/m"));
    expect(i("e.test/m")).toBeLessThan(i("e.test/z"));
    for (const permut of [[...faits].reverse(), [faits[2]!, faits[0]!, faits[3]!, faits[1]!]])
      expect(composerPageSources(permut, "fr")).toEqual(composerPageSources(faits, "fr"));
  });

  it("même fait, verdict nul puis rendu : le verdict rendu est gardé, quel que soit l'ordre", () => {
    for (const ordre of [
      [fait("a", { verdict: null }), fait("a", { verdict: "confirme" })],
      [fait("a", { verdict: "confirme" }), fait("a", { verdict: null })],
    ]) {
      const r = composerPageSources(ordre, "fr");
      expect(r.erreurs).toEqual([]);
      expect(r.page).not.toBeNull();
    }
  });

  it("même fait, verdict nul seul : toujours bloquant", () => {
    expect(composerPageSources([fait("a", { verdict: null })], "fr").erreurs.length).toBe(1);
  });

  it("deux faits de même adresse : renseignements de l'un ou de l'autre, sans dépendre de l'ordre", () => {
    const a = fait("a", {
      sourceUrl: "https://e.test/s",
      sourceTitle: null,
      sourceDate: "2024-01-01",
    });
    const b = fait("b", {
      sourceUrl: "https://e.test/s",
      sourceTitle: "Vrai titre",
      sourceDate: null,
    });
    const r1 = composerPageSources([a, b], "fr");
    const r2 = composerPageSources([b, a], "fr");
    expect(r1).toEqual(r2);
    const c = page(r1).contenu;
    expect(c).toContain("Vrai titre");
    expect(c).toContain("2024-01-01");
    expect(c.split("\n").length).toBe(1);
  });

  it("deux faits de même adresse, renseignements différents : choix stable", () => {
    const a = fait("a", { sourceUrl: "https://e.test/s", sourceTitle: "Titre B" });
    const b = fait("b", { sourceUrl: "https://e.test/s", sourceTitle: "Titre A" });
    expect(composerPageSources([a, b], "fr")).toEqual(composerPageSources([b, a], "fr"));
  });

  it("adresse avec identifiant ou mot de passe : jamais imprimée", () => {
    for (const u of ["https://user:secret@e.test/x", "https://token@e.test/x"]) {
      const r = composerPageSources([fait("a", { sourceUrl: u }), fait("b")], "fr");
      const tout = JSON.stringify(r);
      expect(tout).not.toMatch(/secret|token@|user:/);
      expect(r.absents.join(" ")).toContain("« a »");
    }
  });

  it("& dans un titre : même texte une fois converti", () => {
    const c = page(composerPageSources([fait("a", { sourceTitle: "Tom & Jerry" })], "fr")).contenu;
    expect(c).toContain("Tom \\& Jerry");
  });
});
