import { mkdtemp, readFile, readdir, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { apercu, phrases, RIEN_A_AFFICHER } from "./apercu";
import { aChange, saisieVide, tauxRemplissage, saisieDepuisFiche, ficheSchema } from "./fiche";
import { verifierPhoto } from "./photo";
import {
  archiverAuteur,
  creerAuteur,
  definirPhoto,
  enregistrerAuteur,
  lireAuteur,
  lirePhoto,
  listerAuteurs,
  retirerPhoto,
} from "./service";

/* ------- octets de test fabriqués ici (aucune vraie photo) ------- */
const u16 = (n: number): number[] => [(n >> 8) & 255, n & 255];
function jpeg(
  opts: { exif?: number[]; commentaire?: boolean; sansImage?: boolean } = {},
): Uint8Array {
  const parts: number[] = [0xff, 0xd8];
  parts.push(0xff, 0xe0, ...u16(16), 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0); // JFIF
  if (opts.exif !== undefined) parts.push(0xff, 0xe1, ...u16(opts.exif.length + 2), ...opts.exif);
  if (opts.commentaire === true)
    parts.push(0xff, 0xfe, ...u16(8), 0x73, 0x65, 0x63, 0x72, 0x65, 0x74);
  parts.push(0xff, 0xc0, ...u16(11), 8, ...u16(4), ...u16(4), 1, 1, 0x11, 0); // SOF0 4x4
  if (opts.sansImage !== true) {
    parts.push(0xff, 0xda, ...u16(8), 1, 1, 0, 0, 63, 0, 1, 2, 3, 4);
    parts.push(0xff, 0xd9);
  }
  return Uint8Array.from(parts);
}
function exif(orientation: number): number[] {
  const tete = [0x45, 0x78, 0x69, 0x66, 0, 0];
  // TIFF petit-boutiste, IFD à l'offset 8, une entrée 0x0112
  return [
    ...tete,
    0x49,
    0x49,
    42,
    0,
    8,
    0,
    0,
    0,
    1,
    0,
    0x12,
    0x01,
    3,
    0,
    1,
    0,
    0,
    0,
    orientation,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
  ];
}
function chunk(nom: string, donnees: number[]): number[] {
  const l = donnees.length;
  return [
    (l >>> 24) & 255,
    (l >> 16) & 255,
    (l >> 8) & 255,
    l & 255,
    ...[...nom].map((c) => c.charCodeAt(0)),
    ...donnees,
    0,
    0,
    0,
    0,
  ];
}
function png(extra: number[] = []): Uint8Array {
  const ihdr = [0, 0, 0, 2, 0, 0, 0, 2, 8, 2, 0, 0, 0];
  return Uint8Array.from([
    0x89,
    0x50,
    0x4e,
    0x47,
    0x0d,
    0x0a,
    0x1a,
    0x0a,
    ...chunk("IHDR", ihdr),
    ...extra,
    ...chunk("IDAT", [1, 2, 3]),
    ...chunk("IEND", []),
  ]);
}

let dossier: string;
beforeEach(async () => {
  dossier = await mkdtemp(join(tmpdir(), "bf-aut-"));
  process.env.BOOKFORGE_CONSOLE_DIR = dossier;
});
afterEach(async () => {
  delete process.env.BOOKFORGE_CONSOLE_DIR;
  await rm(dossier, { recursive: true, force: true });
});

describe("photo", () => {
  it("accepte un JPEG et retire EXIF et commentaires", () => {
    const r = verifierPhoto(jpeg({ exif: exif(1), commentaire: true }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.type).toBe("jpeg");
    expect(r.metadonneesRetirees).toBeGreaterThan(0);
    const texte = Buffer.from(r.octets).toString("latin1");
    expect(texte).not.toContain("Exif");
    expect(texte).not.toContain("secret");
    expect(verifierPhoto(r.octets).ok).toBe(true); // le résultat reste un JPEG valide
  });
  it("accepte un PNG et retire tEXt / eXIf", () => {
    const r = verifierPhoto(
      png([
        ...chunk(
          "tEXt",
          [..."Auteur\0Moi"].map((c) => c.charCodeAt(0)),
        ),
      ]),
    );
    expect(r.ok).toBe(true);
    if (r.ok) expect(Buffer.from(r.octets).toString("latin1")).not.toContain("tEXt");
  });
  it("refuse un faux JPEG (extension .jpg, contenu texte)", () => {
    const r = verifierPhoto(new TextEncoder().encode("Ceci n'est pas une photo.jpg"));
    expect(r.ok).toBe(false);
  });
  it("refuse un JPEG tronqué et un JPEG sans image", () => {
    expect(verifierPhoto(jpeg().subarray(0, 30)).ok).toBe(false);
    expect(verifierPhoto(jpeg({ sansImage: true })).ok).toBe(false);
  });
  it("refuse un PNG tronqué", () => {
    expect(verifierPhoto(png().subarray(0, 40)).ok).toBe(false);
  });
  it("refuse le SVG, même déguisé", () => {
    const r = verifierPhoto(
      new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
    );
    expect(r).toMatchObject({ ok: false });
    if (!r.ok) expect(r.erreur).toContain("SVG");
    expect(verifierPhoto(new TextEncoder().encode('<?xml version="1.0"?><svg/>')).ok).toBe(false);
  });
  it("refuse plus de 10 Mo et le vide", () => {
    expect(verifierPhoto(new Uint8Array(10 * 1024 * 1024 + 1)).ok).toBe(false);
    expect(verifierPhoto(new Uint8Array(0)).ok).toBe(false);
  });
  it("refuse une photo couchée (orientation EXIF) plutôt que la mal afficher", () => {
    const r = verifierPhoto(jpeg({ exif: exif(6) }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.erreur).toContain("rotation");
  });
});

describe("aperçu", () => {
  it("vide = rien à afficher", () => {
    expect(apercu(saisieVide())).toEqual({ dos: null, fin: null, amazon: null });
    expect(RIEN_A_AFFICHER).toBe("Rien à afficher pour l'instant");
  });
  it("ne reprend que des phrases saisies, mot pour mot", () => {
    const s = {
      ...saisieVide(),
      nom: "Camille Test",
      phrase: "J'ai appris à ranger des fichiers.",
      parcours: "Première phrase. Deuxième phrase ! Troisième phrase ? Quatrième phrase.",
      creations: "Un petit atelier.",
    };
    const a = apercu(s);
    const source = Object.values(s).flat().join(" ");
    for (const t of [a.dos, a.fin, a.amazon]) {
      for (const p of phrases(t ?? "")) {
        if (p.startsWith("— ") || p === s.nom) continue;
        expect(source).toContain(p);
      }
    }
    expect(a.dos).toContain("J'ai appris à ranger des fichiers.");
    expect(a.dos).not.toContain("Troisième");
    expect(a.fin).toContain("Camille Test");
  });
  it("utilise le texte en vrac quand aucun champ guidé n'est rempli", () => {
    const a = apercu({ ...saisieVide(), nom: "X", vrac: "Une idée. Une autre idée." });
    expect(a.dos).toContain("Une idée.");
  });
  it("découpe les phrases avec accents et guillemets", () => {
    expect(phrases("Il a dit « oui ». Puis… rien ! Fin.")).toEqual([
      "Il a dit « oui ».",
      "Puis…",
      "rien !",
      "Fin.",
    ]);
  });
});

describe("service : fiches, versions, archivage", () => {
  const nouvelle = async () => {
    const r = await creerAuteur({ nom: "Camille Test" });
    if (!r.ok) throw new Error(r.erreur);
    return r.valeur;
  };
  it("refuse un nom vide, un nom trop long, un site dangereux", async () => {
    expect((await creerAuteur({ nom: "   " })).ok).toBe(false);
    expect((await creerAuteur({ nom: "x".repeat(121) })).ok).toBe(false);
    expect((await creerAuteur({ nom: "A", site: "javascript:alert(1)" })).ok).toBe(false);
    expect((await creerAuteur({ nom: "A\0B" })).ok).toBe(false);
  });
  it("crée en version 1 ; la version monte seulement quand la fiche change", async () => {
    const f = await nouvelle();
    expect(f.version).toBe(1);
    const s = saisieDepuisFiche(f);
    const sansChangement = await enregistrerAuteur(f.id, 1, s);
    expect(sansChangement).toMatchObject({ ok: true, change: false });
    const r = await enregistrerAuteur(f.id, 1, { ...s, parcours: "Un parcours." });
    expect(r).toMatchObject({ ok: true, change: true });
    if (r.ok) expect(r.fiche.version).toBe(2);
  });
  it("deux onglets : la version périmée est refusée, le disque garde la version récente", async () => {
    const f = await nouvelle();
    const s = saisieDepuisFiche(f);
    await enregistrerAuteur(f.id, 1, { ...s, parcours: "Écrit dans l'onglet A." });
    const perime = await enregistrerAuteur(f.id, 1, { ...s, parcours: "Écrit dans l'onglet B." });
    expect(perime).toEqual({ ok: false, conflit: true, versionActuelle: 2 });
    const surDisque = await lireAuteur(f.id);
    expect(surDisque !== "absent" && surDisque !== "abime" && surDisque.parcours).toBe(
      "Écrit dans l'onglet A.",
    );
    // geste explicite : forcer
    const force = await enregistrerAuteur(
      f.id,
      1,
      { ...s, parcours: "Écrit dans l'onglet B." },
      true,
    );
    expect(force).toMatchObject({ ok: true });
    if (force.ok) expect(force.fiche.version).toBe(3);
  });
  it("enregistrements simultanés : un seul gagne, l'autre est un conflit", async () => {
    const f = await nouvelle();
    const s = saisieDepuisFiche(f);
    const [a, b] = await Promise.all([
      enregistrerAuteur(f.id, 1, { ...s, phrase: "A." }),
      enregistrerAuteur(f.id, 1, { ...s, phrase: "B." }),
    ]);
    expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1);
  });
  it("archive au lieu de supprimer, et désarchive", async () => {
    const f = await nouvelle();
    await archiverAuteur(f.id, true);
    const lu = await lireAuteur(f.id);
    expect(lu !== "absent" && lu !== "abime" && lu.archive).toBe(true);
    expect((await listerAuteurs()).fiches).toHaveLength(1);
    await archiverAuteur(f.id, false);
    const lu2 = await lireAuteur(f.id);
    expect(lu2 !== "absent" && lu2 !== "abime" && lu2.archive).toBe(false);
  });
  it("chemin « .. » : traité comme une fiche inexistante, rien n'est lu hors du dossier", async () => {
    expect(await lireAuteur("..")).toBe("absent");
    expect(await lireAuteur("../../etc/passwd")).toBe("absent");
    expect((await enregistrerAuteur("../x", 1, saisieVide())).ok).toBe(false);
  });
  it("une fiche abîmée est signalée dans la liste et mise de côté, jamais effacée", async () => {
    const f = await nouvelle();
    await writeFile(join(dossier, "auteurs", `${f.id}.json`), "{ coupé");
    const l = await listerAuteurs();
    expect(l.fiches).toHaveLength(0);
    expect(l.abimes).toHaveLength(1);
    const noms = await readdir(join(dossier, "auteurs"));
    expect(noms.some((n) => n.includes(".abime-"))).toBe(true);
  });
  it("une fiche d'un autre format est signalée, pas lue de travers", async () => {
    await mkdir(join(dossier, "auteurs"), { recursive: true });
    await writeFile(join(dossier, "auteurs", "zz.json"), JSON.stringify({ schema: 2 }));
    expect((await listerAuteurs()).abimes).toHaveLength(1);
  });
});

describe("service : photo", () => {
  it("exige la case « c'est bien ma photo »", async () => {
    const f = await creerAuteur({ nom: "A" });
    if (!f.ok) throw new Error();
    const r = await definirPhoto(f.valeur.id, jpeg(), false);
    expect(r.ok).toBe(false);
    expect(await lirePhoto(f.valeur.id)).toBeNull();
  });
  it("enregistre une photo nettoyée, la relit, la retire", async () => {
    const f = await creerAuteur({ nom: "A" });
    if (!f.ok) throw new Error();
    const r = await definirPhoto(f.valeur.id, jpeg({ exif: exif(1), commentaire: true }), true);
    expect(r.ok).toBe(true);
    const p = await lirePhoto(f.valeur.id);
    expect(p?.type).toBe("jpeg");
    expect(p?.octets.toString("latin1")).not.toContain("secret");
    expect(tauxRemplissage((await lireAuteur(f.valeur.id)) as never)).toBeGreaterThan(0.1);
    await retirerPhoto(f.valeur.id);
    expect(await lirePhoto(f.valeur.id)).toBeNull();
  });
  it("un faux JPEG n'écrit rien", async () => {
    const f = await creerAuteur({ nom: "A" });
    if (!f.ok) throw new Error();
    const r = await definirPhoto(f.valeur.id, new TextEncoder().encode("faux"), true);
    expect(r.ok).toBe(false);
    await expect(readFile(join(dossier, "auteurs-photos", `${f.valeur.id}.jpg`))).rejects.toThrow();
  });
});

describe("fiche", () => {
  it("aChange ignore les espaces de bord et les fins de ligne", () => {
    const f = ficheSchema.parse({
      ...saisieVide(),
      nom: "A",
      schema: 1,
      id: "a1",
      photo: null,
      version: 1,
      creeLe: new Date().toISOString(),
      modifieLe: new Date().toISOString(),
      archive: false,
    });
    expect(aChange(f, { ...saisieDepuisFiche(f), parcours: "  \r\n" })).toBe(false);
    expect(aChange(f, { ...saisieDepuisFiche(f), parcours: "x" })).toBe(true);
  });
});
