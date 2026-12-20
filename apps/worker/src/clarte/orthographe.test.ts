import { describe, expect, it } from "vitest";
import type { PieceEcrite } from "../context.js";
import { pivotWordCount } from "../context.js";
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
    const p = [piece("Les chats mangent des souris grise.")];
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

describe("rejeu : l'ancre tombe sur des mots entiers, une retouche faite reste sans effet", () => {
  it("chat → chats rejoué ne donne pas « chatss »", () => {
    const e = [edit("chat", "chats")];
    const un = appliquerOrthographe([piece("Un chat dort.")], e, "fr");
    expect(un.pieces[0]?.content).toBe("Un chats dort.");
    const deux = appliquerOrthographe(un.pieces, e, "fr");
    expect(deux.pieces[0]?.content).toBe("Un chats dort.");
    expect(deux.attestation.appliquees).toBe(0);
    expect(deux.attestation.refusees).toHaveLength(1);
  });

  it("il va → il va bien rejoué ne double pas « bien »", () => {
    const e = [edit("il va", "il va bien")];
    const un = appliquerOrthographe([piece("Comme il va, tout va.")], e, "fr");
    const deux = appliquerOrthographe(un.pieces, e, "fr");
    expect(deux.pieces[0]?.content).toBe(un.pieces[0]?.content);
    expect(deux.pieces[0]?.content).not.toMatch(/bien bien/);
    const direct = appliquerOrthographe([piece("Alors il va bien.")], e, "fr");
    expect(direct.pieces[0]?.content).toBe("Alors il va bien.");
    expect(direct.attestation.appliquees).toBe(0);
  });

  it("mot doublé : « le le » → « le » est corrigé, et le rejeu ne change rien", () => {
    const e = [edit("le le", "le")];
    const un = appliquerOrthographe([piece("Il voit le le chat.")], e, "fr");
    expect(un.pieces[0]?.content).toBe("Il voit le chat.");
    const deux = appliquerOrthographe(un.pieces, e, "fr");
    expect(deux.pieces[0]?.content).toBe("Il voit le chat.");
  });

  it("bornes Unicode : accents et chiffres comptent comme lettres", () => {
    for (const [texte, avant, apres] of [
      ["Un été calme.", "ete", "été"],
      ["Un étés calme.", "été", "étés"],
      ["Le chat2 dort.", "chat", "chats"],
      ["Il est naïve ici.", "naïv", "naïf"],
    ] as const) {
      const r = garderFautesSures([piece(texte)], [edit(avant, apres)]);
      expect(r.gardees, texte).toHaveLength(0);
    }
    const ok = garderFautesSures([piece("Un chat, deux.")], [edit("chat", "chats")]);
    expect(ok.gardees).toHaveLength(1);
  });
});

describe("abréviations et initiales : le point n'est pas une fin de phrase", () => {
  for (const [nom, texte, avant, apres] of [
    ["M.", "Hier, M. Parix est venu.", "Parix", "Paris"],
    ["Mme.", "Hier, Mme. Durnad est venue.", "Durnad", "Durand"],
    ["Dr.", "Hier, Dr. Marttin est venu.", "Marttin", "Martin"],
    ["J. K.", "Elle lit J. K. Rowlng demain.", "Rowlng", "Rowling"],
  ] as const) {
    it(`protège le nom propre après « ${nom} »`, () => {
      const r = garderFautesSures([piece(texte)], [edit(avant, apres)]);
      expect(r.gardees).toHaveLength(0);
      expect(r.refusees[0]?.motif).toMatch(/majuscule/);
    });
  }
  it("après une vraie fin de phrase, la majuscule reste du début de phrase", () => {
    const r = garderFautesSures(
      [piece("Il dort. Parix est loin.")],
      [edit("Parix est", "Paris est")],
    );
    expect(r.gardees).toHaveLength(1);
  });
});

describe("contexte : adresse ou nombre collé", () => {
  for (const [nom, texte, avant, apres] of [
    ["dans une adresse web", "Voir https://exemple.fr/chat ici.", "chat", "chats"],
    ["dans une adresse mail", "Écrire à chat.jean@exemple.fr vite.", "jean", "jeans"],
    ["dans www", "Voir www.exemple.fr/pagee ici.", "pagee", "page"],
    ["collé à un nombre (avant)", "Il pèse 12kg exactement.", "kg", "kgs"],
    ["collé à un nombre (après)", "Il y a 3chats ici.", "chats", "chat"],
  ] as const) {
    it(`refuse : ${nom}`, () => {
      const r = garderFautesSures([piece(texte)], [edit(avant, apres)]);
      expect(r.gardees, nom).toHaveLength(0);
      expect(r.refusees).toHaveLength(1);
    });
  }
});

describe("guillemets droits comptés par paragraphe, autres guillemets", () => {
  it("nombre impair de guillemets droits dans le paragraphe : refusé", () => {
    const r = garderFautesSures(
      [piece('Un chat mangents ici. Il dit "bonjour.\n\nAutre paragraphe mangents.')],
      [edit("chat mangents", "chat mangent")],
    );
    expect(r.gardees).toHaveLength(0);
  });
  it("le déséquilibre d'un paragraphe ne bloque pas un autre paragraphe équilibré", () => {
    const r = garderFautesSures(
      [piece('Il dit "bonjour.\n\nLes chats mangents ici, "ok" voilà.')],
      [edit("mangents", "mangent")],
    );
    expect(r.gardees).toHaveLength(1);
  });
  it("dans une paire droite : refusé", () => {
    const r = garderFautesSures(
      [piece('Il dit "les chats mangents" puis part.')],
      [edit("mangents", "mangent")],
    );
    expect(r.gardees).toHaveLength(0);
  });
  for (const [nom, texte] of [
    ["„ “", "Er sagte „die Katzen mangents“ dann."],
    ["“ ”", "He said “the cats mangents” then."],
    ["‹ ›", "Il dit ‹ les chats mangents › puis."],
    ["« »", "Il dit « les chats mangents » puis."],
  ] as const) {
    it(`dans ${nom} : refusé`, () => {
      const r = garderFautesSures([piece(texte)], [edit("mangents", "mangent")]);
      expect(r.gardees).toHaveLength(0);
    });
  }
  it("après la fermeture de „ “ : accepté", () => {
    const r = garderFautesSures(
      [piece("Er sagte „ja“ und les chats mangents.")],
      [edit("mangents", "mangent")],
    );
    expect(r.gardees).toHaveLength(1);
  });
  it("ancre ou remplacement contenant „ ‹ ›", () => {
    expect(
      garderFautesSures([piece("Un chat dort.")], [edit("chat", "‹chat")]).gardees,
    ).toHaveLength(0);
    expect(
      garderFautesSures([piece("Un chat dort.")], [edit("chat", "chat„")]).gardees,
    ).toHaveLength(0);
  });
});

describe("retours à la ligne", () => {
  it("ancre ou remplacement avec retour à la ligne : refusé", () => {
    const p = [piece("Un chat dort\net mangents.")];
    expect(garderFautesSures(p, [edit("dort\net", "dort et")]).gardees).toHaveLength(0);
    expect(garderFautesSures(p, [edit("mangents", "mangent\n")]).gardees).toHaveLength(0);
  });
});

describe("négations : ni, aucunement, nullement ; « point » reste un nom courant", () => {
  for (const [mot, remplace] of [
    ["ni", "et"],
    ["aucunement", "assurément"],
    ["nullement", "vraiment"],
  ] as const) {
    it(`refuse un changement de « ${mot} »`, () => {
      const r = garderFautesSures([piece(`Il n'est ${mot} grand.`)], [edit(mot, remplace)]);
      expect(r.gardees).toHaveLength(0);
      expect(r.refusees[0]?.motif).toMatch(/négation/);
    });
  }
  it("« point » n'est pas une négation", () => {
    const r = garderFautesSures([piece("Un point de vue.")], [edit("point", "points")]);
    expect(r.gardees).toHaveLength(1);
  });
});

describe("wordCount : le compteur du moteur", () => {
  it("la pièce corrigée porte pivotWordCount(contenu)", () => {
    const texte = "Les chats mangents — des souris, vite !\n\nUn deux-trois quatre.";
    const r = appliquerOrthographe([piece(texte)], [edit("mangents", "mangent")], "fr");
    const c = r.pieces[0];
    expect(c?.wordCount).toBe(pivotWordCount(c?.content ?? ""));
  });
});
