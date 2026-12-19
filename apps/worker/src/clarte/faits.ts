/**
 * Faits utilisables par les rédacteurs (4a.2-A) : module pur, sans accès base ni modèle.
 * Types d'entrée structurels : ils n'attendent pas 4a.1-A et acceptent les sorties R2/R3 telles quelles.
 */

export interface FaitR2 {
  id: string;
  claim: string;
  source: { url: string };
  date?: string;
  reliability?: number;
}

export interface FaitR3 {
  factId: string;
  status: "confirme" | "precaution" | "refute";
  note: string;
}

export interface FaitPourPrompt {
  id: string;
  claim: string;
  sourceUrl: string;
  date?: string;
  /** Présent si le fait n'est pas confirmé : à rendre visible au rédacteur. */
  reserve?: string;
}

export interface FaitsUtilisables {
  faits: FaitPourPrompt[];
  /** Identifiants des faits réfutés, exclus de tout ce qui part à l'écriture. */
  ecartes: string[];
}

export function faitsUtilisables(
  r2: { facts: readonly FaitR2[] } | null | undefined,
  r3: { facts: readonly FaitR3[] } | null | undefined,
): FaitsUtilisables {
  const verdicts = new Map<string, FaitR3>();
  for (const v of r3?.facts ?? []) verdicts.set(v.factId, v);

  const faits: FaitPourPrompt[] = [];
  const ecartes: string[] = [];
  for (const f of r2?.facts ?? []) {
    const v = verdicts.get(f.id);
    if (v?.status === "refute") {
      ecartes.push(f.id);
      continue;
    }
    const base: FaitPourPrompt = {
      id: f.id,
      claim: f.claim,
      sourceUrl: f.source.url,
      ...(f.date === undefined ? {} : { date: f.date }),
    };
    if (v === undefined) {
      faits.push({ ...base, reserve: "Non recoupé : à présenter avec prudence, sans certitude." });
    } else if (v.status === "precaution") {
      faits.push({ ...base, reserve: `À utiliser avec précaution : ${v.note}` });
    } else {
      faits.push(base);
    }
  }
  return { faits, ecartes };
}
