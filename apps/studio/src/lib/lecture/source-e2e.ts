/**
 * Source FACTICE pour les tests d'interface de Lire (3.8f). Deux livres, en mémoire, aucun
 * réseau, aucun jeton. Elle n'existe que pour un serveur de test dédié : `creerSourceE2E`
 * refuse de se construire en production sauf si `BOOKFORGE_E2E=1` (même règle que celle de
 * `BOOKFORGE_CONSOLE_SOURCE=exemples` de 3.8e). Choisie par `BOOKFORGE_CONSOLE_EXEMPLES=lire`.
 */
import { createHash } from "node:crypto";
import { commandeSchema, etatLivreSchema, type EtatLivre } from "@bookforge/shared";
import type { RefContenu, Resultat, ResultatEnvoi, SourceLivres } from "../source/types";

const LUE = "2026-01-12T16:30:00.000Z";
const sha = (t: string): string => createHash("sha256").update(t, "utf8").digest("hex");

export const TEXTES_E2E: Record<string, string> = {
  "0": [
    "Bienvenue au potager.",
    "Un paragraphe avec du **gras** et un [lien sûr](https://exemple.fr/guide) à suivre.",
    "Le {{lexique:paillis}} protège le sol.",
    "Un paragraphe écrit\nsur deux lignes de source.",
    "Arrose le soir. Il fait chaud.",
    "Rappel : Arrose le soir. Toujours.",
  ].join("\n\n"),
  "1": [
    "« C’est l’été\u00a0! » dit-il, là où l’été éclôt.",
    "<script>window.__pirate = 1</script> <b>texte hostile</b> <img src=x onerror=alert(1)>",
    "Dernier paragraphe, simple et unique.",
  ].join("\n\n"),
  "2": "Conclusion : un potager se soigne un peu chaque jour.",
};

const chap = (
  numero: number,
  titre: string,
  etat: EtatLivre["chapitres"][number]["etat"],
  texte: string | null,
): EtatLivre["chapitres"][number] => ({
  numero,
  titre,
  etat,
  empreinte: texte === null ? null : sha(texte),
  mots: texte === null ? 0 : texte.split(/\s+/).length,
  chemin: texte === null ? null : `chapitres/${String(numero).padStart(2, "0")}.md`,
});

const commun = {
  version: 1 as const,
  auteur: { nom: "Camille Exemple", versionFiche: 1 },
  type: "guide pratique",
  style: "style de démonstration",
  creeLe: "2026-01-10T09:00:00Z",
  misAJourLe: "2026-01-12T16:30:00Z",
  longueurVisee: 40000,
  formatPapier: "13,34 x 20,32 cm",
  controles: [],
  schemas: [],
  couverture: null,
  fichiersPublies: [],
  commandesTraitees: [],
  causePanne: null,
  derniereNouvelle: null,
  ficheAmazon: null,
  demandeImage: null,
  defauts: [],
  langues: [],
  accordAttendu: null,
  empreinteLivre: null,
};

const zero = {
  totalCentimes: 0,
  plafondCentimes: 6000,
  parEtape: [],
  parLangue: [{ langue: "fr", centimes: 0 }],
  parCompte: [],
};
const etapes = (faites: number): EtatLivre["etapes"] =>
  (
    ["cadrage", "plan", "ecriture", "relecture", "schemas", "couverture", "fabrication"] as const
  ).map((nom, i) => ({ nom, etat: i < faites ? "fait" : "a_faire" }));

function livres(): EtatLivre[] {
  return [
    etatLivreSchema.parse({
      ...commun,
      id: "ex-termine",
      titre: "Tenir un petit potager",
      sousTitre: null,
      etat: "termine",
      empreinteLivre: sha("livre"),
      phraseEtat: "Prêt pour Amazon.",
      etapes: etapes(7),
      chapitres: [
        chap(0, "Introduction", "pret", TEXTES_E2E["0"] ?? ""),
        chap(1, "Accents et texte hostile", "pret", TEXTES_E2E["1"] ?? ""),
        chap(2, "Conclusion", "pret", TEXTES_E2E["2"] ?? ""),
      ],
      depense: zero,
    }),
    etatLivreSchema.parse({
      ...commun,
      id: "ex-en-cours",
      titre: "Ranger sans effort",
      sousTitre: null,
      etat: "en_cours",
      phraseEtat: "L'équipe écrit les chapitres. Rien à faire.",
      etapes: etapes(2),
      chapitres: [
        chap(0, "Introduction", "pret", TEXTES_E2E["2"] ?? ""),
        chap(1, "Trier", "a_ecrire", null),
      ],
      depense: zero,
    }),
  ];
}

const introuvable = (): { ok: false; code: "introuvable"; message: string } => ({
  ok: false,
  code: "introuvable",
  message: "Introuvable sur GitHub.",
});

export function creerSourceE2E(env: NodeJS.ProcessEnv = process.env): SourceLivres {
  if (env.NODE_ENV === "production" && env.BOOKFORGE_E2E !== "1") {
    throw new Error("La source factice est refusée en production.");
  }
  const etats = livres();
  // « ex-cache » : le même livre, servi comme une copie ancienne (GitHub injoignable).
  const [premier] = etats;
  if (premier !== undefined) etats.push(etatLivreSchema.parse({ ...premier, id: "ex-cache" }));
  const recues = new Map<string, ResultatEnvoi>();
  const ok = <T>(valeur: T, depuisCache = false): Resultat<T> => ({
    ok: true,
    valeur,
    lueLe: LUE,
    depuisCache,
  });
  const non = async (): Promise<never> => {
    throw new Error("non utilisé par ces tests");
  };
  return {
    listerLivres: async () => ok(etats),
    lireLivre: async (livre) => {
      const e = etats.find((x) => x.id === livre);
      return e === undefined ? introuvable() : ok(e, livre === "ex-cache");
    },
    lireTexte: async (livre: string, ref: RefContenu) => {
      const e = etats.find((x) => x.id === livre);
      const c = e?.chapitres.find((x) => String(x.numero) === ref.cle);
      const texte =
        livre === "ex-termine" || livre === "ex-cache" ? TEXTES_E2E[ref.cle] : undefined;
      if (ref.nature !== "chapitre" || c === undefined || texte === undefined) return introuvable();
      return ok({ texte, empreinte: sha(texte) }, livre === "ex-cache");
    },
    ouvrirFichier: non,
    envoyer: async (brut) => {
      const r = commandeSchema.safeParse(brut);
      if (!r.success) return { statut: "refusee", raison: "Commande invalide." };
      const connue = recues.get(r.data.id);
      if (connue !== undefined) return { ...connue, statut: "deja_envoyee" } as ResultatEnvoi;
      const c = r.data;
      if ("empreinte" in c && "chapitre" in c) {
        const e = etats.find((x) => x.id === c.livre);
        const ch = e?.chapitres.find((x) => x.numero === c.chapitre);
        if (ch?.empreinte !== c.empreinte) {
          return {
            statut: "refusee",
            raison: "Le texte a changé depuis ta lecture : relis-le puis recommence.",
          };
        }
      }
      const envoi: ResultatEnvoi = { statut: "envoyee", id: c.id };
      recues.set(c.id, envoi);
      return envoi;
    },
    renvoyer: non,
    verifierEnvoi: async (id) =>
      recues.get(id) ?? { statut: "refusee", raison: "Aucune commande de ce nom." },
    testerConnexion: async () => ok({ expireLe: null }),
  };
}
