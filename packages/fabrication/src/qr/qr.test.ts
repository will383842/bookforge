/**
 * LE QR TRAÇABLE (docs/09 §6) — et surtout : LA PREUVE QU'IL SE LIT.
 *
 * Le document ne demande pas « produire un QR », il demande six choses précises, et elles
 * vont ensemble : vectoriel, correction d'erreur M au minimum (Q sur fond non uni), au
 * moins 2 cm de côté, zone de silence de 4 modules, l'URL d'indirection `/r/<code>` avec
 * ses paramètres — et **la relecture par un décodeur** à la fabrication.
 *
 * Cette dernière est la seule qui compte vraiment, et le document le dit mieux que
 * n'importe quel commentaire : « un QR qu'on n'a pas relu est un QR dont on ignore s'il
 * marche ». Un test qui vérifierait la matrice contre nos propres structures ne prouverait
 * rien : il comparerait notre encodeur à lui-même. Ici, le SVG est RASTÉRISÉ à sa taille
 * d'impression réelle, puis relu par un décodeur tiers qui ne sait rien de nous.
 *
 * Et c'est irréversible : un QR imprimé ne se corrige pas.
 */

import { describe, expect, it } from "vitest";
import { campaignUrl } from "@bookforge/shared";
import { TAILLE_MINIMALE_MM, ZONE_DE_SILENCE_MODULES, composerQr, relireQr } from "./index";

/** Un code de campagne RÉEL : 10 signes de l'alphabet sans ambiguïté (docs/09 §6). */
const CODE = "k3mq7vhn29";

describe("composition du QR (docs/09 §6)", () => {
  it("rend du SVG — jamais une image bitmap", () => {
    // « Un QR pixellisé à 300 DPI perd ses angles et cesse d'être scannable. »
    const qr = composerQr({ donnees: "https://axion-ia.com/r/ax-1-fr-10?f=p&d=news" });
    expect(qr.svg).toMatch(/^<svg /);
    expect(qr.svg).toContain("</svg>");
    expect(qr.svg).not.toContain("<image");
  });

  it("garde une zone de silence d'au moins 4 modules sur les quatre bords", () => {
    const qr = composerQr({ donnees: "https://axion-ia.com/r/ax-1-fr-10?f=p&d=news" });
    // La `viewBox` compte les modules : la matrice PLUS deux fois la marge.
    const viewBox = /viewBox="0 0 (\d+) (\d+)"/.exec(qr.svg);
    expect(viewBox).not.toBeNull();
    const cote = Number(viewBox?.[1]);
    expect(cote).toBe(qr.modules + 2 * ZONE_DE_SILENCE_MODULES);
    expect(ZONE_DE_SILENCE_MODULES).toBeGreaterThanOrEqual(4);
  });

  it("REFUSE une taille imprimée sous 2 cm", () => {
    // Les trois contraintes de docs/09 §6 vont ensemble : en violer une suffit à rendre le
    // QR illisible, et le refus vaut mieux qu'un carré décoratif imprimé pour toujours.
    expect(() =>
      composerQr({ donnees: "https://axion-ia.com/r/ax-1-fr-10?f=p&d=news", tailleMm: 15 }),
    ).toThrow(/2 cm|20 mm/i);
    expect(TAILLE_MINIMALE_MM).toBe(20);
  });

  it("monte en correction Q sur un fond NON UNI", () => {
    const uni = composerQr({ donnees: "https://axion-ia.com/r/ax-1-fr-10?f=p&d=news" });
    const trame = composerQr({
      donnees: "https://axion-ia.com/r/ax-1-fr-10?f=p&d=news",
      fondNonUni: true,
    });
    expect(uni.correction).toBe("M");
    expect(trame.correction).toBe("Q");
  });
});

describe("RELECTURE — la preuve exigée par docs/09 §6", () => {
  it("le SVG rastérisé à sa taille réelle est relu, et rend l'URL attendue", async () => {
    const url = campaignUrl({
      baseUrl: "https://axion-ia.com",
      code: CODE,
      format: "p",
      destination: "appel",
    });
    const qr = composerQr({ donnees: url });

    const lu = await relireQr(qr);

    // Le décodeur ne sait rien de notre encodeur : il reçoit des pixels.
    expect(lu.ok).toBe(true);
    expect(lu.donnees).toBe(url);
  });

  it("relit encore au plus PETIT corps autorisé (docs/16 §1)", async () => {
    const url = campaignUrl({
      baseUrl: "https://axion-ia.com",
      code: CODE,
      format: "e",
      destination: "contact",
    });
    const qr = composerQr({ donnees: url, tailleMm: TAILLE_MINIMALE_MM });

    const lu = await relireQr(qr);

    expect(lu.ok, lu.raison ?? "").toBe(true);
    expect(lu.donnees).toBe(url);
  });

  it("une matrice ABÎMÉE est REFUSÉE — le contrôle n'est pas décoratif", async () => {
    // Sans ce test, la relecture pourrait rendre `ok` sur n'importe quoi et personne ne le
    // saurait : c'est le contrôle du contrôle.
    const url = campaignUrl({
      baseUrl: "https://axion-ia.com",
      code: CODE,
      format: "p",
      destination: "news",
    });
    const qr = composerQr({ donnees: url });
    /**
     * On COUVRE le motif de repérage en haut à gauche d'un carré blanc — exactement ce que
     * fait une étiquette de prix collée de travers sur une couverture. Aucun décodeur ne
     * peut plus s'orienter.
     */
    const abime = {
      ...qr,
      svg: qr.svg.replace(
        "</svg>",
        '<rect x="0" y="0" width="14" height="14" fill="#ffffff"/></svg>',
      ),
    };

    const lu = await relireQr(abime);
    expect(lu.ok).toBe(false);
    expect(lu.raison).toBeDefined();
  });
});
