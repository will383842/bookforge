/**
 * 3.2-b — le sauvegardeur d'un passage (D-194). Tests écrits AVANT le code. Aucune base, aucun
 * réseau : l'exécuteur de sauvegarde est simulé.
 *
 * Règles : une seule sauvegarde à la fois ; une demande pendant une sauvegarde en programme UNE
 * autre ; toutes les 20 minutes ; deux échecs de suite = arrêt propre ; un succès remet à zéro.
 */
import { describe, expect, it } from "vitest";
import {
  ECHECS_SAUVEGARDE_MAX,
  INTERVALLE_SAUVEGARDE_MS,
  creerSauvegardeur,
  ouverturesAProvisionner,
} from "./index";
import type { Ouverture } from "@bookforge/db";

function differe<T = void>() {
  let ok!: (v: T) => void;
  let ko!: (e: unknown) => void;
  const promesse = new Promise<T>((a, b) => {
    ok = a;
    ko = b;
  });
  return { promesse, ok, ko };
}

function horloge() {
  const taches: { fn: () => void; ms: number; annulee: boolean }[] = [];
  return {
    taches,
    programmer: (fn: () => void, ms: number) => {
      const t = { fn, ms, annulee: false };
      taches.push(t);
      return () => {
        t.annulee = true;
      };
    },
    tic: () => taches.filter((t) => !t.annulee).forEach((t) => t.fn()),
  };
}

describe("sauvegardeur", () => {
  it("toutes les 20 minutes pendant l'écriture", async () => {
    expect(INTERVALLE_SAUVEGARDE_MS).toBe(20 * 60_000);
    const h = horloge();
    let n = 0;
    const s = creerSauvegardeur({
      executer: async () => {
        n += 1;
      },
      programmer: h.programmer,
    });
    s.demarrer();
    expect(h.taches).toHaveLength(1);
    expect(h.taches[0]!.ms).toBe(INTERVALLE_SAUVEGARDE_MS);
    h.tic();
    await s.arreter();
    expect(n).toBe(1);
    expect(h.taches[0]!.annulee).toBe(true);
  });

  it("une seule à la fois ; une demande pendant une sauvegarde en programme UNE autre", async () => {
    const attentes = [differe(), differe(), differe()];
    let lancees = 0;
    let enCours = 0;
    let max = 0;
    const s = creerSauvegardeur({
      executer: async () => {
        const mon = attentes[lancees++]!;
        enCours += 1;
        max = Math.max(max, enCours);
        await mon.promesse;
        enCours -= 1;
      },
    });
    const a = s.demander();
    // Trois demandes pendant la première : une seule suivante.
    const b = s.demander();
    const c = s.demander();
    const d = s.demander();
    await Promise.resolve();
    expect(lancees).toBe(1);
    attentes[0]!.ok();
    expect(await a).toBe(true);
    // La suivante démarre APRÈS la première : elle contient donc ce qui s'est passé depuis.
    await new Promise((r) => setTimeout(r, 0));
    expect(lancees).toBe(2);
    attentes[1]!.ok();
    expect(await Promise.all([b, c, d])).toEqual([true, true, true]);
    expect(lancees).toBe(2);
    expect(max).toBe(1);
  });

  it("deux échecs de suite : arrêt propre ; un succès remet le compte à zéro", async () => {
    expect(ECHECS_SAUVEGARDE_MAX).toBe(2);
    const sorts = [false, true, false, false];
    let i = 0;
    const s = creerSauvegardeur({
      executer: async () => {
        if (!sorts[i++]) throw new Error("envoi coupé");
      },
    });
    expect(await s.demander()).toBe(false);
    expect(s.echecsDeSuite).toBe(1);
    expect(s.abandonnee).toBe(false);
    expect(await s.demander()).toBe(true);
    expect(s.echecsDeSuite).toBe(0);
    expect(await s.demander()).toBe(false);
    expect(await s.demander()).toBe(false);
    expect(s.abandonnee).toBe(true);
    // Une fois abandonnée, plus aucune tentative : le livre s'arrête proprement.
    const avant = i;
    expect(await s.demander()).toBe(false);
    expect(i).toBe(avant);
  });

  it("PR 63 point 6 : une sauvegarde demandée par la garde est retentée UNE fois ; le deuxième échec de suite arrête le passage", async () => {
    const sorts = [false, true, false, false];
    let i = 0;
    const s = creerSauvegardeur({
      executer: async () => {
        if (!sorts[i++]) throw new Error("envoi coupé");
      },
    });
    // Premier échec, retentée : réussie. Un seul échec n'arrête rien.
    expect(await s.demanderPourGarde()).toBe(true);
    expect(i).toBe(2);
    expect(s.abandonnee).toBe(false);
    // Deux échecs de suite : rendue fausse, et le passage s'arrête (abandonnée).
    expect(await s.demanderPourGarde()).toBe(false);
    expect(i).toBe(4);
    expect(s.echecsDeSuite).toBe(2);
    expect(s.abandonnee).toBe(true);
    // Abandonnée : plus aucune tentative.
    expect(await s.demanderPourGarde()).toBe(false);
    expect(i).toBe(4);
  });

  it("n'avertit jamais avec le message de l'erreur (il peut citer un chemin ou un jeton)", async () => {
    const vus: string[] = [];
    const s = creerSauvegardeur({
      executer: async () => {
        throw new Error("gh a échoué : ghp_0123456789012345678901234567890123456789");
      },
      avertir: (m) => vus.push(m),
    });
    await s.demander();
    expect(vus).toHaveLength(1);
    expect(vus.join(" ")).not.toContain("ghp_");
  });

  it("la sauvegarde de fin réessaie (3 essais) et dit si elle a réussi", async () => {
    let n = 0;
    const attentes: number[] = [];
    const s = creerSauvegardeur({
      executer: async () => {
        n += 1;
        if (n < 3) throw new Error("réseau");
      },
      attendre: async (ms) => {
        attentes.push(ms);
      },
    });
    expect(await s.fin({ finale: true })).toBe(true);
    expect(n).toBe(3);
    expect(attentes).toHaveLength(2);
    // Même « abandonnée », la sauvegarde de fin est tentée : c'est la dernière chance du travail payé.
    const mort = creerSauvegardeur({
      executer: async () => {
        throw new Error("x");
      },
      attendre: async () => {},
    });
    expect(await mort.fin({ finale: false })).toBe(false);
  });

  it("transmet `finale` à l'exécuteur ; l'arrêt attend la sauvegarde en cours", async () => {
    const vues: boolean[] = [];
    const attente = differe();
    const s = creerSauvegardeur({
      executer: async ({ finale }) => {
        vues.push(finale);
        await attente.promesse;
      },
    });
    const p = s.demander();
    let arretee = false;
    const arret = s.arreter().then(() => {
      arretee = true;
    });
    await new Promise((r) => setTimeout(r, 0));
    expect(arretee).toBe(false);
    attente.ok();
    await arret;
    await p;
    expect(vues).toEqual([false]);
  });
});

describe("ouvertures à provisionner", () => {
  const A = "sauvegarde-l-2026-12-19T100000-p1.tar.gz";
  const B = "sauvegarde-l-2026-12-19T110000-p2.tar.gz";
  const C = "sauvegarde-l-2026-12-19T120000-p3.tar.gz";
  const liste = [{ nom: C }, { nom: B }, { nom: A }]; // la plus récente d'abord
  const o = (sauvegarde: string, passage: number, fermee = false): Ouverture => ({
    sauvegarde,
    passage,
    fermee,
  });

  it("une ouverture non fermée sur la sauvegarde restaurée vaut une provision", () => {
    expect(
      ouverturesAProvisionner({ ouvertures: [o(B, 2)], restauree: B, sauvegardes: liste }),
    ).toEqual([o(B, 2)]);
  });

  it("… ou sur une plus récente devenue illisible", () => {
    expect(
      ouverturesAProvisionner({ ouvertures: [o(C, 3)], restauree: B, sauvegardes: liste }),
    ).toEqual([o(C, 3)]);
  });

  it("une marque plus ancienne n'ajoute rien : chaque sauvegarde porte la sienne (PR 63)", () => {
    // Le passage 1 a posé une marque sur A, puis une sur B (sa sauvegarde périodique). On restaure B :
    // la marque de B vaut une provision, celle de A n'ajoute rien (son travail est dans B).
    expect(
      ouverturesAProvisionner({ ouvertures: [o(A, 1), o(B, 1)], restauree: B, sauvegardes: liste }),
    ).toEqual([o(B, 1)]);
    // Une marque SEULE sur une sauvegarde plus ancienne (passage clos ailleurs) n'ajoute rien.
    expect(
      ouverturesAProvisionner({ ouvertures: [o(A, 1)], restauree: B, sauvegardes: liste }),
    ).toEqual([]);
  });

  it("une provision par archive PRÉSENTE marquée ouverte, même du même passage (PR 63, 2e passage, point 3)", () => {
    // Retour de C illisible à B : les marques de B et de C (même passage) valent DEUX provisions.
    expect(
      ouverturesAProvisionner({
        ouvertures: [o(B, 2), o(C, 2)],
        restauree: B,
        sauvegardes: liste,
      }),
    ).toEqual([o(C, 2), o(B, 2)]);
  });

  it("repli sur une archive plus ancienne : les marques fermées comptent aussi (la fin propre s'appuyait sur l'archive illisible)", () => {
    // C est illisible : la fin propre qui a fermé les marques de B et de C s'appuyait sur C.
    expect(
      ouverturesAProvisionner({
        ouvertures: [o(B, 2, true), o(C, 2, true)],
        restauree: B,
        sauvegardes: liste,
      }),
    ).toEqual([o(C, 2, true), o(B, 2, true)]);
    // Sans repli (B est la plus récente), une marque fermée n'ajoute rien.
    expect(
      ouverturesAProvisionner({
        ouvertures: [o(C, 3, true)],
        restauree: C,
        sauvegardes: liste,
      }),
    ).toEqual([]);
  });

  it("une même marque n'est jamais comptée deux fois", () => {
    expect(
      ouverturesAProvisionner({
        ouvertures: [o(B, 2), o(B, 2), o(C, 2)],
        restauree: B,
        sauvegardes: liste,
      }),
    ).toEqual([o(C, 2), o(B, 2)]);
  });

  it("une marque sur une archive absente du dépôt est ignorée", () => {
    const D = "sauvegarde-l-2026-12-19T130000-p4.tar.gz";
    expect(
      ouverturesAProvisionner({ ouvertures: [o(D, 4)], restauree: B, sauvegardes: liste }),
    ).toEqual([]);
  });

  it("une ouverture fermée n'ajoute rien", () => {
    expect(
      ouverturesAProvisionner({ ouvertures: [o(C, 2, true)], restauree: C, sauvegardes: liste }),
    ).toEqual([]);
  });

  it("deux coupures de suite sur la même sauvegarde : deux provisions", () => {
    expect(
      ouverturesAProvisionner({
        ouvertures: [o(B, 2), o(B, 3)],
        restauree: B,
        sauvegardes: liste,
      }),
    ).toHaveLength(2);
  });

  it("rien n'est restauré (livre neuf) : aucune provision", () => {
    expect(
      ouverturesAProvisionner({ ouvertures: [o(A, 1)], restauree: null, sauvegardes: [] }),
    ).toEqual([]);
  });
});
