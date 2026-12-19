/**
 * LA NAVIGATION TRANSVERSE DU STUDIO (docs/14 §2, « Autres »).
 *
 * Les écrans qui n'appartiennent à aucun livre : la bibliothèque, le wizard, les personas,
 * le journal, les réglages. Les onglets d'un livre vivent ailleurs (`components/onglets`) —
 * ce sont deux niveaux différents, et les mélanger ferait une liste qui change de sens
 * selon la page.
 *
 * CE MODULE EST PUR. La règle « quelle section est active » a l'air triviale et ne l'est
 * pas : `/` est préfixe de TOUTE URL, donc un `startsWith` naïf allume « Bibliothèque » sur
 * chaque écran du Studio, y compris Réglages. Un état actif faux est pire qu'aucun — il
 * apprend à ne plus regarder le repère. La règle se teste donc ici, pas dans un composant
 * client qui ne se teste pas.
 */

import { BookPlus, Library, PenLine, Settings, Users, Wallet, type LucideIcon } from "lucide-react";

/**
 * Les routes du menu. Certaines pages n'existent pas encore (Styles, Auteurs, Dépenses) :
 * leur `href` est une chaîne, et le champ `disponible` les masque tant qu'elles ne sont pas
 * livrées. Une entrée de menu qui mène à une 404 est un bouton factice.
 */
export interface SectionStudio {
  readonly cle: string;
  readonly libelle: string;
  readonly href: string;
  readonly icone: LucideIcon;
  /** Décrit la section en une ligne — titre au survol, et repère pour un lecteur d'écran. */
  readonly aide: string;
  /**
   * `false` tant que la page n'existe pas : l'entrée est masquée, jamais grisée ni factice.
   * Pour l'activer, la tâche qui crée la page passe ce champ à `true`.
   */
  readonly disponible: boolean;
  /**
   * Les préfixes d'URL qui appartiennent à cette section, EN PLUS de `href`. Un livre ouvert
   * reste « dans » Mes livres : sans cela, le menu s'éteint dès qu'on entre dans un livre.
   */
  readonly prefixes?: readonly string[];
}

export const SECTIONS: readonly SectionStudio[] = [
  {
    cle: "livres",
    libelle: "Mes livres",
    href: "/",
    icone: Library,
    aide: "Tous tes livres, avec leur état",
    disponible: true,
    prefixes: ["/livre", "/run"],
  },
  {
    cle: "nouveau",
    libelle: "Nouveau livre",
    href: "/nouveau",
    icone: BookPlus,
    aide: "Lancer un nouveau livre",
    disponible: true,
  },
  {
    cle: "styles",
    libelle: "Styles",
    href: "/styles",
    icone: PenLine,
    aide: "Les styles d'écriture",
    disponible: false,
  },
  {
    cle: "auteurs",
    libelle: "Auteurs",
    href: "/auteurs",
    icone: Users,
    aide: "Les fiches auteur",
    disponible: false,
  },
  {
    cle: "depenses",
    libelle: "Dépenses",
    href: "/depenses",
    icone: Wallet,
    aide: "Ce que chaque livre a coûté",
    disponible: false,
  },
  {
    cle: "reglages",
    libelle: "Réglages",
    href: "/reglages",
    icone: Settings,
    aide: "Configuration, dossiers, sauvegardes",
    disponible: true,
    // Les anciens écrans restent joignables depuis cette section (voir ANCIENS_ECRANS).
    prefixes: ["/journal", "/personas"],
  },
];

/** Les entrées réellement affichées : celles dont la page existe. */
export function sectionsVisibles(): readonly SectionStudio[] {
  return SECTIONS.filter((section) => section.disponible);
}

/**
 * Les anciens écrans, joignables depuis Réglages. Ils s'affichent sous « Réglages » quand
 * cette section est active.
 */
export const ANCIENS_ECRANS: readonly { cle: string; libelle: string; href: string }[] = [
  { cle: "journal", libelle: "Journal", href: "/journal" },
  { cle: "personas", libelle: "Personas (ancien)", href: "/personas" },
];

/**
 * La clé de la section active, ou `undefined` si le chemin n'appartient à aucune.
 *
 * `/` n'est actif que sur `/` exactement : c'est le seul cas où l'égalité stricte est
 * obligatoire, et c'est aussi celui qu'on oublie. Une section masquée n'est jamais active.
 */
export function sectionActive(chemin: string): string | undefined {
  // `/personas/` et `/personas` sont la même page, et Next sert les deux.
  const normalise = chemin.length > 1 ? chemin.replace(/\/+$/, "") : chemin;

  for (const section of sectionsVisibles()) {
    if (normalise === section.href) return section.cle;
    for (const prefixe of section.prefixes ?? []) {
      // `=== prefixe` ou `prefixe + "/"` — jamais `startsWith(prefixe)` seul, qui ferait
      // de `/livres-anciens` un enfant de `/livre`.
      if (normalise === prefixe || normalise.startsWith(`${prefixe}/`)) return section.cle;
    }
  }
  return undefined;
}

/* ------------------------------------------------------------ onglets d'un livre */

export interface OngletLivre {
  readonly cle: string;
  readonly libelle: string;
  /** Segment d'URL après `/livre/<id>/` ; vide pour la page d'accueil du livre. */
  readonly segment: string;
  readonly disponible: boolean;
}

/**
 * Les six onglets de la console (CONSOLE.md § 2). Seuls ceux dont la page existe
 * s'affichent. « Couverture » existe déjà (ancienne page, même adresse).
 */
export const ONGLETS_CONSOLE: readonly OngletLivre[] = [
  { cle: "suivi", libelle: "Suivi", segment: "suivi", disponible: false },
  { cle: "lire", libelle: "Lire", segment: "lire", disponible: false },
  { cle: "schemas", libelle: "Schémas", segment: "schemas", disponible: false },
  { cle: "couverture", libelle: "Couverture", segment: "couverture", disponible: true },
  { cle: "amazon", libelle: "Amazon", segment: "amazon", disponible: false },
  { cle: "langues", libelle: "Langues", segment: "langues", disponible: false },
];

/**
 * Les onglets à afficher : les nouveaux disponibles d'abord, puis les anciens (qui restent
 * pour les anciens livres), sans doublon de clé — un onglet ancien et nouveau de même clé
 * n'apparaît qu'une fois.
 */
export function ongletsVisibles<T extends { readonly cle: string }>(
  anciens: readonly T[],
): {
  readonly nouveaux: readonly OngletLivre[];
  readonly anciens: readonly T[];
} {
  const clesAnciennes = new Set(anciens.map((onglet) => onglet.cle));
  return {
    nouveaux: ONGLETS_CONSOLE.filter(
      (onglet) => onglet.disponible && !clesAnciennes.has(onglet.cle),
    ),
    anciens,
  };
}
