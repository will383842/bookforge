/**
 * `controlerSchema` : mesure un SVG de schéma DANS UN NAVIGATEUR (Chromium), avec la police
 * embarquée réellement chargée. Trois défauts sont cherchés :
 *  1. deux textes qui se chevauchent ;
 *  2. un texte qui sort de sa boîte (`data-boite`) ou de l'image ;
 *  3. un trait (`data-trait`) qui traverse un texte.
 *
 * Il ne regarde que ce que `dessiner` déclare : un SVG sans `data-id` ne passe pas, il est
 * refusé (« rien à mesurer » n'est jamais « réussi »).
 */

import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Browser } from "playwright";

export interface Probleme {
  type: "chevauchement" | "hors-boite" | "trait-sur-texte" | "illisible";
  detail: string;
}
export interface ResultatControle {
  ok: boolean;
  textesMesures: number;
  problemes: Probleme[];
}

let partage: Promise<Browser> | undefined;

function cheminChromium(): string | undefined {
  const env = process.env["BOOKFORGE_CHROMIUM"];
  if (env !== undefined && env !== "") return env;
  return undefined;
}

/** Repli : un Chromium préinstallé dans PLAYWRIGHT_BROWSERS_PATH, si la version de Playwright diffère. */
function chromiumPreinstalle(): string | undefined {
  const racine = process.env["PLAYWRIGHT_BROWSERS_PATH"];
  if (racine === undefined || racine === "" || !existsSync(racine)) return undefined;
  for (const d of readdirSync(racine).sort().reverse()) {
    const p = join(racine, d, "chrome-linux64", "chrome");
    if (d.startsWith("chromium-") && existsSync(p)) return p;
  }
  return undefined;
}

async function lancerReel(): Promise<Browser> {
  try {
    return await chromium.launch({ headless: true, executablePath: cheminChromium() });
  } catch (erreur) {
    const repli = chromiumPreinstalle();
    if (repli === undefined) throw erreur;
    return chromium.launch({ headless: true, executablePath: repli });
  }
}

let lanceur: () => Promise<Browser> = lancerReel;

/** Pour les tests seulement : un faux lanceur ; `undefined` remet le vrai et oublie le partagé. */
export function utiliserLanceur(faux: (() => Promise<Browser>) | undefined): void {
  lanceur = faux ?? lancerReel;
  partage = undefined;
}

/**
 * Le navigateur partagé. Un navigateur dont le lancement a échoué, ou qui s'est déconnecté (il a
 * planté), est OUBLIÉ : l'essai suivant en relance un au lieu de rejouer la même panne.
 */
export async function navigateur(): Promise<Browser> {
  if (partage === undefined) {
    const lancement: Promise<Browser> = lanceur().then(
      (b) => {
        b.on("disconnected", () => {
          if (partage === lancement) partage = undefined;
        });
        return b;
      },
      (erreur: unknown) => {
        if (partage === lancement) partage = undefined;
        throw erreur;
      },
    );
    partage = lancement;
  }
  return partage;
}

export async function fermerControle(): Promise<void> {
  if (partage === undefined) return;
  const b = await partage.catch(() => undefined);
  partage = undefined;
  await b?.close();
}

/**
 * La police des schémas n'a pas pu être chargée dans le navigateur : la mesure serait fausse.
 * C'est une PANNE de l'outil, pas un défaut du dessin : l'appelant la rejoue, il ne retire
 * jamais un schéma pour elle (PR 61, deuxième passage, point 1).
 */
export class PoliceNonChargeeError extends Error {
  constructor(message = "police des schémas non chargée : mesure impossible") {
    super(message);
    this.name = "PoliceNonChargeeError";
  }
}

interface Mesure {
  policeAbsente?: boolean;
  textes: number;
  problemes: Probleme[];
}

/** Script exécuté DANS la page (Chromium) : texte brut, pour ne dépendre d'aucun type DOM. */
const SCRIPT_MESURE = String.raw`(async () => {
  await document.fonts.ready;
  await Promise.all([400, 600, 700].map((p) => document.fonts.load(p + ' 10px "IBM Plex Sans"', "aé")));
  await document.fonts.ready;
  // Deux images d'attente : la mise en page doit avoir repris la police chargée avant de mesurer.
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const police = [400, 600, 700].every((p) => document.fonts.check(p + ' 10px "IBM Plex Sans"', "aé"));
  const TOL = 0.15;
  const problemes = [];
  if (!police) return { policeAbsente: true, textes: 0, problemes };
  const racine = document.querySelector("svg");
  if (racine === null) return { textes: 0, problemes: [{ type: "illisible", detail: "pas de <svg>" }] };
  const vb = racine.viewBox.baseVal;
  const textes = Array.from(racine.querySelectorAll("text[data-id]"));
  if (textes.length === 0) {
    return { textes: 0, problemes: [{ type: "illisible", detail: "aucun texte déclaré (data-id) : rien à mesurer" }] };
  }
  const boites = textes.map((t) => {
    const r = t.getBBox();
    return { el: t, id: t.getAttribute("data-id") || "?", x: r.x, y: r.y, w: r.width, h: r.height };
  });
  const dans = (t, r) => t.x >= r.x - TOL && t.y >= r.y - TOL && t.x + t.w <= r.x + r.width + TOL && t.y + t.h <= r.y + r.height + TOL;
  for (const t of boites) {
    if (t.w === 0 || t.h === 0) problemes.push({ type: "illisible", detail: "texte « " + t.id + " » sans surface" });
    if (!dans(t, vb)) problemes.push({ type: "hors-boite", detail: "texte « " + t.id + " » hors de l'image" });
    const ref = t.el.getAttribute("data-boite");
    if (ref !== null) {
      const cible = racine.querySelector('[id="' + ref + '"]');
      if (cible === null) problemes.push({ type: "hors-boite", detail: "boîte « " + ref + " » introuvable pour « " + t.id + " »" });
      else if (!dans(t, cible.getBBox())) problemes.push({ type: "hors-boite", detail: "texte « " + t.id + " » sort de sa boîte" });
    }
  }
  for (let i = 0; i < boites.length; i += 1) {
    for (let j = i + 1; j < boites.length; j += 1) {
      const a = boites[i];
      const c = boites[j];
      if (a.x + a.w - TOL > c.x && c.x + c.w - TOL > a.x && a.y + a.h - TOL > c.y && c.y + c.h - TOL > a.y) {
        problemes.push({ type: "chevauchement", detail: "« " + a.id + " » chevauche « " + c.id + " »" });
      }
    }
  }
  for (const l of Array.from(racine.querySelectorAll("[data-trait]"))) {
    const longueur = l.getTotalLength();
    const pas = Math.max(0.1, longueur / 400);
    for (let s = 0; s <= longueur; s += pas) {
      const p = l.getPointAtLength(s);
      const touche = boites.find((t) => p.x > t.x + TOL && p.x < t.x + t.w - TOL && p.y > t.y + TOL && p.y < t.y + t.h - TOL);
      if (touche !== undefined) {
        problemes.push({ type: "trait-sur-texte", detail: "un trait traverse « " + touche.id + " »" });
        break;
      }
    }
  }
  return { textes: textes.length, problemes };
})()`;

export async function controlerSchema(svg: string): Promise<ResultatControle> {
  if (/<script|<foreignObject/i.test(svg)) {
    return {
      ok: false,
      textesMesures: 0,
      problemes: [{ type: "illisible", detail: "script ou foreignObject interdit" }],
    };
  }
  const b = await navigateur();
  const page = await b.newPage();
  try {
    await page.setContent(`<!doctype html><body style="margin:0">${svg}</body>`);
    const mesure = (await page.evaluate(SCRIPT_MESURE)) as Mesure;
    if (mesure.policeAbsente === true) throw new PoliceNonChargeeError();
    return {
      ok: mesure.problemes.length === 0,
      textesMesures: mesure.textes,
      problemes: mesure.problemes,
    };
  } finally {
    await page.close();
  }
}
