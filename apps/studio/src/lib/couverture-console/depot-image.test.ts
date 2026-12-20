import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { garderImage, lireImageGardee, oublierImageGardee } from "./depot-image";
import { faussePng, fauxJpeg } from "./images-test";

let dossier: string;
beforeEach(async () => {
  dossier = await mkdtemp(join(tmpdir(), "bf-couv-"));
  process.env.BOOKFORGE_CONSOLE_DIR = dossier;
});
afterEach(async () => {
  delete process.env.BOOKFORGE_CONSOLE_DIR;
  await rm(dossier, { recursive: true, force: true });
});

describe("dépôt local de l'image de couverture", () => {
  it("rien de gardé au départ", async () => {
    expect(await lireImageGardee("ex-termine")).toBeNull();
  });
  it("garde puis relit les mêmes octets, avec leur format", async () => {
    const png = faussePng(3900, 2850, 5000);
    await garderImage("ex-termine", png, "png");
    const lue = await lireImageGardee("ex-termine");
    expect(lue?.format).toBe("png");
    expect(Buffer.compare(lue!.octets, png)).toBe(0);
  });
  it("une nouvelle image d'un autre format remplace l'ancienne (une seule gardée)", async () => {
    await garderImage("ex-termine", faussePng(3900, 2850), "png");
    await garderImage("ex-termine", fauxJpeg(3900, 2850), "jpeg");
    expect((await lireImageGardee("ex-termine"))?.format).toBe("jpeg");
    const fichiers = await readdir(join(dossier, "couvertures"));
    expect(fichiers.filter((f) => !f.endsWith(".tmp"))).toHaveLength(1);
  });
  it("deux livres ne se mélangent pas", async () => {
    await garderImage("livre-a", faussePng(3900, 2850), "png");
    expect(await lireImageGardee("livre-b")).toBeNull();
  });
  it("refuse un identifiant de livre douteux", async () => {
    await expect(garderImage("../evil", faussePng(3900, 2850), "png")).rejects.toThrow();
    expect(await lireImageGardee("../evil")).toBeNull();
  });
  it("oublier retire l'image", async () => {
    await garderImage("ex-termine", faussePng(3900, 2850), "png");
    await oublierImageGardee("ex-termine");
    expect(await lireImageGardee("ex-termine")).toBeNull();
  });
});
