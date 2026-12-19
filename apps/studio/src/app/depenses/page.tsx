import type { ReactNode } from "react";
import { Wallet } from "lucide-react";
import { Badge, BandeauErreur, Carte, EtatVide, formaterDollars } from "@/components/ui";
import { chargerLivres } from "@/lib/depenses/livres";
import { phraseDonneeAncienne, preparerVue } from "@/lib/depenses/vue";

export const dynamic = "force-dynamic";

const lien =
  "inline-flex items-center justify-center rounded-lg border border-bord bg-fond-carte px-4 py-2 text-sm font-medium";

/** DÉPENSES : par livre, langue et compte A, B, C. Le détail par mois n'est pas mesuré. */
export default async function Depenses(): Promise<ReactNode> {
  const c = await chargerLivres();
  if (!c.ok) {
    return (
      <BandeauErreur
        cause="Les dépenses ne peuvent pas être lues."
        reparation={c.message}
        action={
          <a href="/depenses" className={lien}>
            Réessayer
          </a>
        }
      />
    );
  }
  const { resume: r, raisons, vide } = preparerVue(c);
  const ancienne = phraseDonneeAncienne(c);
  const noms = new Map<string, string>([["fr", "Français"]]);
  for (const l of c.livres) for (const x of l.langues) noms.set(x.code, x.nom);
  const nom = (code: string): string => {
    const n = noms.get(code) ?? code;
    return n.charAt(0).toLocaleUpperCase("fr-FR") + n.slice(1);
  };

  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <h1 className="font-edition text-3xl font-semibold tracking-tight">Dépenses</h1>
        <p className="max-w-prose text-encre-douce">
          Ce que les livres ont coûté, par livre, par langue et par compte. Les montants viennent de
          l'état de chaque livre.
        </p>
      </div>

      {ancienne !== null && (
        <div
          role="status"
          data-testid="donnee-ancienne"
          className="rounded-[var(--radius-carte)] border border-bord bg-fond-doux px-5 py-3 text-sm"
        >
          {ancienne}
        </div>
      )}

      {!r.complet && (
        <div
          role="alert"
          data-testid="total-incomplet"
          className="rounded-[var(--radius-carte)] border-2 border-alerte bg-fond-doux px-5 py-4"
        >
          <p className="font-medium">
            {r.manquants.length} livre{r.manquants.length > 1 ? "s" : ""} manque
            {r.manquants.length > 1 ? "nt" : ""} dans ce total.
          </p>
          <p className="text-sm text-encre-douce">
            Le vrai total est plus élevé que celui affiché. Livre{r.manquants.length > 1 ? "s" : ""}{" "}
            illisible{r.manquants.length > 1 ? "s" : ""}.
          </p>
          <ul className="mt-2 list-disc pl-5 text-sm" data-testid="livres-manquants">
            {r.manquants.map((id) => (
              <li key={id}>
                <span className="break-words">{id}</span>
                {raisons.has(id) ? ` : ${raisons.get(id)}` : " : un montant n'est pas lisible."}
              </li>
            ))}
          </ul>
        </div>
      )}

      {vide ? (
        <EtatVide
          icone={Wallet}
          titre="Aucune dépense pour l'instant"
          explication="Dès qu'un livre sera lancé, ce qu'il coûte apparaîtra ici."
        />
      ) : (
        <>
          <Carte survol="non" className="space-y-1">
            <p className="text-sm text-encre-douce">{r.complet ? "Total" : "Total au moins"}</p>
            <p className="font-edition text-4xl font-semibold" data-testid="total">
              {formaterDollars(r.totalCentimes)}
            </p>
          </Carte>

          <section aria-labelledby="t-mois" className="space-y-2">
            <h2 id="t-mois" className="text-xl font-bold">
              Par mois
            </h2>
            <p data-testid="par-mois">
              <Badge ton="neutre">non mesuré</Badge>{" "}
              <span className="text-sm text-encre-douce">
                L'état des livres ne donne pas encore la dépense mois par mois.
              </span>
            </p>
          </section>

          <section aria-labelledby="t-livre" className="space-y-2">
            <h2 id="t-livre" className="text-xl font-bold">
              Par livre
            </h2>
            <ul
              className="divide-y divide-bord rounded-[var(--radius-carte)] border border-bord bg-fond-carte"
              data-testid="par-livre"
            >
              {r.parLivre.map((l) => (
                <li key={l.id} className="px-5 py-3" data-testid={`livre-${l.id}`}>
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="min-w-0 break-words font-medium">{l.titre}</span>
                    <span className="text-sm">
                      {formaterDollars(l.centimes)}{" "}
                      <span className="text-encre-douce">
                        sur {formaterDollars(l.plafondCentimes)}
                      </span>
                    </span>
                  </div>
                  <ul className="mt-1 space-y-0.5 text-sm text-encre-douce">
                    {l.langues.map((x) => (
                      <li
                        key={x.code}
                        className="flex flex-wrap justify-between gap-2"
                        data-testid={`plafond-${l.id}-${x.code}`}
                      >
                        <span>{x.nom}</span>
                        <span>
                          {formaterDollars(x.centimes)}{" "}
                          {x.plafondCentimes === null
                            ? "(plafond non mesuré)"
                            : `sur ${formaterDollars(x.plafondCentimes)}`}
                        </span>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </section>

          <div className="grid gap-8 sm:grid-cols-2">
            <section aria-labelledby="t-langue" className="space-y-2">
              <h2 id="t-langue" className="text-xl font-bold">
                Par langue
              </h2>
              <ul
                className="divide-y divide-bord rounded-[var(--radius-carte)] border border-bord bg-fond-carte"
                data-testid="par-langue"
              >
                {r.parLangue.map((l) => (
                  <li key={l.langue} className="flex justify-between gap-2 px-5 py-3">
                    <span>{nom(l.langue)}</span>
                    <span>{formaterDollars(l.centimes)}</span>
                  </li>
                ))}
              </ul>
            </section>
            <section aria-labelledby="t-compte" className="space-y-2">
              <h2 id="t-compte" className="text-xl font-bold">
                Par compte
              </h2>
              <ul
                className="divide-y divide-bord rounded-[var(--radius-carte)] border border-bord bg-fond-carte"
                data-testid="par-compte"
              >
                {r.parCompte.length === 0 ? (
                  <li className="px-5 py-3 text-encre-douce">Aucun compte utilisé.</li>
                ) : (
                  r.parCompte.map((l) => (
                    <li key={l.compte} className="flex justify-between gap-2 px-5 py-3">
                      <span>Compte {l.compte}</span>
                      <span>{formaterDollars(l.centimes)}</span>
                    </li>
                  ))
                )}
              </ul>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
