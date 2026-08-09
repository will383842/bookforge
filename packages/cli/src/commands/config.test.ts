import { describe, expect, it } from "vitest";
import { defaultConfig, type BookForgeConfig } from "@bookforge/shared";
import { aplatir, convertir, runConfigSet, runConfigShow, type ConfigDeps } from "./config";

function deps(
  depart: BookForgeConfig = defaultConfig(),
): ConfigDeps & { ecrites: BookForgeConfig[] } {
  const ecrites: BookForgeConfig[] = [];
  let courante = depart;
  return {
    fichier: "/tmp/bookforge/config.json",
    charger: () => courante,
    ecrire: (config) => {
      ecrites.push(config);
      courante = config;
    },
    ecrites,
  };
}

describe("bookforge config — affichage", () => {
  it("montre les chemins sous la forme exacte que `set` accepte", () => {
    const rapport = runConfigShow(deps());
    const chemins = rapport.entrees.map((e) => e.chemin);
    expect(chemins).toContain("llm.mode");
    expect(chemins).toContain("defaults.wordCount");
    expect(chemins).toContain("backups.autoDaily");
    // Un tableau de chaînes est une feuille : `defaults.locales`, jamais `defaults.locales.0`.
    expect(chemins).toContain("defaults.locales");
    expect(chemins.some((c) => /\.\d+$/.test(c))).toBe(false);
  });

  it("dit quel fichier est concerné", () => {
    expect(runConfigShow(deps()).fichier).toBe("/tmp/bookforge/config.json");
  });
});

describe("bookforge config set — le geste qui engage le quota", () => {
  /**
   * LE CAS QUI COMPTE. C'est cette commande qui fait passer le produit de la simulation aux
   * appels réels, donc à la consommation de l'abonnement. Elle doit réussir, et le rapport
   * doit dire d'où l'on vient : « llm.mode = claude-max » seul ne distingue pas un
   * basculement d'une commande sans effet.
   */
  it("bascule llm.mode de mock à claude-max, et dit d'où l'on vient", () => {
    const d = deps();
    const rapport = runConfigSet(d, "llm.mode", "claude-max");

    expect(rapport.ok).toBe(true);
    expect(rapport.ancienne).toBe("mock");
    expect(rapport.nouvelle).toBe("claude-max");
    expect(d.ecrites).toHaveLength(1);
    expect(d.ecrites[0]?.llm.mode).toBe("claude-max");
  });

  it("n'écrit RIEN quand la valeur est hors énumération", () => {
    const d = deps();
    const rapport = runConfigSet(d, "llm.mode", "gpt-4");

    expect(rapport.ok).toBe(false);
    // Le type est bon (une chaîne), l'énumération non : seule la revalidation intégrale par
    // `configSchema` l'attrape. Sans elle, le fichier partirait sur le disque et c'est le
    // prochain démarrage qui refuserait — loin de la commande qui l'a causé.
    expect(d.ecrites).toHaveLength(0);
  });

  it("refuse un chemin inexistant au lieu de le créer en silence", () => {
    const d = deps();
    const rapport = runConfigSet(d, "llm.mod", "claude-max");

    expect(rapport.ok).toBe(false);
    expect(d.ecrites).toHaveLength(0);
    // Et il propose la bonne clé : une faute de frappe sur un réglage se répare mieux avec
    // le nom exact qu'avec « réglage inconnu ».
    expect(rapport.detail).toContain("llm.mode");
  });

  it("ne mute pas la configuration chargée", () => {
    const depart = defaultConfig();
    const d = deps(depart);
    runConfigSet(d, "llm.mode", "claude-max");
    expect(depart.llm.mode).toBe("mock");
  });

  it("dit explicitement quand rien n'a changé", () => {
    const d = deps();
    const rapport = runConfigSet(d, "llm.mode", "mock");
    expect(rapport.ok).toBe(true);
    expect(rapport.detail).toContain("valait déjà");
  });
});

describe("bookforge config set — typage depuis la valeur en place", () => {
  it("accepte un nombre là où un nombre est posé", () => {
    const d = deps();
    expect(runConfigSet(d, "defaults.wordCount", "8000").ok).toBe(true);
    expect(d.ecrites[0]?.defaults.wordCount).toBe(8000);
  });

  it("refuse une chaîne non numérique sur un nombre, plutôt que d'écrire NaN", () => {
    const d = deps();
    const rapport = runConfigSet(d, "defaults.wordCount", "beaucoup");
    expect(rapport.ok).toBe(false);
    expect(d.ecrites).toHaveLength(0);
  });

  it('refuse la chaîne vide sur un nombre — `Number("")` vaut 0', () => {
    const d = deps();
    expect(runConfigSet(d, "defaults.wordCount", "  ").ok).toBe(false);
  });

  it("lit un booléen, et ne prend pas « false » pour une chaîne vraie", () => {
    const d = deps();
    expect(runConfigSet(d, "backups.autoDaily", "false").ok).toBe(true);
    expect(d.ecrites[0]?.backups.autoDaily).toBe(false);
  });

  it("accepte oui/non en français", () => {
    const d = deps();
    expect(runConfigSet(d, "backups.autoDaily", "non").ok).toBe(true);
    expect(d.ecrites[0]?.backups.autoDaily).toBe(false);
  });

  it("refuse un booléen ambigu plutôt que d'en choisir un", () => {
    const d = deps();
    expect(runConfigSet(d, "backups.autoDaily", "peut-être").ok).toBe(false);
    expect(d.ecrites).toHaveLength(0);
  });

  it("pose une liste par valeurs séparées de virgules", () => {
    const d = deps();
    expect(runConfigSet(d, "defaults.locales", "fr, en").ok).toBe(true);
    expect(d.ecrites[0]?.defaults.locales).toEqual(["fr", "en"]);
  });

  it("refuse une liste vide", () => {
    const d = deps();
    expect(runConfigSet(d, "defaults.locales", " , ").ok).toBe(false);
  });

  it("ne convertit PAS un slug qui ressemble à un nombre", () => {
    // `moldSlug` est une chaîne : « 2024 » doit rester « 2024 », pas devenir le nombre 2024.
    // C'est tout l'intérêt de typer depuis la valeur en place plutôt que de deviner.
    const d = deps();
    runConfigSet(d, "defaults.moldSlug", "essai");
    expect(convertir("2024", "essai")).toBe("2024");
  });
});

describe("aplatir", () => {
  it("ignore les valeurs qu'aucune commande ne saurait poser", () => {
    // `null` et les tableaux d'objets n'ont pas de forme saisissable en une chaîne : les
    // lister donnerait des chemins que `set` refuserait ensuite — une aide qui ment.
    expect(aplatir({ a: null, b: [{ x: 1 }], c: "ok" })).toEqual([{ chemin: "c", valeur: "ok" }]);
  });
});
