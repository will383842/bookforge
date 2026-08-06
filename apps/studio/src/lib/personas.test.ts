import { describe, expect, it } from "vitest";
import { narrationMechanicsSchema, sampleTextsSchema, styleGuideSchema } from "@bookforge/shared";
import {
  alertesBio,
  construireNarration,
  construirePersona,
  listeDepuisTexte,
  PERSONNES,
  type SaisieNarration,
  type SaisiePersona,
} from "./personas";

/**
 * Le persona signe des livres publiés sous un nom de plume : c'est un fichier utilisateur au
 * sens de CLAUDE.md. Les assertions portent donc sur ce qui ENTRE EN BASE — la forme exacte
 * que le compilateur de prompts relira — et sur les deux règles du dossier qui protègent
 * l'auteur : N.14 (aucun titre vérifiable inventé) et N.7 (aucun extrait protégé).
 */

function persona(patch: Partial<SaisiePersona> = {}): SaisiePersona {
  return {
    penName: "Nadia Vernet",
    bio: "Nadia Vernet écrit sur la sécurité numérique pour les gens que la technique fatigue. Sa règle : si sa voisine décroche, le paragraphe est mauvais.",
    tone: "Chaleureux et direct, jamais professoral",
    person: "vous",
    motsParPhrase: "13",
    motsMaxParPhrase: "26",
    signatures: "Poser la question du lecteur avant d'y répondre\nUne image du quotidien d'abord",
    forbidden: "il est important de noter\nrévolutionnaire",
    examples: "Une sauvegarde qu'on n'a jamais restaurée est une intention, pas une sauvegarde.",
    analogyDomains: "cuisine\nbricolage",
    extraitLabel: "",
    extraitTexte: "",
    extraitOriginal: false,
    ...patch,
  };
}

function narration(patch: Partial<SaisieNarration> = {}): SaisieNarration {
  return {
    name: "Journal de bord contrarié",
    inspiredBy: "",
    structure:
      "Chaque chapitre est une entrée de journal datée où l'auteur revient sur une décision qu'il regrette, puis en tire la règle.",
    rhythm: "Entrées de 400 à 700 mots, une seule digression autorisée par entrée.",
    readerRelation: "Le lecteur lit par-dessus l'épaule : jamais d'adresse directe avant la chute.",
    devices: "La décision regrettée est nommée dès la première ligne\nLa règle arrive en dernier",
    avoids: "Le regret sans règle\nLa morale annoncée d'avance",
    analysisSources: "Analyses publiques du récit d'expérience en non-fiction",
    ...patch,
  };
}

describe("listeDepuisTexte", () => {
  it("fait une entrée par ligne et jette les lignes vides", () => {
    expect(listeDepuisTexte("  un \n\n deux \r\n")).toEqual(["un", "deux"]);
    expect(listeDepuisTexte("   ")).toEqual([]);
  });
});

describe("alertesBio — le signalement N.14", () => {
  it("signale un diplôme, un titre, une certification, un prix, une école", () => {
    // docs/10 §2 : « un juge vérifie qu'aucun diplôme/titre vérifiable n'est inventé ». Ces
    // signalements ne remplacent pas le juge — ils attrapent la forme la plus courante au
    // moment où l'utilisateur peut encore la reformuler sans relancer un run.
    expect(alertesBio("Docteure en informatique, elle enseigne depuis dix ans.")).toHaveLength(1);
    expect(alertesBio("Diplômée d'un master de cryptographie.")).not.toEqual([]);
    expect(alertesBio("Certifiée par l'organisme national de sécurité.")).not.toEqual([]);
    expect(alertesBio("Lauréate du prix du meilleur essai technique.")).not.toEqual([]);
    expect(alertesBio("Ancienne de Polytechnique, elle a travaillé chez Google.")).not.toEqual([]);
  });

  it("laisse passer une bio qui ne décrit qu'une PRATIQUE", () => {
    // La bio du persona seedé (docs/03 §3) est écrite exactement pour cela : invérifiable,
    // donc non usurpable.
    expect(
      alertesBio(
        "Camille Roy écrit sur les technologies pour les gens que la technique n'intéresse pas. Sa règle : si sa voisine ne comprend pas le premier paragraphe, le paragraphe est mauvais.",
      ),
    ).toEqual([]);
  });

  it("ne bloque PAS la création : le signalement est rendu, pas opposé", () => {
    // Un persona peut légitimement porter un titre RÉEL. Refuser à l'écran empêcherait un
    // auteur diplômé d'écrire sous son propre nom ; c'est au juge de trancher l'invention.
    const resultat = construirePersona(persona({ bio: "Docteure en histoire, elle raconte." }));
    expect(resultat.ok).toBe(true);
    expect(resultat.ok === true && resultat.valeur.alertes).toHaveLength(1);
  });
});

describe("construirePersona", () => {
  it("produit un guide de style qui passe son schéma miroir", () => {
    const resultat = construirePersona(persona());
    expect(resultat.ok).toBe(true);
    if (!resultat.ok) return;
    // La parade mécanique de D-032 : ce qui entre en base est ce que le compilateur de
    // prompts relira, pas une structure inventée par l'écran.
    expect(styleGuideSchema.safeParse(resultat.valeur.styleGuide).success).toBe(true);
    expect(sampleTextsSchema.safeParse(resultat.valeur.sampleTexts).success).toBe(true);
    expect(resultat.valeur.styleGuide.sentence).toEqual({ averageWords: 13, maxWords: 26 });
    expect(resultat.valeur.styleGuide.forbidden).toEqual([
      "il est important de noter",
      "révolutionnaire",
    ]);
    expect(resultat.valeur.styleGuide.person).toBe("vous");
  });

  it("laisse les défauts du schéma jouer quand les longueurs de phrase sont vides", () => {
    const resultat = construirePersona(persona({ motsParPhrase: "", motsMaxParPhrase: "" }));
    expect(resultat.ok).toBe(true);
    // Les défauts viennent du schéma partagé (12/25, annexe 99 D.3), jamais recopiés ici :
    // un défaut recopié dérive, et la dérive s'était déjà produite au lot 8 (D-032 §2).
    expect(resultat.ok === true && resultat.valeur.styleGuide.sentence).toEqual(
      styleGuideSchema.parse({ tone: "ton neutre" }).sentence,
    );
  });

  it("refuse un nom de plume vide et une bio d'une phrase", () => {
    expect(construirePersona(persona({ penName: " " })).ok).toBe(false);
    const bio = construirePersona(persona({ bio: "Elle écrit." }));
    expect(bio.ok).toBe(false);
    expect(bio.ok === false && bio.erreur).toMatch(/4e de couverture|trop courte/);
  });

  it("refuse un ton absent, en NOMMANT le champ en français", () => {
    const resultat = construirePersona(persona({ tone: "" }));
    expect(resultat.ok).toBe(false);
    // Exigence UX 4 : « cause en français simple ». « tone: String must contain at least 3
    // character(s) » nomme une structure de données, pas un champ de l'écran.
    expect(resultat.ok === false && resultat.erreur).toMatch(/^Le ton général/);
  });

  it("propose exactement les personnes grammaticales du schéma partagé", () => {
    // Le formulaire ne recopie aucune liste : il demande au schéma ce qu'il accepte. Une
    // option de plus à l'écran serait une option que `styleGuideSchema` refuse à l'envoi.
    for (const personne of PERSONNES) {
      expect(construirePersona(persona({ person: personne })).ok, personne).toBe(true);
    }
    expect(PERSONNES).toContain("vous");
    expect(PERSONNES.length).toBeGreaterThan(2);
  });

  it("refuse une personne grammaticale hors du référentiel partagé", () => {
    // Le lot 8 a livré un wizard proposant deux publics qui n'existaient nulle part : le
    // livre entrait en base puis le pipeline cassait à sa première étape. Ici, la valeur
    // passe par `styleGuideSchema` — il n'y a pas de seconde liste à faire diverger.
    expect(construirePersona(persona({ person: "on" })).ok).toBe(false);
    expect(construirePersona(persona({ person: "nous" })).ok).toBe(true);
  });

  it("EXIGE la confirmation d'originalité dès qu'un extrait est fourni (N.7)", () => {
    const sansConfirmation = construirePersona(
      persona({
        extraitTexte: "Ma voisine a demandé à son téléphone d'arroser les plantes.",
        extraitOriginal: false,
      }),
    );
    expect(sansConfirmation.ok).toBe(false);
    expect(sansConfirmation.ok === false && sansConfirmation.erreur).toMatch(/N\.7/);

    const avec = construirePersona(
      persona({
        extraitTexte: "Ma voisine a demandé à son téléphone d'arroser les plantes.",
        extraitOriginal: true,
      }),
    );
    expect(avec.ok).toBe(true);
    expect(avec.ok === true && avec.valeur.sampleTexts.samples).toHaveLength(1);
    expect(avec.ok === true && avec.valeur.sampleTexts.samples[0]?.original).toBe(true);
  });

  it("n'enregistre AUCUN extrait quand le champ est vide, sans réclamer la case", () => {
    const resultat = construirePersona(persona({ extraitTexte: "   ", extraitOriginal: false }));
    expect(resultat.ok).toBe(true);
    expect(resultat.ok === true && resultat.valeur.sampleTexts.samples).toEqual([]);
  });
});

describe("construireNarration", () => {
  it("produit des mécaniques qui passent leur schéma miroir", () => {
    const resultat = construireNarration(narration());
    expect(resultat.ok).toBe(true);
    if (!resultat.ok) return;
    expect(narrationMechanicsSchema.safeParse(resultat.valeur.mechanics).success).toBe(true);
    expect(resultat.valeur.mechanics.devices).toHaveLength(2);
    // docs/04 : `inspiredBy` est nullable, et docs/10 §3 le dit « non contractuel ». Une
    // chaîne vide en base ferait afficher « à la manière de : » suivi de rien.
    expect(resultat.valeur.inspiredBy).toBeNull();
  });

  it("garde la référence indicative quand elle est donnée", () => {
    const resultat = construireNarration(narration({ inspiredBy: "l'essai polémique argumenté" }));
    expect(resultat.ok === true && resultat.valeur.inspiredBy).toBe("l'essai polémique argumenté");
  });

  it("refuse un profil sans structure, sans rythme ou sans rapport au lecteur", () => {
    // Les trois sont obligatoires dans `narrationMechanicsSchema` : un profil qui n'en décrit
    // aucune ne pilote rien à l'étape E1 et se contente d'exister dans une liste déroulante.
    for (const champ of ["structure", "rhythm", "readerRelation"] as const) {
      const resultat = construireNarration(narration({ [champ]: "" }));
      expect(resultat.ok, `${champ} vide accepté`).toBe(false);
    }
    expect(construireNarration(narration({ name: "ab" })).ok).toBe(false);
  });
});
