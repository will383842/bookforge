/**
 * Les briques d'interface du Studio (docs/14 §1).
 *
 * IDIOME shadcn/ui : des composants COPIÉS dans le projet et modifiables, bâtis sur
 * `class-variance-authority` pour les variantes et `tailwind-merge` pour que la classe
 * passée par l'appelant gagne toujours contre celle du composant. C'est ce dernier point
 * qui distingue une vraie brique d'un helper de concaténation : `joindre()` produisait
 * `px-4 px-2`, où c'est le premier qui gagnait — l'appelant croyait surcharger et ne
 * surchargeait rien.
 *
 * Règle commune : tout composant interactif porte un focus visible et un nom accessible.
 * docs/14 §3.6 fait de la navigation clavier une exigence contractuelle, pas une finition.
 *
 * Les ICÔNES sont un paramètre, jamais un enfant décoratif : elles passent `aria-hidden` et
 * le texte reste la source du nom accessible. Une interface qui ne se lit qu'en pictogrammes
 * ne se lit pas.
 */

import { cva, type VariantProps } from "class-variance-authority";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import type { ComponentPropsWithoutRef, ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { urlDuFichier } from "@/lib/url-fichier";

/** Fusionne les classes en laissant la DERNIÈRE gagner sur le même utilitaire Tailwind. */
export function cn(...classes: ClassValue[]): string {
  return twMerge(clsx(classes));
}

/** Ancien nom, conservé le temps que les écrans migrent. */
export const joindre = cn;

/* ------------------------------------------------------------------- carte */

const carte = cva(
  "rounded-[var(--radius-carte)] border border-bord bg-fond-carte transition-[box-shadow,border-color,transform] duration-200",
  {
    variants: {
      padding: { normal: "p-5", serre: "p-4", aucun: "p-0" },
      /**
       * `survol` n'est PAS décoratif : il dit qu'une carte est cliquable. Une carte qui ne
       * réagit pas au pointeur passe pour un panneau d'information, et l'utilisateur ne
       * l'essaie pas.
       */
      survol: {
        oui: "hover:-translate-y-0.5 hover:border-accent/40 hover:shadow-lg",
        non: "shadow-sm",
      },
    },
    defaultVariants: { padding: "normal", survol: "non" },
  },
);

export function Carte({
  className,
  padding,
  survol,
  children,
  ...props
}: ComponentPropsWithoutRef<"div"> & VariantProps<typeof carte>): ReactNode {
  return (
    <div className={cn(carte({ padding, survol }), className)} {...props}>
      {children}
    </div>
  );
}

/* ------------------------------------------------------------------ bouton */

const bouton = cva(
  cn(
    "inline-flex shrink-0 items-center justify-center gap-2 rounded-lg font-medium",
    "transition-[background-color,opacity,transform] duration-150 active:scale-[0.98]",
    "disabled:pointer-events-none disabled:opacity-50",
  ),
  {
    variants: {
      variante: {
        principal: "bg-accent text-accent-encre shadow-sm hover:opacity-90",
        secondaire: "border border-bord bg-fond-carte text-encre hover:bg-fond-doux",
        discret: "text-encre-douce hover:bg-fond-doux hover:text-encre",
        danger: "border border-danger/40 bg-danger-doux text-danger hover:bg-danger/15",
      },
      taille: {
        normal: "px-4 py-2 text-sm",
        petit: "px-3 py-1.5 text-xs",
        grand: "px-5 py-2.5 text-base",
      },
    },
    defaultVariants: { variante: "principal", taille: "normal" },
  },
);

export function Bouton({
  variante,
  taille,
  icone: Icone,
  className,
  children,
  ...props
}: ComponentPropsWithoutRef<"button"> &
  VariantProps<typeof bouton> & { icone?: LucideIcon }): ReactNode {
  return (
    <button type="button" className={cn(bouton({ variante, taille }), className)} {...props}>
      {Icone !== undefined && <Icone aria-hidden className="size-4" />}
      {children}
    </button>
  );
}

/* ------------------------------------------------------------------ badge */

export type TonBadge = "neutre" | "accent" | "succes" | "alerte" | "danger";

const badge = cva("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium", {
  variants: {
    ton: {
      neutre: "bg-fond-doux text-encre-douce",
      accent: "bg-accent-doux text-accent",
      succes: "bg-succes-doux text-succes",
      alerte: "bg-alerte-doux text-alerte",
      danger: "bg-danger-doux text-danger",
    } satisfies Record<TonBadge, string>,
  },
  defaultVariants: { ton: "neutre" },
});

export function Badge({
  ton,
  icone: Icone,
  className,
  children,
  ...props
}: ComponentPropsWithoutRef<"span"> &
  VariantProps<typeof badge> & { icone?: LucideIcon }): ReactNode {
  return (
    <span className={cn(badge({ ton }), className)} {...props}>
      {Icone !== undefined && <Icone aria-hidden className="size-3.5" />}
      {children}
    </span>
  );
}

/* -------------------------------------------------------------- progression */

/**
 * Barre de progression HONNÊTE (docs/06 §6, docs/14 §3.2) : la valeur affichée est celle
 * qu'on connaît, et le libellé la double en texte — une barre sans chiffre laisse croire ce
 * qu'on veut, et un lecteur d'écran n'y lit rien.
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
          className="h-full rounded-full bg-accent transition-[width] duration-700 ease-out"
          style={{ width: `${pourcent}%` }}
        />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------- état vide */

/**
 * État vide soigné (docs/14 §1) : ce qui manque, et le geste qui le remplit.
 *
 * L'icône est en filigrane et non en vignette colorée : un état vide doit inviter, pas
 * célébrer une absence.
 */
export function EtatVide({
  titre,
  explication,
  icone: Icone,
  action,
}: {
  titre: string;
  explication: string;
  icone?: LucideIcon;
  action?: ReactNode;
}): ReactNode {
  return (
    <Carte className="flex flex-col items-start gap-3 border-dashed" survol="non">
      {Icone !== undefined && <Icone aria-hidden className="size-6 text-encre-douce/60" />}
      <h3 className="font-edition text-lg">{titre}</h3>
      <p className="max-w-prose text-sm text-encre-douce">{explication}</p>
      {action}
    </Carte>
  );
}

/* ------------------------------------------------------------------ erreur */

/**
 * Bandeau d'erreur (exigence UX 4, docs/14 §3) : « cause en français simple + action de
 * réparation en UN bouton ». Les deux sont OBLIGATOIRES dans le type — une erreur sans geste
 * de réparation est une impasse, et le composant ne permet pas de l'écrire.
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

/* -------------------------------------------------------- carte de couverture */

/**
 * LA VIGNETTE DE COUVERTURE (docs/14 §1 : « cartes "couverture" partout où on parle d'un
 * livre », §2 : « grille de couvertures »).
 *
 * Quand la couverture n'est pas encore fabriquée — c'est le cas le plus fréquent, elle
 * arrive tard dans le pipeline — on ne met NI image grise NI pictogramme d'attente. On
 * compose le titre, en serif, sur un dégradé dérivé du livre : c'est ce que fait une
 * maquette d'éditeur, et cela reste lisible en vignette de 80 px, ce que docs/11 §3 pose
 * comme critère de la vraie couverture.
 *
 * La teinte vient du TITRE, par un hachage stable : deux livres différents ne se ressemblent
 * pas, et le même livre garde sa couleur d'une session à l'autre. Une couleur aléatoire
 * ferait clignoter la bibliothèque à chaque rendu.
 */
export function VignetteCouverture({
  titre,
  image,
  className,
}: {
  titre: string;
  image?: string | null;
  className?: string;
}): ReactNode {
  if (image !== undefined && image !== null && image !== "") {
    return (
      // Pas de `next/image` : ces fichiers vivent hors du dossier public, servis par la
      // route `/fichier` qui les confine à la racine de données. L'optimiseur de Next
      // refuserait une source qu'il ne peut pas atteindre au build.
      //
      // `urlDuFichier` et non le chemin brut : ce commentaire décrivait la route depuis
      // toujours, le code posait un chemin de disque dans `src` (voir `lib/url-fichier`).
      <img
        src={urlDuFichier(image)}
        alt={`Couverture de « ${titre} »`}
        className={cn("aspect-[2/3] w-full rounded-lg object-cover", className)}
      />
    );
  }

  let empreinte = 0;
  for (const signe of titre) empreinte = (empreinte * 31 + signe.codePointAt(0)!) % 360;

  return (
    <div
      aria-hidden
      className={cn(
        "flex aspect-[2/3] w-full items-end rounded-lg p-3 ring-1 ring-inset ring-black/10",
        className,
      )}
      style={{
        background: `linear-gradient(155deg, oklch(52% 0.13 ${empreinte}), oklch(32% 0.10 ${(empreinte + 40) % 360}))`,
      }}
    >
      <span className="line-clamp-4 font-edition text-sm leading-snug text-white/95 drop-shadow">
        {titre}
      </span>
    </div>
  );
}
