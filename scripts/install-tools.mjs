#!/usr/bin/env node
/**
 * Téléchargement/contrôle des binaires externes (docs/03 §3, étape 4).
 * Idempotent : ne retélécharge rien qui soit déjà présent et valide.
 *
 * - epubcheck : jar officiel, requis par le gate du lot 6 (« zéro erreur »).
 * - JRE portable (Temurin) : epubcheck est du Java, et docs/03 §2 exige Java ≥ 11.
 *   Plutôt qu'une installation système (droits admin, PATH), un JRE PORTABLE vit dans
 *   `.tools/jre` — même logique que le jar, une machine nue se reconstruit d'un
 *   `node scripts/install-tools.mjs`. Un Java système ≥ 11 déjà présent est utilisé
 *   en priorité et le téléchargement est alors sauté.
 * - ghostscript / Chromium : contrôlés seulement (installation à la main ou via
 *   pnpm), parce qu'ils ne se réduisent pas à un jar téléchargeable. `mmdc` a quitté
 *   la liste (D-028 §1) : mermaid est rendu par le Chromium Playwright.
 */

import { createWriteStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TOOLS_DIR = join(REPO_ROOT, ".tools");
const EPUBCHECK_VERSION = "5.1.0";
const EPUBCHECK_URL = `https://github.com/w3c/epubcheck/releases/download/v${EPUBCHECK_VERSION}/epubcheck-${EPUBCHECK_VERSION}.zip`;
const EPUBCHECK_DIR = join(TOOLS_DIR, "epubcheck");
const EPUBCHECK_JAR = join(EPUBCHECK_DIR, "epubcheck.jar");

/** JRE portable Temurin 21 (LTS) — l'API Adoptium résout « latest » par plateforme. */
const JRE_DIR = join(TOOLS_DIR, "jre");
const JRE_PLATFORM =
  process.platform === "win32" ? "windows" : process.platform === "darwin" ? "mac" : "linux";
const JRE_URL =
  `https://api.adoptium.net/v3/binary/latest/21/ga/${JRE_PLATFORM}/x64/jre/hotspot/normal/eclipse`;

/** Le binaire java utilisable : celui du JRE portable, sinon celui du système. */
function javaBinary() {
  const portable = join(JRE_DIR, "bin", process.platform === "win32" ? "java.exe" : "java");
  return existsSync(portable) ? portable : "java";
}

let failures = 0;

const log = (message) => process.stdout.write(`  ${message}\n`);

/**
 * Décompresse un zip sans dépendance npm, en essayant les outils du système dans
 * l'ordre de fiabilité. Sur Windows, `tar` peut être celui de Git (GNU tar), qui ne
 * lit pas les zip et interprète `C:\...` comme un hôte distant : PowerShell d'abord.
 * @returns {boolean} vrai si l'extraction a réussi.
 */
function extractZip(zipPath, destination) {
  /** @type {{ command: string, args: string[] }[]} */
  const attempts =
    process.platform === "win32"
      ? [
          {
            command: "powershell",
            args: [
              "-NoProfile",
              "-NonInteractive",
              "-Command",
              `Expand-Archive -LiteralPath '${zipPath}' -DestinationPath '${destination}' -Force`,
            ],
          },
          { command: "unzip", args: ["-o", zipPath, "-d", destination] },
        ]
      : [
          { command: "unzip", args: ["-o", zipPath, "-d", destination] },
          { command: "tar", args: ["-xf", zipPath, "-C", destination] },
        ];

  for (const attempt of attempts) {
    const result = spawnSync(attempt.command, attempt.args, { stdio: "ignore" });
    if (!result.error && result.status === 0) return true;
  }
  return false;
}

async function installEpubcheck() {
  if (existsSync(EPUBCHECK_JAR)) {
    log(`OK    epubcheck déjà présent (${EPUBCHECK_JAR})`);
    return;
  }
  mkdirSync(EPUBCHECK_DIR, { recursive: true });
  const zipPath = join(TOOLS_DIR, `epubcheck-${EPUBCHECK_VERSION}.zip`);

  try {
    log(`...   téléchargement d'epubcheck ${EPUBCHECK_VERSION}`);
    const response = await fetch(EPUBCHECK_URL, { redirect: "follow" });
    if (!response.ok || !response.body) {
      throw new Error(`HTTP ${response.status}`);
    }
    const { Readable } = await import("node:stream");
    const { pipeline } = await import("node:stream/promises");
    await pipeline(Readable.fromWeb(response.body), createWriteStream(zipPath));

    if (!extractZip(zipPath, EPUBCHECK_DIR)) {
      throw new Error("décompression impossible (ni PowerShell/Expand-Archive, ni unzip, ni tar)");
    }

    // L'archive contient un dossier `epubcheck-<version>/` : on remonte le jar.
    const extracted = readdirSync(EPUBCHECK_DIR).find((name) => name.startsWith("epubcheck-"));
    if (extracted) {
      const inner = join(EPUBCHECK_DIR, extracted);
      for (const entry of readdirSync(inner)) {
        renameSync(join(inner, entry), join(EPUBCHECK_DIR, entry));
      }
      rmSync(inner, { recursive: true, force: true });
    }
    rmSync(zipPath, { force: true });

    if (!existsSync(EPUBCHECK_JAR)) throw new Error("jar introuvable après décompression");
    log(`OK    epubcheck installé (${EPUBCHECK_JAR})`);
  } catch (error) {
    failures += 1;
    log(`ATT   epubcheck non installé : ${error.message}`);
    log(`      → télécharger ${EPUBCHECK_URL} et extraire dans ${EPUBCHECK_DIR}`);
    log(`      → ou définir EPUBCHECK_JAR vers un jar existant`);
  }
}

function checkOptional(command, args, usage) {
  // Ligne de commande unique : évite la concaténation d'arguments non échappés
  // que Node déprécie (DEP0190) tout en résolvant les wrappers `.cmd` de Windows.
  const result = spawnSync([command, ...args].join(" "), [], {
    stdio: "ignore",
    shell: true,
  });
  if (result.error || result.status !== 0) {
    log(`ATT   ${command} absent — ${usage}`);
    return false;
  }
  log(`OK    ${command} présent`);
  return true;
}

/** Vrai si `java -version` répond avec une majeure ≥ 11 (docs/03 §2). */
function systemJavaOk() {
  const result = spawnSync("java -version", [], { shell: true, encoding: "utf8" });
  if (result.error || result.status !== 0) return false;
  const sortie = `${result.stdout}${result.stderr}`;
  const major = /version "(\d+)/.exec(sortie)?.[1];
  return major !== undefined && Number(major) >= 11;
}

async function installJre() {
  if (systemJavaOk()) {
    log("OK    java système ≥ 11 présent — JRE portable inutile");
    return;
  }
  if (existsSync(join(JRE_DIR, "bin"))) {
    log(`OK    JRE portable déjà présent (${JRE_DIR})`);
    return;
  }
  const zipPath = join(TOOLS_DIR, "jre-temurin-21.zip");
  try {
    log("...   téléchargement du JRE portable Temurin 21 (~50 Mo)");
    const response = await fetch(JRE_URL, { redirect: "follow" });
    if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
    const { Readable } = await import("node:stream");
    const { pipeline } = await import("node:stream/promises");
    await pipeline(Readable.fromWeb(response.body), createWriteStream(zipPath));

    if (!extractZip(zipPath, TOOLS_DIR)) {
      throw new Error("décompression impossible");
    }
    // L'archive contient `jdk-21.x.y+z-jre/` : renommée en `jre/`, stable pour le code.
    const extracted = readdirSync(TOOLS_DIR).find((name) => /^jdk-.*-jre$/.test(name));
    if (extracted === undefined) throw new Error("dossier JRE introuvable après décompression");
    renameSync(join(TOOLS_DIR, extracted), JRE_DIR);
    rmSync(zipPath, { force: true });
    log(`OK    JRE portable installé (${JRE_DIR})`);
  } catch (error) {
    failures += 1;
    log(`ATT   JRE non installé : ${error.message}`);
    log("      → installer un Java ≥ 11 système, ou télécharger un JRE Temurin dans .tools/jre");
  }
}

mkdirSync(TOOLS_DIR, { recursive: true });
await installEpubcheck();
await installJre();
checkOptional(javaBinary(), ["-version"], "epubcheck (docs/13) — JRE portable ou système");
checkOptional("gs", ["--version"], "post-traitement PDF print (docs/13)");

process.exitCode = failures > 0 ? 1 : 0;
