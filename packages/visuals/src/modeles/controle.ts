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

/** Repli : un Chromium préinstallé dans /opt/pw-browsers, si la version de Playwright diffère. */
function chromiumPreinstalle(): string | undefined {
  const racine = "/opt/pw-browsers";
  if (!existsSync(racine)) return undefined;
  for (const d of readdirSync(racine).sort().reverse()) {
    const p = join(racine, d, "chrome-linux64", "chrome");
    if (d.startsWith("chromium-") && existsSync(p)) return p;
  }
  return undefined;
}

async function navigateur(): Promise<Browser> {
  partage ??= (async () => {
    try {
      return await chromium.launch({ headless: true, executablePath: cheminChromium() });
    } catch (erreur) {
      const repli = chromiumPreinstalle();
      if (repli === undefined) throw erreur;
      return chromium.launch({ headless: true, executablePath: repli });
    }
  })();
  return partage;
}

export async function fermerControle(): Promise<void> {
  if (partage === undefined) return;
  const b = await partage;
  partage = undefined;
  await b.close();
}

interface Mesure {
  textes: number;
  problemes: Probleme[];
}

export async function controlerSchema(svg: string): Promise<ResultatControle> {
  if (/<script|<foreignObject/i.test(svg)) {
    return { ok: false, textesMesures: 0, problemes: [{ type: "illisible", detail: "script ou foreignObject interdit" }] };
  }
  const b = await navigateur();
  const page = await b.newPage();
  try {
    await page.setContent(`<!doctype html><body style="margin:0">${svg}</body>`);
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all([400, 600, 700].map((p) => document.fonts.load(`${p} 10px "IBM Plex Sans"`, "aé")));
    });
    const mesure: Mesure = await page.evaluate(() => {
      const TOL = 0.15;
      const problemes: { type: "chevauchement" | "hors-boite" | "trait-sur-texte" | "illisible"; detail: string }[] = [];
      const racine = document.querySelector("svg");
      if (racine === null) return { textes: 0, problemes: [{ type: "illisible" as const, detail: "pas de <svg>" }] };
      const vb = racine.viewBox.baseVal;
      const textes = [...racine.querySelectorAll<SVGTextElement>("text[data-id]")];
      if (textes.length === 0) {
        return { textes: 0, problemes: [{ type: "illisible" as const, detail: "aucun texte déclaré (data-id) : rien à mesurer" }] };
      }
      const boites = textes.map((t) => {
        const r = t.getBBox();
        // getBBox est dans le repère du texte ; on n'utilise aucune transformation ici.
        return { el: t, id: t.getAttribute("data-id") ?? "?", x: r.x, y: r.y, w: r.width, h: r.height };
      });
      for (const t of boites) {
        if (t.w === 0 || t.h === 0) {
          problemes.push({ type: "illisible", detail: `texte « ${t.id} » sans surface` });
        }
        if (t.x < vb.x - TOL || t.y < vb.y - TOL || t.x + t.w > vb.x + vb.width + TOL || t.y + t.h > vb.y + vb.height + TOL) {
          problemes.push({ type: "hors-boite", detail: `texte « ${t.id} » hors de l'image` });
        }
        const ref = t.el.getAttribute("data-boite");
        if (ref !== null) {
          const cible = racine.querySelector<SVGGraphicsElement>(`[id="${ref}"]`);
          if (cible === null) {
            problemes.push({ type: "hors-boite", detail: `boîte « ${ref} » introuvable pour « ${t.id} »` });
          } else {
            const r = cible.getBBox();
            if (t.x < r.x - TOL || t.y < r.y - TOL || t.x + t.w > r.x + r.width + TOL || t.y + t.h > r.y + r.height + TOL) {
              problemes.push({ type: "hors-boite", detail: `texte « ${t.id} » sort de sa boîte` });
            }
          }
        }
      }
      for (let i = 0; i < boites.length; i += 1) {
        for (let j = i + 1; j < boites.length; j += 1) {
          const a = boites[i];
          const c = boites[j];
          if (a === undefined || c === undefined) continue;
          if (a.x + a.w - TOL > c.x && c.x + c.w - TOL > a.x && a.y + a.h - TOL > c.y && c.y + c.h - TOL > a.y) {
            problemes.push({ type: "chevauchement", detail: `« ${a.id} » chevauche « ${c.id} »` });
          }
        }
      }
      for (const l of racine.querySelectorAll<SVGGeometryElement>("[data-trait]")) {
        const longueur = l.getTotalLength();
        const pas = Math.max(0.1, longueur / 400);
        for (let s = 0; s <= longueur; s += pas) {
          const p = l.getPointAtLength(s);
          const touche = boites.find((t) => p.x > t.x + TOL && p.x < t.x + t.w - TOL && p.y > t.y + TOL && p.y < t.y + t.h - TOL);
          if (touche !== undefined) {
            problemes.push({ type: "trait-sur-texte", detail: `un trait traverse « ${touche.id} »` });
            break;
          }
        }
      }
      return { textes: textes.length, problemes };
    });
    return { ok: mesure.problemes.length === 0, textesMesures: mesure.textes, problemes: mesure.problemes };
  } finally {
    await page.close();
  }
}
