/**
 * RELECTURE ADVERSARIALE — LE CONVERTISSEUR XHTML (docs/17 §5, rôle « casseur », lot 6).
 *
 * L'attaquant ici est le TEXTE DU LIVRE lui-même : ce que W1-W5 (ou un correcteur
 * humain) peut réellement écrire dans le pivot et qui finirait imprimé. Un test ROUGE
 * marqué « DÉFAUT TROUVÉ » est une cassure réelle.
 */

import { describe, expect, it } from "vitest";
import { escapeXml, lexiqueAnchor, pivotToXhtml, type FigureRef } from "./xhtml.js";

const SANS_FIGURES: ReadonlyMap<string, FigureRef> = new Map();

const figure = (figKey: string, extras: Partial<FigureRef> = {}): ReadonlyMap<string, FigureRef> =>
  new Map([
    [
      figKey,
      {
        figKey,
        href: `images/${figKey}.png`,
        altText: `alt de ${figKey}`,
        caption: `légende de ${figKey}`,
        ...extras,
      },
    ],
  ]);

/* ============================================== le jeton U+2063 dans le texte */

describe("jetons U+2063 — un auteur qui écrit le séparateur invisible", () => {
  it("DÉFAUT TROUVÉ : un texte qui contient littéralement ⁣LEX0⁣ est transformé en lien de lexique fantôme", () => {
    // Le rendu inline pose des jetons `⁣LEX0⁣` (U+2063) et les remplace par
    // `replaceAll` APRÈS conversion Markdown (xhtml.ts:123-125). Le commentaire jure
    // « qu'aucun texte de livre ne contient » ces séparateurs — mais rien ne le
    // VÉRIFIE : un texte hostile (copier-coller, correcteur, LLM qui recrache un
    // exemple de ce format) contenant `⁣LEX0⁣` est remplacé LUI AUSSI.
    // Résultat : DEUX liens de lexique là où l'auteur en a posé UN, et le texte
    // original disparaît du livre.
    const contenu = "Avant ⁣LEX0⁣ après. {{lexique:sauvegarde}} ferme la phrase.";
    const rendu = pivotToXhtml(contenu, SANS_FIGURES);
    const liens = rendu.body.match(/<a class="lexique"/g) ?? [];
    expect(liens).toHaveLength(1);
  });

  it("le même texte hostile SANS balise lexique : les séparateurs invisibles sont RETIRÉS, le texte visible reste", () => {
    // Depuis la correction B4, U+2063 (invisible, sans valeur typographique) est retiré
    // du texte d'auteur — c'est ce qui rend les jetons internes incollisionnables. Le
    // texte VISIBLE traverse intact.
    const rendu = pivotToXhtml("Le séparateur ⁣LEX0⁣ reste du texte.", SANS_FIGURES);
    expect(rendu.body).toContain("LEX0 reste du texte");
    expect(rendu.body).not.toContain("⁣");
  });
});

/* ================================================= l'inline dans le Markdown */

describe("lexique au milieu des constructions Markdown", () => {
  it("lexique dans un titre `## Le {{lexique:x}}` : le lien atterrit DANS le h2 — tient", () => {
    const rendu = pivotToXhtml("## Le {{lexique:cloud}}\n\nCorps.", SANS_FIGURES);
    expect(rendu.body).toMatch(/<h2>Le <a class="lexique"[^>]*>cloud<\/a><\/h2>/);
    expect(rendu.tagsConsumed["lexique"]).toBe(1);
  });

  it("DÉFAUT TROUVÉ : `[voir]({{lexique:x}})` — le jeton FUIT en URL morte dans le livre, jamais remplacé", () => {
    // L'auteur (ou W3) écrit un lien Markdown dont la cible est une balise lexique.
    // Le jeton devient l'URL du lien, et `marked` PERCENT-ENCODE les href : le corps
    // rendu contient `<a href="%E2%81%A3LEX0%E2%81%A3">voir</a>` — le `replaceAll` du
    // jeton brut (xhtml.ts:123-125) ne matche plus rien. Résultat dans le livre : un
    // lien MORT vers une URL de séparateurs invisibles, AUCUN lien de lexique, alors
    // que le rapport (`lexiqueTermsUsed`) affirme que « sauvegarde » est lié — la
    // validation « liens de lexique tous résolus » dira vert sur un lien poubelle.
    const rendu = pivotToXhtml("[voir]({{lexique:sauvegarde}})", SANS_FIGURES);
    expect(rendu.body).not.toContain("%E2%81%A3");
    expect(rendu.body).not.toContain("⁣");
  });

  it("un `{{lexique:x}}` dans du code inline devient un lien dans le <code> — documenté, tient", () => {
    // `` `{{lexique:x}}` `` : le parseur pivot ne connaît pas le code Markdown, la
    // balise est consommée AVANT `marked`. Comportement assumé du pivot (liste fermée,
    // aucune zone d'échappement) — documenté ici pour que personne ne s'en étonne.
    const rendu = pivotToXhtml("Voir `{{lexique:cloud}}` ici.", SANS_FIGURES);
    expect(rendu.tagsConsumed["lexique"]).toBe(1);
  });
});

describe("fig au milieu d'une liste", () => {
  it("une figure dans une liste COUPE la liste en deux — la figure sort du <ul>, rien ne se perd", () => {
    // `purger()` ferme le Markdown en cours avant chaque bloc (xhtml.ts:152) : la
    // liste est convertie en DEUX <ul> avec la <figure> entre les deux. Pas de perte,
    // pas de XML invalide — mais la liste de l'auteur est cassée en deux. Documenté.
    const rendu = pivotToXhtml("- un\n- deux\n\n{{fig:schema-x}}\n\n- trois", figure("schema-x"));
    expect(rendu.body).toContain("<figure");
    expect(rendu.body).toContain("<li>trois</li>");
    expect(rendu.figuresUsed).toEqual(["schema-x"]);
  });
});

/* ============================================================== imbrications */

describe("imbrications de blocs", () => {
  it("encadré-dans-encadré : deux asides imbriqués, chacun avec sa classe — tient", () => {
    const rendu = pivotToXhtml(
      "{{encadre:exemple}}Autour. {{encadre:attention}}Dedans.{{/encadre}} Suite.{{/encadre}}",
      SANS_FIGURES,
    );
    expect(rendu.body).toContain('class="encadre encadre-exemple"');
    expect(rendu.body).toContain('class="encadre encadre-attention"');
    expect(rendu.tagsConsumed["encadre:exemple"]).toBe(1);
    expect(rendu.tagsConsumed["encadre:attention"]).toBe(1);
  });

  it("citation dans aretenir : blockquote dans aside — tient", () => {
    const rendu = pivotToXhtml(
      "{{aretenir}}Retenez. {{encadre:citation}}Dit un jour.{{/encadre}}{{/aretenir}}",
      SANS_FIGURES,
    );
    expect(rendu.body).toMatch(/<aside class="aretenir"[\s\S]*<blockquote[\s\S]*<\/aside>/);
  });
});

/* ========================================================= entrées hostiles */

describe("caractères XML dans les données de figure", () => {
  it("altText et caption avec guillemets, & et <script> sont échappés — tient", () => {
    const rendu = pivotToXhtml(
      "{{fig:schema-y}}",
      figure("schema-y", {
        altText: `Vue "avant" & <script>alert(1)</script>`,
        caption: `L'étape <critique> & finale`,
      }),
    );
    expect(rendu.body).toContain("&quot;avant&quot; &amp; &lt;script&gt;");
    expect(rendu.body).toContain("L&#39;étape &lt;critique&gt; &amp; finale");
    expect(rendu.body).not.toContain("<script>");
  });

  it("le terme de lexique hostile est échappé dans le texte ET dans l'ancre", () => {
    const rendu = pivotToXhtml(`{{lexique:l'attaque "double"}}`, SANS_FIGURES);
    expect(rendu.body).toContain("l&#39;attaque &quot;double&quot;</a>");
    // L'ancre est normalisée : plus aucun caractère hostile dedans.
    expect(rendu.body).toContain(`#${lexiqueAnchor(`l'attaque "double"`)}"`);
  });
});

describe("balises dégénérées et faux positifs", () => {
  it("{{lexique:}} et {{lexique:   }} sont refusés par le parseur — tient", () => {
    expect(() => pivotToXhtml("{{lexique:}}", SANS_FIGURES)).toThrowError();
    expect(() => pivotToXhtml("{{lexique:   }}", SANS_FIGURES)).toThrowError();
  });

  it("une figure appelée mais absente des visuels LÈVE — tient", () => {
    expect(() => pivotToXhtml("{{fig:absente}}", SANS_FIGURES)).toThrowError(/absente/);
  });

  it("`{{ pas une balise }}` (plusieurs mots) traverse le parseur EN TEXTE et finit dans le corps — documenté", () => {
    // La regex des balises exige `[a-zA-Z]+` puis `:` ou `}}` : « {{ pas une balise } }»
    // ne matche pas et devient du TEXTE — la « liste fermée » ne lève PAS ici. Le
    // résidu `{{…}}` est exactement ce que findUnconsumedTags sait attraper… voir le
    // casseur du worker : personne ne l'appelle dans la fabrication réelle.
    const rendu = pivotToXhtml("On écrit {{ pas une balise }} sans lever.", SANS_FIGURES);
    expect(rendu.body).toContain("{{ pas une balise }}");
    expect(Object.keys(rendu.tagsConsumed)).toHaveLength(0);
  });

  it("un `{{` orphelin ou non refermé reste du texte inoffensif — tient", () => {
    const rendu = pivotToXhtml("Des accolades {{ toutes seules.", SANS_FIGURES);
    expect(rendu.body).toContain("{{ toutes seules.");
  });
});

/* ============================================================ ancre lexique */

describe("lexiqueAnchor — collisions d'ancres", () => {
  it("casse et accents s'effacent : « Café », « café » et « cafe » donnent la MÊME ancre", () => {
    // Pas un défaut ICI (l'ancre se veut stable), mais la munition du casseur du
    // builder : deux entrées de glossaire distinctes qui ne diffèrent que par
    // casse/accents produisent deux <dt> au MÊME id.
    expect(lexiqueAnchor("Café")).toBe("lexique-cafe");
    expect(lexiqueAnchor("café")).toBe(lexiqueAnchor("cafe"));
  });

  it("un terme de ponctuation pure s'effondre en ancre vide « lexique- » — documenté", () => {
    expect(lexiqueAnchor("!!!")).toBe("lexique-");
    expect(lexiqueAnchor("??")).toBe("lexique-");
  });

  it("escapeXml échappe les cinq caractères XML — tient", () => {
    expect(escapeXml(`<a b="c" & 'd'>`)).toBe("&lt;a b=&quot;c&quot; &amp; &#39;d&#39;&gt;");
  });
});
