/** @jsxRuntime automatic */
/** @jsxImportSource react */
import type { ReactNode } from "react";
import type { Bloc, Enligne } from "../../../../lib/lecture/blocs";
import { cn } from "../../../../components/cn";

/**
 * Le texte d'un chapitre. Tout est rendu en ÉLÉMENTS React : un texte du livre n'est jamais
 * du HTML (règle 14), donc `<script>` ou `<img onerror>` dans le texte s'affichent tels quels.
 * Les schémas passent par `<img>` : un SVG n'est jamais inséré dans la page.
 */
export interface SchemaConnu {
  id: string;
  nom: string;
}

function Ligne({ e }: { e: Enligne[] }): ReactNode {
  return e.map((x, i) => {
    switch (x.t) {
      case "fort":
        return <strong key={i}>{x.v}</strong>;
      case "emph":
        return <em key={i}>{x.v}</em>;
      case "code":
        return (
          <code key={i} className="rounded bg-fond-doux px-1 text-[0.95em]">
            {x.v}
          </code>
        );
      case "lien":
        return (
          <a
            key={i}
            href={x.href}
            rel="noopener noreferrer nofollow"
            target="_blank"
            className="text-accent-fort underline underline-offset-2"
          >
            {x.v}
          </a>
        );
      default:
        return <span key={i}>{x.v}</span>;
    }
  });
}

/** Un bloc de texte qu'on peut choisir au clavier (Tab puis Entrée). */
const CHOISISSABLE = { "data-passage": "", tabIndex: 0 } as const;

function BlocLu({
  b,
  livre,
  schemas,
}: {
  b: Bloc;
  livre: string;
  schemas: readonly SchemaConnu[];
}): ReactNode {
  switch (b.type) {
    case "titre": {
      const classe = cn(
        "font-edition font-semibold leading-tight",
        b.niveau === 1 ? "text-3xl" : b.niveau === 2 ? "text-2xl" : "text-xl",
      );
      return b.niveau === 1 ? (
        <h2 {...CHOISISSABLE} className={classe}>
          <Ligne e={b.enligne} />
        </h2>
      ) : b.niveau === 2 ? (
        <h3 {...CHOISISSABLE} className={classe}>
          <Ligne e={b.enligne} />
        </h3>
      ) : (
        <h4 {...CHOISISSABLE} className={classe}>
          <Ligne e={b.enligne} />
        </h4>
      );
    }
    case "paragraphe":
      return (
        <p {...CHOISISSABLE} className="text-lg leading-8">
          <Ligne e={b.enligne} />
        </p>
      );
    case "liste": {
      const Balise = b.ordonnee ? "ol" : "ul";
      return (
        <Balise
          className={cn(
            "space-y-1 pl-6 text-lg leading-8",
            b.ordonnee ? "list-decimal" : "list-disc",
          )}
        >
          {b.items.map((it, i) => (
            <li key={i} {...CHOISISSABLE}>
              <Ligne e={it} />
            </li>
          ))}
        </Balise>
      );
    }
    case "citation":
      return (
        <blockquote
          {...CHOISISSABLE}
          className="border-l-4 border-or pl-4 font-edition text-lg italic leading-8"
        >
          <Ligne e={b.enligne} />
        </blockquote>
      );
    case "separation":
      return <hr className="border-bord-doux" />;
    case "encadre":
      return (
        <aside className="space-y-3 rounded-[var(--radius-carte)] border-2 border-bord-doux bg-fond-doux p-4">
          <p className="text-sm font-bold uppercase tracking-wide text-encre-douce">{b.titre}</p>
          {b.enfants.map((c, i) => (
            <BlocLu key={i} b={c} livre={livre} schemas={schemas} />
          ))}
        </aside>
      );
    case "schema": {
      const connu = schemas.find((s) => s.id === b.cle);
      if (connu === undefined) {
        return (
          <p className="rounded-[var(--radius-carte)] border-2 border-dashed border-bord-doux p-4 text-sm text-encre-douce">
            Un schéma est prévu ici. Il n&apos;est pas encore disponible.
          </p>
        );
      }
      const src = `/lecture?livre=${encodeURIComponent(livre)}&nature=schema&cle=${encodeURIComponent(connu.id)}`;
      return (
        <figure className="space-y-2">
          {/* un SVG passe par <img>, jamais inséré dans la page */}
          <img src={src} alt={connu.nom} className="mx-auto max-h-96 max-w-full" />
          <figcaption className="text-center text-sm text-encre-douce">{connu.nom}</figcaption>
        </figure>
      );
    }
  }
}

export function TexteLivre({
  blocs,
  livre,
  schemas,
}: {
  blocs: readonly Bloc[];
  livre: string;
  schemas: readonly SchemaConnu[];
}): ReactNode {
  return (
    <div className="space-y-5">
      {blocs.map((b, i) => (
        <BlocLu key={i} b={b} livre={livre} schemas={schemas} />
      ))}
    </div>
  );
}
