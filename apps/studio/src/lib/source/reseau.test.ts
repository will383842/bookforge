import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { enCours } from "../../../../../packages/shared/src/console/exemples";
import type { EtatLivre } from "../../../../../packages/shared/src/console/etat";
import { creerClient } from "./client-github";
import { creerSource } from "./source";
import { Jeton } from "./jeton";
import { SHA_A, TEMOIN, monde } from "./__fixtures__/faux-github";

let dossier: string;
beforeEach(async () => {
  dossier = await mkdtemp(join(tmpdir(), "bf-reseau-"));
});
afterEach(async () => {
  await rm(dossier, { recursive: true, force: true });
});

const sha = (i: number) => i.toString(16).padStart(40, "0");
function plusieursLivres(n: number) {
  const livres = Array.from({ length: n }, (_, i) => {
    const id = `ex-livre-${String(i).padStart(3, "0")}`;
    return { livre: id, sha: sha(i + 1), etat: { ...enCours, id } as EtatLivre };
  });
  const m = monde(livres);
  return { m, livres, s: creerSource({ ...m, dossier }) };
}

describe("liste des livres : pagination (PR 24, point 1)", () => {
  it("suit Link rel=next : 35 livres sur deux pages sont tous rendus", async () => {
    const { m, s } = plusieursLivres(35);
    m.parPage = 30;
    const r = await s.listerLivres();
    expect(r.ok && r.valeur).toHaveLength(35);
    const pages = m.appels.filter((a) => a.url.includes("matching-refs"));
    expect(pages).toHaveLength(2);
    expect(pages[1]!.url).toContain("page=2");
  });

  it("une borne de pages : au-delà, échec clair, jamais une liste tronquée", async () => {
    const { m, s } = plusieursLivres(14);
    m.parPage = 1;
    const r = await s.listerLivres();
    expect(r.ok).toBe(false);
    expect(!r.ok && r.message).toContain("Trop de livres");
    expect(m.appels.filter((a) => a.url.includes("matching-refs")).length).toBeLessThanOrEqual(10);
  });

  it("ignore un lien « suivant » qui sort du dépôt", async () => {
    const { m, s } = plusieursLivres(2);
    m.sur = (a) =>
      a.url.includes("matching-refs")
        ? Response.json([], {
            headers: { link: '<https://evil.example/x>; rel="next"', etag: '"x"' },
          })
        : undefined;
    const r = await s.listerLivres();
    expect(r.ok && r.valeur).toEqual([]);
    expect(m.appels.some((a) => a.url.includes("evil.example"))).toBe(false);
  });
});

describe("cache refs.json : forme validée (point 8)", () => {
  it("une forme invalide est ignorée : lecture complète, aucun If-None-Match", async () => {
    const { m, s } = plusieursLivres(2);
    await mkdir(join(dossier, "cache"), { recursive: true });
    await writeFile(
      join(dossier, "cache", "refs.json"),
      JSON.stringify({ etag: '"e1"', lueLe: 12, refs: [{ livre: "../x", sha: "zz" }] }),
    );
    const r = await s.listerLivres();
    expect(r.ok && r.valeur).toHaveLength(2);
    const premier = m.appels.find((a) => a.url.includes("matching-refs"))!;
    expect(premier.entetes["if-none-match"]).toBeUndefined();
  });

  it("une forme valide sert bien d'ETag", async () => {
    const { m, s } = plusieursLivres(1);
    await s.listerLivres();
    m.t += 60_000;
    await s.listerLivres();
    const dernier = m.appels.filter((a) => a.url.includes("matching-refs")).at(-1)!;
    expect(dernier.entetes["if-none-match"]).toBe('"e1"');
  });
});

describe("réponses mal formées : un code fermé, jamais d'exception (point 17)", () => {
  it("retry-after énorme", async () => {
    const { m, s } = plusieursLivres(1);
    m.sur = () =>
      new Response("{}", { status: 429, headers: { "retry-after": "99999999999999999999" } });
    const r = await s.listerLivres();
    expect(!r.ok && r.code).toBe("limite_atteinte");
  });

  it("x-ratelimit-reset énorme", async () => {
    const { m, s } = plusieursLivres(1);
    m.sur = () =>
      new Response("{}", {
        status: 403,
        headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": "99999999999999999999" },
      });
    const r = await s.listerLivres();
    expect(!r.ok && r.code).toBe("limite_atteinte");
    const r2 = await s.listerLivres();
    expect(r2.ok).toBe(false);
  });

  it("corps `null` partout où l'on attend un objet", async () => {
    const { m, s } = plusieursLivres(1);
    m.sur = (a) =>
      a.url.includes("matching-refs") ? undefined : new Response("null", { status: 200 });
    expect((await s.listerLivres()).ok).toBe(true);
    const t = await s.testerConnexion();
    expect(!t.ok && t.code).toBe("reponse_invalide");
    m.sur = (a) =>
      a.url.endsWith("/bookforge") || a.url.includes("matching-refs")
        ? undefined
        : new Response("null", { status: 200 });
    const liste = await s.lireLivre("ex-livre-000");
    expect(liste.ok || liste.code).toBeTruthy();
  });

  it("références nulles dans la liste : ignorées", async () => {
    const { m, s } = plusieursLivres(1);
    m.sur = (a) =>
      a.url.includes("matching-refs")
        ? Response.json([
            null,
            3,
            { ref: null },
            { ref: "refs/heads/lecture/ex-livre-000", object: null },
          ])
        : undefined;
    const r = await s.listerLivres();
    expect(r.ok && r.valeur).toEqual([]);
  });

  it("une exception inattendue du réseau ne sort jamais de la source", async () => {
    const { m, s } = plusieursLivres(1);
    m.sur = () => {
      throw new TypeError("boum");
    };
    const r = await s.listerLivres();
    expect(r.ok).toBe(false);
  });
});

describe("pièces : empreinte manquante, délais, un seul téléchargement (points 11 et 16)", () => {
  const SANS = { fetch: (() => Promise.reject(new Error("non"))) as typeof fetch };
  function client(f: typeof fetch, delais?: { entetes: number; inactivite: number }) {
    return creerClient({
      fetch: f,
      maintenant: () => Date.parse("2026-12-19T10:00:00Z"),
      lireJeton: async () => new Jeton(TEMOIN),
      ...(delais ? { delais } : {}),
    });
  }
  const DIGEST = `sha256:${"0".repeat(64)}`;

  it("dit qu'il manque l'empreinte de la pièce", async () => {
    const c = client(SANS.fetch);
    const r = await c.piece(5, null, 1000);
    expect(!r.ok && r.message).toContain("empreinte");
  });

  it("des en-têtes qui n'arrivent pas : abandon au délai d'en-têtes", async () => {
    const f = ((_u: string, init?: RequestInit) =>
      new Promise((_ok, ko) => {
        init?.signal?.addEventListener("abort", () => ko(new Error("abandon")));
      })) as unknown as typeof fetch;
    const c = client(f, { entetes: 20, inactivite: 1000 });
    const r = await c.piece(5, DIGEST, 1000);
    expect(!r.ok && r.code).toBe("hors_ligne");
  });

  it("un corps qui s'arrête : abandon au délai d'inactivité", async () => {
    const f = (async (_u: string, init?: RequestInit) => {
      const corps = new ReadableStream<Uint8Array>({
        start(ctl) {
          ctl.enqueue(new Uint8Array([1, 2, 3]));
          init?.signal?.addEventListener("abort", () => ctl.error(new Error("abandon")));
        },
      });
      return new Response(corps, { status: 200 });
    }) as unknown as typeof fetch;
    const c = client(f, { entetes: 1000, inactivite: 30 });
    const r = await c.piece(5, DIGEST, 1000);
    expect(!r.ok && r.code).toBe("hors_ligne");
  });

  it("un gros corps lent mais vivant dépasse le délai d'en-têtes sans être coupé", async () => {
    const f = (async () => {
      let i = 0;
      const corps = new ReadableStream<Uint8Array>({
        async pull(ctl) {
          await new Promise((r) => setTimeout(r, 15));
          ctl.enqueue(new Uint8Array([i]));
          if (++i === 6) ctl.close();
        },
      });
      return new Response(corps, { status: 200 });
    }) as unknown as typeof fetch;
    const c = client(f, { entetes: 40, inactivite: 200 });
    const r = await c.piece(5, DIGEST, 1000);
    // 6 × 15 ms > 40 ms : seul le digest (faux ici) refuse, pas un délai.
    expect(!r.ok && r.code).toBe("reponse_invalide");
  });

  it("un seul téléchargement de pièce à la fois", async () => {
    const journal: string[] = [];
    const f = (async (u: string) => {
      journal.push(`debut ${u.split("/").at(-1)}`);
      await new Promise((r) => setTimeout(r, 20));
      journal.push(`fin ${u.split("/").at(-1)}`);
      return new Response(new Uint8Array([1]), { status: 200 });
    }) as unknown as typeof fetch;
    const c = client(f);
    await Promise.all([c.piece(1, DIGEST, 10), c.piece(2, DIGEST, 10)]);
    expect(journal).toEqual(["debut 1", "fin 1", "debut 2", "fin 2"]);
  });
});

describe("garde « ce livre existe déjà » : branche exacte (point 1)", () => {
  it("interroge la branche exacte du livre en plus de la liste", async () => {
    const { m, s } = plusieursLivres(1);
    const lancer = {
      version: 1,
      id: "cmd-00000000-0000-4000-8000-000000000001",
      livre: "ex-nouveau",
      type: "lancer",
      titre: "T",
      sousTitre: null,
      auteur: "A",
      sujet: "s",
      lecteur: "l",
      typeLivre: "guide",
      style: "clair",
      styleModele: null,
      mentionAxionIa: false,
      histoires: [],
      longueurVisee: 30000,
      formatPapier: "6x9",
      paiement: "credits_api",
      plafondCentimes: 5000,
    };
    // la liste ne montre pas la branche (page manquante), la branche exacte existe
    m.refs.push({ livre: "ex-nouveau", sha: SHA_A });
    const vue = m.refs.slice();
    m.sur = (a) =>
      a.url.includes("matching-refs")
        ? Response.json(
            vue
              .filter((r) => r.livre !== "ex-nouveau")
              .map((r) => ({ ref: `refs/heads/lecture/${r.livre}`, object: { sha: r.sha } })),
            { headers: { etag: '"z"' } },
          )
        : undefined;
    const r = await s.envoyer(lancer);
    expect(r.statut).toBe("refusee");
    expect(m.appels.some((a) => a.url.includes("/git/ref/heads/lecture/ex-nouveau"))).toBe(true);
    expect(m.appels.filter((a) => a.methode === "POST")).toHaveLength(0);
  });
});

describe("livres signalés, jamais retirés en silence (point 6)", () => {
  it("état invalide, version inconnue, trop gros : dans `problemes` avec la raison", async () => {
    const { m, s } = plusieursLivres(4);
    m.contenus.set(`${sha(1)}:etat.json`, "{pas du json");
    m.contenus.set(`${sha(2)}:etat.json`, JSON.stringify({ version: 99 }));
    m.contenus.set(`${sha(3)}:etat.json`, "x".repeat(2 * 1024 * 1024 + 10));
    const r = await s.listerLivres();
    expect(r.ok && r.valeur.map((e) => e.id)).toEqual(["ex-livre-003"]);
    const p = r.ok ? (r.problemes ?? []) : [];
    expect(p.map((x) => [x.livre, x.code]).sort()).toEqual([
      ["ex-livre-000", "reponse_invalide"],
      ["ex-livre-001", "version_inconnue"],
      ["ex-livre-002", "trop_gros"],
    ]);
    expect(p.every((x) => x.message.length > 10)).toBe(true);
  });

  it("aucun problème : champ absent", async () => {
    const { s } = plusieursLivres(1);
    const r = await s.listerLivres();
    expect(r.ok && r.problemes).toBeUndefined();
  });
});

describe("testerConnexion (points 9 et 14)", () => {
  it("oublie d'abord la clé gardée en mémoire", async () => {
    const { m, s } = plusieursLivres(1);
    const t = await s.testerConnexion();
    expect(t.ok).toBe(true);
    expect(m.oublies).toBe(1);
  });

  it("au plus un appel par 10 secondes", async () => {
    const { m, s } = plusieursLivres(1);
    await s.testerConnexion();
    const avant = m.appels.length;
    m.t += 5_000;
    const r = await s.testerConnexion();
    expect(!r.ok && r.code).toBe("limite_atteinte");
    expect(m.appels.length).toBe(avant);
    m.t += 6_000;
    expect((await s.testerConnexion()).ok).toBe(true);
    expect(m.appels.length).toBeGreaterThan(avant);
  });

  it("deux tests simultanés : un seul appel", async () => {
    const { m, s } = plusieursLivres(1);
    await Promise.all([s.testerConnexion(), s.testerConnexion()]);
    expect(m.appels.filter((a) => a.url.endsWith("/bookforge"))).toHaveLength(1);
  });
});
