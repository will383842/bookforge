/**
 * Citations et copies comparées aux sources enregistrées (5.5-A2, `clarte-1`).
 *
 * Module pur : ni base, ni réseau, ni horloge, ni appel IA. Même entrée, même sortie ;
 * les entrées ne sont jamais modifiées.
 *
 * Limites :
 * - une source en langue étrangère citée en français n'est pas rattachée ;
 * - une citation entièrement inventée n'est pas prouvée fausse : elle sort dans
 *   `nonRattachees` (information, pas un échec) ;
 * - ce n'est pas un contrôle de plagiat sur internet : seules les citations enregistrées
 *   des sources du livre sont comparées.
 */

import { normalizeForQuoteSearch } from "@bookforge/tribunal";
import type { EtatControle, TexteAControler } from "./inspiration";

export interface SourceEnregistree {
  factId: string;
  url: string;
  quote: string | null;
}
export interface PassageCite {
  ou: string;
  passage: string;
}
export interface CitationDeformee extends PassageCite {
  factId: string;
  attendu: string;
}
export interface CopieLongue extends PassageCite {
  factId: string;
  mots: number;
}
export interface ResultatCitations {
  etat: EtatControle;
  exactes: number;
  deformees: CitationDeformee[];
  copies: CopieLongue[];
  nonRattachees: PassageCite[];
  sourcesSansCitation: string[];
  detail: string;
}

/** Valeur de départ : aucun document ne la fixe, à revoir après le premier livre. */
export const SEUIL_COPIE_MOTS = 25;
const MIN_MOTS_PASSAGE = 5;
const MIN_MOTS_COMMUNS = 4;
const RATIO_DEFORMEE = 0.7;
const BARRIERE = "\u0001";

function mots(texte: string): string[] {
  return normalizeForQuoteSearch(texte).match(/[\p{L}\p{N}]+/gu) ?? [];
}

interface Decoupe {
  /** Suites de mots hors passages cités, séparées par les balises et les passages. */
  libres: string[][];
  cites: string[];
}

const FERMANTS: Record<string, string> = { "«": "»", "“": "”", '"': '"' };

/** Passages entre guillemets d'un bloc de texte ; un guillemet jamais fermé est du texte. */
function decouperBloc(bloc: string, out: Decoupe): void {
  const s = bloc.replace(/\{\{[\s\S]*?\}\}/g, BARRIERE);
  let debut = 0;
  let i = 0;
  while (i < s.length) {
    const ferme = FERMANTS[s[i] as string];
    if (ferme === undefined) {
      i++;
      continue;
    }
    const j = s.indexOf(ferme, i + 1);
    const reouvre = ferme === s[i] ? -1 : s.indexOf(s[i] as string, i + 1);
    if (j === -1 || (reouvre !== -1 && reouvre < j)) {
      i++;
      continue;
    }
    ajouterLibre(s.slice(debut, i), out);
    out.cites.push(s.slice(i + 1, j).replaceAll(BARRIERE, " "));
    i = j + 1;
    debut = i;
  }
  ajouterLibre(s.slice(debut), out);
}

function ajouterLibre(texte: string, out: Decoupe): void {
  for (const morceau of texte.split(BARRIERE)) {
    const m = mots(morceau);
    if (m.length > 0) out.libres.push(m);
  }
}

function decouper(texte: string): Decoupe {
  const out: Decoupe = { libres: [], cites: [] };
  let tampon: string[] = [];
  let citation: string[] = [];
  const viderTampon = () => {
    if (tampon.length > 0) decouperBloc(tampon.join("\n"), out);
    tampon = [];
  };
  const viderCitation = () => {
    if (citation.length > 0) out.cites.push(citation.join(" "));
    citation = [];
  };
  for (const ligne of texte.replace(/\r\n?/g, "\n").split("\n")) {
    const m = /^\s*>\s?(.*)$/.exec(ligne);
    if (m) {
      viderTampon();
      citation.push(m[1] ?? "");
    } else {
      viderCitation();
      tampon.push(ligne);
    }
  }
  viderTampon();
  viderCitation();
  return out;
}

interface SourceIndexee {
  factId: string;
  quote: string;
  mots: string[];
  chaine: string;
  quadrigrammes: Set<string>;
}

function indexer(source: SourceEnregistree): SourceIndexee | null {
  if (source.quote === null || source.quote.trim() === "") return null;
  const m = mots(source.quote);
  if (m.length === 0) return null;
  const quad = new Set<string>();
  for (let i = 0; i + MIN_MOTS_COMMUNS <= m.length; i++) {
    quad.add(m.slice(i, i + MIN_MOTS_COMMUNS).join(" "));
  }
  return {
    factId: source.factId,
    quote: source.quote.trim(),
    mots: m,
    chaine: ` ${m.join(" ")} `,
    quadrigrammes: quad,
  };
}

/** Chaque morceau (séparé par […]) se trouve, dans l'ordre, dans la source. */
function estExact(morceaux: string[][], s: SourceIndexee): boolean {
  let depuis = 0;
  for (const m of morceaux) {
    const pos = s.chaine.indexOf(` ${m.join(" ")} `, depuis);
    if (pos === -1) return false;
    depuis = pos + m.join(" ").length + 1;
  }
  return true;
}

function plusLongueSousSuite(a: readonly string[], b: readonly string[]): number {
  let prec = new Uint32Array(b.length + 1);
  let cour = new Uint32Array(b.length + 1);
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      cour[j] =
        a[i - 1] === b[j - 1]
          ? (prec[j - 1] as number) + 1
          : Math.max(prec[j] as number, cour[j - 1] as number);
    }
    [prec, cour] = [cour, prec];
  }
  return prec[b.length] as number;
}

function partageQuatreMots(a: readonly string[], s: SourceIndexee): boolean {
  for (let i = 0; i + MIN_MOTS_COMMUNS <= a.length; i++) {
    if (s.quadrigrammes.has(a.slice(i, i + MIN_MOTS_COMMUNS).join(" "))) return true;
  }
  return false;
}

/** Index global : suite de `k` mots d'une source → (source, position). Construit une seule fois. */
type IndexFenetres = Map<string, { source: number; position: number }[]>;

function indexerFenetres(indexees: readonly SourceIndexee[], k: number): IndexFenetres {
  const out: IndexFenetres = new Map();
  indexees.forEach((s, source) => {
    for (let i = 0; i + k <= s.mots.length; i++) {
      const cle = s.mots.slice(i, i + k).join(" ");
      const l = out.get(cle);
      if (l) l.push({ source, position: i });
      else out.set(cle, [{ source, position: i }]);
    }
  });
  return out;
}

interface CopieTrouvee {
  source: number;
  debut: number;
  mots: number;
}

/**
 * Copies d'une suite de mots libres : un seul parcours du texte contre l'index global.
 * Une copie plus courte incluse dans une plus longue au même endroit est écartée ; des copies
 * à des endroits différents restent distinctes, même identiques.
 */
function copiesDuLibre(
  libre: readonly string[],
  indexees: readonly SourceIndexee[],
  index: IndexFenetres,
  k: number,
): CopieTrouvee[] {
  if (libre.length < k) return [];
  const trouvees: CopieTrouvee[] = [];
  const fin = new Array<number>(indexees.length).fill(-1);
  for (let i = 0; i + k <= libre.length; i++) {
    const hits = index.get(libre.slice(i, i + k).join(" "));
    if (hits === undefined) continue;
    const meilleure = new Map<number, number>();
    for (const { source, position } of hits) {
      if (i < (fin[source] as number)) continue; // suite d'une copie déjà mesurée
      const s = indexees[source] as SourceIndexee;
      let n = k;
      while (
        i + n < libre.length &&
        position + n < s.mots.length &&
        libre[i + n] === s.mots[position + n]
      )
        n++;
      if (n > (meilleure.get(source) ?? 0)) meilleure.set(source, n);
    }
    for (const [source, n] of meilleure) {
      fin[source] = i + n;
      trouvees.push({ source, debut: i, mots: n });
    }
  }
  const parLongueur = [...trouvees].sort(
    (a, b) => b.mots - a.mots || a.debut - b.debut || a.source - b.source,
  );
  const gardees: CopieTrouvee[] = [];
  for (const c of parLongueur) {
    const incluse = gardees.some((g) => c.debut >= g.debut && c.debut + c.mots <= g.debut + g.mots);
    if (!incluse) gardees.push(c);
  }
  return gardees.sort((a, b) => a.debut - b.debut || a.source - b.source);
}

export function controlerCitations(
  textes: readonly TexteAControler[],
  sources: readonly SourceEnregistree[] | undefined,
  options?: { seuilCopieMots?: number },
): ResultatCitations {
  const seuil = options?.seuilCopieMots ?? SEUIL_COPIE_MOTS;
  if (!Number.isInteger(seuil) || seuil < 1) {
    throw new RangeError(
      `seuilCopieMots doit être un entier supérieur ou égal à 1 (reçu : ${String(seuil)})`,
    );
  }
  const vide = (etat: EtatControle, detail: string, sansCitation: string[] = []) => ({
    etat,
    exactes: 0,
    deformees: [],
    copies: [],
    nonRattachees: [],
    sourcesSansCitation: sansCitation,
    detail,
  });
  if (sources === undefined) {
    return vide("non_fait", "sources illisibles : comparaison non faite");
  }
  if (textes.length === 0) return vide("non_fait", "aucun texte à contrôler");
  if (sources.length === 0) return vide("reussi", "aucune source à comparer");

  const indexees: SourceIndexee[] = [];
  const sansCitation: string[] = [];
  for (const source of sources) {
    const i = indexer(source);
    if (i) indexees.push(i);
    else sansCitation.push(source.factId);
  }
  if (indexees.length === 0) {
    return vide(
      "non_fait",
      `aucune des ${sources.length} sources n'a de citation enregistrée : comparaison non faite`,
      sansCitation,
    );
  }

  const indexFenetres = indexerFenetres(indexees, seuil);
  let exactes = 0;
  const deformees: CitationDeformee[] = [];
  const copies: CopieLongue[] = [];
  const nonRattachees: PassageCite[] = [];

  for (const { ou, texte } of textes) {
    const decoupe = decouper(texte);

    for (const brut of decoupe.cites) {
      const morceaux = brut
        .split(/\[(?:…|\.\.\.)\]/)
        .map(mots)
        .filter((m) => m.length > 0);
      const plat = morceaux.flat();
      if (plat.length < MIN_MOTS_PASSAGE) continue;
      const passage = brut.replace(/\s+/g, " ").trim();
      if (indexees.some((s) => estExact(morceaux, s))) {
        exactes++;
        continue;
      }
      let proche: { s: SourceIndexee; ratio: number } | null = null;
      for (const s of indexees) {
        if (!partageQuatreMots(plat, s)) continue;
        const ratio = plusLongueSousSuite(plat, s.mots) / plat.length;
        if (ratio >= RATIO_DEFORMEE && (proche === null || ratio > proche.ratio)) {
          proche = { s, ratio };
        }
      }
      if (proche) {
        deformees.push({ ou, passage, factId: proche.s.factId, attendu: proche.s.quote });
      } else {
        nonRattachees.push({ ou, passage });
      }
    }

    for (const libre of decoupe.libres) {
      for (const c of copiesDuLibre(libre, indexees, indexFenetres, seuil)) {
        const passage = libre.slice(c.debut, c.debut + c.mots).join(" ");
        copies.push({
          ou,
          passage,
          factId: (indexees[c.source] as SourceIndexee).factId,
          mots: c.mots,
        });
      }
    }
  }

  const echoue = deformees.length > 0 || copies.length > 0;
  const morceaux = [
    `${exactes} citation(s) exacte(s)`,
    `${deformees.length} déformée(s)`,
    `${copies.length} copie(s) longue(s)`,
    `${nonRattachees.length} non rattachée(s)`,
  ];
  if (sansCitation.length > 0) {
    morceaux.push(
      `${sansCitation.length} ${sansCitation.length > 1 ? "sources sans citation" : "source sans citation"}`,
    );
  }
  return {
    etat: echoue ? "echoue" : "reussi",
    exactes,
    deformees,
    copies,
    nonRattachees,
    sourcesSansCitation: sansCitation,
    detail: morceaux.join(", "),
  };
}
