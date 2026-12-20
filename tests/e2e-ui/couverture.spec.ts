/**
 * L'onglet Couverture d'un livre de la console (tâche 3.8g), sur les exemples partagés.
 * Serveur propre, source factice, dossier de console jetable (voir `schemas.spec.ts`).
 * Les images sont FABRIQUÉES ici : aucune vraie couverture.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { deflateSync } from "node:zlib";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { DEMANDE_EXEMPLE } from "../../apps/studio/src/lib/couverture-console/exemples-ecran";
import { faussePng, fauxJpeg } from "../../apps/studio/src/lib/couverture-console/images-test";

const RACINE = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PORT = process.env.BOOKFORGE_E2E_PORT_COUVERTURE ?? "4801";
const URL_BASE = `http://127.0.0.1:${PORT}`;
const PAGE = `${URL_BASE}/livre/ex-termine/couverture`;

/** CRC-32 des blocs PNG (écrit ici : aucune dépendance). */
function crc32(octets: Buffer): number {
  let c = 0xffffffff;
  for (const o of octets) {
    c ^= o;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return (c ^ 0xffffffff) >>> 0;
}

function bloc(type: string, donnees: Buffer): Buffer {
  const t = Buffer.concat([Buffer.from(type, "ascii"), donnees]);
  const tete = Buffer.alloc(4);
  tete.writeUInt32BE(donnees.length);
  const fin = Buffer.alloc(4);
  fin.writeUInt32BE(crc32(t));
  return Buffer.concat([tete, t, fin]);
}

/** Un VRAI PNG décodable par le navigateur : moitié gauche rouge, moitié droite bleue. */
function pngDeuxMoities(largeur: number, hauteur: number, poids = 0): Buffer {
  const ligne = Buffer.alloc(1 + largeur * 3);
  for (let x = 0; x < largeur; x++) {
    const o = 1 + x * 3;
    if (x < largeur / 2) ligne[o] = 255;
    else ligne[o + 2] = 255;
  }
  const brut = Buffer.concat(Array.from({ length: hauteur }, () => ligne));
  const entete = Buffer.alloc(13);
  entete.writeUInt32BE(largeur, 0);
  entete.writeUInt32BE(hauteur, 4);
  entete[8] = 8; // profondeur
  entete[9] = 2; // couleur vraie
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    bloc("IHDR", entete),
    bloc("IDAT", deflateSync(brut)),
    // Bloc de texte ignoré par les lecteurs : alourdit le fichier sans l'abîmer.
    ...(poids > 0
      ? [bloc("tEXt", Buffer.concat([Buffer.from("poids\0"), Buffer.alloc(poids)]))]
      : []),
    bloc("IEND", Buffer.alloc(0)),
  ]);
}

let serveur: ChildProcess | undefined;
let dossier = "";

test.beforeAll(async () => {
  dossier = mkdtempSync(join(tmpdir(), "bf-e2e-couv-"));
  serveur = spawn(
    "pnpm",
    [
      "--filter",
      "@bookforge/studio",
      "exec",
      "next",
      "start",
      "--port",
      PORT,
      "--hostname",
      "127.0.0.1",
    ],
    {
      cwd: RACINE,
      stdio: "ignore",
      shell: process.platform === "win32",
      env: {
        ...process.env,
        BOOKFORGE_CONSOLE_SOURCE: "exemples",
        BOOKFORGE_E2E: "1",
        BOOKFORGE_CONSOLE_DIR: dossier,
        DATABASE_URL: "postgresql://x:x@127.0.0.1:1/x",
        REDIS_URL: "redis://127.0.0.1:1",
      },
    },
  );
  const fin = Date.now() + 90_000;
  for (;;) {
    try {
      if ((await fetch(URL_BASE)).status > 0) break;
    } catch {
      // le serveur démarre encore
    }
    if (Date.now() > fin) throw new Error("Le serveur de la couverture n'a pas démarré.");
    await new Promise((r) => setTimeout(r, 500));
  }
});

test.afterAll(() => {
  serveur?.kill();
  if (dossier !== "")
    rmSync(dossier, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

function surveillerConsole(page: Page): string[] {
  const erreurs: string[] = [];
  page.on("pageerror", (e) => erreurs.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") erreurs.push(`console: ${m.text()}`);
  });
  return erreurs;
}

async function deposer(page: Page, nom: string, mimeType: string, buffer: Buffer): Promise<void> {
  await page.getByTestId("champ-image").setInputFiles({ name: nom, mimeType, buffer });
  await page.getByTestId("deposer-image").click();
}

test("la page répond pour un livre de la console, avec ses trois blocs", async ({ page }) => {
  const reponse = await page.goto(PAGE);
  expect(reponse?.status(), "le gabarit de livre doit savoir lire un livre de la console").toBe(
    200,
  );
  await expect(page.getByTestId("bloc-demande")).toBeVisible();
  await expect(page.getByTestId("bloc-depot")).toBeVisible();
  await expect(page.getByTestId("bloc-vues")).toBeVisible();
});

test("la demande se copie exactement, dimensions comprises", async ({ page, context }) => {
  const erreurs = surveillerConsole(page);
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: URL_BASE });
  await page.goto(PAGE);
  await expect(page.getByTestId("cotes-demandees")).toContainText("3900 × 2850 px");
  await page.getByTestId("copier-demande").click();
  await expect(page.getByRole("status").filter({ hasText: "Demande copiée." })).toBeVisible();
  const copie = await page.evaluate(() => navigator.clipboard.readText());
  expect(copie).toBe(DEMANDE_EXEMPLE);
  expect(erreurs).toEqual([]);
});

test("un faux PNG est refusé sur ses premiers octets, avec la raison", async ({ page }) => {
  await page.goto(PAGE);
  await deposer(
    page,
    "couverture.png",
    "image/png",
    Buffer.from("<html>pas une image</html>".repeat(40)),
  );
  await expect(page.getByTestId("image-refusee")).toContainText("ni un JPEG ni un PNG");
  await expect(page.getByTestId("image-gardee")).toHaveCount(0);
});

test("image trop petite : cotes et minimum dits", async ({ page }) => {
  await page.goto(PAGE);
  await deposer(page, "petite.png", "image/png", faussePng(800, 600));
  await expect(page.getByTestId("image-refusee")).toContainText("800 px de large, minimum 1200 px");
});

test("mauvaise proportion : cotes reçues et attendues", async ({ page }) => {
  await page.goto(PAGE);
  await deposer(page, "carre.jpg", "image/jpeg", fauxJpeg(3900, 3900));
  const refus = page.getByTestId("image-refusee");
  await expect(refus).toContainText("3900 × 3900");
  await expect(refus).toContainText("3900 × 2850");
});

test("12 Mo acceptés : gardée sur ce PC, vues à jour SANS recharger la page", async ({ page }) => {
  const erreurs = surveillerConsole(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(PAGE);
  // Avant le dépôt : c'est l'image du livre qui est montrée.
  await expect(page.getByTestId("image-face")).toBeVisible();
  // Un vrai PNG de plus de 12 Mo : il doit se décoder, pas seulement passer le contrôle.
  await deposer(page, "couverture.png", "image/png", pngDeuxMoities(3900, 2850, 12 * 1024 * 1024));
  await expect(page.getByTestId("image-gardee")).toContainText(
    "Image gardée sur ce PC. L'envoi au livre n'est pas encore branché.",
  );
  await expect(page.getByTestId("image-gardee")).toContainText("Proportions conformes");
  // Sans recharger : la vue face montre l'image déposée, l'écran dit laquelle.
  await expect(page.getByTestId("image-face-approx")).toBeVisible();
  await expect(page.getByTestId("legende-vues")).toContainText("celle que tu as déposée");
  await page.getByTestId("vue-depliee").click();
  await expect(page.getByTestId("image-depliee")).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("couverture-1280.png") });
  expect(erreurs.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});

test("la face montre la bonne moitié (droite) de l'image déposée, sans recharger", async ({
  page,
}) => {
  await page.goto(PAGE);
  // 1 300 × 950 : mêmes proportions que 3 900 × 2 850, assez large, et vraiment décodable.
  await deposer(page, "deux-moities.png", "image/png", pngDeuxMoities(1300, 950));
  await expect(page.getByTestId("image-gardee")).toBeVisible();
  const boite = page.getByTestId("boite-face-approx");
  await expect(boite).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (document.querySelector('[data-testid="image-face-approx"]') as HTMLImageElement)
            .complete,
      ),
    )
    .toBe(true);
  const couleurs = await page.evaluate(async () => {
    const cadre = (
      document.querySelector('[data-testid="boite-face-approx"]') as HTMLElement
    ).getBoundingClientRect();
    const img = document.querySelector('[data-testid="image-face-approx"]') as HTMLImageElement;
    const r = img.getBoundingClientRect();
    const toile = document.createElement("canvas");
    toile.width = img.naturalWidth;
    toile.height = img.naturalHeight;
    const ctx = toile.getContext("2d")!;
    ctx.drawImage(img, 0, 0);
    const lire = (x: number): number[] => {
      const px = Math.min(
        img.naturalWidth - 1,
        Math.max(0, Math.round(((x - r.left) / r.width) * img.naturalWidth)),
      );
      const py = Math.round(img.naturalHeight / 2);
      return Array.from(ctx.getImageData(px, py, 1, 1).data.slice(0, 3));
    };
    return {
      gauche: lire(cadre.left + 2),
      centre: lire(cadre.left + cadre.width / 2),
      droite: lire(cadre.right - 2),
    };
  });
  // Toute la boîte visible est dans la moitié bleue.
  for (const c of [couleurs.gauche, couleurs.centre, couleurs.droite]) {
    expect(c[0], `rouge de ${c}`).toBeLessThan(40);
    expect(c[2], `bleu de ${c}`).toBeGreaterThan(215);
  }
  // Et la vue dépliée montre l'image entière (les deux moitiés).
  await page.getByTestId("vue-depliee").click();
  await expect(page.getByTestId("image-depliee")).toBeVisible();
  const largeurs = await page
    .getByTestId("image-depliee")
    .evaluate((n) => (n as HTMLImageElement).naturalWidth);
  expect(largeurs).toBe(1300);
});

test("une nouvelle image déposée remplace la précédente dans toutes les vues", async ({ page }) => {
  await page.goto(PAGE);
  const adresse = async (): Promise<string> =>
    (await page.getByTestId("image-face-approx").getAttribute("src")) ?? "";
  const avant = await adresse();
  await deposer(page, "autre.png", "image/png", pngDeuxMoities(1300, 950));
  await expect(page.getByTestId("image-gardee")).toBeVisible();
  // Image identique : même version ; une autre image change l'adresse.
  expect(await adresse()).toBe(avant);
  await deposer(page, "encore.png", "image/png", pngDeuxMoities(1300, 949));
  await expect.poll(adresse).not.toBe(avant);
});

test("dépôt refusé pour un fichier trop lourd, sans le lire", async ({ page }) => {
  await page.goto(PAGE);
  await deposer(page, "enorme.png", "image/png", faussePng(3900, 2850, 41 * 1024 * 1024));
  await expect(page.getByTestId("image-refusee")).toContainText("trop lourde");
});

test("vues au clavier : les onglets se suivent à Tab et s'activent à Entrée", async ({ page }) => {
  await page.goto(PAGE);
  await page.getByTestId("vue-face").focus();
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("vue-depliee")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("vue-depliee")).toHaveAttribute("aria-selected", "true");
});

test("390 px : aucun défilement horizontal", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto(PAGE);
  await expect(page.getByTestId("bloc-demande")).toBeVisible();
  const ecart = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(ecart).toBeLessThanOrEqual(0);
  await page.screenshot({ path: test.info().outputPath("couverture-390.png") });
});

test("livre sans demande : message simple", async ({ page }) => {
  await page.goto(`${URL_BASE}/livre/ex-brouillon/couverture`);
  await expect(page.getByText("La demande n'est pas encore écrite")).toBeVisible();
});
