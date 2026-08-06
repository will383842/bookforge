import { describe, expect, it } from "vitest";
import {
  ajouterMois,
  analyserRythme,
  etatDuRappel,
  phraseDuRappel,
  RAPPEL_MOIS_MAX,
  runAdapte,
  RYTHMES_DE_RAPPEL,
} from "./rappels";

/**
 * docs/15 §3. Le point le plus important de ce fichier n'est pas l'arithmétique : c'est
 * qu'aucune fonction ici ne LANCE quoi que ce soit. Le doc est formel — « jamais de
 * lancement automatique, c'est vous qui déclenchez, quota oblige » — et un rappel qui
 * déclencherait consommerait une fenêtre Claude Max que personne n'a demandée.
 */

describe("ajouterMois — l'échéance ne dérive pas", () => {
  it("ajoute des mois calendaires, pas trente jours", () => {
    expect(ajouterMois(new Date("2026-01-15T10:00:00Z"), 6).toISOString()).toBe(
      "2026-07-15T10:00:00.000Z",
    );
    expect(ajouterMois(new Date("2026-08-04T00:00:00Z"), 12).toISOString()).toBe(
      "2027-08-04T00:00:00.000Z",
    );
  });

  it("RABAT sur le dernier jour du mois d'arrivée au lieu de déborder", () => {
    // `setMonth(+1)` sur un 31 janvier rend le 3 mars : un rappel posé en fin de mois
    // dériverait de deux ou trois jours à chaque tour, et « tous les mois » sonnerait tous
    // les trente-trois jours.
    expect(ajouterMois(new Date("2026-01-31T09:00:00Z"), 1).toISOString()).toBe(
      "2026-02-28T09:00:00.000Z",
    );
    // Année bissextile : le 29 existe, on ne rabat pas plus que nécessaire.
    expect(ajouterMois(new Date("2028-01-31T09:00:00Z"), 1).toISOString()).toBe(
      "2028-02-29T09:00:00.000Z",
    );
    expect(ajouterMois(new Date("2026-05-31T09:00:00Z"), 1).toISOString()).toBe(
      "2026-06-30T09:00:00.000Z",
    );
  });

  it("traverse l'année sans se tromper de millésime", () => {
    expect(ajouterMois(new Date("2026-11-10T08:30:00Z"), 3).toISOString()).toBe(
      "2027-02-10T08:30:00.000Z",
    );
  });
});

describe("etatDuRappel — quand la proposition apparaît", () => {
  const produitLe = new Date("2026-02-04T12:00:00Z");

  it("ne propose rien tant que l'échéance n'est pas atteinte", () => {
    const etat = etatDuRappel({
      mois: 6,
      depuis: produitLe,
      aDesArtefacts: false,
      maintenant: new Date("2026-08-03T23:59:00Z"),
    });
    expect(etat.du?.toISOString()).toBe("2026-08-04T12:00:00.000Z");
    expect(etat.echu).toBe(false);
    expect(phraseDuRappel(etat)).toMatch(/Prochaine proposition le 4 août 2026/);
  });

  it("propose À PARTIR de l'échéance, à la seconde près", () => {
    const pile = etatDuRappel({
      mois: 6,
      depuis: produitLe,
      aDesArtefacts: false,
      maintenant: new Date("2026-08-04T12:00:00Z"),
    });
    expect(pile.echu).toBe(true);
    const apres = etatDuRappel({
      mois: 6,
      depuis: produitLe,
      aDesArtefacts: false,
      maintenant: new Date("2027-01-01T00:00:00Z"),
    });
    expect(apres.echu).toBe(true);
    // La phrase DIT que rien n'a été lancé : c'est l'exigence de docs/15 §3.
    expect(phraseDuRappel(apres)).toMatch(/Rien n'a été lancé/);
  });

  it("n'a pas d'échéance quand aucun rappel n'est programmé", () => {
    const etat = etatDuRappel({ mois: null, depuis: produitLe, aDesArtefacts: false });
    expect(etat).toEqual({
      mois: null,
      du: null,
      echu: false,
      kindPropose: null,
      raison: "aucun-rappel",
    });
    expect(phraseDuRappel(etat)).toMatch(/Aucun rappel programmé/);
  });

  it("n'a pas d'échéance tant que le livre n'a jamais rien produit", () => {
    // Un livre en génération, ou dont tous les runs ont échoué, n'a rien à rafraîchir : le
    // badge l'enverrait payer un run partiel sur du vide.
    const etat = etatDuRappel({ mois: 6, depuis: null, aDesArtefacts: false });
    expect(etat.du).toBeNull();
    expect(etat.echu).toBe(false);
    expect(etat.raison).toBe("jamais-produit");
    expect(phraseDuRappel(etat)).toMatch(/premier run terminé/);
  });

  it("refuse un rythme absurde stocké en base plutôt que de sonner en permanence", () => {
    // La colonne est un `Int?` : rien n'empêche un 0 ou un négatif d'y entrer par une autre
    // porte. Zéro mois rendrait l'échéance égale à la date de production — badge allumé pour
    // toujours, sur tous les livres.
    expect(etatDuRappel({ mois: 0, depuis: produitLe, aDesArtefacts: false }).echu).toBe(false);
    expect(etatDuRappel({ mois: -3, depuis: produitLe, aDesArtefacts: false }).raison).toBe(
      "aucun-rappel",
    );
  });
});

describe("le run ADAPTÉ (docs/15 §3, « le bouton du run adapté »)", () => {
  it("propose le banc d'essai aux livres qui portent des artefacts", () => {
    // docs/15 §1 : `retest-artifacts` est le cas d'usage « livres de prompts/skills
    // (péremption) ». C'est le seul type qui teste, et rien d'autre ne le déclenche.
    expect(runAdapte(true)).toBe("retest-artifacts");
    expect(
      etatDuRappel({
        mois: 3,
        depuis: new Date("2026-01-01T00:00:00Z"),
        aDesArtefacts: true,
        maintenant: new Date("2026-06-01T00:00:00Z"),
      }).kindPropose,
    ).toBe("retest-artifacts");
  });

  it("propose le rafraîchissement des faits partout ailleurs", () => {
    // docs/15 §1 : `refresh-facts`, cas d'usage « chiffres et actualité ». Proposer un
    // re-test sur un livre sans artefact ferait lever le constructeur de plan.
    expect(runAdapte(false)).toBe("refresh-facts");
  });
});

describe("analyserRythme — le réglage par livre", () => {
  it("accepte les rythmes proposés à l'écran", () => {
    for (const rythme of RYTHMES_DE_RAPPEL) {
      expect(analyserRythme(String(rythme.mois))).toEqual({ ok: true, mois: rythme.mois });
    }
    expect(RYTHMES_DE_RAPPEL.length).toBeGreaterThan(1);
  });

  it("permet de RETIRER le rappel : un réglage qu'on ne peut pas défaire ne se pose pas", () => {
    expect(analyserRythme("")).toEqual({ ok: true, mois: null });
    expect(analyserRythme("aucun")).toEqual({ ok: true, mois: null });
  });

  it("refuse ce qui n'est pas un nombre de mois entier et borné", () => {
    expect(analyserRythme("bientôt").ok).toBe(false);
    expect(analyserRythme("2,5").ok).toBe(false);
    expect(analyserRythme("0").ok).toBe(false);
    expect(analyserRythme(String(RAPPEL_MOIS_MAX + 1)).ok).toBe(false);
    expect(analyserRythme(String(RAPPEL_MOIS_MAX)).ok).toBe(true);
  });
});
