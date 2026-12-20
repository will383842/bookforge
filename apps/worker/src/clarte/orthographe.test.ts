import { describe, expect, it } from "vitest";
import type { PieceEcrite } from "../context.js";
import { appliquerOrthographe, garderFautesSures } from "./orthographe.js";

function piece(content: string, position = 1, title = "Un chapitre"): PieceEcrite {
  return { position, kind: "chapitre", title, content, wordCount: 0, summary: null };
}
const edit = (before: string, after: string, chapterId = "chapitre-1") => ({
  chapterId,
  before,
  after,
});
const motifs = (r: ReturnType<typeof garderFautesSures>) => r.refusees.map((x) => x.motif);

describe("garderFautesSures — ce qui est gardé", () => {
  it("garde un accord simple", () => {
    const p = [piece("Les chats mangent des souris grises.")];
    const r = garderFautesSures(p, [edit("des souris grise", "des souris grises")]);
    expect(r.refusees).toHaveLength(0);
    expect(r.gardees).toHaveLength(1);
  });

  it("garde « mangent » corrigé depuis « mangents »", () => {
    const p = [piece("Les chats mangents des souris.")];
    const r = garderFautesSures(p, [edit("mangents", "mangent")]);
    expect(r.gardees).toHaveLength(1);
    expect(r.refusees).toHaveLength(0);
  });
});

describe("garderFautesSures — motifs de refus", () => {
  const cas: [string, string, string, string][] = [
    ["chiffre", "Il y a 10 chats ici.", "10 chats", "100 chats"],
    ["adresse", "Écrire à jean@exemple.fr pour tout.", "jean@exemple.fr", "jean@exemple.com"],
    [
      "adresse web",
      "Voir https://exemple.fr/a ici.",
      "https://exemple.fr/a",
      "https://exemple.fr/b",
    ],
    ["balise", "Voir {{fig:schema-un}} plus bas.", "{{fig:schema-un}}", "{{fig:schema-deux}}"],
    ["dans une balise", "Voir {{lexique:chat}} plus bas.", "chat", "chats"],
    ["titre", "# Les chats mangents\n\nTexte.", "mangents", "mangent"],
    ["citation", "Il dit : « les chats mangents trop » puis part.", "mangents", "mangent"],
    ["majuscule", "Ce jour-là, nous allons à Parix demain.", "Parix", "Paris"],
    ["négation", "Il ne mange pas de souris.", "ne mange pas", "mange"],
    [
      "quatre mots",
      "Les chats mangent vite des souris grises.",
      "mangent vite des souris",
      "mange vite les souris",
    ],
    ["dollar", "Le prix est élevé ici.", "élevé", "élevé $&"],
    ["sans effet", "Les chats mangent.", "mangent", "mangent"],
  ];
  for (const [nom, texte, avant, apres] of cas) {
    it(`refuse : ${nom}`, () => {
      const r = garderFautesSures([piece(texte)], [edit(avant, apres)]);
      expect(r.gardees).toHaveLength(0);
      expect(r.refusees).toHaveLength(1);
      expect(r.refusees[0]?.edit).toEqual(edit(avant, apres));
      expect(r.refusees[0]?.motif.length).toBeGreaterThan(0);
    });
  }

  it("refuse une ancre ambiguë", () => {
    const r = garderFautesSures([piece("Un chat. Un chat.")], [edit("chat", "chats")]);
    expect(r.gardees).toHaveLength(0);
    expect(motifs(r)[0]).toMatch(/ambigu/i);
  });

  it("refuse une ancre absente et une pièce inconnue", () => {
    const p = [piece("Un chat dort.")];
    expect(garderFautesSures(p, [edit("chien", "chiens")]).refusees).toHaveLength(1);
    expect(garderFautesSures(p, [edit("chat", "chats", "chapitre-9")]).refusees).toHaveLength(1);
  });

  it("refuse les retouches qui se chevauchent, garde la première", () => {
    const p = [piece("Les chats mangents des souris grisess.")];
    const r = garderFautesSures(p, [
      edit("chats mangents", "chats mangent"),
      edit("mangents des", "mangent des"),
    ]);
    expect(r.gardees).toHaveLength(1);
    expect(r.refusees).toHaveLength(1);
    expect(r.refusees[0]?.motif).toMatch(/chevauch/i);
  });

  it("une retouche refusée n'annule pas les autres", () => {
    const p = [piece("Il y a 10 chats. Ils mangents bien.")];
    const r = garderFautesSures(p, [edit("10", "100"), edit("mangents", "mangent")]);
    expect(r.gardees).toHaveLength(1);
    expect(r.refusees).toHaveLength(1);
  });
});

describe("appliquerOrthographe", () => {
  it("corrige et atteste", () => {
    const p = [piece("Les chats mangents des souris.")];
    const r = appliquerOrthographe(p, [edit("mangents", "mangent")], "fr");
    expect(r.pieces[0]?.content).toBe("Les chats mangent des souris.");
    expect(r.attestation.appliquees).toBe(1);
    expect(r.attestation.refusees).toHaveLength(0);
    expect(r.attestation.empreinteAvant).not.toBe(r.attestation.empreinteApres);
    expect(p[0]?.content).toBe("Les chats mangents des souris.");
  });

  it("citation fautive laissée intacte, retouche signalée", () => {
    const texte = "Il dit : « les chats mangents trop ».";
    const r = appliquerOrthographe([piece(texte)], [edit("mangents", "mangent")], "fr");
    expect(r.pieces[0]?.content).toBe(texte);
    expect(r.attestation.appliquees).toBe(0);
    expect(r.attestation.refusees).toHaveLength(1);
  });

  it("« 10 » vers « 100 » n'est pas appliqué", () => {
    const r = appliquerOrthographe([piece("Il y a 10 chats.")], [edit("10", "100")], "fr");
    expect(r.pieces[0]?.content).toBe("Il y a 10 chats.");
  });

  it("`$&` dans after : refusé, texte intact", () => {
    const r = appliquerOrthographe([piece("Un chat dort.")], [edit("chat", "chat$&")], "fr");
    expect(r.pieces[0]?.content).toBe("Un chat dort.");
    expect(r.attestation.refusees).toHaveLength(1);
  });

  it("aucune retouche : succès, empreintes égales", () => {
    const p = [piece("Un chat dort.")];
    const r = appliquerOrthographe(p, [], "fr");
    expect(r.pieces).toEqual(p);
    expect(r.attestation).toMatchObject({ appliquees: 0, refusees: [] });
    expect(r.attestation.empreinteAvant).toBe(r.attestation.empreinteApres);
  });

  it("typographie normalisée sur la pièce corrigée", () => {
    const r = appliquerOrthographe(
      [piece("L'ami dit : les chats mangents.")],
      [edit("mangents", "mangent")],
      "fr",
    );
    expect(r.pieces[0]?.content).toBe("L’ami dit\u00a0: les chats mangent.");
  });

  it("rejeu sur un texte déjà corrigé : aucun changement", () => {
    const e = [edit("mangents", "mangent")];
    const un = appliquerOrthographe([piece("Les chats mangents.")], e, "fr");
    const deux = appliquerOrthographe(un.pieces, e, "fr");
    expect(deux.pieces).toEqual(un.pieces);
    expect(deux.attestation.empreinteAvant).toBe(deux.attestation.empreinteApres);
    expect(deux.attestation.appliquees).toBe(0);
  });

  it("empreinte stable et sensible au contenu", () => {
    const a = appliquerOrthographe([piece("Un chat.")], [], "fr").attestation.empreinteAvant;
    const b = appliquerOrthographe([piece("Un chat.")], [], "fr").attestation.empreinteAvant;
    const c = appliquerOrthographe([piece("Un chien.")], [], "fr").attestation.empreinteAvant;
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });
});
