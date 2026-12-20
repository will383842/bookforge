/**
 * Contrat `etat.json` (tâche 3.8a) : le moteur l'écrit, les écrans le lisent.
 * Un seul format, versionné (`version: 1` obligatoire). Voir docs/chantiers/2026-12-19/CONSOLE.md § 2 et 3.
 * Les montants sont des centimes ENTIERS de dollar, jamais des flottants.
 *
 * Ce fichier décrit UN livre. Ce qui vient d'un catalogue de langues (nombre de lecteurs,
 * prix indicatif, durée) n'y entre PAS : c'est la même chose pour tous les livres, l'écran
 * le lit dans le registre des langues (`packages/shared/src/langues.ts`), jamais ici.
 * Aucune adresse e-mail et aucune clé ne passent par ce contrat.
 *
 * Correspondance entre les 7 étapes du contrat et les 7 lignes « Où en est le livre » de la maquette :
 *   1 Questionnaire            = cadrage
 *   2 Sommaire                 = plan
 *   3 Début du livre           = ecriture (introduction et chapitre 1, jusqu'à l'accord « debut »)
 *   4 Chapitres                = ecriture (les chapitres suivants ; même étape du contrat que la 3)
 *   5 Relecture du livre       = relecture
 *   6 Schémas et couverture    = schemas puis couverture (la ligne est « faite » quand les deux le sont)
 *   7 Prêt pour Amazon         = fabrication
 * Les lignes 3 et 4 se distinguent par l'accord attendu et l'état des chapitres, pas par une étape de plus.
 */
import { z } from "zod";

export const VERSION_ETAT = 1 as const;

export const ETATS_GENERAUX = [
  "brouillon",
  "en_cours",
  "a_toi_de_jouer",
  "arrete",
  "credits_epuises",
  "plafond_atteint",
  "en_panne",
  "termine",
  "ancien",
] as const;
export type EtatGeneral = (typeof ETATS_GENERAUX)[number];

export const ETAPES = [
  "cadrage",
  "plan",
  "ecriture",
  "relecture",
  "schemas",
  "couverture",
  "fabrication",
] as const;
export type NomEtape = (typeof ETAPES)[number];

export const ETATS_ETAPE = ["a_faire", "en_cours", "fait", "en_panne"] as const;
export const RESULTATS_CONTROLE = ["non_fait", "reussi", "echoue"] as const;
export const ETATS_CHAPITRE = [
  "a_ecrire",
  "en_ecriture",
  "en_relecture",
  "pret",
  "a_revoir",
] as const;
export const GRAVITES_DEFAUT = ["bloquant", "important", "mineur"] as const;
export const DECISIONS_DEFAUT = ["en_attente", "accepte", "corrige"] as const;
export const ETATS_SCHEMA = ["en_preparation", "pret", "a_refaire"] as const;
export const ACCORDS = ["sommaire", "debut", "livre_fini"] as const;
export type NomAccord = (typeof ACCORDS)[number];
export const ETATS_LANGUE = [
  "pas_commencee",
  "en_cours",
  "a_lire",
  "prete",
  "a_mettre_a_jour",
] as const;
export const MODES_FACE = ["texte-incorpore", "fond-sans-texte"] as const;
export const COMPTES = ["A", "B", "C"] as const;

/** Empreinte de contenu : SHA-256 en hexadécimal minuscule. */
export const empreinteSchema = z.string().regex(/^[0-9a-f]{64}$/, "empreinte SHA-256 attendue");

/** Identifiant de livre ou de commande : court, sans espace ni séparateur de chemin. */
export const identifiantSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{2,63}$/);

/** Code de langue BCP 47 (forme simple : langue, région, variantes). Pas une liste fermée. */
export const codeLangueSchema = z
  .string()
  .max(35)
  .regex(/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/, "code de langue BCP 47 invalide");

export const dateIsoSchema = z.string().datetime({ offset: true });
export const centimesSchema = z.number().int().nonnegative().max(100_000_000);

/** Chemin relatif au dépôt du livre : jamais absolu, jamais de `..`, jamais d'octet nul. */
export const cheminRelatifSchema = z
  .string()
  .min(1)
  .max(300)
  .refine(
    (c) => !/[\u0000-\u001f\u007f]/.test(c),
    "retour à la ligne et caractère de contrôle interdits",
  )
  .refine(
    (c) => !c.startsWith("/") && !c.startsWith("\\") && !/^[A-Za-z]:/.test(c),
    "chemin absolu interdit",
  )
  .refine((c) => !c.split(/[\\/]/).includes(".."), "« .. » interdit dans un chemin");

const texteCourt = z.string().trim().min(1).max(200);
const uneLigne = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((c) => !/[\r\n]/.test(c), "une seule ligne");

const etapeSchema = z.object({ nom: z.enum(ETAPES), etat: z.enum(ETATS_ETAPE) }).strict();

/** Un contrôle non exécuté vaut « non fait », jamais « réussi ». */
const controleSchema = z
  .object({
    nom: texteCourt,
    resultat: z.enum(RESULTATS_CONTROLE).default("non_fait"),
  })
  .strict();

const chapitreSchema = z
  .object({
    numero: z.number().int().min(0).max(999),
    titre: texteCourt,
    etat: z.enum(ETATS_CHAPITRE),
    empreinte: empreinteSchema.nullable(),
    mots: z.number().int().nonnegative().max(1_000_000),
    chemin: cheminRelatifSchema.nullable(),
  })
  .strict();

/** Clé d'une partie à lire : minuscules, chiffres, tiret bas. */
export const clePartieSchema = z.string().regex(/^[a-z][a-z0-9_]{1,31}$/, "clé de partie invalide");

/** Une partie d'un accord (ex. promesse, sommaire) : permet de refuser l'une sans refuser l'autre. */
const partieSchema = z
  .object({
    cle: clePartieSchema,
    titre: texteCourt,
    chemin: cheminRelatifSchema,
    empreinte: empreinteSchema,
  })
  .strict();

const accordAttenduSchema = z
  .object({
    accord: z.enum(ACCORDS),
    empreinte: empreinteSchema,
    parties: z.array(partieSchema).max(20),
  })
  .strict();

/** Un défaut relevé à la lecture du livre fini. Accepté = raison obligatoire. */
const defautSchema = z
  .object({
    id: identifiantSchema,
    gravite: z.enum(GRAVITES_DEFAUT),
    chapitre: z.number().int().min(0).max(999).nullable(),
    phrase: uneLigne(300),
    extrait: z.string().trim().min(1).max(1000).optional(),
    decision: z.enum(DECISIONS_DEFAUT),
    raison: z.string().trim().min(1).max(2000).optional(),
  })
  .strict();

/** Un schéma : état et empreinte permettent de refuser une demande « refaire » devenue fausse. */
const schemaFigureSchema = z
  .object({
    id: identifiantSchema,
    nom: texteCourt,
    chemin: cheminRelatifSchema,
    etat: z.enum(ETATS_SCHEMA),
    empreinte: empreinteSchema.nullable(),
  })
  .strict();

/**
 * Règles de la dépense (vérifiées plus bas) : pas de doublon par étape, par langue ni par compte ;
 * chaque détail somme au total ; le détail par langue contient toujours `fr` ; la dépense de
 * chaque langue de `langues[]` est égale à sa ligne du détail par langue.
 */
const depenseSchema = z
  .object({
    totalCentimes: centimesSchema,
    /**
     * Plafond de TOUT le livre, toutes langues confondues (arbitrage du pilote, 3.8i). Le plafond
     * du français = ce total moins la somme des `langues[].plafondCentimes` ; négatif = « non mesuré ».
     */
    plafondCentimes: centimesSchema,
    parEtape: z
      .array(z.object({ etape: z.enum(ETAPES), centimes: centimesSchema }).strict())
      .max(7),
    parLangue: z
      .array(z.object({ langue: codeLangueSchema, centimes: centimesSchema }).strict())
      .max(50),
    parCompte: z
      .array(z.object({ compte: z.enum(COMPTES), centimes: centimesSchema }).strict())
      .max(3),
  })
  .strict();

const langueSchema = z
  .object({
    code: codeLangueSchema,
    nom: texteCourt,
    etat: z.enum(ETATS_LANGUE),
    titreTraduit: z.string().trim().min(1).max(200).nullable(),
    /**
     * Empreinte du français SOURCE qui a été traduit. Nulle = jamais traduit.
     * « en cours » : non nulle ; « à lire » et « prête » : non nulle et égale à `empreinteLivre` ;
     * « à mettre à jour » : non nulle et différente de `empreinteLivre`.
     */
    empreinteFrancaisTraduit: empreinteSchema.nullable(),
    /** Avancement de la traduction, de 0 à 100 (0 tant que « pas commencée »). */
    avancement: z.number().int().min(0).max(100),
    depenseCentimes: centimesSchema,
    plafondCentimes: centimesSchema,
    /** Prix d'une mise à jour, en centimes ; nul si non mesuré (jamais 0 par défaut). */
    estimationMiseAJourCentimes: centimesSchema.nullable(),
    /** Fiche Amazon de cette langue, nulle tant qu'elle n'existe pas. */
    ficheAmazon: cheminRelatifSchema.nullable(),
  })
  .strict();

/** Fichier publié : son empreinte SHA-256 prouve ce qui a été remis (tâche 3.8b, point F). */
const fichierSchema = z
  .object({ nom: texteCourt, chemin: cheminRelatifSchema, empreinte: empreinteSchema })
  .strict();

export const RESULTATS_COMMANDE = ["acceptee", "refusee"] as const;
/** Nombre maximal de commandes traitées gardées dans `etat.json`. */
export const MAX_COMMANDES_TRAITEES = 200;

/** Trace d'une commande prise en compte : sans elle, la console ne peut rien prouver. */
const commandeTraiteeSchema = z
  .object({
    id: identifiantSchema,
    resultat: z.enum(RESULTATS_COMMANDE),
    /** Raison en français, obligatoire en cas de refus, absente sinon. */
    raison: uneLigne(300).nullable(),
    le: dateIsoSchema,
  })
  .strict();

/**
 * Pause « dépose l'image de la couverture » (7.1-B0, D-183). Ce n'est PAS un quatrième accord :
 * elle n'a ni parties ni défauts. L'empreinte de la demande permet de refuser une image
 * déposée pour une demande périmée (titre, sous-titre, auteur, mode ou cotes changés).
 */
const attenteCouvertureSchema = z
  .object({
    mode: z.enum(MODES_FACE),
    empreinteDemande: empreinteSchema,
    demandeImage: cheminRelatifSchema,
    cotes: z
      .object({
        largeurPx: z.number().int().positive().max(20_000),
        hauteurPx: z.number().int().positive().max(20_000),
      })
      .strict(),
  })
  .strict();

const nouvelleSchema = z.object({ texte: uneLigne(200), le: dateIsoSchema }).strict();

const base = z
  .object({
    version: z.literal(VERSION_ETAT),
    id: identifiantSchema,
    titre: texteCourt,
    sousTitre: z.string().trim().min(1).max(300).nullable(),
    auteur: z.object({ nom: texteCourt, versionFiche: z.number().int().nonnegative() }).strict(),
    type: texteCourt,
    style: texteCourt,
    creeLe: dateIsoSchema,
    misAJourLe: dateIsoSchema,
    longueurVisee: z.number().int().positive().max(2_000_000),
    formatPapier: texteCourt,
    etat: z.enum(ETATS_GENERAUX),
    /** Phrase d'état en français simple, affichée sur la carte (« Rien à faire »). */
    phraseEtat: uneLigne(300),
    /** Dernière nouvelle du suivi, avec sa date ; nulle si rien n'est encore arrivé. */
    derniereNouvelle: nouvelleSchema.nullable(),
    etapes: z.array(etapeSchema).length(7),
    controles: z.array(controleSchema).max(100).default([]),
    chapitres: z.array(chapitreSchema).max(200),
    accordAttendu: accordAttenduSchema.nullable(),
    /** Facultatif : un ancien état sans ce champ reste lisible. */
    attenteCouverture: attenteCouvertureSchema.nullable().optional(),
    defauts: z.array(defautSchema).max(200),
    /** Empreinte du livre français actuel, `null` tant qu'il n'est pas terminé. */
    empreinteLivre: empreinteSchema.nullable(),
    depense: depenseSchema,
    schemas: z.array(schemaFigureSchema).max(200),
    couverture: cheminRelatifSchema.nullable(),
    /** Fiche Amazon à copier, et demande d'image à copier pour la couverture. */
    ficheAmazon: cheminRelatifSchema.nullable(),
    demandeImage: cheminRelatifSchema.nullable(),
    fichiersPublies: z.array(fichierSchema).max(100),
    /** Les 200 dernières commandes prises en compte (identifiants uniques). */
    commandesTraitees: z.array(commandeTraiteeSchema).max(MAX_COMMANDES_TRAITEES).default([]),
    causePanne: z
      .string()
      .trim()
      .min(1)
      .max(300)
      .refine(
        (c) => !/[\u0000-\u001f\u007f]/.test(c),
        "une seule ligne, sans caractère de contrôle",
      )
      .nullable(),
    langues: z.array(langueSchema).max(50),
  })
  .strict();

export const etatLivreSchema = base.superRefine((e, ctx) => {
  const refuser = (path: (string | number)[], message: string) =>
    ctx.addIssue({ code: z.ZodIssueCode.custom, path, message });

  const image = e.attenteCouverture ?? null;
  if (e.etat === "a_toi_de_jouer" && e.accordAttendu === null && image === null) {
    refuser(
      ["accordAttendu"],
      "« à toi de jouer » exige un accord attendu (ou l'image de la couverture)",
    );
  }
  if (e.etat !== "a_toi_de_jouer" && e.accordAttendu !== null) {
    refuser(["accordAttendu"], "un accord n'est attendu que si l'état est « à toi de jouer »");
  }
  if (e.etat !== "a_toi_de_jouer" && image !== null) {
    refuser(
      ["attenteCouverture"],
      "l'image de la couverture n'est attendue que si l'état est « à toi de jouer »",
    );
  }
  if (e.accordAttendu !== null && image !== null) {
    refuser(["attenteCouverture"], "un accord et une image ne s'attendent pas en même temps");
  }
  const traitees = new Set<string>();
  e.commandesTraitees.forEach((c, i) => {
    if (traitees.has(c.id))
      refuser(["commandesTraitees", i, "id"], `commande traitée en double : ${c.id}`);
    traitees.add(c.id);
    if (c.resultat === "refusee" && c.raison === null) {
      refuser(["commandesTraitees", i, "raison"], "un refus exige une raison");
    }
  });
  if (e.etat === "en_panne" && e.causePanne === null) {
    refuser(["causePanne"], "une panne exige une cause en français");
  }
  if (e.etat === "termine" && e.empreinteLivre === null) {
    refuser(["empreinteLivre"], "« terminé » exige l'empreinte du livre français");
  }
  if (Date.parse(e.misAJourLe) < Date.parse(e.creeLe)) {
    refuser(["misAJourLe"], "la mise à jour ne peut pas précéder la création");
  }
  if (new Set(e.etapes.map((x) => x.nom)).size !== e.etapes.length) {
    refuser(["etapes"], "chaque étape doit apparaître une seule fois");
  }

  const numeros = new Set<number>();
  e.chapitres.forEach((c, i) => {
    if (numeros.has(c.numero))
      refuser(["chapitres", i, "numero"], `numéro de chapitre en double : ${c.numero}`);
    numeros.add(c.numero);
  });

  if (e.accordAttendu) {
    const cles = new Set<string>();
    e.accordAttendu.parties.forEach((p, i) => {
      if (cles.has(p.cle))
        refuser(["accordAttendu", "parties", i, "cle"], `partie en double : ${p.cle}`);
      cles.add(p.cle);
    });
  }

  const idsDefauts = new Set<string>();
  e.defauts.forEach((d, i) => {
    if (idsDefauts.has(d.id)) refuser(["defauts", i, "id"], `défaut en double : ${d.id}`);
    idsDefauts.add(d.id);
    if (d.chapitre !== null && !numeros.has(d.chapitre)) {
      refuser(["defauts", i, "chapitre"], `chapitre inconnu : ${d.chapitre}`);
    }
    if (d.decision === "accepte" && d.raison === undefined) {
      refuser(["defauts", i, "raison"], "un défaut accepté exige une raison");
    }
  });

  const idsSchemas = new Set<string>();
  e.schemas.forEach((s, i) => {
    if (idsSchemas.has(s.id)) refuser(["schemas", i, "id"], `schéma en double : ${s.id}`);
    idsSchemas.add(s.id);
    if (s.etat !== "en_preparation" && s.empreinte === null) {
      refuser(["schemas", i, "empreinte"], "un schéma prêt ou à refaire exige une empreinte");
    }
  });

  const total = e.depense.totalCentimes;
  for (const detail of ["parEtape", "parLangue", "parCompte"] as const) {
    const somme = e.depense[detail].reduce((s, x) => s + x.centimes, 0);
    if (somme !== total) {
      refuser(["depense", detail], `la somme du détail (${somme}) diffère du total (${total})`);
    }
  }
  const cleDetail = { parEtape: "etape", parLangue: "langue", parCompte: "compte" } as const;
  for (const detail of ["parEtape", "parLangue", "parCompte"] as const) {
    const vus = new Set<string>();
    (e.depense[detail] as { centimes: number }[]).forEach((x, i) => {
      const cle = String((x as unknown as Record<string, unknown>)[cleDetail[detail]]);
      if (vus.has(cle)) refuser(["depense", detail, i], `doublon dans le détail : ${cle}`);
      vus.add(cle);
    });
  }
  if (!e.depense.parLangue.some((x) => x.langue === "fr")) {
    refuser(["depense", "parLangue"], "le détail par langue contient toujours « fr »");
  }

  const codes = new Set<string>();
  e.langues.forEach((l, i) => {
    if (codes.has(l.code)) refuser(["langues", i, "code"], `langue en double : ${l.code}`);
    codes.add(l.code);
    const ligne = e.depense.parLangue.find((x) => x.langue === l.code);
    if (ligne === undefined) {
      refuser(
        ["langues", i, "depenseCentimes"],
        "langue absente du détail de la dépense par langue",
      );
    } else if (ligne.centimes !== l.depenseCentimes) {
      refuser(
        ["langues", i, "depenseCentimes"],
        `la dépense de la langue (${l.depenseCentimes}) diffère de sa ligne du détail (${ligne.centimes})`,
      );
    }
    if (l.etat === "pas_commencee") {
      if (l.avancement !== 0) refuser(["langues", i, "avancement"], "pas commencée = avancement 0");
      if (l.empreinteFrancaisTraduit !== null)
        refuser(
          ["langues", i, "empreinteFrancaisTraduit"],
          "pas commencée = aucune empreinte de français traduit",
        );
      if (l.depenseCentimes !== 0)
        refuser(["langues", i, "depenseCentimes"], "pas commencée = dépense nulle");
      return;
    }
    if (e.empreinteLivre === null) {
      refuser(
        ["langues", i, "etat"],
        "une langue ne commence qu'une fois le livre français terminé (empreinteLivre nulle)",
      );
      return;
    }
    if (l.etat === "prete" && l.avancement !== 100) {
      refuser(["langues", i, "avancement"], "prête = avancement 100");
    }
    const src = l.empreinteFrancaisTraduit;
    if (src === null) {
      refuser(
        ["langues", i, "empreinteFrancaisTraduit"],
        `« ${l.etat} » exige une empreinte source`,
      );
    } else if ((l.etat === "a_lire" || l.etat === "prete") && src !== e.empreinteLivre) {
      refuser(
        ["langues", i, "empreinteFrancaisTraduit"],
        `« ${l.etat} » exige que le français traduit soit le français actuel`,
      );
    } else if (l.etat === "a_mettre_a_jour" && src === e.empreinteLivre) {
      refuser(
        ["langues", i, "empreinteFrancaisTraduit"],
        "« à mettre à jour » exige une empreinte source différente de l'actuelle",
      );
    }
  });
});

export type EtatLivre = z.output<typeof etatLivreSchema>;
