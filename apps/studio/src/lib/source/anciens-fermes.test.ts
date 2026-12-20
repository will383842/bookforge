/**
 * 3.8k — l'ancien chemin d'écriture est FERMÉ côté serveur (D-178).
 *
 * Ces tests remplacent la preuve « l'ancien lancement fonctionne » (parcours.spec.ts,
 * exigences-ux.spec.ts) par la preuve inverse : chaque ancienne action rend le refus de
 * lecture seule, sans poser de commande ni écrire en base, et son fichier n'importe plus
 * ni la base ni la file de commandes.
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { MESSAGE_LECTURE_SEULE } from "./local";

const ici = dirname(fileURLToPath(import.meta.url));
const src = resolve(ici, "..", "..");

// Si une action touchait encore la base, ces doublures feraient échouer le test.
const interdit = (nom: string) => () => {
  throw new Error(`${nom} appelé : écriture interdite`);
};
vi.mock("next/cache", () => ({ revalidatePath: interdit("revalidatePath") }));
vi.mock("next/navigation", () => ({ redirect: interdit("redirect") }));
vi.mock("@bookforge/db", () => new Proxy({}, { get: (_c, nom) => interdit(String(nom)) }));

const formulaire = (): FormData => {
  const f = new FormData();
  f.set("bookId", "cabcdefghijklmnopqrstuvwx");
  f.set("title", "Un titre");
  return f;
};

const ACTIONS: { fichier: string; noms: string[] }[] = [
  { fichier: "app/nouveau/actions.ts", noms: ["creerLivre"] },
  { fichier: "app/run/[id]/actions.ts", noms: ["commanderLeRun"] },
  {
    fichier: "app/livre/[id]/actions.ts",
    noms: ["regenererChapitre", "archiverCeLivre", "restaurerCeLivre", "enregistrerCorrection"],
  },
  { fichier: "app/livre/[id]/mises-a-jour/actions.ts", noms: ["lancerMiseAJour", "reglerRappel"] },
  { fichier: "app/livre/[id]/checkpoint/actions.ts", noms: ["validerLivre", "renvoyerAvecNotes"] },
  { fichier: "app/livre/[id]/qualite/actions.ts", noms: ["arbitrerVerdict"] },
  { fichier: "app/livre/[id]/faits/actions.ts", noms: ["deciderDuFait"] },
  { fichier: "app/livre/[id]/editions/actions.ts", noms: ["enregistrerPublication"] },
  { fichier: "app/personas/actions.ts", noms: ["creerPersona", "creerNarration"] },
];

// NON fermé : `app/livre/[id]/couverture/import-actions.ts` (import du fond de couverture). La
// tâche 3.8g demande de ne pas le casser pour les anciens livres : voir D-178, à trancher.
describe("anciennes actions d'écriture : toutes refusent", () => {
  for (const { fichier, noms } of ACTIONS) {
    describe(fichier, () => {
      it("n'importe ni la base, ni la file de commandes, ni de schéma de lancement", () => {
        const code = readFileSync(resolve(src, fichier), "utf8");
        expect(code).not.toMatch(
          /prisma\(|poserCommande|@bookforge\/db|lib\/donnees|\.create\(|\.update\(/,
        );
      });
      for (const nom of noms) {
        it(`${nom} rend le refus de lecture seule`, async () => {
          const module = (await import(/* @vite-ignore */ resolve(src, fichier))) as Record<
            string,
            (...args: unknown[]) => Promise<{ erreur?: string; message?: string }>
          >;
          const action = module[nom];
          expect(action, `${nom} doit rester exportée`).toBeTypeOf("function");
          const r = await action!(undefined, formulaire());
          expect(r.erreur).toBe(MESSAGE_LECTURE_SEULE);
          expect(r.message).toBeUndefined();
        });
      }
    });
  }
});
