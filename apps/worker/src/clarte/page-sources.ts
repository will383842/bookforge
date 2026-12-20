/**
 * Page Sources (6.5-A) : module pur, sans accès base ni modèle.
 * Seuls les faits utilisés dans un chapitre y figurent, dédoublonnés par adresse, dans un
 * ordre stable (premier chapitre, puis adresse). Un fait réfuté ou sans verdict encore utilisé
 * bloque : le livre ne doit pas citer ce qui n'est pas vérifié.
 */
import { echapperMarkdown, type ResultatPage } from "./page-legale.js";

export interface FaitPourSources {
  id: string;
  sourceUrl: string | null;
  sourceTitle: string | null;
  sourceDate: string | null;
  verdict: "confirme" | "precaution" | "refute" | null;
  chapitres: number[];
}

type Verdict = FaitPourSources["verdict"];
// Même règle que faits.ts : le plus sévère l'emporte ; l'absence de verdict est bloquante.
const GRAVITE = { confirme: 0, precaution: 1, null: 2, refute: 3 } as const;
const gravite = (v: Verdict): number => GRAVITE[v ?? "null"];

interface Entree {
  url: string;
  titre: string | null;
  date: string | null;
  hote: string;
  chapitre: number;
}

/** Garde le renseignement présent ; si les deux le sont, le plus petit : indépendant de l'ordre. */
function choisir(a: string | null, b: string | null): string | null {
  const x = a?.trim() || null;
  const y = b?.trim() || null;
  if (x === null) return y;
  if (y === null) return x;
  return x <= y ? x : y;
}

function fusionnerVerdict(a: Verdict, b: Verdict): Verdict {
  if (a === null) return b;
  if (b === null) return a;
  return gravite(a) >= gravite(b) ? a : b;
}

function adresseHttp(brut: string | null): URL | null {
  if (brut === null) return null;
  try {
    const u = new URL(brut.trim());
    return u.protocol === "http:" || u.protocol === "https:" ? u : null;
  } catch {
    return null;
  }
}

const comparer = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export function composerPageSources(
  faits: readonly FaitPourSources[],
  langue: string,
): ResultatPage {
  if (langue !== "fr" && langue !== "en") {
    return {
      page: null,
      absents: [],
      erreurs: [`Langue « ${langue} » : aucun texte prévu pour la page Sources (seuls fr et en).`],
    };
  }

  // Un fait peut arriver en plusieurs exemplaires : on fusionne par identifiant.
  const parId = new Map<string, FaitPourSources>();
  for (const f of [...faits].sort((a, b) => comparer(a.id, b.id))) {
    const e = parId.get(f.id);
    if (e === undefined) {
      parId.set(f.id, { ...f, chapitres: [...f.chapitres] });
      continue;
    }
    e.verdict = fusionnerVerdict(e.verdict, f.verdict);
    e.chapitres.push(...f.chapitres);
    e.sourceUrl = choisir(e.sourceUrl, f.sourceUrl);
    e.sourceTitle = choisir(e.sourceTitle, f.sourceTitle);
    e.sourceDate = choisir(e.sourceDate, f.sourceDate);
  }
  const utilises = [...parId.values()].filter((f) => f.chapitres.length > 0);

  const erreurs = utilises
    .filter((f) => f.verdict === null || f.verdict === "refute")
    .map(
      (f) =>
        `Fait « ${f.id} » utilisé dans le livre mais ${f.verdict === null ? "sans verdict" : "réfuté"} : à corriger avant la page Sources.`,
    );
  if (erreurs.length > 0) return { page: null, absents: [], erreurs };

  const absents: string[] = [];
  const parUrl = new Map<string, Entree>();
  for (const f of utilises) {
    const u = adresseHttp(f.sourceUrl);
    if (u === null) {
      absents.push(`Fait « ${f.id} » : adresse de source absente ou non HTTP`);
      continue;
    }
    if (u.username !== "" || u.password !== "") {
      absents.push(
        `Fait « ${f.id} » : adresse de source avec identifiant ou mot de passe, non imprimée`,
      );
      continue;
    }
    const url = u.href.replace(/[{}]/g, (c) => (c === "{" ? "%7B" : "%7D"));
    const chapitre = Math.min(...f.chapitres);
    const titre = f.sourceTitle?.trim() || null;
    const date = f.sourceDate?.trim() || null;
    const hote = u.hostname.replace(/^www\./, "");
    const e = parUrl.get(url);
    if (e === undefined) parUrl.set(url, { url, titre, date, hote, chapitre });
    else {
      e.chapitre = Math.min(e.chapitre, chapitre);
      e.titre = choisir(e.titre, titre);
      e.date = choisir(e.date, date);
    }
  }
  absents.sort(comparer);
  if (parUrl.size === 0) return { page: null, absents, erreurs: [] };

  const lignes = [...parUrl.values()]
    .sort((a, b) => a.chapitre - b.chapitre || comparer(a.url, b.url))
    .map(
      (e) =>
        `- ${echapperMarkdown(e.titre ?? e.hote)}${e.date === null ? "" : ` (${echapperMarkdown(e.date)})`} : <${e.url}>`,
    );
  return {
    page: { kind: "sources", titre: "Sources", contenu: lignes.join("\n") },
    absents,
    erreurs: [],
  };
}
