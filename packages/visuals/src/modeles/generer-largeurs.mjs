// Génère largeurs-police.ts : avances réelles (en 1/1000 em) d'IBM Plex Sans embarquée,
// mesurées dans Chromium. Usage : node src/modeles/generer-largeurs.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";

const poids = [400, 600, 700];
const faces = poids
  .map((p) => {
    const b = readFileSync(
      new URL(`../../fonts/ibm-plex-sans-latin-${p}.woff2`, import.meta.url),
    ).toString("base64");
    return `@font-face{font-family:"P";font-weight:${p};src:url(data:font/woff2;base64,${b}) format("woff2")}`;
  })
  .join("");
const plages = [
  [0x20, 0x7e],
  [0xa0, 0x17f],
  [0x2013, 0x2014],
  [0x2018, 0x201e],
  [0x2022, 0x2022],
  [0x2026, 0x2026],
  [0x20ac, 0x20ac],
  [0x2192, 0x2192],
  [0x2212, 0x2212],
  [0x2713, 0x2713],
];
const navigateur = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROMIUM_PATH,
});
const page = await navigateur.newPage();
await page.setContent(`<style>${faces}</style><p style="font-family:P">x</p>`);
const res = await page.evaluate(
  async ({ poids, plages }) => {
    const sortie = {};
    for (const p of poids) await document.fonts.load(`${p} 1000px P`, "aé");
    const c = document.createElement("canvas").getContext("2d");
    for (const p of poids) {
      c.font = `${p} 1000px P`;
      const t = {};
      for (const [a, b] of plages)
        for (let u = a; u <= b; u++)
          t[u] = Math.round(c.measureText(String.fromCodePoint(u)).width);
      sortie[p] = t;
    }
    return sortie;
  },
  { poids, plages },
);
await navigateur.close();
let out = `/* Fichier GÉNÉRÉ par generer-largeurs.mjs — ne pas modifier à la main.\n * Avances d'IBM Plex Sans (SIL OFL 1.1), en millièmes d'em, mesurées sur les polices embarquées. */\n`;
out += `export const LARGEURS_PLEX: Readonly<Record<400 | 600 | 700, Readonly<Record<number, number>>>> = ${JSON.stringify(res)};\n`;
writeFileSync(new URL("./largeurs-police.ts", import.meta.url), out);
console.log("ok", Object.keys(res[400]).length, res[400][0x61], res[400][0x57]);
