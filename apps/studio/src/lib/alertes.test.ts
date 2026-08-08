/**
 * LES ALERTES DE docs/18 §3, ET LEUR SURFACE (docs/14 §2).
 *
 * « Alerte UI (bandeau + notification système) sur : run failed, arbitrage requis, disque
 * < 5 Go, sauvegarde en échec, session Claude expirée. »
 *
 * Aucune n'avait de surface. La barre système affichait le nombre de livres et le statut du
 * dernier run — pas le quota, pas le disque, pas la dernière sauvegarde, et aucun bouton qui
 * répare. Ironie du calendrier : le déclencheur de sauvegarde quotidienne livré au lot 10
 * n'avait aucun indicateur pour dire qu'il avait fonctionné.
 *
 * La DÉCISION est ici, pure et testée ; la lecture (base, disque) reste dans `donnees.ts`.
 * C'est ce découpage qui rend ces règles vérifiables — elles décident de ce que l'utilisateur
 * voit, et « vert = invisible » n'a de sens que si le rouge, lui, sort à coup sûr.
 */

import { describe, expect, it } from "vitest";
import { alertesDuSysteme, type MesuresSysteme } from "./alertes";

const SAIN: MesuresSysteme = {
  base: true,
  disqueLibreGo: 42,
  derniereSauvegarde: new Date("2026-08-08T02:00:00.000Z"),
  runsEnEchec: 0,
  arbitragesEnAttente: 0,
  maintenant: new Date("2026-08-08T10:00:00.000Z"),
};

describe("alertesDuSysteme — « vert = invisible »", () => {
  it("ne dit RIEN quand tout va bien", () => {
    // Une rangée de pastilles vertes permanentes est du bruit qui finit par ne plus être
    // lu — et le jour où l'une passe au rouge, personne ne le voit.
    expect(alertesDuSysteme(SAIN)).toEqual([]);
  });

  it("base injoignable : une alerte, et le geste qui répare", () => {
    const alertes = alertesDuSysteme({ ...SAIN, base: false });
    expect(alertes).toHaveLength(1);
    expect(alertes[0]?.ton).toBe("danger");
    // Exigence UX 4 : cause en français simple + action de réparation en UN bouton.
    expect(alertes[0]?.commande).toBe("bookforge up");
    expect(alertes[0]?.cause).toMatch(/base/i);
  });

  it("disque sous 5 Go : le seuil de docs/18 §3, au gigaoctet près", () => {
    expect(alertesDuSysteme({ ...SAIN, disqueLibreGo: 5.1 })).toEqual([]);
    const alertes = alertesDuSysteme({ ...SAIN, disqueLibreGo: 4.9 });
    expect(alertes.map((a) => a.cle)).toContain("disque");
    expect(alertes.find((a) => a.cle === "disque")?.cause).toMatch(/4[.,]9/);
  });

  it("disque NON MESURABLE ne déclenche rien — une mesure absente n'est pas une alerte", () => {
    // Inventer une alerte sur une mesure qu'on n'a pas revient à crier au hasard : au bout
    // de deux fois, l'utilisateur cesse de lire le bandeau.
    expect(alertesDuSysteme({ ...SAIN, disqueLibreGo: undefined })).toEqual([]);
  });

  it("aucune sauvegarde depuis plus de 48 h : alerte (docs/18 §2-3)", () => {
    const vieille = new Date("2026-08-05T02:00:00.000Z");
    const alertes = alertesDuSysteme({ ...SAIN, derniereSauvegarde: vieille });
    expect(alertes.map((a) => a.cle)).toContain("sauvegarde");
    expect(alertes.find((a) => a.cle === "sauvegarde")?.commande).toBe("bookforge backup");
  });

  it("AUCUNE sauvegarde du tout est l'alerte la plus grave des trois", () => {
    // « Vos livres sont un actif » (docs/18 §2). Un dossier de sauvegardes vide sur une
    // machine qui a déjà produit des livres est le seul cas où l'on perd tout d'un coup.
    const alertes = alertesDuSysteme({ ...SAIN, derniereSauvegarde: null });
    const sauvegarde = alertes.find((a) => a.cle === "sauvegarde");
    expect(sauvegarde?.ton).toBe("danger");
    expect(sauvegarde?.cause).toMatch(/aucune sauvegarde/i);
  });

  it("un run en échec et un arbitrage en attente sont DEUX alertes distinctes", () => {
    // Elles appellent deux gestes différents : réessayer une étape, ou trancher un désaccord
    // de juges. Les fondre en « quelque chose ne va pas » ferait perdre le geste.
    const alertes = alertesDuSysteme({ ...SAIN, runsEnEchec: 2, arbitragesEnAttente: 1 });
    expect(alertes.map((a) => a.cle).sort()).toEqual(["arbitrage", "run-echec"]);
    expect(alertes.find((a) => a.cle === "arbitrage")?.lien).toBe("/");
  });

  it("les alertes sortent de la PLUS grave à la moins grave", () => {
    // Le bandeau est lu de haut en bas, et souvent sur la première ligne seulement.
    const alertes = alertesDuSysteme({
      ...SAIN,
      base: false,
      disqueLibreGo: 1,
      runsEnEchec: 1,
    });
    expect(alertes[0]?.cle).toBe("base");
    expect(
      alertes.every(
        (a, index) => index === 0 || a.ton !== "danger" || alertes[0]?.ton === "danger",
      ),
    ).toBe(true);
  });
});
