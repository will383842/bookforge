/**
 * La console compilée est-elle celle du code actuel ? (D-185)
 *
 * Défaut d'origine : `up` ne recompilait jamais si `BUILD_ID` existait, donc après une
 * mise à jour du code l'ancienne console continuait de tourner, correctifs de sécurité
 * compris. La décision est une fonction pure : ces tests la fixent avant le code.
 */

import { describe, expect, it } from "vitest";
import { decisionCompilation, empreinteFichiers, type EtatCode } from "./etat-compilation";

const A: EtatCode = { commit: "a".repeat(40), empreinte: "0".repeat(64) };

const base = {
  buildIdPresent: true,
  consoleEnCours: false,
  enregistre: A as EtatCode | null,
  actuel: A as EtatCode | null,
};

describe("decisionCompilation", () => {
  it("même commit, même empreinte : on garde la compilation", () => {
    expect(decisionCompilation(base).action).toBe("garder");
  });

  it("jamais compilée : on compile", () => {
    const d = decisionCompilation({ ...base, buildIdPresent: false, enregistre: null });
    expect(d.action).toBe("compiler");
  });

  it("compilée avant l'existence du fichier d'état : on compile", () => {
    const d = decisionCompilation({ ...base, enregistre: null });
    expect(d.action).toBe("compiler");
    expect(d.message).toMatch(/console/i);
  });

  it("commit différent : on compile, avec un message simple en français", () => {
    const d = decisionCompilation({ ...base, actuel: { ...A, commit: "b".repeat(40) } });
    expect(d.action).toBe("compiler");
    expect(d.message).toContain("mis à jour");
  });

  it("même commit mais fichiers modifiés différents : on compile", () => {
    const d = decisionCompilation({ ...base, actuel: { ...A, empreinte: "1".repeat(64) } });
    expect(d.action).toBe("compiler");
  });

  it("git absent (état actuel inconnu) : on compile", () => {
    const d = decisionCompilation({ ...base, actuel: null });
    expect(d.action).toBe("compiler");
    expect(d.message).toContain("git");
  });

  it("console déjà en marche et code changé : on N'ARRÊTE PAS, on ne recompile PAS, on dit de l'arrêter", () => {
    const d = decisionCompilation({
      ...base,
      consoleEnCours: true,
      actuel: { ...A, commit: "b".repeat(40) },
    });
    expect(d.action).toBe("arreter-d-abord");
    expect(d.message).toContain("arrêt");
  });

  it("console déjà en marche et git absent : on dit de l'arrêter aussi", () => {
    expect(decisionCompilation({ ...base, consoleEnCours: true, actuel: null }).action).toBe(
      "arreter-d-abord",
    );
  });

  it("console déjà en marche et à jour : rien à faire", () => {
    expect(decisionCompilation({ ...base, consoleEnCours: true }).action).toBe("garder");
  });
});

describe("empreinteFichiers", () => {
  const f = (chemin: string, contenu: string) => ({ chemin, contenu: Buffer.from(contenu) });

  it("ne dépend pas de l'ordre des fichiers", () => {
    expect(empreinteFichiers([f("a", "1"), f("b", "2")])).toBe(
      empreinteFichiers([f("b", "2"), f("a", "1")]),
    );
  });

  it("change si le contenu change", () => {
    expect(empreinteFichiers([f("a", "1")])).not.toBe(empreinteFichiers([f("a", "2")]));
  });

  it("change si le chemin change", () => {
    expect(empreinteFichiers([f("a", "1")])).not.toBe(empreinteFichiers([f("b", "1")]));
  });

  it("distingue « a|b » + « c » de « a » + « b|c » (pas d'ambiguïté de concaténation)", () => {
    expect(empreinteFichiers([f("a", "bc")])).not.toBe(empreinteFichiers([f("ab", "c")]));
  });

  it("un fichier supprimé (contenu absent) diffère de l'absence de fichier", () => {
    expect(empreinteFichiers([{ chemin: "a", contenu: null }])).not.toBe(empreinteFichiers([]));
  });

  it("aucun fichier modifié : empreinte stable", () => {
    expect(empreinteFichiers([])).toBe(empreinteFichiers([]));
  });
});
