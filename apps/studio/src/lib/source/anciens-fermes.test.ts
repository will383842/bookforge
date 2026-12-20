/**
 * 3.8k — l'ancien chemin d'écriture est FERMÉ côté serveur (D-178).
 *
 * La liste des actions n'est pas écrite à la main : elle est LUE dans les fichiers d'actions de
 * `app/livre`, `app/run`, `app/personas`, `app/nouveau` et `app/auteurs`. Toute action exportée doit ou bien
 * rendre le refus de lecture seule (sans toucher base ni file), ou bien figurer dans la liste
 * des exceptions ci-dessous, avec sa raison. Une action ajoutée plus tard sans être classée
 * fait échouer ce test.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { MESSAGE_LECTURE_SEULE } from "./local";

const ici = dirname(fileURLToPath(import.meta.url));
const src = resolve(ici, "..", "..");
const RACINES = ["app/livre", "app/run", "app/personas", "app/nouveau", "app/auteurs"];

// Si une action fermée touchait encore la base ou la file, ces doublures feraient échouer le test.
// L'import reste possible ; c'est l'APPEL d'une fonction de la base ou de la file qui échoue.
const { interdit, doublure } = vi.hoisted(() => {
  const interdit = (nom: string) => () => {
    throw new Error(`${nom} appelé : écriture interdite`);
  };
  const doublure = () =>
    new Proxy(
      {},
      {
        get: (_c, nom) =>
          nom === "then" || nom === "__esModule" ? undefined : interdit(String(nom)),
      },
    );
  return { interdit, doublure };
});
vi.mock("next/cache", () => ({ revalidatePath: interdit("revalidatePath") }));
vi.mock("next/navigation", () => ({ redirect: interdit("redirect") }));
vi.mock("@bookforge/db", doublure);
vi.mock("../donnees", doublure);

/** Les SEULES actions qui ne rendent pas le refus. Chacune dit pourquoi. */
const EXCEPTIONS: Record<string, string> = {
  "app/run/[id]/actions.ts::commanderLeRun":
    "arrêter et mettre en pause ; la reprise y est refusée",
  "app/livre/[id]/actions.ts::restaurerCeLivre": "restaurer un livre archivé",
  "app/livre/[id]/couverture/import-actions.ts::importerFondCouverture":
    "import de couverture, seule autre écriture permise (D-178)",
  // Lecture ou console des livres neufs : ne touchent pas la base des anciens livres.
  "app/livre/[id]/couverture/depot-actions.ts::deposerImage":
    "dépôt gardé sur le PC (livres neufs)",
  "app/livre/[id]/schemas/actions.ts::demanderRefaire": "commande de la console (livres neufs)",
  "app/livre/[id]/schemas/actions.ts::suivreCommande": "lecture de l'issue d'une commande",
  "app/livre/[id]/lire/actions.ts::nouvelleIntention": "identifiant neuf, aucune écriture",
  "app/livre/[id]/lire/actions.ts::lireIssue": "lecture de l'issue d'une commande",
  "app/livre/[id]/lire/actions.ts::soumettre": "commande de la console (livres neufs)",
  "app/auteurs/actions.ts::creerNouvelAuteur": "dépôt local de la console, jamais la base (3.8m)",
  "app/auteurs/actions.ts::enregistrerFiche": "dépôt local de la console, jamais la base (3.8m)",
  "app/auteurs/actions.ts::archiverFiche": "dépôt local de la console, jamais la base (3.8m)",
  "app/auteurs/actions.ts::ajouterPhoto": "dépôt local de la console, jamais la base (3.8m)",
  "app/auteurs/actions.ts::enleverPhoto": "dépôt local de la console, jamais la base (3.8m)",
  "app/auteurs/actions.ts::reprendreFiches": "dépôt local de la console, jamais la base (3.8m)",
  "app/auteurs/actions.ts::validerBiographie": "dépôt local de la console, jamais la base (3.8m)",
};

function fichiersActions(dossier: string): string[] {
  const sortie: string[] = [];
  for (const nom of readdirSync(dossier)) {
    const chemin = join(dossier, nom);
    if (statSync(chemin).isDirectory()) sortie.push(...fichiersActions(chemin));
    else if (/(^|-)actions\.ts$/.test(nom)) sortie.push(chemin);
  }
  return sortie;
}

/** Noms exportés comme fonctions ou constantes appelables ; les types sont ignorés. */
function exportsDe(code: string): string[] {
  const noms = new Set<string>();
  for (const m of code.matchAll(/^export\s+(?:async\s+)?function\s+(\w+)/gm)) noms.add(m[1]!);
  for (const m of code.matchAll(/^export\s+const\s+(\w+)\s*(?::[^=]+)?=/gm)) noms.add(m[1]!);
  return [...noms];
}

const formulaire = (): FormData => {
  const f = new FormData();
  f.set("bookId", "cabcdefghijklmnopqrstuvwx");
  f.set("runId", "cabcdefghijklmnopqrstuvwx");
  f.set("geste", "reprise");
  f.set("title", "Un titre");
  return f;
};

const FICHIERS = RACINES.flatMap((r) => fichiersActions(resolve(src, r))).map((f) =>
  relative(src, f).split("\\").join("/"),
);
const ACTIONS = FICHIERS.flatMap((fichier) =>
  exportsDe(readFileSync(resolve(src, fichier), "utf8")).map((nom) => ({ fichier, nom })),
);

describe("anciennes actions d'écriture : la liste est lue dans les fichiers", () => {
  it("trouve les fichiers d'actions des cinq dossiers", () => {
    expect(FICHIERS).toEqual(
      expect.arrayContaining([
        "app/run/[id]/actions.ts",
        "app/livre/[id]/actions.ts",
        "app/personas/actions.ts",
        "app/nouveau/actions.ts",
        "app/auteurs/actions.ts",
      ]),
    );
    expect(ACTIONS.length).toBeGreaterThan(10);
  });

  it("chaque exception désigne une action qui existe encore", () => {
    const presentes = new Set(ACTIONS.map((a) => `${a.fichier}::${a.nom}`));
    for (const cle of Object.keys(EXCEPTIONS)) expect(presentes, cle).toContain(cle);
  });

  for (const { fichier, nom } of ACTIONS) {
    const cle = `${fichier}::${nom}`;
    if (cle in EXCEPTIONS) continue;
    it(`${cle} rend le refus de lecture seule`, async () => {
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
