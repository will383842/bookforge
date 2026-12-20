/**
 * Les trois commandes de la lecture. Chaque fonction vérifie en français ce que Will peut
 * corriger (remarque vide, passage répété, dépassement), puis fait valider la commande par
 * `commandeSchema` : ce qui part est exactement ce que le contrat accepte. Aucun envoi ici.
 */
import { commandeSchema, type Commande } from "@bookforge/shared";
import { evaluerSelection, raisonSelection, type Analyse } from "./passage";

export type Preparation = { ok: true; commande: Commande } | { ok: false; raison: string };

const MAX_REMARQUE = 5000;
const MAX_PHRASE = 2000;

interface Entree {
  id: string;
  livre: string;
  numero: number;
  /** Empreinte du chapitre lu à l'écran ; nulle si le chapitre n'a pas été lu. */
  empreinte: string | null;
}

const refus = (raison: string): Preparation => ({ ok: false, raison });
const trop = (n: number): string => `${n} caractère${n > 1 ? "s" : ""} de trop`;

function verifierTexte(valeur: string, max: number, vide: string, nom: string): string | null {
  const t = valeur.trim();
  if (t.length === 0) return vide;
  if (t.length > max) return `${nom} est trop long : ${trop(t.length - max)} (${max} au plus).`;
  return null;
}

function valider(c: unknown): Preparation {
  const r = commandeSchema.safeParse(c);
  return r.success ? { ok: true, commande: r.data } : refus("Cette demande n'est pas valide.");
}

export function preparerCommentaire(
  e: Entree & { texte: string; analyse?: Analyse; selection: string; commentaire: string },
): Preparation {
  if (e.empreinte === null) return refus("Ce chapitre n'est pas encore écrit.");
  const ev = evaluerSelection(e.texte, e.selection, e.analyse);
  const rs = raisonSelection(ev, "un passage");
  if (rs !== null || ev.statut !== "ok") return refus(rs ?? "Sélection invalide.");
  const rt = verifierTexte(
    e.commentaire,
    MAX_REMARQUE,
    "Écris ta remarque avant d'envoyer.",
    "Ta remarque",
  );
  if (rt !== null) return refus(rt);
  return valider({
    version: 1,
    id: e.id,
    livre: e.livre,
    type: "commenter",
    chapitre: e.numero,
    passage: ev.passage,
    commentaire: e.commentaire,
    empreinte: e.empreinte,
  });
}

export function preparerRefaire(e: Entree & { remarque: string }): Preparation {
  if (e.empreinte === null) return refus("Ce chapitre n'est pas encore écrit.");
  const rt = verifierTexte(
    e.remarque,
    MAX_REMARQUE,
    "Explique ce qui ne va pas avant d'envoyer.",
    "Ta remarque",
  );
  if (rt !== null) return refus(rt);
  return valider({
    version: 1,
    id: e.id,
    livre: e.livre,
    type: "refaire_chapitre",
    chapitre: e.numero,
    remarque: e.remarque,
    empreinte: e.empreinte,
  });
}

export function preparerRemplacement(
  e: Entree & { texte: string; analyse?: Analyse; avant: string; apres: string },
): Preparation {
  if (e.empreinte === null) return refus("Ce chapitre n'est pas encore écrit.");
  const ev = evaluerSelection(e.texte, e.avant, e.analyse);
  const rs = raisonSelection(ev, "la phrase à remplacer");
  if (rs !== null || ev.statut !== "ok") return refus(rs ?? "Sélection invalide.");
  const rt = verifierTexte(
    e.apres,
    MAX_PHRASE,
    "Écris la phrase qui doit la remplacer.",
    "La nouvelle phrase",
  );
  if (rt !== null) return refus(rt);
  if (e.apres.trim() === ev.passage) return refus("La nouvelle phrase est identique à l'ancienne.");
  return valider({
    version: 1,
    id: e.id,
    livre: e.livre,
    type: "remplacer_phrase",
    chapitre: e.numero,
    avant: ev.passage,
    apres: e.apres,
    empreinte: e.empreinte,
  });
}
