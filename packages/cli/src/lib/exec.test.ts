import { describe, expect, it } from "vitest";
import { execCommand, extractMajor, extractVersion } from "./exec";

describe("extraction de version", () => {
  it("trouve la version dans une sortie bruitée", () => {
    expect(extractVersion("v24.12.0")).toBe("24.12.0");
    expect(extractVersion('openjdk version "21.0.9" 2025-10-21 LTS')).toBe("21.0.9");
    expect(extractVersion("10.33.4\n")).toBe("10.33.4");
    expect(extractVersion("aucune version")).toBeUndefined();
  });

  it("déduit la majeure, y compris pour les anciens schémas Java", () => {
    expect(extractMajor("v24.12.0")).toBe(24);
    // « 1.8.0_392 » doit donner 1 : un Java 8 ne passe pas le plancher 11.
    expect(extractMajor('openjdk version "1.8.0_392"')).toBe(1);
    expect(extractMajor("rien")).toBeUndefined();
  });
});

describe("exécution de commandes externes", () => {
  it("capture la sortie standard d'une commande qui réussit", async () => {
    const result = await execCommand(process.execPath, ["-e", "process.stdout.write('bonjour')"]);
    expect(result.ok).toBe(true);
    expect(result.stdout).toBe("bonjour");
    expect(result.notFound).toBe(false);
  });

  it("rapporte un code d'erreur et la sortie d'erreur", async () => {
    const result = await execCommand(process.execPath, [
      "-e",
      "process.stderr.write('cassé'); process.exit(3)",
    ]);
    expect(result.ok).toBe(false);
    expect(result.code).toBe(3);
    expect(result.stderr).toContain("cassé");
  });

  it("signale un binaire introuvable sans lever", async () => {
    const result = await execCommand("binaire-qui-nexiste-pas-bookforge", ["--version"]);
    expect(result.ok).toBe(false);
    expect(result.notFound).toBe(true);
  });

  it("interrompt une commande qui dépasse le délai", async () => {
    const result = await execCommand(process.execPath, ["-e", "setTimeout(() => {}, 10000)"], {
      timeoutMs: 300,
    });
    expect(result.ok).toBe(false);
    expect(result.timedOut).toBe(true);
  });
});
