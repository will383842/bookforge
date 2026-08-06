"use client";

import type { ReactNode } from "react";
import { useActionState } from "react";
import { Bouton } from "@/components/ui";
import { enregistrerPublication, type ResultatPublication } from "./actions";

/**
 * L'ÉCRAN « PUBLICATION » d'une édition (docs/14 §2, docs/15 §2 bis) : « saisie
 * ASIN/URL/ISBN broché et coche “page du site en ligne”, avec signalement visible tant que
 * le paquet web est incomplet ».
 *
 * Le signalement n'est pas décoratif. Tant que l'ASIN manque, la page produit du site n'a
 * aucune destination pour son bouton d'achat : docs/15 §2 bis appelle cela « une vente
 * perdue qu'aucun test automatique ne détectera ». C'est précisément le genre de défaut
 * qu'un écran doit rendre impossible à ignorer, puisque rien d'autre ne le verra.
 */
export function Publication({
  bookId,
  editionId,
  asin,
  amazonUrl,
  printIsbn,
  webEnLigne,
}: {
  bookId: string;
  editionId: string;
  asin: string | null;
  amazonUrl: string | null;
  printIsbn: string | null;
  webEnLigne: boolean;
}): ReactNode {
  const [etat, action, enCours] = useActionState<ResultatPublication | undefined, FormData>(
    enregistrerPublication,
    undefined,
  );

  const paquetIncomplet = asin === null || amazonUrl === null || !webEnLigne;

  return (
    <form action={action} className="space-y-4" data-testid={`publication-${editionId}`}>
      <input type="hidden" name="bookId" value={bookId} />
      <input type="hidden" name="editionId" value={editionId} />

      {paquetIncomplet && (
        <p
          className="rounded-lg border border-alerte/40 bg-alerte-doux px-4 py-3 text-sm text-alerte"
          data-testid="paquet-web-incomplet"
        >
          Paquet web incomplet — {manquants(asin, amazonUrl, webEnLigne)}. Tant que l'ASIN et
          l'adresse Amazon manquent, la page du livre sur le site n'a pas de bouton d'achat.
        </p>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block space-y-1">
          <span className="text-sm font-medium">ASIN Amazon</span>
          <input
            name="asin"
            defaultValue={asin ?? ""}
            placeholder="B0XXXXXXXX"
            data-testid="champ-asin"
            className="w-full rounded-lg border border-bord bg-fond px-3 py-2 font-mono text-sm"
          />
        </label>
        <label className="block space-y-1">
          <span className="text-sm font-medium">Adresse de la fiche Amazon</span>
          <input
            name="amazonUrl"
            type="url"
            defaultValue={amazonUrl ?? ""}
            placeholder="https://www.amazon.fr/dp/…"
            data-testid="champ-amazon-url"
            className="w-full rounded-lg border border-bord bg-fond px-3 py-2 text-sm"
          />
        </label>
        <label className="block space-y-1">
          <span className="text-sm font-medium">ISBN broché</span>
          <input
            name="printIsbn"
            defaultValue={printIsbn ?? ""}
            placeholder="978-…"
            data-testid="champ-isbn"
            className="w-full rounded-lg border border-bord bg-fond px-3 py-2 font-mono text-sm"
          />
        </label>
        <label className="flex items-center gap-2 self-end text-sm">
          <input
            type="checkbox"
            name="webEnLigne"
            value="oui"
            defaultChecked={webEnLigne}
            data-testid="champ-web-en-ligne"
          />
          La page du livre est en ligne sur le site
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Bouton type="submit" disabled={enCours} data-testid={`enregistrer-${editionId}`}>
          {enCours ? "Enregistrement…" : "Enregistrer le retour de publication"}
        </Bouton>
        {etat?.message !== undefined && (
          <span className="text-sm text-succes" role="status">
            {etat.message}
          </span>
        )}
        {etat?.erreur !== undefined && (
          <span className="text-sm text-danger" role="alert">
            {etat.erreur}
          </span>
        )}
      </div>
    </form>
  );
}

function manquants(asin: string | null, url: string | null, web: boolean): string {
  const absents: string[] = [];
  if (asin === null) absents.push("ASIN");
  if (url === null) absents.push("adresse Amazon");
  if (!web) absents.push("page du site");
  return absents.join(", ");
}
