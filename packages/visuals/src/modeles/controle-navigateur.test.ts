/**
 * PR 61, finitions, point 3 : le navigateur partagé du contrôle des schémas est OUBLIÉ quand son
 * lancement échoue ou quand il se déconnecte ; l'essai suivant en relance un. Faux lanceur : aucun
 * vrai Chromium.
 */
import type { Browser } from "playwright";
import { afterEach, describe, expect, it } from "vitest";
import { navigateur, utiliserLanceur } from "./controle.js";

type Ecouteur = () => void;
function fauxNavigateur(): { browser: Browser; deconnecter: () => void } {
  const ecouteurs: Ecouteur[] = [];
  const browser = {
    on: (evenement: string, cb: Ecouteur) => {
      if (evenement === "disconnected") ecouteurs.push(cb);
    },
    close: async () => {},
  } as unknown as Browser;
  return { browser, deconnecter: () => ecouteurs.forEach((cb) => cb()) };
}

afterEach(() => utiliserLanceur(undefined));

describe("navigateur partagé du contrôle : jamais un navigateur mort gardé", () => {
  it("un lancement qui échoue n'est pas gardé : l'essai suivant en relance un", async () => {
    let lancements = 0;
    const bon = fauxNavigateur();
    utiliserLanceur(async () => {
      lancements += 1;
      if (lancements === 1) throw new Error("lancement impossible");
      return bon.browser;
    });
    await expect(navigateur()).rejects.toThrow("lancement impossible");
    await expect(navigateur()).resolves.toBe(bon.browser);
    expect(lancements).toBe(2);
  });

  it("un navigateur qui se déconnecte est oublié : l'essai suivant en relance un", async () => {
    const premier = fauxNavigateur();
    const second = fauxNavigateur();
    const file = [premier, second];
    let lancements = 0;
    utiliserLanceur(async () => (file[lancements++] as (typeof file)[number]).browser);
    expect(await navigateur()).toBe(premier.browser);
    expect(await navigateur()).toBe(premier.browser); // vivant : partagé, un seul lancement
    expect(lancements).toBe(1);
    premier.deconnecter();
    expect(await navigateur()).toBe(second.browser);
    expect(lancements).toBe(2);
  });

  it("la déconnexion d'un ANCIEN navigateur n'oublie pas le nouveau", async () => {
    const premier = fauxNavigateur();
    const second = fauxNavigateur();
    const file = [premier, second];
    let n = 0;
    utiliserLanceur(async () => (file[n++] as (typeof file)[number]).browser);
    await navigateur();
    premier.deconnecter();
    await navigateur(); // relance : second
    premier.deconnecter(); // un vieil écouteur se réveille
    expect(await navigateur()).toBe(second.browser);
    expect(n).toBe(2);
  });
});
