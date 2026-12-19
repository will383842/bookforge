/**
 * LA CLARTÉ, ÉCRITE DANS LES GABARITS (plan de clarté 1.1 à 1.7, tâche 1.3 et 1.4).
 *
 * Chaque règle est cherchée dans les gabarits qui doivent la porter, et chaque formulation
 * retirée doit avoir disparu. Les juges (db/seed/judges.ts) et le tribunal lisent la MÊME
 * règle de répétition : on la compare ici au caractère près.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { loadTemplates } from "./catalogue";
import { compilePrompt } from "./compiler";

const TEMPLATES = new Map(loadTemplates().map((t) => [t.key.split("-")[0] ?? t.key, t]));

function gabarit(code: string) {
  const t = TEMPLATES.get(code);
  if (t === undefined) throw new Error(`gabarit ${code} introuvable`);
  return t;
}
const corps = (code: string): string => gabarit(code).body;
/** Corps + auto-vérifications : ce que le modèle lit réellement. */
const tout = (code: string): string =>
  `${gabarit(code).body}\n${gabarit(code).selfChecks.join("\n")}`;

const LISTE = [
  "E0",
  "E1",
  "E2",
  "E3",
  "E5",
  "E7",
  "E8",
  "E10",
  "Z2",
  "Z3",
  "S1",
  "S6",
  "A3",
  "A4",
  "W4",
  "W5",
  "R5",
];

/** La règle de répétition : une seule phrase, identique partout. */
export const REGLE_REPETITION =
  "La phrase clé du livre revient environ trois fois, au début, au milieu et à la fin, chaque fois dans une situation neuve. Un rappel d'une phrase est permis dans tout chapitre ; une histoire ou une explication entière répétée est une redite à corriger.";

const VERITE =
  "Aucune personne, entreprise ou anecdote inventée n'est présentée comme réelle ; une scène imaginée est annoncée en quelques mots (« Imaginez… »), dans chaque chapitre où elle apparaît.";

const RESPECT =
  "Aucun conseil pour tromper quelqu'un, ni peur ni urgence fabriquée ; le lecteur a une bonne raison de ne pas avoir encore agi, reconnais-la.";

const ETUDE =
  "Écris « une étude a observé » plutôt que « la science prouve », et dis la limite de l'étude quand elle change le sens.";

describe("les gabarits cités existent tous", () => {
  it.each(LISTE)("%s", (code) => {
    expect(TEMPLATES.has(code)).toBe(true);
  });
});

describe("le repère : le sujet est nommé avant le quatre-vingtième mot", () => {
  it("E2 : repère, test de la page ouverte au hasard, mot maison réexpliqué", () => {
    const t = corps("E2");
    expect(t).toContain("LE REPÈRE");
    expect(t).toContain("quatre-vingtième mot");
    expect(t).toContain("Test de la page ouverte au hasard");
    expect(t).toContain("première apparition ici");
    expect(t).not.toContain("Jamais sur une définition");
    expect(t).not.toContain("Termine sur une tension non résolue");
    expect(gabarit("E2").selfChecks.join("\n")).toContain("mot courant");
  });
  it("E5 : cinq mouvements, sujet avant le quatre-vingtième mot", () => {
    const t = tout("E5");
    expect(t).toContain("Cinq mouvements");
    expect(t).toContain("mot courant");
    expect(t).toContain("quatre-vingtième");
    expect(t).not.toContain("Ni définition");
    expect(t).not.toContain("Jamais sur une définition");
    expect(t).not.toContain("Les quatre mouvements");
  });
  it("Z2 : quatre-vingts premiers mots, mot courant", () => {
    expect(corps("Z2")).toContain("quatre-vingts premiers mots");
    expect(corps("Z2")).toContain("mot courant");
  });
  it("E0, E1, E3, E7, E8, E10, S1, A3, A4 portent leur règle", () => {
    expect(corps("E0")).toContain("dit le sujet du livre avec un mot courant");
    expect(corps("E1")).toContain("règle « repère »");
    expect(corps("E1")).toContain("N'écris jamais le nom d'un auteur ou d'un livre");
    expect(corps("E3")).toContain("Repères");
    expect(corps("E7")).toContain("se comprend seul");
    expect(gabarit("E7").selfChecks.join("\n")).toContain("se comprend seul");
    expect(corps("E8")).toContain("phrase de repère");
    expect(corps("E10")).toContain("Préfère les mots courants");
    expect(corps("S1")).toContain("enfant de douze ans");
    expect(corps("A3")).toContain("Trois mots maison au plus");
    expect(corps("A4")).toContain("Test de la page ouverte au hasard");
  });
  it("Z3 règle 5 : on part d'une situation reconnue, puis le sujet est nommé", () => {
    const t = corps("Z3");
    expect(t).toContain("situation que le lecteur reconnaît");
    expect(t).toContain("deux premières phrases");
    expect(t).not.toContain("jamais par le sujet");
  });
});

describe("règles ajoutées par la tâche 1.3", () => {
  it("vérité : même phrase dans E2 et E3", () => {
    expect(corps("E2")).toContain(VERITE);
    expect(corps("E3")).toContain(VERITE);
  });
  it("respect du lecteur : E2, E3, E5, Z3", () => {
    for (const code of ["E2", "E3", "E5", "Z3"]) expect(corps(code), code).toContain(RESPECT);
  });
  it("clarté : premier exemple de la vie courante, puces d'encadré, mots maison", () => {
    expect(corps("E3")).toContain("Le premier exemple du chapitre vient de la vie courante");
    expect(corps("E3")).toContain("chaque puce d'un encadré se comprend seule");
    expect(corps("A3")).toContain("Trois mots maison au plus dans tout le livre");
  });
  it("études : « une étude a observé »", () => {
    for (const code of ["E3", "E5", "W5"]) expect(corps(code), code).toContain(ETUDE);
  });
  it("R5 règle 7 : plus de citation d'auteur d'une métaphore connue", () => {
    const t = corps("R5");
    expect(t).not.toMatch(/cite[rz]? l'auteur/i);
    expect(t).toContain("rejected");
    expect(t).toContain("image signature d'un auteur");
  });
  it("W5 règle 4 : attenuer ne fabrique plus « une large majorité »", () => {
    const t = corps("W5");
    expect(t).not.toContain("large majorité");
    expect(t).toContain("Sans source, supprime l'affirmation ou formule-la sans quantité");
  });
});

describe("histoires et limite de mots : E2 et E3 reçoivent celles de LEUR chapitre", () => {
  it("E3 déclare chapterStories et storyWordLimit", () => {
    expect(gabarit("E3").variables).toContain("chapterStories");
    expect(gabarit("E3").variables).toContain("storyWordLimit");
    expect(corps("E3")).toContain("{{chapterStories}}");
    expect(corps("E3")).toContain("{{storyWordLimit}}");
  });
  it("E2 reçoit les histoires du chapitre, plus la liste entière", () => {
    expect(gabarit("E2").variables).toContain("chapterStories");
    expect(gabarit("E2").variables).not.toContain("stories");
    expect(corps("E2")).not.toContain("{{stories}}");
  });
});

describe("répétition : une seule règle, identique partout", () => {
  for (const code of ["S6", "A3", "W4"]) {
    it(`${code} porte la règle commune`, () => {
      expect(corps(code)).toContain(REGLE_REPETITION);
    });
  }
  it("les formulations contraires ont disparu des gabarits", () => {
    for (const code of ["S6", "A3", "W4"]) {
      expect(corps(code), code).not.toContain("revient dans chaque unité");
      expect(gabarit(code).selfChecks.join("\n"), code).not.toContain("revient dans chaque unité");
    }
    expect(corps("S6")).not.toContain("Elle doit revenir dans chaque unité");
  });
  it("les juges et le tribunal disent la même chose", () => {
    const racine = resolve(__dirname, "../../..");
    const juges = readFileSync(resolve(racine, "packages/db/src/seed/judges.ts"), "utf8");
    const tribunal = readFileSync(resolve(racine, "apps/worker/src/tribunal.ts"), "utf8");
    // Les textes sont coupés sur plusieurs lignes dans le code : on compare sans les coupures.
    const aplati = (s: string): string => s.replace(/"\s*\+\s*\n\s*"/g, "").replace(/\s+/g, " ");
    expect(aplati(tribunal)).toContain(REGLE_REPETITION);
    expect(aplati(juges)).toContain(REGLE_REPETITION);
    expect(tribunal).not.toContain("DOIT revenir d'une unité à l'autre");
  });
  it("S6 : un seul concept-signature suffit, tensionPolicy écrite dans le corps", () => {
    expect(corps("S6")).toContain("UN seul concept-signature suffit, deux au plus");
    expect(corps("S6")).toContain("POLITIQUE DE TENSION");
    expect(corps("S6")).toContain("{{tensionPolicy}}");
  });
});

describe("taille : chaque consigne modifiée reste sous son maxChars", () => {
  it.each(LISTE)("%s : gabarit vide, avec ses variables déclarées en un mot", (code) => {
    const t = gabarit(code);
    const values = Object.fromEntries(t.variables.map((v) => [v, "x"]));
    const compile = compilePrompt(t, { values });
    expect(compile.unresolved).toEqual([]);
    expect(t.maxChars === undefined || compile.content.length <= t.maxChars).toBe(true);
    // Marge : la place laissée aux variables doit rester raisonnable (au moins 30 % de la borne).
    if (t.maxChars !== undefined) expect(compile.content.length).toBeLessThan(t.maxChars * 0.7);
  });
});

describe("corrections après relecture", () => {
  const ABSENTE = "si la limite est absente, n'invente aucun seuil et n'en parle pas dans le texte";
  it("E2 et E3 : limite absente = on n'en parle pas dans le texte", () => {
    for (const code of ["E2", "E3"]) {
      expect(corps(code), code).toContain(ABSENTE);
      expect(corps(code), code).not.toContain("si la limite est absente, dis-le");
      expect(corps(code), code).not.toContain("si la limite est absente, dis le");
    }
  });
  it("S6 : forbiddenRepetitions et anglesByUnit visent les reformulations, pas la phrase clé", () => {
    const t = tout("S6");
    expect(t).toContain("visent les reformulations, pas la phrase clé elle-même");
  });
  it("E2 : l'auto-vérification admet la question, l'exemple est neutre", () => {
    const t = tout("E2");
    expect(t).not.toContain("on voit quelqu'un, quelque part, en train de faire quelque chose");
    expect(t).not.toContain("ChatGPT");
    expect(gabarit("E2").selfChecks.join("\n")).toContain(
      "une question que le lecteur se pose déjà",
    );
  });
  it("E2 et E5 : trois mots maison pour TOUT le livre, repris de A3, sans en créer", () => {
    for (const code of ["E2", "E5"]) {
      const t = corps(code);
      expect(t, code).toContain("Trois mots maison au plus dans tout le livre");
      expect(t, code).toContain("ils viennent de A3");
      expect(t, code).toContain("n'en crée aucun");
    }
  });
  it("E5 : une histoire réservée à un chapitre n'est pas reprise, et la vérité", () => {
    const t = corps("E5");
    expect(t).toContain("Ne reprends aucune histoire déjà réservée à un chapitre");
    expect(t).toContain(VERITE);
  });
  it("W5 règle 4 : nomme la recommendation à choisir quand attenuer est écarté", () => {
    expect(corps("W5")).toContain("choisis la recommendation `supprimer`");
  });
  it("A4 : l'identifiant recopié et une histoire pour un seul chapitre", () => {
    const t = tout("A4");
    expect(t).toContain("l'identifiant de l'histoire est recopié");
    expect(t).toContain("une histoire n'est réservée qu'à un seul chapitre");
  });
  it("tribunal : « Seuil d'histoire »", () => {
    const racine = resolve(__dirname, "../../..");
    const tribunal = readFileSync(resolve(racine, "apps/worker/src/tribunal.ts"), "utf8");
    expect(tribunal).not.toContain("Seuil de histoire");
    expect(tribunal).toContain("Seuil d'histoire");
  });
});
