/**
 * La normalisation typographique mécanique (D-127).
 *
 * Ces tests tiennent surtout ce que le normaliseur ne doit PAS faire : une substitution
 * aveugle dans un texte déjà jugé par le Tribunal introduirait des fautes que plus personne
 * ne relira.
 */

import { describe, expect, it } from "vitest";
import { codesLanguesConnues } from "../langues";
import { compterCorrections, normaliserTypographie } from "./typographie";

const FINE = " ";
const INSECABLE = " ";

describe("normaliserTypographie — français", () => {
  it("courbe les apostrophes : 68 % du volume de corrections à elle seule", () => {
    expect(normaliserTypographie("l'assistant n'a pas d'avis", "fr")).toBe(
      "l’assistant n’a pas d’avis",
    );
  });

  it("réduit les points de suspension au caractère unique", () => {
    expect(normaliserTypographie("et puis...", "fr")).toBe("et puis…");
  });

  it("pose une fine insécable devant ; ! ? — qu'il y ait déjà une espace ou non", () => {
    expect(normaliserTypographie("Vraiment ? Oui!", "fr")).toBe(`Vraiment${FINE}? Oui${FINE}!`);
  });

  it("pose une insécable PLEINE devant les deux-points", () => {
    expect(normaliserTypographie("Une règle : écrire.", "fr")).toBe(
      `Une règle${INSECABLE}: écrire.`,
    );
  });

  it("NE TOUCHE PAS à une heure ni à une URL — le deux-points n'y sépare rien", () => {
    expect(normaliserTypographie("à 12:30 sur https://axion-ia.com", "fr")).toBe(
      "à 12:30 sur https://axion-ia.com",
    );
  });

  it("met les insécables à l'intérieur des guillemets français", () => {
    expect(normaliserTypographie("Il dit « oui » sans hésiter", "fr")).toBe(
      `Il dit «${INSECABLE}oui${INSECABLE}» sans hésiter`,
    );
  });

  it("est IDEMPOTENT : repasser sur un texte déjà normalisé ne le change plus", () => {
    const une = normaliserTypographie("l'idée « juste » : oui !", "fr");
    expect(normaliserTypographie(une, "fr")).toBe(une);
  });
});

describe("normaliserTypographie — les balises sont des identifiants, pas du texte", () => {
  it("ne touche pas à l'apostrophe d'une clé de lexique : elle lie au glossaire", () => {
    const entree = "Le {{lexique:l'assistant}} n'oublie rien.";
    expect(normaliserTypographie(entree, "fr")).toBe("Le {{lexique:l'assistant}} n’oublie rien.");
  });

  it("laisse une clé de figure intacte : elle lie au plan des visuels", () => {
    const entree = "Voir {{fig:l'heure-perdue}} plus haut...";
    expect(normaliserTypographie(entree, "fr")).toBe("Voir {{fig:l'heure-perdue}} plus haut…");
  });

  it("normalise DANS un encadré, mais pas ses balises", () => {
    const entree = "{{encadre:exemple}}C'est net...{{/encadre}}";
    expect(normaliserTypographie(entree, "fr")).toBe("{{encadre:exemple}}C’est net…{{/encadre}}");
  });
});

describe("normaliserTypographie — anglais", () => {
  it("RETIRE les espaces devant la ponctuation double, insécables comprises", () => {
    expect(normaliserTypographie(`Really${FINE}? Yes${INSECABLE}!`, "en")).toBe("Really? Yes!");
  });

  it("courbe l'apostrophe comme en français", () => {
    expect(normaliserTypographie("it's the writer's job", "en")).toBe("it’s the writer’s job");
  });
});

describe("compterCorrections", () => {
  it("compte zéro sur un texte inchangé", () => {
    const texte = "rien à corriger ici";
    expect(compterCorrections(texte, texte)).toBe(0);
  });

  it("compte quelque chose dès qu'une substitution a eu lieu", () => {
    const avant = "l'un et l'autre";
    expect(compterCorrections(avant, normaliserTypographie(avant, "fr"))).toBeGreaterThan(0);
  });
});

describe("normaliserTypographie — variantes régionales et langues inconnues", () => {
  const brut = "l'assistant dit : « oui »...";
  const attendu = normaliserTypographie(brut, "fr");

  it.each(["fr-FR", "fr-CA", "fr-BE"])("%s est normalisé comme fr", (code) => {
    expect(normaliserTypographie(brut, code)).toBe(attendu);
    expect(attendu).not.toBe(brut);
  });

  it("ignore la casse du code régional", () => {
    expect(normaliserTypographie(brut, "FR-ca")).toBe(attendu);
    expect(normaliserTypographie(brut, "Fr")).toBe(attendu);
  });

  it("laisse intact une langue inconnue, avec ou sans région", () => {
    expect(normaliserTypographie(brut, "xx")).toBe(brut);
    expect(normaliserTypographie(brut, "xx-YY")).toBe(brut);
    expect(normaliserTypographie(brut, "pas un code")).toBe(brut);
  });
});

describe("normaliserTypographie — idempotence sur chaque langue du registre", () => {
  const echantillon =
    "L'assistant dit : « bonjour »... Vraiment ? Oui! \"Citation\" et 'autre' ; 12:30 {{fig:a-b}} l'« essai »";
  it.each(codesLanguesConnues())("%s : deux passes = une passe", (code) => {
    const une = normaliserTypographie(echantillon, code);
    expect(normaliserTypographie(une, code)).toBe(une);
  });
});
