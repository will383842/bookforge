/**
 * Corrections de la PR 19 (3.8m), huit points. Écrits AVANT le code : chacun doit d'abord
 * échouer pour la bonne raison.
 */
import { mkdtemp, mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apercu, phrases } from "./apercu";
import { creerEnregistreur } from "./autosauvegarde";
import { saisieDepuisFiche, saisieVide } from "./fiche";
import { verifierPhoto } from "./photo";
import {
  creerAuteur,
  definirPhoto,
  enregistrerAuteur,
  lireAuteur,
  listerAuteurs,
  validerRelecture,
} from "./service";

vi.mock("server-only", () => ({}));
const prismaFactice = { findMany: vi.fn() };
vi.mock("../donnees", () => ({ prisma: () => ({ authorPersona: prismaFactice }) }));

const u16 = (n: number): number[] => [(n >> 8) & 255, n & 255];
const sof = (h: number, l: number): number[] => [
  0xff,
  0xc0,
  ...u16(11),
  8,
  ...u16(h),
  ...u16(l),
  1,
  1,
  0x11,
  0,
];
const SOF = sof(4, 4);
const SOS = [0xff, 0xda, ...u16(8), 1, 1, 0, 0, 63, 0];
const EOI = [0xff, 0xd9];
const j = (...p: number[][]): Uint8Array => Uint8Array.from([0xff, 0xd8, ...p.flat()]);
const u32 = (n: number): number[] => [(n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255];
const chunk = (nom: string, d: number[]): number[] => [
  ...u32(d.length),
  ...[...nom].map((c) => c.charCodeAt(0)),
  ...d,
  0,
  0,
  0,
  0,
];
const SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const png = (l: number, h: number): Uint8Array =>
  Uint8Array.from([
    ...SIG,
    ...chunk("IHDR", [...u32(l), ...u32(h), 8, 2, 0, 0, 0]),
    ...chunk("IDAT", [1]),
    ...chunk("IEND", []),
  ]);
const texte = (o: Uint8Array): string => Buffer.from(o).toString("latin1");

let dossier: string;
beforeEach(async () => {
  dossier = await mkdtemp(join(tmpdir(), "bf-cor-"));
  process.env.BOOKFORGE_CONSOLE_DIR = dossier;
  prismaFactice.findMany.mockReset();
});
afterEach(async () => {
  delete process.env.BOOKFORGE_CONSOLE_DIR;
  await rm(dossier, { recursive: true, force: true });
});

describe("point 1 : une fiche abîmée reste signalée", () => {
  it("deux listages de suite la signalent tous les deux, et sa page le dit", async () => {
    const f = await creerAuteur({ nom: "A" });
    if (!f.ok) throw new Error();
    await writeFile(join(dossier, "auteurs", `${f.valeur.id}.json`), "{ coupé");
    const un = await listerAuteurs();
    const deux = await listerAuteurs();
    expect(un.abimes.map((a) => a.id)).toEqual([f.valeur.id]);
    expect(deux.abimes.map((a) => a.id)).toEqual([f.valeur.id]);
    expect(await lireAuteur(f.valeur.id)).toBe("abime");
    expect(await lireAuteur(f.valeur.id)).toBe("abime");
    const noms = await readdir(join(dossier, "auteurs"));
    expect(noms.filter((n) => n.includes(".abime-"))).toHaveLength(1); // jamais effacée
  });
  it("une fois réparée (nouveau fichier valide), elle n'est plus signalée", async () => {
    const f = await creerAuteur({ nom: "A" });
    if (!f.ok) throw new Error();
    const chemin = join(dossier, "auteurs", `${f.valeur.id}.json`);
    await writeFile(chemin, "{ coupé");
    await listerAuteurs();
    await writeFile(chemin, JSON.stringify(f.valeur));
    const l = await listerAuteurs();
    expect(l.abimes).toHaveLength(0);
    expect(l.fiches).toHaveLength(1);
  });
});

describe("point 7 : lecture passagère ≠ fiche abîmée", () => {
  it("une erreur de lecture ne met rien de côté et n'est pas « abîmée »", async () => {
    // Un dossier à la place du fichier : readFile échoue avec EISDIR, pas ENOENT.
    await mkdir(join(dossier, "auteurs", "zz.json"), { recursive: true });
    const l = await listerAuteurs();
    expect(l.abimes).toHaveLength(0);
    expect(l.illisiblesPourLeMoment).toEqual(["zz"]);
    expect(await lireAuteur("zz")).toBe("illisible");
    const noms = await readdir(join(dossier, "auteurs"));
    expect(noms.some((n) => n.includes(".abime-"))).toBe(false);
  });
  it("on n'écrit pas par-dessus un fichier qu'on n'a pas pu lire", async () => {
    await mkdir(join(dossier, "auteurs", "zz.json"), { recursive: true });
    const r = await enregistrerAuteur("zz", 1, { ...saisieVide(), nom: "A" });
    expect(r).toMatchObject({ ok: false, conflit: false });
    expect((await definirPhoto("zz", j(SOF, SOS, [1, 2], EOI), true)).ok).toBe(false);
  });
  it("photo et fiche sous le même verrou : le fichier servi est celui que la fiche annonce", async () => {
    const f = await creerAuteur({ nom: "A" });
    if (!f.ok) throw new Error();
    for (let i = 0; i < 15; i++) {
      await Promise.all([
        definirPhoto(f.valeur.id, j(SOF, SOS, [1, 2], EOI), true),
        definirPhoto(f.valeur.id, png(2, 2), true),
      ]);
      const fiche = await lireAuteur(f.valeur.id);
      if (typeof fiche === "string") throw new Error(fiche);
      const fichiers = (await readdir(join(dossier, "auteurs-photos"))).filter(
        (n) => !n.includes(".tmp"),
      );
      expect(fichiers).toEqual([`${f.valeur.id}.${fiche.photo?.type === "png" ? "png" : "jpg"}`]);
    }
  });
});

describe("point 2 : JPEG, on s'arrête à la fin de la première image", () => {
  it("rien de ce qui suit la fin n'est gardé (même un second EOI)", () => {
    const secret = [...Buffer.from("SECRET-APRES"), ...EOI, ...Buffer.from("ENCORE")];
    const r = verifierPhoto(j(SOF, SOS, [1, 2, 3], EOI, secret));
    if (!r.ok) throw new Error(r.erreur);
    expect(texte(r.octets)).not.toContain("SECRET");
    expect(texte(r.octets)).not.toContain("ENCORE");
    expect([...r.octets.subarray(r.octets.length - 2)]).toEqual(EOI);
  });
  it("FF00 et marqueurs de reprise dans les données ne comptent pas comme une fin", () => {
    const donnees = [1, 0xff, 0x00, 0xd9, 2, 0xff, 0xd0, 3, 0xff, 0xd7, 4];
    const r = verifierPhoto(j(SOF, SOS, donnees, EOI, [0x58, 0x58]));
    if (!r.ok) throw new Error(r.erreur);
    const attendu = Uint8Array.from([0xff, 0xd8, ...SOF, ...SOS, ...donnees, ...EOI]);
    expect([...r.octets]).toEqual([...attendu]);
  });
  it("une image à plusieurs passes (progressive) est gardée en entier", () => {
    const dht = [0xff, 0xc4, ...u16(4), 0, 1];
    const r = verifierPhoto(j(SOF, SOS, [9, 9], dht, SOS, [8, 8], EOI, [0x59]));
    if (!r.ok) throw new Error(r.erreur);
    const attendu = Uint8Array.from([
      0xff,
      0xd8,
      ...SOF,
      ...SOS,
      9,
      9,
      ...dht,
      ...SOS,
      8,
      8,
      ...EOI,
    ]);
    expect([...r.octets]).toEqual([...attendu]);
  });
  it("sans fin d'image, le fichier est refusé comme tronqué", () => {
    const r = verifierPhoto(j(SOF, SOS, [1, 2, 3]));
    expect(r.ok).toBe(false);
  });
});

describe("point 5 : 40 millions de pixels au plus", () => {
  it("JPEG : 6000×6000 passe, 7000×7000 est refusé", () => {
    expect(verifierPhoto(j(sof(6000, 6000), SOS, [1], EOI)).ok).toBe(true);
    const r = verifierPhoto(j(sof(7000, 7000), SOS, [1], EOI));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.erreur).toContain("40 millions");
  });
  it("PNG : même limite, à la limite exacte", () => {
    expect(verifierPhoto(png(8000, 5000)).ok).toBe(true); // 40 000 000
    const r = verifierPhoto(png(8001, 5000));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.erreur).toContain("40 millions");
  });
});

describe("point 3 : biographie reprise = à relire, jamais imprimée avant validation", () => {
  const reprise = async () => {
    const { reprendreAnciennesFiches } = await import("./anciennes");
    prismaFactice.findMany.mockResolvedValue([
      { penName: "Plume Une", bio: "Une bio fictive. Deux phrases.", pageUrl: null, sameAs: [] },
    ]);
    const bilan = await reprendreAnciennesFiches();
    const { fiches } = await listerAuteurs();
    return { bilan, fiche: fiches[0]! };
  };
  it("la fiche reprise est marquée à relire", async () => {
    const { fiche, bilan } = await reprise();
    expect(fiche.aRelire).toBe(true);
    expect(bilan.message).toContain("à relire");
  });
  it("l'aperçu ne sert aucun texte tant que la fiche est à relire", async () => {
    const { fiche } = await reprise();
    const a = apercu(fiche, fiche.aRelire);
    expect(a).toEqual({ dos: null, fin: null, amazon: null });
  });
  it("modifier la fiche ne lève pas la marque ; seule la validation explicite le fait", async () => {
    const { fiche } = await reprise();
    const r = await enregistrerAuteur(fiche.id, fiche.version, {
      ...saisieDepuisFiche(fiche),
      phrase: "Ma phrase.",
    });
    if (!r.ok) throw new Error("échec");
    expect(r.fiche.aRelire).toBe(true);
    const v = await validerRelecture(fiche.id);
    if (!v.ok) throw new Error(v.erreur);
    expect(v.valeur.aRelire).toBe(false);
    expect(apercu(v.valeur, v.valeur.aRelire).dos).not.toBeNull();
  });
  it("une fiche créée à la main n'est pas à relire ; une ancienne fiche sans le champ non plus", async () => {
    const f = await creerAuteur({ nom: "A", phrase: "Une phrase." });
    if (!f.ok) throw new Error();
    expect(f.valeur.aRelire).toBe(false);
    const chemin = join(dossier, "auteurs", `${f.valeur.id}.json`);
    const { aRelire: _omis, ...sans } = f.valeur;
    await writeFile(chemin, JSON.stringify(sans));
    const lue = await lireAuteur(f.valeur.id);
    expect(typeof lue === "string" ? lue : lue.aRelire).toBe(false);
  });
});

describe("point 4 : enregistrement automatique", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const banc = () => {
    let courant = "a";
    const envois: string[] = [];
    let liberer: (() => void) | null = null;
    const enr = creerEnregistreur({
      cleInitiale: "a",
      delaiMs: 800,
      lireCle: () => courant,
      envoyer: async () => {
        const cle = courant;
        envois.push(cle);
        await new Promise<void>((ok) => (liberer = ok));
        return { etat: "ok" as const, cle };
      },
    });
    return {
      enr,
      envois,
      frapper: (c: string) => {
        courant = c;
        enr.notifier();
      },
      finir: async () => {
        liberer?.();
        await vi.advanceTimersByTimeAsync(0);
      },
    };
  };

  it("une frappe faite pendant un envoi est enregistrée ensuite, sans autre frappe", async () => {
    const b = banc();
    b.frapper("ab");
    await vi.advanceTimersByTimeAsync(800);
    expect(b.envois).toEqual(["ab"]);
    b.frapper("abc"); // pendant l'envoi
    await b.finir();
    await vi.advanceTimersByTimeAsync(800);
    expect(b.envois).toEqual(["ab", "abc"]);
    await b.finir();
    expect(b.enr.nonEnregistre()).toBe(false);
  });
  it("signale la saisie non enregistrée (avant de quitter la page)", async () => {
    const b = banc();
    expect(b.enr.nonEnregistre()).toBe(false);
    b.frapper("ab");
    expect(b.enr.nonEnregistre()).toBe(true); // avant même l'envoi
    await vi.advanceTimersByTimeAsync(800);
    expect(b.enr.nonEnregistre()).toBe(true); // pendant l'envoi
    await b.finir();
    expect(b.enr.nonEnregistre()).toBe(false);
  });
  it("après une erreur, pas de boucle d'envois : on attend la frappe suivante", async () => {
    let appels = 0;
    const enr = creerEnregistreur({
      cleInitiale: "a",
      delaiMs: 800,
      lireCle: () => "b",
      envoyer: async () => {
        appels++;
        return { etat: "erreur" as const };
      },
    });
    enr.notifier();
    await vi.advanceTimersByTimeAsync(5000);
    expect(appels).toBe(1);
    expect(enr.nonEnregistre()).toBe(true);
  });
  it("pendant un conflit, rien n'est envoyé tant qu'il n'est pas résolu", async () => {
    let appels = 0;
    const enr = creerEnregistreur({
      cleInitiale: "a",
      delaiMs: 800,
      lireCle: () => "b",
      envoyer: async () => {
        appels++;
        return { etat: "bloque" as const };
      },
    });
    enr.notifier();
    await vi.advanceTimersByTimeAsync(800);
    enr.notifier();
    await vi.advanceTimersByTimeAsync(5000);
    expect(appels).toBe(1);
    enr.debloquer();
    enr.notifier();
    await vi.advanceTimersByTimeAsync(800);
    expect(appels).toBe(2);
  });
});

describe("point 6 : reprise des anciens auteurs", () => {
  it("deux anciens auteurs de même nom : une seule fiche", async () => {
    const { reprendreAnciennesFiches } = await import("./anciennes");
    prismaFactice.findMany.mockResolvedValue([
      { penName: "Camille Dupont", bio: "Première.", pageUrl: null, sameAs: [] },
      { penName: "  camille dupont ", bio: "Seconde.", pageUrl: null, sameAs: [] },
    ]);
    const r = await reprendreAnciennesFiches();
    expect(r.reprises).toBe(1);
    expect((await listerAuteurs()).fiches).toHaveLength(1);
    expect(r.message).toContain("1 déjà présente");
  });
  it("une adresse invalide écartée est dite, avec le nom concerné", async () => {
    const { reprendreAnciennesFiches } = await import("./anciennes");
    prismaFactice.findMany.mockResolvedValue([
      { penName: "Plume", bio: "x", pageUrl: "javascript:x", sameAs: [] },
    ]);
    const r = await reprendreAnciennesFiches();
    expect(r.reprises).toBe(1);
    expect(r.message).toContain("Plume");
    expect(r.message).toMatch(/adresse.*écartée/i);
  });
  it("plus de dix profils : les surnuméraires sont écartés et dits", async () => {
    const { reprendreAnciennesFiches } = await import("./anciennes");
    const profils = Array.from({ length: 13 }, (_, i) => `https://p${i}.test`);
    prismaFactice.findMany.mockResolvedValue([
      { penName: "Plume", bio: "x", pageUrl: null, sameAs: profils },
    ]);
    const r = await reprendreAnciennesFiches();
    const { fiches } = await listerAuteurs();
    expect(fiches[0]!.profils).toHaveLength(10);
    expect(r.message).toMatch(/3 profils.*écartés/);
  });
  it("un profil trop long écarté ne fait pas perdre toute la fiche", async () => {
    const { reprendreAnciennesFiches } = await import("./anciennes");
    prismaFactice.findMany.mockResolvedValue([
      { penName: "Plume", bio: "x", pageUrl: null, sameAs: ["https://ok.test", "x".repeat(400)] },
    ]);
    const r = await reprendreAnciennesFiches();
    expect(r.reprises).toBe(1);
    expect((await listerAuteurs()).fiches[0]!.profils).toEqual(["https://ok.test"]);
    expect(r.message).toMatch(/1 profil.*écarté/);
  });
});

describe("point 8 : l'aperçu ne coupe pas après « M. » ou « Dr. »", () => {
  it("garde ensemble le titre et le nom", () => {
    expect(phrases("M. Dupont a écrit trois livres. Dr. Martin les a lus.")).toEqual([
      "M. Dupont a écrit trois livres.",
      "Dr. Martin les a lus.",
    ]);
  });
  it("coupe encore après un point ordinaire, une majuscule seule ou un mot qui finit par m", () => {
    expect(phrases("Il aime ça. Elle aussi! Et alors? Oui…  Bien sûr.")).toHaveLength(5);
    expect(phrases("Un programme. Une idée.")).toEqual(["Un programme.", "Une idée."]);
  });
  it("Mme, Mlle, Pr et le nom en début de phrase", () => {
    expect(phrases("Mme Roy est venue. Pr. Lenoir aussi, avec Mlle Gay.")).toEqual([
      "Mme Roy est venue.",
      "Pr. Lenoir aussi, avec Mlle Gay.",
    ]);
  });
  it("l'aperçu ne s'arrête pas sur « Dr. » seul", () => {
    const a = apercu({ ...saisieVide(), nom: "N", parcours: "Dr. Martin a fondé un atelier." });
    expect(a.dos).toContain("Dr. Martin a fondé un atelier.");
  });
});
