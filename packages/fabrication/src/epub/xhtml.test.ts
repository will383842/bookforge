/**
 * Le convertisseur pivot → XHTML (docs/13 §1) : chaque balise a son rendu, chaque balise
 * est comptée, l'inline reste dans sa phrase, et rien ne s'échappe sans être échappé.
 */

import { describe, expect, it } from "vitest";
import {
  findUnclosedVoidElements,
  lexiqueAnchor,
  markdownToXhtml,
  pivotToXhtml,
  type FigureRef,
} from "./xhtml.js";

const figures = new Map<string, FigureRef>([
  [
    "schema-regle-3-2-1",
    {
      figKey: "schema-regle-3-2-1",
      href: "images/schema-regle-3-2-1.png",
      altText: "Schéma de la règle 3-2-1.",
      caption: "La règle 3-2-1.",
    },
  ],
]);

describe("markdownToXhtml", () => {
  it("rend titres, paragraphes et listes du sous-ensemble pivot", () => {
    const html = markdownToXhtml("## Titre\n\nUn paragraphe.\n\n- un\n- deux");
    expect(html).toContain("<h2");
    expect(html).toContain("<p>Un paragraphe.</p>");
    expect(html).toContain("<li>un</li>");
  });

  it("ÉCHAPPE le HTML brut au lieu de le laisser passer", () => {
    expect(markdownToXhtml('Avant <script>alert("x")</script> après')).not.toContain("<script>");
  });

  /**
   * LA SÉPARATION DE SECTION, la ponctuation la plus banale d'un texte long — et celle que
   * le manuscrit de démonstration n'employait nulle part.
   *
   * `marked` rend `---` en `<hr>` : valide en HTML5, FATAL en XHTML. epubcheck répondait
   * « The element type "hr" must be terminated by the matching end-tag », et le livre entier
   * devenait impubliable pour trois tirets.
   */
  it("rend une séparation `---` en `<hr/>` AUTO-FERMÉ — XHTML est du XML", () => {
    const html = markdownToXhtml("Première partie.\n\n---\n\nSeconde partie.");
    expect(html).toContain("<hr/>");
    expect(findUnclosedVoidElements([html])).toEqual([]);
  });
});

describe("findUnclosedVoidElements — le filet, au cas où le rendu changerait", () => {
  it("nomme la balise vide non refermée, et ne se trompe pas sur les conformes", () => {
    expect(findUnclosedVoidElements(["<p>Un.</p>\n<hr>\n<p>Deux.</p>"])).toEqual(["<hr>"]);
    expect(findUnclosedVoidElements([`<p>Un<br>deux</p><img src="a.png" alt="a">`])).toEqual([
      "<br>",
      `<img src="a.png" alt="a">`,
    ]);
    expect(
      findUnclosedVoidElements([`<p>Un<br/>deux<br />trois</p><img src="a.png" alt="a"/>`]),
    ).toEqual([]);
  });

  it("ne confond pas un élément vide avec un élément à contenu du même préfixe", () => {
    // `<hr>` est fautif, `<header>` ne l'est pas : la frontière de mot compte.
    expect(findUnclosedVoidElements(["<header><h1>Titre</h1></header>"])).toEqual([]);
  });
});

describe("lexiqueAnchor — des ancres stables et sûres", () => {
  it("normalise accents, espaces et casse", () => {
    expect(lexiqueAnchor("Sauvegarde incrémentale")).toBe("lexique-sauvegarde-incrementale");
    expect(lexiqueAnchor("rançongiciel")).toBe("lexique-rancongiciel");
  });
});

describe("pivotToXhtml — chaque balise a son rendu (docs/13 §1)", () => {
  it("{{fig:…}} devient une figure avec image, alt et légende", () => {
    const { body, figuresUsed } = pivotToXhtml("Voici :\n\n{{fig:schema-regle-3-2-1}}", figures);
    expect(body).toContain(`<figure id="fig-schema-regle-3-2-1">`);
    expect(body).toContain(`src="images/schema-regle-3-2-1.png"`);
    expect(body).toContain(`alt="Schéma de la règle 3-2-1."`);
    expect(body).toContain("<figcaption>La règle 3-2-1.</figcaption>");
    expect(figuresUsed).toEqual(["schema-regle-3-2-1"]);
  });

  it("une figure INCONNUE lève — jamais un trou d'image muet", () => {
    expect(() => pivotToXhtml("{{fig:fantome}}", figures)).toThrow(/fantome/);
  });

  it("{{lexique:terme}} reste DANS sa phrase, en lien vers le lexique", () => {
    const { body } = pivotToXhtml(
      "Le {{lexique:chiffrement}} protège vos copies contre le vol.",
      figures,
    );
    expect(body).toContain(
      `<p>Le <a class="lexique" href="lexique.xhtml#lexique-chiffrement">chiffrement</a> ` +
        `protège vos copies contre le vol.</p>`,
    );
  });

  it("{{aretenir}} devient un aside avec rôle et titre", () => {
    const { body } = pivotToXhtml("{{aretenir}}\nTrois copies suffisent.\n{{/aretenir}}", figures);
    expect(body).toContain(`<aside class="aretenir" role="note"`);
    expect(body).toContain("À retenir");
    expect(body).toContain("<p>Trois copies suffisent.</p>");
  });

  it("{{encadre:citation}} devient un blockquote, les autres variantes des asides", () => {
    const citation = pivotToXhtml("{{encadre:citation}}\nParole.\n{{/encadre}}", figures);
    expect(citation.body).toContain(`<blockquote class="encadre encadre-citation">`);
    const exemple = pivotToXhtml("{{encadre:exemple}}\nCas.\n{{/encadre}}", figures);
    expect(exemple.body).toContain(`<aside class="encadre encadre-exemple">`);
  });

  it("un lexique DANS un encadré reste inline aussi", () => {
    const { body } = pivotToXhtml(
      "{{encadre:exemple}}\nLa {{lexique:restauration}} testée sauve.\n{{/encadre}}",
      figures,
    );
    expect(body).toContain(
      `<p>La <a class="lexique" href="lexique.xhtml#lexique-restauration">restauration</a> testée sauve.</p>`,
    );
  });

  it("compte TOUTES les balises consommées — la preuve de la validation bloquante", () => {
    const { tagsConsumed } = pivotToXhtml(
      "Un.\n\n{{fig:schema-regle-3-2-1}}\n\n{{aretenir}}\nx\n{{/aretenir}}\n\n" +
        "{{action}}\ny\n{{/action}}\n\n{{encadre:attention}}\nz\n{{/encadre}}\n\n" +
        "Fin avec {{lexique:chiffrement}} et {{lexique:restauration}}.",
      figures,
    );
    expect(tagsConsumed).toEqual({
      fig: 1,
      aretenir: 1,
      action: 1,
      "encadre:attention": 1,
      lexique: 2,
    });
  });

  it("le rendu est déterministe (golden files, docs/16)", () => {
    const source = "## T\n\nA {{lexique:chiffrement}} b.\n\n{{fig:schema-regle-3-2-1}}";
    expect(pivotToXhtml(source, figures).body).toBe(pivotToXhtml(source, figures).body);
  });
});
