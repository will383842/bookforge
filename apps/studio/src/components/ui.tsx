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
import type { ComponentPropsWithoutRef, ReactNode } from "react";
import { CloudOff, CircleAlert, Eye, Send } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { urlDuFichier } from "@/lib/url-fichier";
import { cn } from "./cn";

export { cn };
export { formaterDollars, libelleEtatGeneral, teinteCouverture, ETIQUETTES_ETAT } from "./etats";
export type { EtatGeneral } from "./etats";
import { ETIQUETTES_ETAT, formaterDollars, teinteCouverture, type EtatGeneral } from "./etats";

/** Ancien nom, conservé le temps que les écrans migrent. */
export const joindre = cn;

/* ------------------------------------------------------------------- carte */

const carte = cva(
  "rounded-[var(--radius-carte)] border border-bord-doux bg-fond-carte transition-[box-shadow,border-color,transform] duration-200",
  {
    variants: {
      padding: { normal: "p-5", serre: "p-4", aucun: "p-0" },
      /**
       * `survol` n'est PAS décoratif : il dit qu'une carte est cliquable. Une carte qui ne
       * réagit pas au pointeur passe pour un panneau d'information, et l'utilisateur ne
       * l'essaie pas.
       */
      survol: {
        oui: "hover:-translate-y-0.5 hover:border-encre hover:shadow-lg",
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
    "inline-flex shrink-0 items-center justify-center gap-2 rounded-full font-bold",
    "transition-[background-color,opacity,transform] duration-150 active:scale-[0.98]",
    "disabled:cursor-not-allowed disabled:border-bord-doux disabled:bg-fond-doux disabled:text-encre-douce",
  ),
  {
    variants: {
      variante: {
        principal: "bg-accent text-accent-encre hover:bg-accent-fort",
        secondaire:
          "border-2 border-encre bg-fond-carte text-encre hover:bg-encre hover:text-fond-carte",
        discret: "text-accent-fort underline underline-offset-4 hover:bg-accent-doux",
        danger:
          "border-2 border-danger bg-danger-doux text-danger hover:bg-danger hover:text-white",
      },
      taille: {
        normal: "min-h-12 px-5 py-2 text-base",
        petit: "min-h-11 px-4 py-1.5 text-sm",
        grand: "min-h-14 px-7 py-2.5 text-lg",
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

const badge = cva("inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-bold", {
  variants: {
    ton: {
      neutre: "bg-fond-doux text-encre",
      accent: "bg-accent-doux text-accent-fort",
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
      {Icone !== undefined && <Icone aria-hidden className="size-4" />}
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
        className="h-3 w-full overflow-hidden rounded-full bg-bord-doux"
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
      <h3 className="text-lg font-bold">{titre}</h3>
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
      className="flex flex-wrap items-center justify-between gap-4 rounded-[var(--radius-carte)] border-2 border-danger bg-danger-doux px-5 py-4"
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
  // Jamais de bleu : on saute la plage 170°-260° (la charte n'en a pas).
  const teinte = teinteCouverture;

  return (
    <div
      aria-hidden
      className={cn(
        "flex aspect-[2/3] w-full items-end rounded-lg p-3 ring-1 ring-inset ring-black/10",
        className,
      )}
      style={{
        background: `linear-gradient(155deg, oklch(52% 0.13 ${teinte(empreinte)}), oklch(32% 0.10 ${teinte(empreinte + 40)}))`,
      }}
    >
      <span className="line-clamp-4 text-sm font-bold leading-snug text-white/95 drop-shadow">
        {titre}
      </span>
    </div>
  );
}

/* ============================================================== états de la console */
/*
 * Un composant par état de CONSOLE.md § 2. Chacun dit la cause en français, une seule
 * action, et ne montre jamais un détail interne en premier. Les composants qui réagissent
 * (Réessayer, fenêtre de confirmation, message bref) vivent dans `ui-interactif.tsx` et
 * sont ré-exportés d'ici : les écrans n'importent qu'un seul fichier.
 */

export {
  ErreurReessayer,
  FenetreConfirmation,
  MessageBref,
  TemoinHorsLigne,
} from "./ui-interactif";

/** L'étiquette d'état : le mot est toujours écrit, la couleur ne porte jamais seule le sens. */
export function EtiquetteEtat({
  etat,
  className,
}: {
  etat: EtatGeneral;
  className?: string;
}): ReactNode {
  const { texte, classe } = ETIQUETTES_ETAT[etat];
  return (
    <span
      data-testid={`etat-${etat}`}
      className={cn(
        "inline-flex items-center rounded-full px-3 py-1 text-sm font-bold",
        classe,
        className,
      )}
    >
      {texte}
    </span>
  );
}

type TonAppel = "toi" | "calme" | "stop" | "neutre";

const TONS_APPEL: Record<TonAppel, string> = {
  toi: "border-or bg-alerte-doux",
  calme: "border-succes bg-succes-doux",
  stop: "border-danger bg-danger-doux",
  neutre: "border-or bg-alerte-doux",
};

/**
 * L'appel à agir : un titre, une phrase, UNE action. C'est le cadre commun des états
 * « Arrêté par toi », « Crédits épuisés », « Plafond atteint », etc.
 */
export function AppelAAgir({
  titre,
  children,
  action,
  ton = "toi",
  icone: Icone = CircleAlert,
  role,
  testid,
}: {
  titre: string;
  children?: ReactNode;
  action?: ReactNode;
  ton?: TonAppel;
  icone?: LucideIcon;
  role?: "status" | "alert";
  testid?: string;
}): ReactNode {
  return (
    <section
      role={role}
      data-testid={testid}
      className={cn(
        "flex flex-wrap items-center gap-x-5 gap-y-3 rounded-[var(--radius-carte)] border-2 p-5",
        TONS_APPEL[ton],
      )}
    >
      <Icone aria-hidden className="size-8 shrink-0" />
      <div className="min-w-[14rem] flex-1 space-y-1">
        <h2 className="text-xl font-bold leading-tight">{titre}</h2>
        {children !== undefined && <div className="text-base">{children}</div>}
      </div>
      {action !== undefined && <div className="flex flex-wrap gap-3">{action}</div>}
    </section>
  );
}

/** Chargement : des formes grises de la taille de ce qui arrive, annoncées une fois. */
export function Chargement({
  lignes = 3,
  libelle = "Chargement",
}: {
  lignes?: number;
  libelle?: string;
}): ReactNode {
  const largeurs = ["60%", "100%", "80%", "70%", "90%"];
  return (
    <div role="status" aria-label={libelle} data-testid="chargement" className="space-y-3">
      <span className="sr-only">{libelle}</span>
      {Array.from({ length: Math.max(1, Math.min(lignes, 8)) }, (_, i) => (
        <div
          key={i}
          aria-hidden
          className="en-cours h-5 rounded-lg bg-bord-doux"
          style={{ width: largeurs[i % largeurs.length] }}
        />
      ))}
    </div>
  );
}

/** Arrêté par toi : rien n'est perdu. */
export function ArreteParToi({ onReprendre }: { onReprendre?: () => void }): ReactNode {
  return (
    <AppelAAgir
      titre="Arrêté par toi"
      ton="stop"
      testid="etat-arrete-par-toi"
      action={onReprendre !== undefined && <Bouton onClick={onReprendre}>Reprendre</Bouton>}
    >
      <p>Rien n&apos;est perdu.</p>
    </AppelAAgir>
  );
}

/** Crédits épuisés : le livre est sauvegardé ; reprendre, ou passer au forfait Max. */
export function CreditsEpuises({
  onReprendre,
  onForfaitMax,
}: {
  onReprendre?: () => void;
  onForfaitMax?: () => void;
}): ReactNode {
  return (
    <AppelAAgir
      titre="Les trois comptes sont vides"
      ton="stop"
      testid="etat-credits-epuises"
      action={
        <>
          {onReprendre !== undefined && <Bouton onClick={onReprendre}>Reprendre</Bouton>}
          {onForfaitMax !== undefined && (
            <Bouton variante="secondaire" onClick={onForfaitMax}>
              Continuer avec le forfait Max
            </Bouton>
          )}
        </>
      }
    >
      <p>Le livre est sauvegardé.</p>
    </AppelAAgir>
  );
}

/** Plafond atteint : le montant dépensé, et le champ du nouveau plafond (fourni par l'écran). */
export function PlafondAtteint({
  depenseCentimes,
  action,
  children,
}: {
  depenseCentimes: number;
  action?: ReactNode;
  children?: ReactNode;
}): ReactNode {
  return (
    <AppelAAgir
      titre={`${formaterDollars(depenseCentimes)} dépensés, plafond atteint`}
      ton="toi"
      testid="etat-plafond-atteint"
      action={action}
    >
      {children}
    </AppelAAgir>
  );
}

/** En panne : la cause en français d'abord, le détail replié, un seul bouton Réessayer. */
export function EnPanne({
  cause,
  detail,
  action,
}: {
  cause: string;
  detail?: string;
  action?: ReactNode;
}): ReactNode {
  return (
    <AppelAAgir titre={cause} ton="stop" role="alert" testid="etat-en-panne" action={action}>
      <p>Le livre est sauvegardé.</p>
      {detail !== undefined && detail !== "" && (
        <details className="mt-2 text-sm">
          <summary className="cursor-pointer font-bold">Détail</summary>
          <p className="mt-1 text-encre-douce">{detail}</p>
        </details>
      )}
    </AppelAAgir>
  );
}

/** Hors ligne : lecture possible, actions grisées. `derniereMiseAJour` est écrite par l'appelant. */
export function HorsLigne({ derniereMiseAJour }: { derniereMiseAJour?: string }): ReactNode {
  return (
    <AppelAAgir
      titre="Pas d'internet"
      ton="calme"
      icone={CloudOff}
      role="status"
      testid="etat-hors-ligne"
    >
      <p>
        {derniereMiseAJour !== undefined && derniereMiseAJour !== ""
          ? `Dernière mise à jour ${derniereMiseAJour}. `
          : ""}
        Tu peux lire, pas répondre.
      </p>
    </AppelAAgir>
  );
}

/** Réponse envoyée : en attente de prise en compte, jamais « faite » avant confirmation. */
export function ReponseEnvoyee(): ReactNode {
  return (
    <AppelAAgir
      titre="Réponse envoyée"
      ton="calme"
      icone={Send}
      role="status"
      testid="etat-reponse-envoyee"
    >
      <p>En attente de prise en compte, une minute environ.</p>
    </AppelAAgir>
  );
}

/**
 * Empreinte périmée : le texte a changé pendant que tu lisais. La réponse n'est pas
 * envoyée ; on propose de relire la dernière version.
 */
export function EmpreintePerimee({ action }: { action?: ReactNode }): ReactNode {
  return (
    <AppelAAgir
      titre="Ce texte a changé, relis-le"
      ton="toi"
      icone={Eye}
      role="alert"
      testid="etat-empreinte-perimee"
      action={action}
    >
      <p>Relis la dernière version avant de répondre.</p>
    </AppelAAgir>
  );
}
