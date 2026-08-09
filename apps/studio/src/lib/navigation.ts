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

import { BookPlus, Library, ScrollText, Settings, Users, type LucideIcon } from "lucide-react";

/** Les routes statiques du Studio — `typedRoutes` refuse toute chaîne libre. */
export type RouteTransverse = "/" | "/nouveau" | "/personas" | "/journal" | "/reglages";

export interface SectionStudio {
  readonly cle: string;
  readonly libelle: string;
  readonly href: RouteTransverse;
  readonly icone: LucideIcon;
  /** Décrit la section en une ligne — titre au survol, et repère pour un lecteur d'écran. */
  readonly aide: string;
  /**
   * Les préfixes d'URL qui appartiennent à cette section, EN PLUS de `href`. Un livre ouvert
   * reste « dans » la bibliothèque : sans cela, la barre s'éteint entièrement dès qu'on
   * entre dans un atelier, et le repère de position disparaît là où il sert le plus.
   */
  readonly prefixes?: readonly string[];
}

export const SECTIONS: readonly SectionStudio[] = [
  {
    cle: "bibliotheque",
    libelle: "Bibliothèque",
    href: "/",
    icone: Library,
    aide: "Tous vos livres, avec leur statut vivant",
    prefixes: ["/livre", "/run"],
  },
  {
    cle: "nouveau",
    libelle: "Nouveau livre",
    href: "/nouveau",
    icone: BookPlus,
    aide: "Le wizard en trois étapes — un titre suffit",
  },
  {
    cle: "personas",
    libelle: "Personas",
    href: "/personas",
    icone: Users,
    aide: "Auteurs et narrateurs réutilisables d'un livre à l'autre",
  },
  {
    cle: "journal",
    libelle: "Journal",
    href: "/journal",
    icone: ScrollText,
    aide: "Tout ce que le système a fait, filtrable",
  },
  {
    cle: "reglages",
    libelle: "Réglages",
    href: "/reglages",
    icone: Settings,
    aide: "Configuration, dossiers, sauvegardes — en lecture",
  },
];

/**
 * La clé de la section active, ou `undefined` si le chemin n'appartient à aucune.
 *
 * `/` n'est actif que sur `/` exactement : c'est le seul cas où l'égalité stricte est
 * obligatoire, et c'est aussi celui qu'on oublie.
 */
export function sectionActive(chemin: string): string | undefined {
  // On compare sans barre finale : `/personas/` et `/personas` sont la même page, et Next
  // sert les deux.
  const normalise = chemin.length > 1 ? chemin.replace(/\/+$/, "") : chemin;

  for (const section of SECTIONS) {
    if (normalise === section.href) return section.cle;
    for (const prefixe of section.prefixes ?? []) {
      // `=== prefixe` ou `prefixe + "/"` — jamais `startsWith(prefixe)` seul, qui ferait
      // de `/livres-anciens` un enfant de `/livre`.
      if (normalise === prefixe || normalise.startsWith(`${prefixe}/`)) return section.cle;
    }
  }
  return undefined;
}
