/**
 * `livre.yml` relu par un test (tâche 3.1, D-184) : le fichier ne doit jamais perdre ses garde-fous.
 * Lecture TEXTE du YAML (aucune dépendance de plus) : chaque règle est une assertion lisible.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const yml = readFileSync(join(__dirname, "../../.github/workflows/livre.yml"), "utf8");
const lignes = yml.split("\n");
const code = lignes.filter((l) => !l.trim().startsWith("#")).join("\n");

/** Le texte d'une tâche (de `  nom:` jusqu'à la suivante). */
function tache(nom: string): string {
  const debut = lignes.findIndex((l) => l === `  ${nom}:`);
  expect(debut, `tâche ${nom}`).toBeGreaterThan(-1);
  const suite = lignes.slice(debut + 1).findIndex((l) => /^ {2}[a-z-]+:$/.test(l));
  return lignes.slice(debut, suite === -1 ? undefined : debut + 1 + suite).join("\n");
}

/** Le texte d'UNE étape de la tâche `ecrire`, repérée par son nom. */
function etape(nom: string): string {
  const ecrire = tache("ecrire").split("\n");
  const debut = ecrire.findIndex((l) => l.startsWith(`      - name: ${nom}`));
  expect(debut, `étape « ${nom} »`).toBeGreaterThan(-1);
  const suite = ecrire.slice(debut + 1).findIndex((l) => /^ {6}- /.test(l));
  return ecrire.slice(debut, suite === -1 ? undefined : debut + 1 + suite).join("\n");
}

/** Les noms des étapes de `ecrire`, dans l'ordre. */
function ordre(): string[] {
  return [...tache("ecrire").matchAll(/^ {6}- (?:name: (.+)|uses: (\S+))/gm)].map(
    (m) => (m[1] ?? m[2])!,
  );
}

const script = readFileSync(join(__dirname, "../../scripts/ecrire-livre.ts"), "utf8");

/** Le corps d'une fonction du script (de `async function nom` à la suivante). */
function fonction(nom: string): string {
  const debut = script.indexOf(`async function ${nom}(`);
  expect(debut, `fonction ${nom}`).toBeGreaterThan(-1);
  const suite = script.slice(debut + 1).search(/\n(?:async )?function |\nconst mode/);
  return script.slice(debut, suite === -1 ? undefined : debut + 1 + suite);
}

describe("le contrôle du passage est refait par l'exécution en cours (PR 48 second passage, point 4)", () => {
  it("`ecrire` et `relayerMode` appellent `controlerExecution` ; aucune sortie de `preparer` ne porte le passage", () => {
    expect(fonction("ecrire")).toContain("controlerExecution(");
    expect(fonction("relayerMode")).toContain("controlerExecution(");
    expect(code).not.toMatch(/^ +PASSAGE: /m);
    expect(script).not.toMatch(/env\("PASSAGE"\)/);
  });
});

describe("livre.yml", () => {
  it("l'heure de départ est prise à la TOUTE première étape, avant l'extraction du code", () => {
    const noms = ordre();
    expect(noms[0]).toBe("Heure de départ");
    expect(tache("ecrire")).toMatch(/- name: Heure de départ\n {8}id: debut/);
  });

  it("« arrêter » est une étape à part, sans aucun secret ni clé ; elle sauvegarde la pause (3.2-b)", () => {
    const e = etape("Arrêter le livre");
    expect(e).toContain("needs.preparer.outputs.type == 'arreter'");
    expect(e).not.toMatch(/secrets\.|API_KEY|OAUTH/);
    // Depuis 3.2-b, la pause est SAUVEGARDÉE (Release GitHub) : le jeton du workflow, rien d'autre.
    expect(e).toContain("GH_TOKEN: ${{ github.token }}");
    expect(e).toContain("REPRISE: ${{ steps.reprise.outputs.reprise }}");
    expect(e).toContain("scripts/ecrire-livre.ts arreter");
  });

  it("la reprise de la sauvegarde : après les migrations, AVANT toute lecture de la base, sans aucun secret (3.2-b)", () => {
    const noms = ordre();
    const i = noms.indexOf("Reprendre le livre depuis sa sauvegarde");
    expect(i).toBeGreaterThan(noms.indexOf("Appliquer les migrations"));
    for (const apres of [
      "Arrêter le livre",
      "Lire le paiement du livre",
      "Écrire le livre (api)",
      "Écrire le livre (forfait)",
    ]) {
      expect(i, apres).toBeLessThan(noms.indexOf(apres));
    }
    const e = etape("Reprendre le livre depuis sa sauvegarde");
    expect(e).toMatch(/id: reprise/);
    expect(e).not.toMatch(/secrets\.|API_KEY|OAUTH/);
    expect(e).toContain("GH_TOKEN: ${{ github.token }}");
    expect(e).toContain("scripts/ecrire-livre.ts reprendre");
    expect(e).not.toContain("if:");
  });

  it("l'écriture reçoit l'archive restaurée et le commit de départ, par `env:` et sous forme de sortie contrôlée", () => {
    for (const nom of ["Écrire le livre (api)", "Écrire le livre (forfait)"]) {
      const e = etape(nom);
      expect(e).toContain("REPRISE: ${{ steps.reprise.outputs.reprise }}");
      expect(e).toContain("COMMIT_LIVRE: ${{ steps.reprise.outputs.commit_livre }}");
    }
  });

  it("le paiement est lu dans le bref du livre par une étape sans secret, après les migrations et avant toute écriture", () => {
    const noms = ordre();
    const i = noms.indexOf("Lire le paiement du livre");
    expect(i).toBeGreaterThan(noms.indexOf("Appliquer les migrations"));
    expect(i).toBeLessThan(noms.indexOf("Écrire le livre (api)"));
    const e = etape("Lire le paiement du livre");
    expect(e).toContain("needs.preparer.outputs.type != 'arreter'");
    expect(e).toMatch(/id: paiement/);
    expect(e).not.toMatch(/secrets\./);
    expect(e).toContain("scripts/ecrire-livre.ts paiement");
  });

  it("aucune étape d'écriture exécutée : le job ÉCHOUE avec un message fixe, jamais vert sans rien faire", () => {
    const e = etape("Contrôler qu'une écriture a eu lieu");
    expect(e).toContain("steps.ecrire_api.outcome == 'skipped'");
    expect(e).toContain("steps.ecrire_forfait.outcome == 'skipped'");
    expect(e).toContain("needs.preparer.outputs.type != 'arreter'");
    expect(e).toMatch(/exit 1/);
    expect(e).toContain("Aucune étape d'écriture n'a été exécutée");
    const noms = ordre();
    expect(noms.indexOf("Contrôler qu'une écriture a eu lieu")).toBeGreaterThan(
      noms.indexOf("Écrire le livre (forfait)"),
    );
  });

  it("le relais est une étape à part, APRÈS l'écriture, sans aucune clé, commandée par une sortie de l'écriture", () => {
    const noms = ordre();
    const i = noms.indexOf("Relayer le livre");
    expect(i).toBeGreaterThan(noms.indexOf("Écrire le livre (forfait)"));
    const e = etape("Relayer le livre");
    expect(e).not.toMatch(/secrets\.|API_KEY|OAUTH/);
    expect(e).toContain("steps.ecrire_api.outputs.relais");
    expect(e).toContain("steps.ecrire_forfait.outputs.relais");
    expect(e).toContain("scripts/ecrire-livre.ts relayer");
    for (const nom of ["Écrire le livre (api)", "Écrire le livre (forfait)"]) {
      expect(etape(nom)).toMatch(/id: ecrire_(api|forfait)/);
    }
  });

  it("deux entrées seulement : commande et passage", () => {
    const entrees = code.slice(code.indexOf("inputs:"), code.indexOf("concurrency:"));
    const noms = [...entrees.matchAll(/^ {6}([a-z]+):$/gm)].map((m) => m[1]);
    expect(noms).toEqual(["commande", "passage"]);
  });

  it("aucune entrée dans un `run:` (elles passent par `env:`)", () => {
    const blocs = [...code.matchAll(/^ +run: ?(.*)$/gm)].map((m) => m[1] ?? "");
    for (const b of blocs) {
      expect(b).not.toMatch(/\$\{\{/);
    }
    // Aucun bloc `run: |` ne contient d'expression non plus.
    expect(code).not.toMatch(/run: \|\n(?:(?! {0,7}\S).*\n)*?.*\$\{\{/);
  });

  it("la commande n'apparaît jamais dans un `env:` (GitHub les imprime) : seulement run-name et concurrency, par .livre et .id", () => {
    const usages = code
      .split("\n")
      .filter((l) => l.includes("inputs."))
      .map((l) => l.trim());
    for (const l of usages) {
      const dansRunName = l.startsWith("run-name:");
      const dansGroupe = l.startsWith("group: livre-");
      const dansEntrees = /^(commande|passage|description|required|default|type):/.test(l);
      expect(dansRunName || dansGroupe || dansEntrees, `usage inattendu : ${l}`).toBe(true);
    }
    for (const m of code.matchAll(/inputs\.commande\b(?:\)?\.\w+)?/g)) {
      expect(m[0]).toMatch(/^inputs\.commande\)\.(livre|id)$/);
    }
    expect(code).not.toMatch(/^ +COMMANDE:/m);
    expect(code).not.toContain("inputs.passage");
    for (const bloc of code.matchAll(/^ +env:\n((?: {10,}.*\n)+)/gm)) {
      expect(bloc[1]).not.toMatch(/\binputs\b/);
      expect(bloc[1]).not.toMatch(/COMMANDE/);
    }
  });

  it("même file par livre, `queue: max`, sans `cancel-in-progress`", () => {
    expect(code).toMatch(
      /concurrency:\n {2}group: livre-\$\{\{ fromJSON\(inputs\.commande\)\.livre \}\}\n {2}queue: max/,
    );
    expect(code).not.toContain("cancel-in-progress");
  });

  it("le nom du passage ne porte que l'identifiant du livre et celui de la commande", () => {
    const rn = lignes.find((l) => l.startsWith("run-name:"))!;
    expect(rn).toBe(
      "run-name: livre ${{ fromJSON(inputs.commande).livre }} · ${{ fromJSON(inputs.commande).id }}",
    );
  });

  it("aucune permission globale ; chaque tâche a les siennes, minimales", () => {
    expect(code).toMatch(/^permissions: \{\}$/m);
    expect(tache("preparer")).toMatch(/permissions:\n {6}contents: read\n {6}actions: read/);
    // 3.2-b : l'écriture dépose les sauvegardes dans une Release (`contents: write`) ; seule elle.
    expect(tache("ecrire")).toMatch(/permissions:\n {6}contents: write\n {6}actions: write/);
    expect(tache("preparer")).not.toMatch(/contents: write/);
    expect([...code.matchAll(/contents: write/g)]).toHaveLength(1);
  });

  it("toute tâche est limitée à main, et l'écriture lit ses secrets dans l'environnement `livres`", () => {
    for (const nom of ["preparer", "ecrire"]) {
      expect(tache(nom)).toContain("if: github.ref == 'refs/heads/main'");
    }
    expect(tache("ecrire")).toContain("environment: livres");
    expect(tache("ecrire")).toContain("timeout-minutes: 350");
  });

  it("la première tâche n'a aucun secret ; aucun secret au niveau du job ou du workflow", () => {
    expect(tache("preparer")).not.toContain("secrets.");
    const avantJobs = code.slice(0, code.indexOf("\njobs:"));
    expect(avantJobs).not.toContain("secrets.");
    const ecrire = tache("ecrire");
    const avantEtapes = ecrire.slice(0, ecrire.indexOf("steps:"));
    expect(avantEtapes).not.toContain("secrets.");
  });

  it("secrets séparés : « api » reçoit les trois clés, « forfait » seulement le jeton du forfait", () => {
    const api = etape("Écrire le livre (api)");
    const forfait = etape("Écrire le livre (forfait)");
    expect([...api.matchAll(/secrets\.([A-Z0-9_]+)/g)].map((m) => m[1])).toEqual([
      "ANTHROPIC_API_KEY",
      "ANTHROPIC_API_KEY_2",
      "ANTHROPIC_API_KEY_3",
    ]);
    expect([...forfait.matchAll(/secrets\.([A-Z0-9_]+)/g)].map((m) => m[1])).toEqual([
      "CLAUDE_CODE_OAUTH_TOKEN",
    ]);
    expect(api).toContain("steps.paiement.outputs.paiement == 'api'");
    expect(forfait).toContain("steps.paiement.outputs.paiement == 'forfait'");
    // Aucun autre secret nulle part dans le fichier.
    expect(new Set([...code.matchAll(/secrets\.([A-Z0-9_]+)/g)].map((m) => m[1]))).toEqual(
      new Set([
        "ANTHROPIC_API_KEY",
        "ANTHROPIC_API_KEY_2",
        "ANTHROPIC_API_KEY_3",
        "CLAUDE_CODE_OAUTH_TOKEN",
      ]),
    );
  });

  it("toutes les actions sont figées par une empreinte de 40 caractères", () => {
    const usages = [...code.matchAll(/uses: (\S+)/g)].map((m) => m[1]!);
    expect(usages.length).toBeGreaterThan(0);
    for (const u of usages) expect(u).toMatch(/^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/);
  });

  it("le déclenchement est manuel seulement ; rien n'écrit dans GITHUB_ENV ni n'affiche la commande", () => {
    expect(code).toMatch(/^on:\n {2}workflow_dispatch:/m);
    expect(code).not.toMatch(/^ {2}(push|pull_request|schedule):/m);
    expect(code).not.toContain("GITHUB_ENV");
    expect(code).not.toMatch(/echo .*COMMANDE/);
    expect(code).not.toContain("upload-artifact");
  });

  it("l'extraction se fait sur la branche par défaut, l'installation suit le mode complet de gate.yml", () => {
    const ecrire = tache("ecrire");
    for (const marque of [
      "docker compose up -d --wait",
      "scripts/install-tools.mjs",
      "playwright install --with-deps chromium",
      "migrate:deploy",
    ]) {
      expect(ecrire).toContain(marque);
    }
  });
});
