import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { javaBinary, racineDuDepot } from "./outils";

/** Un faux dépôt : `pnpm-workspace.yaml` marque la racine, rien d'autre n'est nécessaire. */
function fauxDepot(): string {
  const racine = mkdtempSync(join(tmpdir(), "bookforge-outils-"));
  writeFileSync(join(racine, "pnpm-workspace.yaml"), "packages:\n  - packages/*\n");
  return racine;
}

function poserJrePortable(racine: string, binaire: string): void {
  const bin = join(racine, ".tools", "jre", "bin");
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, binaire), "");
}

describe("racineDuDepot", () => {
  it("trouve la racine depuis un sous-dossier profond", () => {
    const racine = fauxDepot();
    const profond = join(racine, "packages", "shared", "src", "pivot");
    mkdirSync(profond, { recursive: true });
    expect(racineDuDepot(profond)).toBe(racine);
  });

  it("rend `undefined` hors de tout dépôt, plutôt que de deviner", () => {
    // Un dossier temporaire nu : pas de `pnpm-workspace.yaml` au-dessus. Rendre un chemin
    // plausible ici ferait chercher un JRE dans un dossier qui n'est pas le nôtre.
    expect(racineDuDepot(mkdtempSync(join(tmpdir(), "bookforge-hors-depot-")))).toBeUndefined();
  });
});

describe("javaBinary", () => {
  it("préfère le JRE portable du dépôt au `java` du PATH", () => {
    const racine = fauxDepot();
    poserJrePortable(racine, "java");
    expect(javaBinary(racine, "linux")).toBe(join(racine, ".tools", "jre", "bin", "java"));
  });

  it("cherche `java.exe` sur Windows", () => {
    const racine = fauxDepot();
    poserJrePortable(racine, "java.exe");
    expect(javaBinary(racine, "win32")).toBe(join(racine, ".tools", "jre", "bin", "java.exe"));
  });

  it("retombe sur le PATH quand le dépôt n'a posé aucun JRE", () => {
    expect(javaBinary(fauxDepot(), "linux")).toBe("java");
  });

  it("retombe sur le PATH quand la racine est introuvable", () => {
    expect(javaBinary(undefined, "linux")).toBe("java");
  });

  /**
   * Le nom du binaire dépend de la PLATEFORME, pas de celle qui exécute le test : un JRE
   * `java.exe` posé sur un disque lu depuis Linux ne doit pas être annoncé comme trouvé.
   */
  it("ne confond pas `java` et `java.exe` d'une plateforme à l'autre", () => {
    const racine = fauxDepot();
    poserJrePortable(racine, "java.exe");
    expect(javaBinary(racine, "linux")).toBe("java");
  });
});
