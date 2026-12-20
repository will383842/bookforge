import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { construireBlocs } from "../../../../lib/lecture/blocs";
import { TexteLivre } from "./texte-livre";

const rendre = (texte: string, schemas: { id: string; nom: string }[] = []): string =>
  renderToStaticMarkup(
    createElement(TexteLivre, {
      blocs: construireBlocs(texte).blocs,
      livre: "ex-termine",
      schemas,
    }),
  );

describe("TexteLivre", () => {
  it("échappe le HTML hostile : aucune balise du livre n'arrive dans la page", () => {
    const html = rendre(
      `<script>alert(1)</script> <img src=x onerror=alert(1)> <iframe src="https://x"></iframe>`,
    );
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<iframe");
    expect(html).not.toMatch(/<img[^>]*onerror/);
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  });
  it("refuse un lien javascript: mais le garde comme texte", () => {
    const html = rendre("[clic](javascript:alert(1))");
    expect(html).not.toContain('href="javascript:');
  });
  it("affiche un schéma par <img> via /lecture, jamais en ligne", () => {
    const html = rendre("{{fig:sch-001}}", [{ id: "sch-001", nom: "Calendrier" }]);
    expect(html).toContain(
      '<img src="/lecture?livre=ex-termine&amp;nature=schema&amp;cle=sch-001"',
    );
    expect(html).not.toContain("<svg");
    expect(html).not.toContain("{{");
  });
  it("un schéma inconnu laisse une phrase, pas une balise", () => {
    const html = rendre("{{fig:absent}}");
    expect(html).not.toContain("{{");
    expect(html).toContain("pas encore disponible");
  });
  it("n'utilise jamais dangerouslySetInnerHTML", async () => {
    const { readFileSync } = await import("node:fs");
    const { dirname, join } = await import("node:path");
    const { fileURLToPath } = await import("node:url");
    const dossier = dirname(fileURLToPath(import.meta.url));
    for (const f of ["texte-livre.tsx", "lecteur.tsx", "page.tsx"]) {
      expect(readFileSync(join(dossier, f), "utf8")).not.toContain("dangerouslySetInnerHTML");
    }
  });
});
