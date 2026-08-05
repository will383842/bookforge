/**
 * Les briques d'interface partagées (docs/14 §1).
 *
 * Écrites à la main plutôt qu'installées : le dossier demande « shadcn/ui », c'est-à-dire
 * des composants COPIÉS dans le projet et modifiables — pas une dépendance. Ces briques
 * en sont l'esprit exact, réduites à ce que les écrans utilisent réellement (D-032).
 *
 * Règle commune : tout composant interactif porte un état de focus visible et un nom
 * accessible ; docs/14 §3.6 fait de la navigation clavier une exigence contractuelle,
 * pas une amélioration.
 */

import type { ComponentPropsWithoutRef, ReactNode } from "react";

export function joindre(...classes: (string | false | undefined | null)[]): string {
  return classes.filter(Boolean).join(" ");
}

/* ------------------------------------------------------------------- carte */

export function Carte({
  children,
  className,
  ...props
}: ComponentPropsWithoutRef<"div">): ReactNode {
  return (
    <div
      className={joindre(
        "rounded-[var(--radius-carte)] border border-bord bg-fond-carte p-5 shadow-sm",
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

/* ------------------------------------------------------------------ bouton */

type VarianteBouton = "principal" | "secondaire" | "discret" | "danger";

const STYLES_BOUTON: Record<VarianteBouton, string> = {
  principal: "bg-accent text-accent-encre hover:opacity-90",
  secondaire: "border border-bord bg-fond-carte text-encre hover:bg-fond-doux",
  discret: "text-encre-douce hover:bg-fond-doux hover:text-encre",
  danger: "border border-danger/40 bg-danger-doux text-danger hover:bg-danger/15",
};

export function Bouton({
  variante = "principal",
  className,
  children,
  ...props
}: ComponentPropsWithoutRef<"button"> & { variante?: VarianteBouton }): ReactNode {
  return (
    <button
      type="button"
      className={joindre(
        "inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium",
        "transition-opacity disabled:cursor-not-allowed disabled:opacity-50",
        STYLES_BOUTON[variante],
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}

/* ------------------------------------------------------------------ badge */

export type TonBadge = "neutre" | "accent" | "succes" | "alerte" | "danger";

const STYLES_BADGE: Record<TonBadge, string> = {
  neutre: "bg-fond-doux text-encre-douce",
  accent: "bg-accent-doux text-accent",
  succes: "bg-succes-doux text-succes",
  alerte: "bg-alerte-doux text-alerte",
  danger: "bg-danger-doux text-danger",
};

export function Badge({
  ton = "neutre",
  children,
  className,
  ...props
}: ComponentPropsWithoutRef<"span"> & { ton?: TonBadge }): ReactNode {
  return (
    <span
      className={joindre(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium",
        STYLES_BADGE[ton],
        className,
      )}
      {...props}
    >
      {children}
    </span>
  );
}

/* -------------------------------------------------------------- progression */

/**
 * Barre de progression HONNÊTE (docs/06 §6, docs/14 §3.2) : la valeur affichée est celle
 * qu'on connaît, et le libellé la double en texte — une barre sans chiffre laisse croire
 * ce qu'on veut, et un lecteur d'écran n'y lit rien.
 */
export function Progression({ valeur, libelle }: { valeur: number; libelle: string }): ReactNode {
  const pourcent = Math.round(Math.min(1, Math.max(0, valeur)) * 100);
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="text-encre-douce">{libelle}</span>
        <span className="font-medium tabular-nums">{pourcent} %</span>
      </div>
      <div
        role="progressbar"
        aria-valuenow={pourcent}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={libelle}
        className="h-2 w-full overflow-hidden rounded-full bg-fond-doux"
      >
        <div
          className="h-full rounded-full bg-accent transition-[width] duration-500"
          style={{ width: `${pourcent}%` }}
        />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------- état vide */

/** État vide soigné (docs/14 §1) : ce qui manque, et le geste qui le remplit. */
export function EtatVide({
  titre,
  explication,
  action,
}: {
  titre: string;
  explication: string;
  action?: ReactNode;
}): ReactNode {
  return (
    <Carte className="flex flex-col items-start gap-3 border-dashed">
      <h3 className="font-edition text-lg">{titre}</h3>
      <p className="max-w-prose text-sm text-encre-douce">{explication}</p>
      {action}
    </Carte>
  );
}

/* ------------------------------------------------------------------ erreur */

/**
 * Bandeau d'erreur (exigence UX 4, docs/14 §3) : « cause en français simple + action de
 * réparation en UN bouton ». Les deux sont obligatoires dans le type — une erreur sans
 * geste de réparation est une impasse, et le composant ne permet pas de l'écrire.
 */
export function BandeauErreur({
  cause,
  reparation,
  action,
}: {
  cause: string;
  reparation: string;
  action: ReactNode;
}): ReactNode {
  return (
    <div
      role="alert"
      data-testid="bandeau-erreur"
      className="flex flex-wrap items-center justify-between gap-4 rounded-[var(--radius-carte)] border border-danger/40 bg-danger-doux px-5 py-4"
    >
      <div className="space-y-1">
        <p className="font-medium text-danger">{cause}</p>
        <p className="text-sm text-encre-douce">{reparation}</p>
      </div>
      {action}
    </div>
  );
}
