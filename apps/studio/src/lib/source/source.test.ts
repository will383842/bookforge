import { mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { enCours, termine } from "../../../../../packages/shared/src/console/exemples";
import type { EtatLivre } from "../../../../../packages/shared/src/console/etat";
import { sha256 } from "./cache";
import { creerSource } from "./source";
import { MESSAGE_TYPE_INCONNU } from "./types-fichier";
import { SHA_A, SHA_B, TEMOIN, empreinteDe, monde, type Monde } from "./__fixtures__/faux-github";

const TEXTES = ["Introduction du livre.", "Premier pas.", "Le geste juste."];

/** L'état d'exemple avec de VRAIES empreintes de texte (les exemples en ont de fausses). */
function etatAvecTextes(): { etat: EtatLivre; chemins: string[] } {
  const etat: EtatLivre = {
    ...enCours,
    chapitres: enCours.chapitres.map((c, i) =>
      c.chemin === null ? c : { ...c, empreinte: empreinteDe(TEXTES[i] ?? "x") },
    ),
  };
  return { etat, chemins: etat.chapitres.map((c) => c.chemin ?? "") };
}

let dossier: string;
beforeEach(async () => {
  dossier = await mkdtemp(join(tmpdir(), "bf-source-"));
});
afterEach(async () => {
  await rm(dossier, { recursive: true, force: true });
});

function prepare() {
  const { etat } = etatAvecTextes();
  const m = monde([{ livre: etat.id, sha: SHA_A, etat }]);
  etat.chapitres.forEach((c, i) => {
    if (c.chemin !== null) m.contenus.set(`${SHA_A}:${c.chemin}`, TEXTES[i] ?? "x");
  });
  const s = creerSource({ ...m, dossier });
  return { etat, m, s };
}

const contenusAppeles = (m: Monde) => m.appels.filter((a) => a.url.includes("/contents/"));

describe("200 : lecture cohérente (règle 16)", () => {
  it("lit l'état et le texte au MÊME SHA, jamais par nom de branche", async () => {
    const { etat, m, s } = prepare();
    const l = await s.lireLivre(etat.id);
    expect(l.ok && l.valeur.id).toBe(etat.id);
    const t = await s.lireTexte(etat.id, { nature: "chapitre", cle: "0" });
    expect(t.ok && t.valeur.texte).toBe(TEXTES[0]);
    for (const a of contenusAppeles(m)) {
      expect(a.url).toContain(`ref=${SHA_A}`);
    }
    expect(m.appels.some((a) => /ref=(lecture|main)/.test(a.url))).toBe(false);
    expect(m.appels[0]?.url).toContain("/git/matching-refs/heads/lecture/");
  });
  it("pose les en-têtes imposés, sans cache ni suivi de redirection", async () => {
    const { m, s } = prepare();
    await s.listerLivres();
    const a = m.appels[0]!;
    expect(a.entetes["x-github-api-version"]).toBe("2026-03-10");
    expect(a.entetes.authorization).toBe(`Bearer ${TEMOIN}`);
    expect(a.url.startsWith("https://api.github.com/repos/will383842/bookforge/")).toBe(true);
  });
  it("liste tous les livres en un appel de références", async () => {
    const { m, s } = prepare();
    const r = await s.listerLivres();
    expect(r.ok && r.valeur.length).toBe(1);
    expect(m.appels.filter((a) => a.url.includes("matching-refs"))).toHaveLength(1);
  });
  it("refuse un état dont l'identifiant diffère du nom de branche", async () => {
    const { etat, m, s } = prepare();
    m.refs = [{ livre: "ex-autre", sha: SHA_A }];
    m.contenus.set(`${SHA_A}:etat.json`, JSON.stringify(etat));
    const r = await s.lireLivre("ex-autre");
    expect(r.ok).toBe(false);
  });
  it("refuse un texte dont l'empreinte diffère de l'état (règle 19)", async () => {
    const { etat, m, s } = prepare();
    m.contenus.set(`${SHA_A}:${etat.chapitres[0]!.chemin}`, "autre texte");
    const t = await s.lireTexte(etat.id, { nature: "chapitre", cle: "0" });
    expect(!t.ok && t.message).toContain("en cours de mise à jour");
  });
  it("refuse une version d'état inconnue", async () => {
    const { etat, m, s } = prepare();
    m.contenus.set(`${SHA_A}:etat.json`, JSON.stringify({ ...etat, version: 2 }));
    const r = await s.lireLivre(etat.id);
    expect(!r.ok && r.code).toBe("version_inconnue");
  });
  it("refuse un état trop gros (2 Mo) ou illisible", async () => {
    const { etat, m, s } = prepare();
    m.contenus.set(`${SHA_A}:etat.json`, "x".repeat(2 * 1024 * 1024 + 10));
    const r = await s.lireLivre(etat.id);
    expect(!r.ok && r.code).toBe("trop_gros");
    m.contenus.set(`${SHA_A}:etat.json`, "pas du json");
    const r2 = await creerSource({
      ...m,
      dossier: await mkdtemp(join(tmpdir(), "bf-s2-")),
    }).lireLivre(etat.id);
    expect(!r2.ok && r2.code).toBe("reponse_invalide");
  });
});

describe("304 : le cache est rendu, aucun autre appel", () => {
  it("revalide par ETag et ne relit rien", async () => {
    const { etat, m, s } = prepare();
    await s.lireLivre(etat.id);
    const avant = m.appels.length;
    m.t += 30_000;
    const r = await s.lireLivre(etat.id);
    expect(r.ok && r.valeur.id).toBe(etat.id);
    expect(r.ok && r.depuisCache).toBe(true);
    const nouveaux = m.appels.slice(avant);
    expect(nouveaux).toHaveLength(1);
    expect(nouveaux[0]?.entetes["if-none-match"]).toBe(m.etag);
  });
  it("n'appelle pas deux fois en moins de 10 s (règle 28)", async () => {
    const { etat, m, s } = prepare();
    await s.lireLivre(etat.id);
    const avant = m.appels.length;
    m.t += 3_000;
    await s.lireLivre(etat.id);
    expect(m.appels.length).toBe(avant);
  });
  it("regroupe les lectures identiques simultanées", async () => {
    const { etat, m, s } = prepare();
    await Promise.all([s.lireLivre(etat.id), s.lireLivre(etat.id), s.listerLivres()]);
    expect(m.appels.filter((a) => a.url.includes("matching-refs")).length).toBe(1);
    expect(contenusAppeles(m)).toHaveLength(1);
  });
});

describe("erreurs de GitHub (règles 14 et 28)", () => {
  it("401 : « clé refusée ou expirée », jeton oublié, plus aucun appel avant un nouveau test", async () => {
    const { m, s } = prepare();
    m.sur = () => new Response("{}", { status: 401 });
    const r = await s.listerLivres();
    expect(!r.ok && r.code).toBe("jeton_refuse");
    expect(!r.ok && r.message).toContain("refusée ou expirée");
    expect(m.oublies).toBe(1);
    const avant = m.appels.length;
    m.t += 60_000;
    const r2 = await s.listerLivres();
    expect(!r2.ok && r2.code).toBe("jeton_refuse");
    expect(m.appels.length).toBe(avant);
    // un nouveau test de connexion relance les appels
    m.sur = null;
    m.jeton = (await import("./jeton")).Jeton ? new (await import("./jeton")).Jeton(TEMOIN) : null;
    const t = await s.testerConnexion();
    expect(t.ok).toBe(true);
    expect(m.appels.length).toBeGreaterThan(avant);
  });
  it("403 sans signe de limite : droit manquant", async () => {
    const { m, s } = prepare();
    m.sur = () => new Response("{}", { status: 403 });
    const r = await s.listerLivres();
    expect(!r.ok && r.code).toBe("droit_manquant");
  });
  it("limite (403 + remaining 0) : aucun appel avant l'heure dite", async () => {
    const { m, s } = prepare();
    const reset = Math.floor(m.t / 1000) + 600;
    m.sur = () =>
      new Response("{}", {
        status: 403,
        headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(reset) },
      });
    const r = await s.listerLivres();
    expect(!r.ok && r.code).toBe("limite_atteinte");
    expect(!r.ok && r.reessayerLe).toBe(new Date(reset * 1000).toISOString());
    const avant = m.appels.length;
    m.t += 300_000;
    await s.listerLivres();
    expect(m.appels.length).toBe(avant);
    m.t += 301_000;
    m.sur = null;
    const ok = await s.listerLivres();
    expect(ok.ok).toBe(true);
  });
  it("429 avec retry-after : respecté", async () => {
    const { m, s } = prepare();
    m.sur = () => new Response("{}", { status: 429, headers: { "retry-after": "120" } });
    await s.listerLivres();
    const avant = m.appels.length;
    m.t += 60_000;
    await s.listerLivres();
    expect(m.appels.length).toBe(avant);
    m.t += 61_000;
    m.sur = null;
    expect((await s.listerLivres()).ok).toBe(true);
  });
  it("arrête les lectures sous 500 appels restants (quota partagé)", async () => {
    const { m, s } = prepare();
    const reset = Math.floor(m.t / 1000) + 3000;
    m.sur = (a) =>
      a.url.includes("matching-refs")
        ? Response.json([], {
            headers: { "x-ratelimit-remaining": "499", "x-ratelimit-reset": String(reset) },
          })
        : undefined;
    await s.listerLivres();
    const avant = m.appels.length;
    m.t += 60_000;
    const r = await s.listerLivres();
    expect(m.appels.length).toBe(avant);
    expect(r.ok || r.code === "limite_atteinte").toBe(true);
  });
  it("budget local de 600 appels par heure", async () => {
    const { m, s } = prepare();
    m.sur = (a) =>
      a.url.includes("matching-refs") ? new Response("{}", { status: 500 }) : undefined;
    let dernier: Awaited<ReturnType<typeof s.listerLivres>> | null = null;
    for (let i = 0; i < 601; i++) {
      m.t += 11_000 / 20;
      dernier = await s.listerLivres();
    }
    expect(m.appels.length).toBe(600);
    expect(dernier && !dernier.ok && dernier.code).toBe("limite_atteinte");
  });
  it("404 : livre absent distingué du dépôt inaccessible", async () => {
    const { m, s } = prepare();
    const absent = await s.lireLivre("ex-inconnu");
    expect(!absent.ok && absent.message).toBe("Livre absent du dépôt.");
    m.sur = () => new Response("{}", { status: 404 });
    m.t += 60_000;
    const inacc = await s.lireLivre("ex-en-cours");
    expect(!inacc.ok && inacc.message).toContain("Dépôt inaccessible");
  });
  it("sans jeton : code jeton_absent", async () => {
    const { m, s } = prepare();
    m.jeton = null;
    const r = await s.listerLivres();
    expect(!r.ok && r.code).toBe("jeton_absent");
    expect(m.appels).toHaveLength(0);
  });
});

describe("hors ligne et cache (règle 29)", () => {
  it("rend le cache daté, refuse la commande", async () => {
    const { etat, m, s } = prepare();
    await s.lireLivre(etat.id);
    m.t += 60_000;
    m.sur = () => new Error(`réseau coupé ${TEMOIN}`);
    const r = await s.lireLivre(etat.id);
    expect(r.ok && r.depuisCache).toBe(true);
    expect(r.ok && r.alerte).toBe("hors_ligne");
    expect(r.ok && r.lueLe).toBe("2026-12-19T10:00:00.000Z");
    const e = await s.envoyer({
      version: 1,
      id: "cmd-hors-ligne",
      livre: etat.id,
      type: "arreter",
    });
    expect(e.statut).toBe("refusee");
  });
  it("ignore un cache corrompu sans lever", async () => {
    const { etat, m, s } = prepare();
    await s.lireLivre(etat.id);
    const racine = join(dossier, "cache", etat.id, SHA_A);
    for (const f of await readdir(racine)) await writeFile(join(racine, f), "corrompu\u0000");
    await writeFile(join(dossier, "cache", "refs.json"), "{pas json");
    m.t += 60_000;
    m.refs = [{ livre: etat.id, sha: SHA_A }];
    const s2 = creerSource({ ...m, dossier });
    const r = await s2.lireLivre(etat.id);
    expect(r.ok).toBe(true);
  });
  it("ne garde que deux SHA par livre, écriture atomique", async () => {
    const { etat, m, s } = prepare();
    for (const sha of [SHA_B, "c".repeat(40), "d".repeat(40)]) {
      m.contenus.set(`${sha}:etat.json`, JSON.stringify(etat));
      m.refs = [{ livre: etat.id, sha }];
      m.etag = `"${sha}"`;
      m.t += 60_000;
      await s.lireLivre(etat.id);
      await new Promise((r) => setTimeout(r, 15));
    }
    const shas = await readdir(join(dossier, "cache", etat.id));
    expect(shas).toHaveLength(2);
    expect(shas).not.toContain(SHA_B);
    const fichiers = await readdir(join(dossier, "cache", etat.id, "d".repeat(40)));
    expect(fichiers.some((f) => f.endsWith(".tmp"))).toBe(false);
  });
});

describe("jeton : jamais dans un retour, une erreur, un journal ni un cache", () => {
  async function tousLesFichiers(d: string): Promise<string[]> {
    const sortie: string[] = [];
    for (const n of await readdir(d)) {
      const p = join(d, n);
      if ((await stat(p)).isDirectory()) sortie.push(...(await tousLesFichiers(p)));
      else sortie.push(p);
    }
    return sortie;
  }
  it("même si fetch lève une erreur qui le contient", async () => {
    const { etat, m, s } = prepare();
    const retours: unknown[] = [];
    retours.push(await s.lireLivre(etat.id), await s.listerLivres(), await s.testerConnexion());
    m.t += 60_000;
    m.sur = () => new Error(`Authorization: Bearer ${TEMOIN}`);
    retours.push(
      await s.lireLivre(etat.id),
      await s.listerLivres(),
      await s.testerConnexion(),
      await s.lireTexte(etat.id, { nature: "chapitre", cle: "0" }),
      await s.envoyer({ version: 1, id: "cmd-fuite-1", livre: etat.id, type: "arreter" }),
      await s.verifierEnvoi("cmd-fuite-1"),
    );
    m.sur = () => new Response(TEMOIN, { status: 500, headers: { "x-secret": TEMOIN } });
    m.t += 60_000;
    retours.push(await s.listerLivres());
    expect(JSON.stringify(retours)).not.toContain(TEMOIN);
    for (const f of await tousLesFichiers(dossier)) {
      expect((await readFile(f, "utf8")).includes(TEMOIN)).toBe(false);
    }
  });
});

describe("chemins hostiles : refusés sans appel réseau (règle 18)", () => {
  const hostiles = [
    "%2e%2e/x",
    "a?ref=main",
    "a#b",
    ".git/config",
    "a/./b",
    "x/..y/.",
    "a:b",
    "a b",
  ];
  it.each(hostiles)("refuse %s", async (chemin) => {
    const { etat, m } = prepare();
    const piege: EtatLivre = {
      ...etat,
      chapitres: etat.chapitres.map((c, i) => (i === 0 ? { ...c, chemin } : c)),
    };
    m.contenus.set(`${SHA_A}:etat.json`, JSON.stringify(piege));
    const s = creerSource({ ...m, dossier });
    const avant = m.appels.length;
    const r = await s.lireTexte(etat.id, { nature: "chapitre", cle: "0" });
    expect(r.ok).toBe(false);
    const apres = m.appels
      .slice(avant)
      .filter((a) => a.url.includes("/contents/") && !a.url.includes("etat.json"));
    expect(apres).toHaveLength(0);
  });
  it("refuse les chemins que le schéma de l'état refuse déjà (\\, C:, //)", async () => {
    const { etat, m } = prepare();
    for (const chemin of ["..\\x", "C:x", "//hote/x"]) {
      const piege = {
        ...etat,
        chapitres: etat.chapitres.map((c, i) => (i === 0 ? { ...c, chemin } : c)),
      };
      m.contenus.set(`${SHA_A}:etat.json`, JSON.stringify(piege));
      const s = creerSource({ ...m, dossier: await mkdtemp(join(tmpdir(), "bf-h-")) });
      const r = await s.lireTexte(etat.id, { nature: "chapitre", cle: "0" });
      expect(r.ok).toBe(false);
    }
    expect(contenusAppeles(m).every((a) => a.url.includes("etat.json"))).toBe(true);
  });
  it("refuse une référence inconnue ou une nature inconnue", async () => {
    const { etat, s } = prepare();
    expect((await s.lireTexte(etat.id, { nature: "chapitre", cle: "999" })).ok).toBe(false);
    expect((await s.lireTexte(etat.id, { nature: "evil" as never, cle: "0" })).ok).toBe(false);
    expect((await s.lireTexte("../x", { nature: "chapitre", cle: "0" })).ok).toBe(false);
  });
});

describe("pièces de Release (règle 20)", () => {
  const PIECE = Buffer.from("%PDF-1.7 contenu de test");
  const digest = `sha256:${sha256(PIECE)}`;

  function avecPiece(opts: { digest?: string | null; lieu?: string } = {}) {
    const { etat: base } = etatAvecTextes();
    const etat: EtatLivre = {
      ...termine,
      fichiersPublies: [{ nom: "Livre", chemin: "publie/livre.pdf", empreinte: sha256(PIECE) }],
    };
    void base;
    const m = monde([{ livre: etat.id, sha: SHA_A, etat }]);
    m.sur = (a) => {
      if (a.url.includes("/releases/tags/lecture-ex-termine")) {
        return Response.json({
          assets: [
            {
              id: 77,
              name: "livre.pdf",
              size: PIECE.length,
              ...(opts.digest === null ? {} : { digest: opts.digest ?? digest }),
            },
          ],
        });
      }
      if (a.url.endsWith("/releases/assets/77")) {
        return new Response(null, {
          status: 302,
          headers: {
            location: opts.lieu ?? "https://release-assets.githubusercontent.com/signe?sig=SECRET",
          },
        });
      }
      if (a.url.startsWith("https://release-assets.githubusercontent.com/"))
        return new Response(PIECE);
      return undefined;
    };
    return { m, s: creerSource({ ...m, dossier }), etat };
  }

  it("télécharge : une redirection https, hôte autorisé, SANS Authorization", async () => {
    const { m, s } = avecPiece();
    const r = await s.ouvrirFichier("ex-termine", { nature: "publie", cle: "Livre" });
    expect(r.ok && r.valeur.type).toBe("application/pdf");
    const second = m.appels[m.appels.length - 1]!;
    expect(second.url.startsWith("https://release-assets.githubusercontent.com/")).toBe(true);
    expect(second.entetes.authorization).toBeUndefined();
    const premier = m.appels.find((a) => a.url.endsWith("/releases/assets/77"))!;
    expect(premier.entetes.authorization).toContain("Bearer");
    expect(JSON.stringify(r)).not.toContain("SECRET");
    expect(r.ok && r.valeur.nom).toBe("livre.pdf");
  });
  it.each([
    ["hôte étranger", "https://evil.test/x"],
    ["http", "http://release-assets.githubusercontent.com/x"],
    ["port étranger", "https://release-assets.githubusercontent.com:8443/x"],
    ["illisible", "pas une url"],
  ])("refuse la redirection : %s", async (_n, lieu) => {
    const { m, s } = avecPiece({ lieu });
    const r = await s.ouvrirFichier("ex-termine", { nature: "publie", cle: "Livre" });
    expect(r.ok).toBe(false);
    expect(m.appels.some((a) => a.url.startsWith("https://evil.test"))).toBe(false);
  });
  it("refuse un digest faux ou absent", async () => {
    expect(
      (
        await avecPiece({ digest: `sha256:${"0".repeat(64)}` }).s.ouvrirFichier("ex-termine", {
          nature: "publie",
          cle: "Livre",
        })
      ).ok,
    ).toBe(false);
    expect(
      (
        await avecPiece({ digest: null }).s.ouvrirFichier("ex-termine", {
          nature: "publie",
          cle: "Livre",
        })
      ).ok,
    ).toBe(false);
  });
  it("ne garde pas les PDF en cache", async () => {
    const { s } = avecPiece();
    await s.ouvrirFichier("ex-termine", { nature: "publie", cle: "Livre" });
    const dossiers = await readdir(join(dossier, "cache", "ex-termine", SHA_A)).catch(() => []);
    expect(dossiers.length).toBeLessThanOrEqual(1);
  });
});

describe("rendu (règle 22)", () => {
  it("HTML déguisé en PNG refusé ; vrai PNG accepté", async () => {
    const { etat: e } = etatAvecTextes();
    const etat: EtatLivre = { ...termine, couverture: "couverture/face.png" };
    void e;
    const m = monde([{ livre: etat.id, sha: SHA_A, etat }]);
    const s = creerSource({ ...m, dossier });
    m.contenus.set(`${SHA_A}:couverture/face.png`, "<html><script>alert(1)</script></html>");
    const r = await s.ouvrirFichier(etat.id, { nature: "couverture", cle: "x" });
    expect(!r.ok && r.message).toBe(MESSAGE_TYPE_INCONNU);
    m.contenus.set(
      `${SHA_A}:couverture/face.png`,
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]),
    );
    const s2 = creerSource({ ...m, dossier: await mkdtemp(join(tmpdir(), "bf-png-")) });
    const ok = await s2.ouvrirFichier(etat.id, { nature: "couverture", cle: "x" });
    expect(ok.ok && ok.valeur.type).toBe("image/png");
  });
});

describe("testerConnexion (règle 15)", () => {
  it("rend l'expiration ; échoue si le dépôt n'est pas privé", async () => {
    const { m, s } = prepare();
    const r = await s.testerConnexion();
    expect(r.ok && r.valeur.expireLe).toBe("2027-03-01T10:00:00.000Z");
    m.sur = (a) =>
      a.url.endsWith("/bookforge")
        ? Response.json({ private: false, full_name: "will383842/bookforge" })
        : undefined;
    const p = await s.testerConnexion();
    expect(!p.ok && p.code).toBe("depot_public");
  });
});

describe("livres non lus (3.8i point 1)", () => {
  it("rend les livres lus ET la liste de ceux qu'on n'a pas pu lire, avec une raison", async () => {
    const { etat, m, s } = prepare();
    m.refs = [
      { livre: etat.id, sha: SHA_A },
      { livre: "ex-casse", sha: SHA_B },
    ];
    m.contenus.set(`${SHA_B}:etat.json`, "pas du json");
    const r = await s.listerLivresEtNonLus();
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.valeur.livres.map((l) => l.id)).toEqual([etat.id]);
    expect(r.valeur.nonLus).toHaveLength(1);
    expect(r.valeur.nonLus[0]?.livre).toBe("ex-casse");
    expect(r.valeur.nonLus[0]?.raison).not.toBe("");
  });
  it("tous illisibles : aucun livre, mais tous listés (jamais « aucune dépense »)", async () => {
    const { etat, m, s } = prepare();
    m.contenus.set(`${SHA_A}:etat.json`, "pas du json");
    const r = await s.listerLivresEtNonLus();
    expect(r.ok && r.valeur.livres).toEqual([]);
    expect(r.ok && r.valeur.nonLus.map((x) => x.livre)).toEqual([etat.id]);
  });
  it("listerLivres garde sa signature et son comportement (liste seule)", async () => {
    const { etat, m, s } = prepare();
    m.refs = [
      { livre: etat.id, sha: SHA_A },
      { livre: "ex-casse", sha: SHA_B },
    ];
    m.contenus.set(`${SHA_B}:etat.json`, "pas du json");
    const r = await s.listerLivres();
    expect(r.ok && r.valeur.map((l) => l.id)).toEqual([etat.id]);
  });
});
