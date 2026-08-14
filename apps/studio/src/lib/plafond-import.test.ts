/**
 * LE PLAFOND DE CORPS DES SERVER ACTIONS DOIT RESTER AU-DESSUS DU PLAFOND DU PRODUIT.
 *
 * Ce fichier existe à cause d'un import de couverture qui répondait « This page couldn't
 * load — a server error occurred », sans un mot de plus. Next plafonne le corps d'une
 * Server Action à 1 Mo par défaut et coupe la requête AVANT que l'action ne s'exécute :
 * l'écran promettait « 40 Mo au plus » et « au moins 2 400 px de large », le contrôle de
 * taille de `import-actions.ts` refusait poliment au-delà de 40 Mo… et n'était jamais
 * atteint. La fonctionnalité était morte pour l'usage exact qu'elle annonce, et le défaut
 * ne se voyait que dans `logs/studio.log`.
 *
 * L'invariant tient en une phrase : **le garde-fou qui parle doit être celui du produit**.
 * Si le plafond du framework repasse sous celui de l'action, l'utilisateur récupère une
 * erreur opaque au lieu d'un message en français, et c'est ce test qui doit rougir.
 *
 * Il lit le fichier de configuration comme TEXTE plutôt que de l'importer : `next.config.ts`
 * n'est pas un module que vitest sait charger seul, et `import-actions.ts` porte « use
 * server » plus une chaîne d'imports `server-only`. Un test qui ne peut pas s'exécuter ne
 * protège rien.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const RACINE_STUDIO = join(import.meta.dirname, "..", "..");

function lire(chemin: string): string {
  return readFileSync(join(RACINE_STUDIO, chemin), "utf8");
}

/** « 48mb » → 48. Rend `undefined` si la forme n'est pas celle attendue. */
function enMo(valeur: string | undefined): number | undefined {
  if (valeur === undefined) return undefined;
  const trouve = /^(\d+(?:\.\d+)?)\s*mb$/i.exec(valeur.trim());
  return trouve === null ? undefined : Number.parseFloat(trouve[1]!);
}

describe("plafond d'import — le message du produit doit gagner sur l'erreur du framework", () => {
  const config = lire("next.config.ts");
  const action = lire("src/app/livre/[id]/couverture/import-actions.ts");

  it("`next.config.ts` déclare un `bodySizeLimit` explicite", () => {
    // Sans déclaration, Next applique 1 Mo — et l'import de couverture redevient inutilisable.
    expect(config).toMatch(/serverActions\s*:\s*\{[^}]*bodySizeLimit/s);
  });

  it("le plafond du framework dépasse STRICTEMENT celui de l'action", () => {
    const plafondFramework = enMo(/bodySizeLimit\s*:\s*"([^"]+)"/.exec(config)?.[1]);
    const plafondProduit = Number.parseInt(
      /TAILLE_MAX_OCTETS\s*=\s*(\d+)\s*\*\s*1024\s*\*\s*1024/.exec(action)?.[1] ?? "",
      10,
    );

    expect(plafondFramework, "bodySizeLimit illisible dans next.config.ts").toBeTypeOf("number");
    expect(plafondProduit, "TAILLE_MAX_OCTETS illisible dans import-actions.ts").toBeTypeOf(
      "number",
    );

    // STRICTEMENT au-dessus : le corps multipart pèse plus que le fichier seul, donc un
    // fichier à la limite exacte doit être refusé par le message français, jamais par un 413.
    expect(plafondFramework!).toBeGreaterThan(plafondProduit);
  });

  it("l'action refuse toujours au-delà de son plafond, avec un message lisible", () => {
    // Le contrôle du produit doit exister : c'est lui qui parle à l'utilisateur.
    expect(action).toMatch(/fichier\.size\s*>\s*TAILLE_MAX_OCTETS/);
    expect(action).toMatch(/Fichier trop lourd/);
  });
});
