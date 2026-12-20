/**
 * 3.8k (D-178) — les textes des anciens livres ne promettent aucun geste fermé et tutoient.
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { phraseDeReprise } from "./textes-anciens";

const src = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const lire = (f: string): string => readFileSync(resolve(src, f), "utf8");

describe("phraseDeReprise", () => {
  it("un livre qui attendait une validation : « en attente, consultable seulement »", () => {
    expect(phraseDeReprise("paused_user", "validation")).toBe("en attente, consultable seulement");
  });
  it("un arbitrage en attente est aussi consultable seulement", () => {
    expect(phraseDeReprise("paused_user", "arbitrage")).toBe("en attente, consultable seulement");
  });
  it("une pause demandée reste une pause, sans promesse de reprise", () => {
    expect(phraseDeReprise("paused_user", "utilisateur")).not.toMatch(/reprend|relanc|valid/i);
  });
});

describe("textes de l'ancienne bibliothèque et de l'onglet Mettre à jour", () => {
  const biblio = lire("lib/livres/ancienne-bibliotheque.tsx");
  const maj = lire("app/livre/[id]/mises-a-jour/page.tsx");
  it.each([
    "Elles ont continué",
    "attend votre validation",
    "tant que vous ne videz pas",
    "lancez la traduction",
    "depuis son onglet",
  ])("ancienne bibliothèque : plus de « %s »", (phrase) => {
    expect(biblio).not.toContain(phrase);
  });
  it("ancienne bibliothèque : pas de vouvoiement", () => {
    expect(biblio).not.toMatch(/\b(vous|votre|vos|lancez|videz)\b/i);
  });
  it.each(["start-run", "docs/15", "compose une commande", "runKind"])(
    "mises à jour : plus de « %s »",
    (phrase) => {
      expect(maj).not.toContain(phrase);
    },
  );
  it("mises à jour : dit que c'est en lecture seule, au tutoiement", () => {
    expect(maj).toMatch(/lecture seule/);
    expect(maj).not.toMatch(/\b(vous|votre|vos)\b/i);
  });
});
