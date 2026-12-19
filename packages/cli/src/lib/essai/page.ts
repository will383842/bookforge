/**
 * Page HTML de l'essai : avant / après côte à côte, avis des juges, questions de lecture.
 * TOUT texte venant d'un fichier ou d'un modèle passe par `echapper` : une balise dans un
 * texte s'affiche, elle ne s'exécute pas.
 */

import type { Controle } from "./controles";

export function echapper(texte: string): string {
  return texte
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export interface AvisJuge {
  juge: string;
  portee: string;
  etat: "fait" | "non fait";
  note?: number;
  resume?: string;
  reproches: { citation: string; explication: string }[];
  raison?: string;
}

export interface PassagePage {
  nom: string;
  place: string;
  idee: string;
  avant: string;
  /** `undefined` = non réécrit (arrêt au plafond). */
  apres: string | undefined;
}

export interface DonneesPage {
  titre: string;
  simule: boolean;
  date: string;
  passages: PassagePage[];
  avis: AvisJuge[];
  controles: Controle[];
  depense: number;
  plafond: number | undefined;
  arret?: string;
  /** Vrai si une partie de la dépense n'est qu'une estimation (pas de mesure). */
  depenseEstimee?: boolean;
  /** Ce qui n'a pas pu être fourni à la réécriture : écrit dans le rapport. */
  limites?: string[];
}

export const QUESTIONS_LECTURE = [
  "De quoi ça parle ?",
  "Qu'as-tu appris ?",
  "Que ferais-tu demain ?",
] as const;

const LIBELLE_ETAT: Record<Controle["etat"], string> = {
  reussi: "réussi",
  echec: "ÉCHEC",
  "non fait": "non fait",
};

export function rendrePage(d: DonneesPage): string {
  const e = echapper;
  const passages = d.passages
    .map(
      (p) => `<section>
<h2>${e(p.nom)}</h2>
<p class="meta">${e(p.place)} — idée : ${e(p.idee)}</p>
<div class="cote">
<div><h3>Avant</h3><pre>${e(p.avant)}</pre></div>
<div><h3>Après</h3>${
        p.apres === undefined
          ? `<p class="nonfait">non fait — passage non réécrit</p>`
          : `<pre>${e(p.apres)}</pre>`
      }</div>
</div>
<h3>Trois questions de lecture</h3>
<ol>${QUESTIONS_LECTURE.map((q) => `<li>${e(q)}</li>`).join("")}</ol>
</section>`,
    )
    .join("\n");

  const avis = d.avis
    .map(
      (a) =>
        `<li><strong>${e(a.juge)}</strong> (${e(a.portee)}) — ${
          a.etat === "non fait"
            ? `<span class="nonfait">non fait</span> ${e(a.raison ?? "")}`
            : `note ${a.note ?? "?"}/10. ${e(a.resume ?? "")}`
        }${
          a.reproches.length === 0
            ? ""
            : `<ul>${a.reproches
                .map((r) => `<li>« ${e(r.citation)} » — ${e(r.explication)}</li>`)
                .join("")}</ul>`
        }</li>`,
    )
    .join("\n");

  const controles = d.controles
    .map(
      (c) =>
        `<li class="${c.etat === "echec" ? "echec" : c.etat === "non fait" ? "nonfait" : ""}">${e(c.nom)} : <strong>${
          d.simule && c.etat === "reussi" ? "simulé, rien n'est prouvé" : LIBELLE_ETAT[c.etat]
        }</strong> — ${e(c.detail)}</li>`,
    )
    .join("\n");

  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Essai — ${e(d.titre)}</title>
<style>
body{font:16px/1.5 system-ui,sans-serif;max-width:70rem;margin:1rem auto;padding:0 1rem;color:#1b1b1b;background:#fff}
.cote{display:grid;grid-template-columns:1fr 1fr;gap:1rem}
@media(max-width:700px){.cote{grid-template-columns:1fr}}
pre{white-space:pre-wrap;font:inherit;background:#f5f5f2;padding:.8rem;border-radius:6px}
.meta{color:#555}.nonfait{color:#8a5a00}.echec{color:#a00000}
.bandeau{background:#fff4d6;padding:.6rem 1rem;border-radius:6px}
</style>
</head>
<body>
<h1>${e(d.titre)}</h1>
<p>Essai du ${e(d.date)}. Dépense ${d.depenseEstimee === false ? "mesurée" : "estimée"} : ${d.depense.toFixed(4)} $${
    d.plafond === undefined ? "" : ` sur un plafond de ${d.plafond.toFixed(2)} $`
  }.</p>
${
  d.simule
    ? `<p class="bandeau">Mode SIMULÉ : aucun modèle n'a été appelé. Le texte « après » est une copie de l'original, et les avis sont fabriqués. Simulé, rien n'est prouvé : cette page ne dit rien de la qualité d'écriture.</p>`
    : ""
}
${
  d.limites === undefined || d.limites.length === 0
    ? ""
    : `<section><h2>Ce qui n'a pas pu être fourni à la réécriture</h2><ul>${d.limites
        .map((l) => `<li>${e(l)}</li>`)
        .join("")}</ul></section>`
}
${d.arret === undefined ? "" : `<p class="bandeau">Arrêt : ${e(d.arret)}</p>`}
${passages}
<section><h2>Avis des juges</h2><ul>${avis}</ul></section>
<section><h2>Contrôles mécaniques</h2><ul>${controles}</ul></section>
</body>
</html>
`;
}
