/** Texte de l'état de la connexion GitHub : pur, sans secret ni message technique. */

export const COMMANDE_CONNEXION = "pnpm --filter @bookforge/studio connexion:github";

export type ResultatTest =
  { ok: true; expireLe: string | null } | { ok: false; code: string; message: string };

export interface DescriptionConnexion {
  ton: "succes" | "alerte" | "danger" | "neutre";
  texte: string;
}

const JOURS = 86_400_000;

function dateFr(iso: string): string {
  return new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeZone: "UTC" }).format(
    new Date(iso),
  );
}

export function decrireConnexion(r: ResultatTest | null, maintenant: number): DescriptionConnexion {
  if (r === null) return { ton: "neutre", texte: "Connexion non testée : non fait." };
  if (!r.ok) return { ton: "danger", texte: r.message };
  if (r.expireLe === null) {
    return {
      ton: "succes",
      texte: "Connexion bonne. La date d'expiration de la clé est inconnue (non mesuré).",
    };
  }
  const t = Date.parse(r.expireLe);
  if (Number.isNaN(t))
    return {
      ton: "succes",
      texte: "Connexion bonne. La date d'expiration est illisible (non mesuré).",
    };
  const jours = Math.floor((t - maintenant) / JOURS);
  if (t <= maintenant)
    return {
      ton: "danger",
      texte: `La clé a expiré le ${dateFr(r.expireLe)}. Fais-en une nouvelle.`,
    };
  if (jours < 1)
    return {
      ton: "alerte",
      texte: `Connexion bonne, mais la clé expire aujourd'hui (le ${dateFr(r.expireLe)}).`,
    };
  if (jours < 14) {
    return {
      ton: "alerte",
      texte: `Connexion bonne, mais la clé expire dans ${jours} jour${jours > 1 ? "s" : ""} (le ${dateFr(r.expireLe)}).`,
    };
  }
  return { ton: "succes", texte: `Connexion bonne. La clé expire le ${dateFr(r.expireLe)}.` };
}
