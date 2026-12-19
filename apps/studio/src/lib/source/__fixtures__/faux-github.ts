/**
 * Faux GitHub pour les tests de la source (aucun appel réel, aucun vrai jeton).
 * Jamais importé par du code de production.
 */
import { sha256 } from "../cache";
import { Jeton } from "../jeton";
import type { EtatLivre } from "../../../../../../packages/shared/src/console/etat";

export const TEMOIN = "github_pat_TEMOINSECRET0123456789abcdefghij";
export const SHA_A = "a".repeat(40);
export const SHA_B = "b".repeat(40);

export interface Appel {
  url: string;
  methode: string;
  entetes: Record<string, string>;
  corps?: string;
}

type Surcharge = (a: Appel) => Response | Error | undefined;

export interface Monde {
  t: number;
  appels: Appel[];
  etag: string;
  refs: Array<{ livre: string; sha: string }>;
  contenus: Map<string, Uint8Array | string>;
  sur: Surcharge | null;
  dispatch: number;
  runs: unknown[];
  jeton: Jeton | null;
  /** La clé « sur le disque » : relue après un oubli, comme le vrai lecteur. */
  disque: Jeton | null;
  /** Nombre de références rendues par page (GitHub : 100 par défaut). */
  parPage: number;
  oublies: number;
  maintenant(): number;
  lireJeton(): Promise<Jeton | null>;
  oublierJeton(): void;
  fetch: typeof fetch;
}

export function monde(livres: Array<{ livre: string; sha: string; etat: EtatLivre }>): Monde {
  const m: Monde = {
    t: Date.parse("2026-12-19T10:00:00Z"),
    appels: [] as Appel[],
    etag: '"e1"',
    refs: livres.map((l) => ({ livre: l.livre, sha: l.sha })),
    contenus: new Map<string, Uint8Array | string>(),
    sur: null as Surcharge | null,
    dispatch: 204,
    runs: [] as unknown[],
    jeton: new Jeton(TEMOIN) as Jeton | null,
    disque: new Jeton(TEMOIN) as Jeton | null,
    parPage: 100,
    oublies: 0,
    maintenant: () => m.t,
    lireJeton: async () => {
      m.jeton ??= m.disque;
      return m.jeton;
    },
    oublierJeton: () => {
      m.oublies++;
      m.jeton = null;
    },
    fetch: (async (entree: string | URL | Request, init?: RequestInit) => {
      const url = String(entree);
      const entetes = Object.fromEntries(
        Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [
          k.toLowerCase(),
          v,
        ]),
      );
      const a: Appel = {
        url,
        methode: init?.method ?? "GET",
        entetes,
        ...(typeof init?.body === "string" ? { corps: init.body } : {}),
      };
      m.appels.push(a);
      const s: Response | Error | undefined = m.sur?.(a);
      if (s instanceof Error) throw s;
      if (s !== undefined) return s;
      const u = new URL(url);
      const chemin = decodeURIComponent(u.pathname).replace("/repos/will383842/bookforge", "");
      if (chemin === "") {
        return Response.json(
          { private: true, full_name: "will383842/bookforge" },
          {
            headers: { "github-authentication-token-expiration": "2027-03-01 10:00:00 UTC" },
          },
        );
      }
      if (chemin === "/git/matching-refs/heads/lecture/") {
        if (entetes["if-none-match"] === m.etag) return new Response(null, { status: 304 });
        const page = Number(u.searchParams.get("page") ?? "1");
        const tranche = m.refs.slice((page - 1) * m.parPage, page * m.parPage);
        const entetesRep: Record<string, string> = {
          etag: m.etag,
          "x-ratelimit-remaining": "4000",
        };
        if (page * m.parPage < m.refs.length) {
          entetesRep.link = `<https://api.github.com/repos/will383842/bookforge/git/matching-refs/heads/lecture/?per_page=100&page=${page + 1}>; rel="next"`;
        }
        return Response.json(
          tranche.map((r: { livre: string; sha: string }) => ({
            ref: `refs/heads/lecture/${r.livre}`,
            object: { sha: r.sha },
          })),
          { headers: entetesRep },
        );
      }
      if (chemin.startsWith("/git/ref/heads/lecture/")) {
        const nom = chemin.slice("/git/ref/heads/lecture/".length);
        const r = m.refs.find((x: { livre: string; sha: string }) => x.livre === nom);
        return r === undefined
          ? new Response("{}", { status: 404 })
          : Response.json({ ref: `refs/heads/lecture/${nom}`, object: { sha: r.sha } });
      }
      if (chemin.startsWith("/contents/")) {
        const v = m.contenus.get(
          `${u.searchParams.get("ref")}:${chemin.slice("/contents/".length)}`,
        );
        if (v === undefined) return new Response("{}", { status: 404 });
        return new Response(typeof v === "string" ? v : Buffer.from(v));
      }
      if (chemin.endsWith("/dispatches") && a.methode === "POST") {
        return new Response(null, { status: m.dispatch });
      }
      if (chemin.includes("/actions/workflows/livre.yml/runs")) {
        return Response.json({ workflow_runs: m.runs });
      }
      return new Response("{}", { status: 404 });
    }) as typeof fetch,
  };
  for (const l of livres) {
    m.contenus.set(`${l.sha}:etat.json`, JSON.stringify(l.etat));
  }
  return m;
}

export const empreinteDe = (t: string | Uint8Array): string => sha256(t);
