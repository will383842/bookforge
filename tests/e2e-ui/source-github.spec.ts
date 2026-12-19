/**
 * LA PORTE D'ENTRÉE DE LA CONSOLE (tâche 3.8b) — vérifiée sur la BUILD DE PRODUCTION.
 *
 * Aucun appel réel à GitHub : sans jeton (le test tourne hors Windows, ou sans fichier
 * DPAPI), la source répond « jeton absent » avant tout accès réseau.
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import { connect } from "node:net";
import { expect, test } from "@playwright/test";
import { lireScene } from "./scene";

const scene = lireScene();
const PORT = process.env.BOOKFORGE_E2E_PORT ?? "4782";
const HOTE = `127.0.0.1:${PORT}`;

test.describe("Host et Origin", () => {
  test("un Host étranger reçoit 421, même vers une page publique", async ({ request }) => {
    for (const host of ["evil.test:" + PORT, "localhost:3000", "127.0.0.1"]) {
      const r = await request.get("/", { headers: { host } });
      expect(r.status(), host).toBe(421);
    }
  });

  test("une écriture sans Origin, avec une origine étrangère ou « null » reçoit 403", async ({
    request,
  }) => {
    for (const origin of [undefined, "http://evil.test", "null", "http://localhost:3000"]) {
      const r = await request.post("/", {
        headers: { host: HOTE, ...(origin === undefined ? {} : { origin }) },
        data: "x",
      });
      expect(r.status(), String(origin)).toBe(403);
    }
  });

  test("Sec-Fetch-Site same-site sur /lecture : 403", async ({ request }) => {
    const r = await request.get("/lecture?livre=ex-termine&nature=couverture&cle=x", {
      headers: { "sec-fetch-site": "same-site", "sec-fetch-mode": "cors" },
    });
    expect(r.status()).toBe(403);
  });

  test("/lecture sans jeton : refus propre, en-têtes de sécurité, aucune CSP de page", async ({
    request,
  }) => {
    const r = await request.get("/lecture?livre=ex-termine&nature=couverture&cle=x");
    expect(r.status()).toBe(502);
    expect(r.headers()["x-content-type-options"]).toBe("nosniff");
    expect(r.headers()["cache-control"]).toBe("no-store");
    expect(r.headers()["cross-origin-resource-policy"]).toBe("same-origin");
    expect(await r.text()).not.toMatch(/github_pat_|Bearer|api\.github\.com/);
    const refus = await request.get("/lecture?livre=../x&nature=couverture&cle=x");
    expect(refus.status()).toBe(400);
  });
});

test.describe("en-têtes et CSP des pages", () => {
  test("les pages portent les quatre en-têtes et une CSP à nonce, sans violation", async ({
    page,
  }) => {
    const violations: string[] = [];
    page.on("console", (m) => {
      if (/Content Security Policy|Refused to/i.test(m.text())) violations.push(m.text());
    });
    page.on("pageerror", (e) => violations.push(e.message));
    const reponse = await page.goto(`/livre/${scene.bookId}`);
    const h = reponse!.headers();
    expect(h["x-content-type-options"]).toBe("nosniff");
    expect(h["referrer-policy"]).toBe("same-origin");
    expect(h["cross-origin-resource-policy"]).toBe("same-origin");
    expect(h["x-frame-options"]).toBe("SAMEORIGIN");
    const csp = h["content-security-policy"] ?? "";
    expect(csp).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic'/);
    expect(csp).not.toContain("unsafe-eval");
    expect(csp).toContain("frame-ancestors 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(h["access-control-allow-origin"]).toBeUndefined();
    // La page s'hydrate (un nonce absent des scripts casserait toute l'interface).
    await page.waitForLoadState("networkidle");
    expect(violations).toEqual([]);
  });
});

test.describe("le réseau local", () => {
  test("la console n'écoute pas sur les autres interfaces", async () => {
    const externes = Object.values(networkInterfaces())
      .flat()
      .filter((i) => i !== undefined && i.family === "IPv4" && !i.internal)
      .map((i) => i!.address);
    test.skip(externes.length === 0, "aucune interface hors boucle locale sur cette machine");
    for (const ip of externes) {
      const joignable = await new Promise<boolean>((fin) => {
        const s = connect({ host: ip, port: Number(PORT), timeout: 3000 });
        s.on("connect", () => {
          s.destroy();
          fin(true);
        });
        s.on("error", () => fin(false));
        s.on("timeout", () => {
          s.destroy();
          fin(false);
        });
      });
      expect(joignable, ip).toBe(false);
    }
  });
});

test.describe("la build du navigateur", () => {
  test("`.next/static` ne contient ni jeton, ni API GitHub, ni dossier du jeton", () => {
    const racine = join(process.cwd(), "apps", "studio", ".next", "static");
    const lire = (d: string): string[] =>
      readdirSync(d).flatMap((n) => {
        const p = join(d, n);
        return statSync(p).isDirectory() ? lire(p) : [p];
      });
    const fichiers = lire(racine);
    expect(fichiers.length).toBeGreaterThan(0);
    for (const f of fichiers) {
      if (!/\.(js|css|html|json|map|txt)$/.test(f)) continue;
      const t = readFileSync(f, "utf8");
      for (const interdit of ["github_pat_", "api.github.com", "BookForge-Console"]) {
        expect(t.includes(interdit), `${f} contient ${interdit}`).toBe(false);
      }
    }
  });
});

test.describe("le plafond de corps du proxy", () => {
  test("une image de 12 Mo arrive entière au serveur malgré le proxy", async ({ page }) => {
    // PNG minimal (signature + IHDR 100 × 100) suivi de 12 Mo d'octets : le serveur doit
    // la LIRE jusqu'au bout et la refuser pour ses dimensions, pas la couper à 10 Mo.
    const entete = Buffer.alloc(33);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(entete, 0);
    entete.writeUInt32BE(13, 8);
    entete.write("IHDR", 12, "ascii");
    entete.writeUInt32BE(100, 16);
    entete.writeUInt32BE(100, 20);
    entete[24] = 8;
    entete[25] = 2;
    const png = Buffer.concat([entete, Buffer.alloc(12 * 1024 * 1024, 7)]);

    await page.goto(`/livre/${scene.bookId}/couverture`);
    await page.getByTestId("champ-fond").setInputFiles({
      name: "gros.png",
      mimeType: "image/png",
      buffer: png,
    });
    await page.getByTestId("bouton-importer-fond").click();
    const erreur = page.getByTestId("erreur-import-fond");
    await expect(erreur).toBeVisible({ timeout: 30_000 });
    const texte = (await erreur.textContent()) ?? "";
    expect(texte).not.toMatch(/trop lourd|illisible|unexpected response/i);
  });
});
