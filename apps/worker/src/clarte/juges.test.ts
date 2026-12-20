/**
 * Les juges du chapitre en `clarte-1` (5.2-B, D-196) : qui juge, ce que chacun reçoit, et
 * l'empreinte du texte jugé. Modules purs : aucune base, aucun modèle.
 */
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { RunContext } from "../context";
import {
  JUGES_CHAPITRE_ANCIENS,
  JUGES_CHAPITRE_CLARTE,
  contexteDuJugeClarte,
  decideLoopClarte,
  empreinteTexte,
  jugesDuChapitre,
  passeDuJuge,
  verdictCompte,
} from "./juges";

const FICHE = {
  principe: "PRINCIPE-SECRET-DE-FICHE",
  questionLecteur: "QUESTION-SECRETE-DE-FICHE",
  reponse: "REPONSE-SECRETE-DE-FICHE",
  reprend: "rien",
  prepare: "PREPARE-SECRET-DE-FICHE",
  histoiresReservees: ["h-1", "auteur-1"],
  motsExpliques: [{ mot: "sauvegarde", explication: "une copie à part", exempleLocal: false }],
};

function contexte(extra: Partial<RunContext> = {}): RunContext {
  const sorties = new Map<string, unknown>([
    [
      "R2",
      {
        facts: [
          { id: "f-ok", claim: "FAIT-CONFIRME-ABC", source: { url: "https://a.example/x" } },
          { id: "f-ko", claim: "FAIT-REFUTE-XYZ", source: { url: "https://b.example/y" } },
          { id: "f-pr", claim: "FAIT-PRUDENT-DEF", source: { url: "https://c.example/z" } },
        ],
      },
    ],
    [
      "R3",
      {
        facts: [
          { factId: "f-ok", status: "confirme", note: "ok" },
          { factId: "f-ko", status: "refute", note: "faux" },
          { factId: "f-pr", status: "precaution", note: "à nuancer" },
        ],
      },
    ],
    [
      "R4",
      {
        stories: [
          {
            id: "h-1",
            title: "t",
            summary: "HISTOIRE-SOURCEE-1",
            source: { url: "https://a.example/x" },
            factIds: ["f-ok"],
          },
          {
            id: "h-2",
            title: "t",
            summary: "HISTOIRE-LIEE-AU-REFUTE",
            source: { url: "https://b.example/y" },
            factIds: ["f-ko"],
          },
        ],
      },
    ],
    ["A3", { glossaire: "BIBLE-DU-LIVRE" }],
    ["A4", { briefs: [{ position: 1, brief: { clarte: FICHE } }] }],
  ]);
  return {
    options: { chaine: "clarte-1" },
    outputs: sorties,
    pieces: [
      { kind: "chapitre", position: 2, title: "Un", content: "texte un", summary: "RESUME-UN" },
      {
        kind: "chapitre",
        position: 3,
        title: "Deux",
        content: "texte deux",
        summary: "RESUME-DEUX",
      },
    ],
    persona: { penName: "Plume", styleGuide: { ton: "VOIX-DE-L-AUTEUR" }, sampleTexts: [] },
    launchBrief: {
      histoires: [{ texte: "RECIT-DE-L-AUTEUR", origine: "auteur" }],
    },
    recette: {
      ouverture: "RECETTE-OUVERTURE",
      moteur: "RECETTE-MOTEUR",
      histoiresParChapitre: { min: 1, max: 2 },
      placeDuPrincipe: "RECETTE-PRINCIPE",
      fin: "RECETTE-FIN",
    },
    ...extra,
  } as unknown as RunContext;
}

describe("jugesDuChapitre", () => {
  it("sans l'option : les douze juges d'avant, dans le même ordre", () => {
    expect(jugesDuChapitre({})).toEqual(JUGES_CHAPITRE_ANCIENS);
    expect(JUGES_CHAPITRE_ANCIENS).toHaveLength(12);
    expect(jugesDuChapitre({ chaine: undefined })).toEqual(JUGES_CHAPITRE_ANCIENS);
  });

  it("en clarte-1 : les quatre juges de fond et le lecteur, aucun ancien", () => {
    const juges = jugesDuChapitre({ chaine: "clarte-1" });
    expect(juges).toEqual(["L12-clarte", "H-harmonie", "X-exactitude", "V-voix", "L-lecteur"]);
    expect(juges).toEqual(JUGES_CHAPITRE_CLARTE);
    for (const ancien of JUGES_CHAPITRE_ANCIENS) expect(juges).not.toContain(ancien);
  });
});

describe("contexteDuJugeClarte", () => {
  it("L12 : aucun champ de la fiche, aucun contexte du tout", () => {
    const sortie = contexteDuJugeClarte("L12-clarte", contexte(), 1);
    expect(sortie ?? "").not.toMatch(/SECRET-DE-FICHE/);
    expect(sortie).toBeUndefined();
  });

  it("L-lecteur : le texte seul, comme L12", () => {
    expect(contexteDuJugeClarte("L-lecteur", contexte(), 1)).toBeUndefined();
  });

  it("X : le fait réfuté est absent, le fait prudent garde sa réserve", () => {
    const sortie = contexteDuJugeClarte("X-exactitude", contexte(), 1) ?? "";
    expect(sortie).toContain("FAIT-CONFIRME-ABC");
    expect(sortie).toContain("FAIT-PRUDENT-DEF");
    expect(sortie).not.toContain("FAIT-REFUTE-XYZ");
    expect(sortie).not.toContain("f-ko");
    expect(sortie).toMatch(/prudence|réserve/i);
  });

  it("X : l'histoire liée à un fait réfuté est absente, le récit de l'auteur garde son statut", () => {
    const sortie = contexteDuJugeClarte("X-exactitude", contexte(), 1) ?? "";
    expect(sortie).toContain("HISTOIRE-SOURCEE-1");
    expect(sortie).not.toContain("HISTOIRE-LIEE-AU-REFUTE");
    expect(sortie).toContain("RECIT-DE-L-AUTEUR");
    expect(sortie).toContain("racontee");
  });

  it("X : sans R3, aucun fait n'est présenté comme établi", () => {
    const ctx = contexte();
    (ctx.outputs as Map<string, unknown>).delete("R3");
    const sortie = contexteDuJugeClarte("X-exactitude", ctx, 1) ?? "";
    expect(sortie).toContain("FAIT-CONFIRME-ABC");
    expect(sortie).toMatch(/non recoupé/i);
  });

  it("H : la bible, les résumés des chapitres précédents et la fiche", () => {
    const sortie = contexteDuJugeClarte("H-harmonie", contexte(), 2) ?? "";
    expect(sortie).toContain("BIBLE-DU-LIVRE");
    expect(sortie).toContain("RESUME-UN");
    expect(sortie).not.toContain("RESUME-DEUX");
    const premier = contexteDuJugeClarte("H-harmonie", contexte(), 1) ?? "";
    expect(premier).toContain("PRINCIPE-SECRET-DE-FICHE");
  });

  it("H : les chapitres précédents se choisissent par POSITION, même si un chapitre manque", () => {
    const piece = (position: number, resume: string) => ({
      kind: "chapitre" as const,
      position,
      title: `T${position}`,
      content: "texte",
      summary: resume,
    });
    // Le chapitre d'index 2 (position 3) est ABSENT : les chapitres sont aux positions 2, 4, 5.
    const pieces = [piece(2, "RESUME-P2"), piece(4, "RESUME-P4"), piece(5, "RESUME-P5")];
    const index3 = contexteDuJugeClarte("H-harmonie", contexte({ pieces } as never), 3) ?? "";
    expect(index3).toContain("RESUME-P2");
    expect(index3).not.toContain("RESUME-P4"); // lui-même
    expect(index3).not.toContain("RESUME-P5"); // un suivant
    const index4 = contexteDuJugeClarte("H-harmonie", contexte({ pieces } as never), 4) ?? "";
    expect(index4).toContain("RESUME-P2");
    expect(index4).toContain("RESUME-P4");
    expect(index4).not.toContain("RESUME-P5");
    const premier = contexteDuJugeClarte("H-harmonie", contexte({ pieces } as never), 1) ?? "";
    expect(premier).toMatch(/aucun, c'est le premier chapitre/);
  });

  it("V : la voix de l'auteur et la recette, sans aucun nom d'inspiration", () => {
    const sortie = contexteDuJugeClarte("V-voix", contexte(), 1) ?? "";
    expect(sortie).toContain("VOIX-DE-L-AUTEUR");
    for (const m of ["RECETTE-OUVERTURE", "RECETTE-MOTEUR", "RECETTE-PRINCIPE", "RECETTE-FIN"]) {
      expect(sortie).toContain(m);
    }
    expect(sortie).not.toMatch(/analysisSources/);
  });

  it("V sans recette : la voix seule, sans erreur", () => {
    const sortie = contexteDuJugeClarte("V-voix", contexte({ recette: null }), 1) ?? "";
    expect(sortie).toContain("VOIX-DE-L-AUTEUR");
    expect(sortie).not.toContain("RECETTE-OUVERTURE");
  });

  it("un juge inconnu est une erreur de configuration, pas un contexte vide", () => {
    expect(() => contexteDuJugeClarte("J3-exactitude", contexte(), 1)).toThrow();
  });
});

describe("empreinteTexte et verdictCompte", () => {
  it("empreinte = sha256 hexadécimal du texte normalisé (3e passage, point 5)", () => {
    expect(empreinteTexte("Bonjour")).toBe(createHash("sha256").update("Bonjour").digest("hex"));
    // Les espaces finaux ne distinguent plus deux textes ; un mot de plus, si.
    expect(empreinteTexte("Bonjour")).toBe(empreinteTexte("Bonjour "));
    expect(empreinteTexte("Bonjour")).not.toBe(empreinteTexte("Bonjour à tous"));
  });

  it("ancienne chaîne : tout verdict compte, avec ou sans empreinte", () => {
    expect(verdictCompte({ textHash: null }, "h", {})).toBe(true);
    expect(verdictCompte({ textHash: "autre" }, "h", {})).toBe(true);
  });

  it("clarte-1 : seul un verdict dont l'empreinte est celle du texte compte", () => {
    const o = { chaine: "clarte-1" } as const;
    expect(verdictCompte({ textHash: "h" }, "h", o)).toBe(true);
    expect(verdictCompte({ textHash: "autre" }, "h", o)).toBe(false);
    expect(verdictCompte({ textHash: null }, "h", o)).toBe(false);
  });
});

describe("la boucle en clarte-1", () => {
  it("chaque juge de clarté a sa passe de réécriture", () => {
    expect(passeDuJuge("L12-clarte")).toBe("W3");
    expect(passeDuJuge("H-harmonie")).toBe("W1");
    expect(passeDuJuge("X-exactitude")).toBe("W1");
    expect(passeDuJuge("V-voix")).toBe("W2");
    expect(passeDuJuge("J3-exactitude")).toBe("W1");
  });

  it("un refus de V ou de X déclenche la réécriture, un refus de L-lecteur ne bloque pas", () => {
    const vues = (lecteur: boolean, voix: boolean) => [
      { judgeKey: "L12-clarte", blocking: true, passed: true },
      { judgeKey: "H-harmonie", blocking: true, passed: true },
      { judgeKey: "X-exactitude", blocking: true, passed: true },
      { judgeKey: "V-voix", blocking: true, passed: voix },
      { judgeKey: "L-lecteur", blocking: false, passed: lecteur },
    ];
    expect(decideLoopClarte(vues(false, true), 1).kind).toBe("converged");
    const refus = decideLoopClarte(vues(true, false), 1);
    expect(refus).toMatchObject({ kind: "rewrite", passes: ["W2"], failedJudges: ["V-voix"] });
    expect(decideLoopClarte(vues(true, false), 3).kind).toBe("arbitration");
  });
});
