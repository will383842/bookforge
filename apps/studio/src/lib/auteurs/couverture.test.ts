import { mkdtemp, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apercu } from "./apercu";
import { saisieVide } from "./fiche";
import { verifierPhoto } from "./photo";
import {
  archiverAuteur,
  creerAuteur,
  definirPhoto,
  enregistrerAuteur,
  lireAuteur,
  lirePhoto,
  retirerPhoto,
} from "./service";

vi.mock("server-only", () => ({}));
const prismaFactice = { findMany: vi.fn() };
vi.mock("../donnees", () => ({ prisma: () => ({ authorPersona: prismaFactice }) }));

const u16 = (n: number): number[] => [(n >> 8) & 255, n & 255];
const SOF = [0xff, 0xc0, ...u16(11), 8, ...u16(4), ...u16(4), 1, 1, 0x11, 0];
const SOS = [0xff, 0xda, ...u16(8), 1, 1, 0, 0, 63, 0, 1, 2, 3, 4];
const EOI = [0xff, 0xd9];
const j = (...p: number[][]): Uint8Array => Uint8Array.from([0xff, 0xd8, ...p.flat()]);
const tiff = (petit: boolean, orientation: number, tag = 0x0112): number[] => {
  const w16 = (n: number) => (petit ? [n & 255, n >> 8] : [n >> 8, n & 255]);
  const w32 = (n: number) => (petit ? [n, 0, 0, 0] : [0, 0, 0, n]);
  return [
    ...(petit ? [0x49, 0x49] : [0x4d, 0x4d]),
    ...w16(42),
    ...w32(8),
    ...w16(1),
    ...w16(tag),
    ...w16(3),
    ...w32(1),
    ...w16(orientation),
    0,
    0,
    0,
    0,
    0,
    0,
  ];
};
const exifSeg = (t: number[]): number[] => {
  const corps = [0x45, 0x78, 0x69, 0x66, 0, 0, ...t];
  return [0xff, 0xe1, ...u16(corps.length + 2), ...corps];
};
const chunk = (nom: string, d: number[]): number[] => [
  0,
  0,
  (d.length >> 8) & 255,
  d.length & 255,
  ...[...nom].map((c) => c.charCodeAt(0)),
  ...d,
  0,
  0,
  0,
  0,
];
const SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const IHDR = chunk("IHDR", [0, 0, 0, 2, 0, 0, 0, 2, 8, 2, 0, 0, 0]);
const p = (...c: number[][]): Uint8Array => Uint8Array.from([...SIG, ...c.flat()]);

describe("photo : cas limites", () => {
  it("JPEG : EXIF gros-boutiste normal accepté, balise absente ignorée, bloc trop court ignoré", () => {
    expect(verifierPhoto(j(exifSeg(tiff(false, 1)), SOF, SOS, EOI)).ok).toBe(true);
    expect(verifierPhoto(j(exifSeg(tiff(true, 6, 0x0100)), SOF, SOS, EOI)).ok).toBe(true);
    expect(verifierPhoto(j(exifSeg([0x49, 0x49, 42]), SOF, SOS, EOI)).ok).toBe(true);
    expect(
      verifierPhoto(
        j(exifSeg([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]), SOF, SOS, EOI),
      ).ok,
    ).toBe(true);
  });
  it("JPEG : EXIF gros-boutiste couché refusé", () => {
    expect(verifierPhoto(j(exifSeg(tiff(false, 3)), SOF, SOS, EOI)).ok).toBe(false);
  });
  it("JPEG : octets de remplissage, marqueurs seuls et segments gardés acceptés", () => {
    const r = verifierPhoto(
      j([0xff, 0xff, 0xd0], [0xff, 0x01], [0xff, 0xdb, ...u16(4), 0, 0], SOF, SOS, EOI),
    );
    expect(r.ok).toBe(true);
  });
  it("JPEG : structure abîmée refusée", () => {
    expect(verifierPhoto(j([0x00, 0x01, 0x02])).ok).toBe(false); // pas un marqueur
    expect(verifierPhoto(j([0xff, 0xdb, ...u16(300), 1])).ok).toBe(false); // longueur trop grande
    expect(verifierPhoto(j([0xff, 0xdb, ...u16(1)])).ok).toBe(false); // longueur < 2
    expect(verifierPhoto(j([0xff, 0xdb])).ok).toBe(false); // tronqué avant la longueur
    expect(verifierPhoto(j(SOF.slice(0, 7))).ok).toBe(false);
    expect(verifierPhoto(j([0xff, 0xc0, ...u16(4), 1, 2])).ok).toBe(false); // SOF trop court
    expect(
      verifierPhoto(j([0xff, 0xc0, ...u16(11), 8, ...u16(0), ...u16(4), 1, 1, 0x11, 0], SOS, EOI))
        .ok,
    ).toBe(false);
    expect(verifierPhoto(j(SOF, SOS)).ok).toBe(false); // pas de fin d'image
    expect(verifierPhoto(j(SOF, EOI)).ok).toBe(false); // fin sans données
    expect(verifierPhoto(j(SOS, EOI)).ok).toBe(false); // données sans dimensions
    expect(verifierPhoto(j(SOF)).ok).toBe(false); // jamais de fin
  });
  it("PNG : cas refusés", () => {
    expect(verifierPhoto(p(chunk("IDAT", [1]), chunk("IEND", []))).ok).toBe(false); // IHDR absent
    expect(
      verifierPhoto(
        p(
          chunk("IHDR", [0, 0, 0, 0, 0, 0, 0, 2, 8, 2, 0, 0, 0]),
          chunk("IDAT", [1]),
          chunk("IEND", []),
        ),
      ).ok,
    ).toBe(false);
    expect(verifierPhoto(p(IHDR, chunk("IEND", []))).ok).toBe(false); // sans image
    expect(verifierPhoto(p(IHDR, chunk("IDAT", [1]))).ok).toBe(false); // sans IEND
    expect(
      verifierPhoto(p(IHDR, chunk("eXIf", tiff(true, 6)), chunk("IDAT", [1]), chunk("IEND", [])))
        .ok,
    ).toBe(false);
    const trop = Uint8Array.from([
      ...SIG,
      ...IHDR,
      0,
      0,
      255,
      255,
      0x49,
      0x44,
      0x41,
      0x54,
      1,
      2,
      3,
      4,
      5,
      6,
      7,
      8,
    ]);
    expect(verifierPhoto(trop).ok).toBe(false);
  });
  it("PNG : eXIf droit et blocs gardés (PLTE, tRNS)", () => {
    const r = verifierPhoto(
      p(
        IHDR,
        chunk("PLTE", [1, 2, 3]),
        chunk("tRNS", [1]),
        chunk("eXIf", tiff(true, 1)),
        chunk("IDAT", [1]),
        chunk("IEND", []),
      ),
    );
    expect(r.ok).toBe(true);
    if (r.ok) expect(Buffer.from(r.octets).toString("latin1")).not.toContain("eXIf");
  });
});

describe("aperçu : branches", () => {
  it("Amazon s'arrête à la limite, nom absent, site ajouté à la fin", () => {
    const longue = Array.from(
      { length: 20 },
      (_, i) => `Phrase numéro ${i} assez longue pour remplir la place disponible.`,
    ).join(" ");
    const a = apercu({ ...saisieVide(), parcours: longue, site: "https://exemple.test" });
    expect((a.amazon ?? "").length).toBeLessThan(800);
    expect(a.fin).toContain("https://exemple.test");
    expect(a.dos).not.toContain("—");
    const v = apercu({ ...saisieVide(), nom: "N", vrac: longue });
    expect((v.amazon ?? "").length).toBeLessThan(800);
    expect(apercu({ ...saisieVide(), nom: "N", pourquoi: "Parce que." }).amazon).toBeNull();
  });
});

describe("service et reprise : branches", () => {
  let dossier: string;
  beforeEach(async () => {
    dossier = await mkdtemp(join(tmpdir(), "bf-cov-"));
    process.env.BOOKFORGE_CONSOLE_DIR = dossier;
    prismaFactice.findMany.mockReset();
  });
  afterEach(async () => {
    delete process.env.BOOKFORGE_CONSOLE_DIR;
    await rm(dossier, { recursive: true, force: true });
  });

  it("fiche absente ou abîmée : erreurs claires sur toutes les opérations", async () => {
    expect(await lireAuteur("inconnu")).toBe("absent");
    expect(await enregistrerAuteur("inconnu", 1, { ...saisieVide(), nom: "A" })).toMatchObject({
      ok: false,
      conflit: false,
    });
    expect((await archiverAuteur("inconnu", true)).ok).toBe(false);
    expect((await definirPhoto("inconnu", j(SOF, SOS, EOI), true)).ok).toBe(false);
    expect((await retirerPhoto("inconnu")).ok).toBe(false);
    expect(await lirePhoto("inconnu")).toBeNull();
    const f = await creerAuteur({ nom: "A" });
    if (!f.ok) throw new Error();
    await writeFile(join(dossier, "auteurs", `${f.valeur.id}.json`), "{x");
    expect(await lireAuteur(f.valeur.id)).toBe("abime");
    expect(await enregistrerAuteur(f.valeur.id, 1, { ...saisieVide(), nom: "A" })).toMatchObject({
      ok: false,
    });
    expect(await lirePhoto(f.valeur.id)).toBeNull();
  });
  it("saisie invalide refusée avec le message du schéma ; photo changée de format", async () => {
    const f = await creerAuteur({ nom: "A" });
    if (!f.ok) throw new Error();
    const r = await enregistrerAuteur(f.valeur.id, 1, { ...saisieVide(), nom: "" });
    expect(r).toMatchObject({ ok: false, conflit: false });
    expect((await definirPhoto(f.valeur.id, j(SOF, SOS, EOI), true)).ok).toBe(true);
    expect(
      (await definirPhoto(f.valeur.id, p(IHDR, chunk("IDAT", [1]), chunk("IEND", [])), true)).ok,
    ).toBe(true);
    expect((await lirePhoto(f.valeur.id))?.type).toBe("png");
  });
  it("une photo non confirmée n'est jamais servie", async () => {
    const f = await creerAuteur({ nom: "A" });
    if (!f.ok) throw new Error();
    await definirPhoto(f.valeur.id, j(SOF, SOS, EOI), true);
    const chemin = join(dossier, "auteurs", `${f.valeur.id}.json`);
    const fiche = JSON.parse(await (await import("node:fs/promises")).readFile(chemin, "utf8"));
    fiche.photo.confirmee = false;
    await writeFile(chemin, JSON.stringify(fiche));
    expect(await lirePhoto(f.valeur.id)).toBeNull();
  });

  it("reprise : base éteinte = message simple", async () => {
    prismaFactice.findMany.mockRejectedValue(new Error("injoignable"));
    const { reprendreAnciennesFiches } = await import("./anciennes");
    const r = await reprendreAnciennesFiches();
    expect(r.reprises).toBe(0);
    expect(r.message).toContain("éteinte");
  });
  it("reprise : rien à reprendre, doublons, contenu refusé, lecture seule", async () => {
    const { reprendreAnciennesFiches } = await import("./anciennes");
    prismaFactice.findMany.mockResolvedValue([]);
    expect((await reprendreAnciennesFiches()).message).toContain("aucune ancienne fiche");
    await creerAuteur({ nom: "Déjà Là" });
    prismaFactice.findMany.mockResolvedValue([
      { penName: "déjà là", bio: "x", pageUrl: null, sameAs: [] },
      {
        penName: "Nouvelle Plume",
        bio: "Une bio fictive.",
        pageUrl: "javascript:x",
        sameAs: ["https://a.test"],
      },
      { penName: "Trop Longue", bio: "x".repeat(30000), pageUrl: "https://ok.test", sameAs: [] },
    ]);
    const r = await reprendreAnciennesFiches();
    expect(r.reprises).toBe(1);
    expect(r.message).toContain("1 déjà présente");
    expect(r.message).toContain("non reprise");
    expect(Object.keys(prismaFactice)).toEqual(["findMany"]); // aucune écriture possible
    await mkdir(dossier, { recursive: true });
  });
});
