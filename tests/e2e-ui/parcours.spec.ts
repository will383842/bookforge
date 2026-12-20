/**
 * LES PARCOURS (docs/16 §1) : « créer un persona, lancer un livre, suivre la génération
 * (événements simulés), éditer un chapitre, passer le checkpoint, télécharger le kit,
 * lancer une mise à jour ».
 *
 * Quatre de ces parcours portent sur des écrans que le lot 8 livre — ils sont testés ici,
 * de bout en bout. Les trois autres portent sur des écrans que docs/15 place au lot 9
 * (kit KDP téléchargeable, écran Publication, mises à jour) ou sur l'éditeur de manuscrit
 * (dette datée D-032). Ils sont déclarés `fixme` NOMMÉMENT : ils apparaissent dans le
 * rapport comme non exécutés, avec leur raison. Un parcours absent du fichier serait un
 * parcours vert par omission — exactement ce que le projet refuse depuis le lot 0.
 */

import { expect, test } from "@playwright/test";
import { lireScene, URL_DOUBLURE_WS } from "./scene";
import { clientDeScene, LIVRE } from "./fixture";

const scene = lireScene();

/* =================================================== lancer et suivre un livre */

/**
 * 3.8k (D-178) : les anciens livres sont en LECTURE SEULE. Les parcours qui écrivaient par
 * l'ancien chemin (lancer, arbitrer, renvoyer, valider, éditer) sont remplacés par des
 * parcours qui prouvent le REFUS : plus de geste à l'écran, et aucune ligne écrite. Le refus
 * de chaque action côté serveur est prouvé par `anciens-fermes.test.ts`.
 */
async function lignesEcrites(): Promise<{ livres: number; commandes: number; versions: number }> {
  const prisma = clientDeScene();
  try {
    return {
      livres: await prisma.book.count(),
      commandes: await prisma.commandQueue.count(),
      versions: await prisma.chapterVersion.count(),
    };
  } finally {
    await prisma.$disconnect();
  }
}

test("parcours — lancer un livre par l'ancien chemin est refusé : plus de formulaire, rien d'écrit", async ({
  page,
}) => {
  const avant = await lignesEcrites();
  await page.goto("/");
  // /nouveau est l'assistant (3.8d) ; l'ancien formulaire (/nouveau/ancien) redirige vers lui.
  await page.goto("/nouveau/ancien");
  await expect(page).toHaveURL(/\/nouveau$/);
  await expect(page.getByTestId("bouton-generer")).toHaveCount(0);
  await expect(page.getByTestId("champ-sous-titre")).toHaveCount(0);
  expect(await lignesEcrites()).toEqual(avant);
});

test("parcours — suivre la génération sur le tableau de bord", async ({ page }) => {
  await page.goto(`/run/${scene.runEnPauseId}`);

  await expect(page.getByRole("heading", { name: "Génération", level: 1 })).toBeVisible();
  // La narration en français, pas la clé technique brute (docs/14 §2).
  await expect(page.locator("main")).toContainText(/chapitre|Recherche|plan|Tribunal/i);
  // La cause de la pause est dite, avec son heure de reprise.
  await expect(page.locator("main")).toContainText("quota");

  // Le plan archivé est LU : les sept étapes du DAG sont là, et le compteur les annonce.
  await expect(page.locator("main")).toContainText("Étapes");
  await expect(page.locator("main")).toContainText("3 / 7");
  await expect(page.locator("main")).toContainText("Rédiger le chapitre");

  // Les compteurs de docs/14 §2 décrivent le LIVRE, pas le moteur.
  await expect(page.locator("main")).toContainText("Mots écrits");
  await expect(page.locator("main")).toContainText("Chapitres validés");
});

test("parcours — le suivi en direct met la timeline à jour sans rechargement", async ({ page }) => {
  // docs/17 §4 fait du « websocket temps réel » une partie du gate du lot 8, et c'était le
  // seul comportement du lot qu'aucun test n'exerçait. L'assertion précédente acceptait
  // « en direct » COMME « hors ligne » : supprimer tout le code de connexion l'aurait
  // laissée verte.
  await page.goto(`/run/${scene.runEnPauseId}`);

  // La connexion s'établit après l'hydratation : on l'attend, on ne la suppose pas.
  await expect(page.getByTestId("flux-direct")).toBeVisible();

  // Une étape encore « à venir » dans le rendu serveur.
  const etape = page.getByTestId("etape-J6:chapitre:2:boucle:1");
  await expect(etape).toHaveAttribute("data-statut", "pending");

  // Le worker publie `{runId, stepKey, status}` à chaque transition (docs/06 §6) : la
  // doublure diffuse exactement cela.
  const reponse = await page.request.post(`${URL_DOUBLURE_WS}/pousser`, {
    data: {
      runId: scene.runEnPauseId,
      stepKey: "J6:chapitre:2:boucle:1",
      stepStatus: "done",
    },
  });
  expect(reponse.ok()).toBe(true);

  // La puce bascule SANS rechargement — c'est toute la promesse du temps réel.
  await expect(etape).toHaveAttribute("data-statut", "done");

  // Et un message qui vise un AUTRE run ne touche à rien : un seul canal pour tous les
  // runs, l'UI filtre (docs/06 §6).
  await page.request.post(`${URL_DOUBLURE_WS}/pousser`, {
    data: { runId: "un-autre-run", stepKey: "F1", stepStatus: "done" },
  });
  await expect(page.getByTestId("etape-F1")).toHaveAttribute("data-statut", "pending");
});

/* ======================================================= parcourir l'atelier */

test("parcours — les neuf onglets de l'atelier répondent", async ({ page }) => {
  const onglets: { cle: string; attendu: RegExp }[] = [
    { cle: "manuscrit", attendu: /Pourquoi ce livre existe/ },
    { cle: "visuels", attendu: /schema-321/ },
    { cle: "couverture", attendu: /Vignette 80 px/ },
    { cle: "faits", attendu: /Backblaze/ },
    { cle: "prompts", attendu: /prompts gelés/ },
    { cle: "qualite", attendu: /cibles? jugée/ },
    { cle: "traduction", attendu: /Why this book exists/ },
    { cle: "exports", attendu: /epubcheck/ },
    { cle: "editions", attendu: /SFP-FR-10/ },
  ];

  await page.goto(`/livre/${scene.bookId}`);
  for (const onglet of onglets) {
    await page.getByTestId(`onglet-${onglet.cle}`).click();
    await expect(page.locator("main")).toContainText(onglet.attendu);
  }
});

test("parcours — aucune image du Studio ne porte un chemin de disque (D-081)", async ({ page }) => {
  /**
   * Le défaut que ce test aurait attrapé : `VignetteCouverture` posait `Asset.filePath`
   * — `C:\Users\…\assets\couverture-ebook.jpg` — directement dans `src`. Un navigateur ne
   * peut pas ouvrir un chemin de disque : la bibliothèque, PREMIER écran du produit,
   * montrait une image cassée pour chaque livre ayant une couverture, et sa maquette de
   * repli pour chaque livre n'en ayant pas. L'échec ressemblait au succès.
   *
   * On vérifie la règle sur les écrans qui montrent des fichiers, pas seulement sur celui
   * qui était cassé : c'est la cinquième recopie de l'URL qui avait été oubliée, une
   * sixième le serait aussi.
   */
  const ecrans = [
    "/",
    `/livre/${scene.bookId}`,
    `/livre/${scene.bookId}/visuels`,
    `/livre/${scene.bookId}/couverture`,
    `/livre/${scene.bookId}/exports`,
  ];

  for (const ecran of ecrans) {
    await page.goto(ecran);
    const sources = await page
      .locator("img")
      .evaluateAll((images) =>
        images.map((image) => (image as HTMLImageElement).getAttribute("src") ?? ""),
      );
    for (const source of sources) {
      expect(source, `${ecran} — src de disque`).not.toMatch(/^[A-Za-z]:[\\/]/);
      expect(source, `${ecran} — src de disque`).not.toMatch(/^file:/);
    }
    const liens = await page
      .locator("a[href]")
      .evaluateAll((ancres) => ancres.map((a) => a.getAttribute("href") ?? ""));
    for (const lien of liens) {
      expect(lien, `${ecran} — href de disque`).not.toMatch(/^[A-Za-z]:[\\/]/);
    }
  }

  // Et la vignette montre BIEN une image : sans cette assertion, supprimer la couverture
  // de la scène rendrait le test vert en ne regardant plus rien.
  await page.goto("/");
  const vignette = page.locator(`img[alt*="${LIVRE.titre}"]`).first();
  await expect(vignette).toHaveAttribute("src", /^\/fichier\?chemin=/);
});

test("parcours — trancher un désaccord sur l'écran Qualité est refusé : lecture seule", async ({
  page,
}) => {
  const avant = await lignesEcrites();
  await page.goto(`/livre/${scene.bookId}/qualite`);
  // Le verdict recalé reste LISIBLE (juge, note, reproches)…
  const recale = page.locator("details", { hasText: "J6" }).filter({ hasText: "6.2" }).first();
  await recale.locator("summary").click();
  await expect(recale).toContainText("6.2");
  // …mais le geste d'arbitrage n'existe plus, ni son bouton ni son formulaire.
  await expect(page.getByTestId(/^arbitrage-/)).toHaveCount(0);
  await expect(page.locator("form button[type=submit]")).toHaveCount(0);
  expect(await lignesEcrites()).toEqual(avant);
});

test("parcours — la traduction conserve les clés de figure", async ({ page }) => {
  await page.goto(`/livre/${scene.bookId}/traduction`);
  // Le miroir montre les deux langues côte à côte, et le contrôle des clés est AFFICHÉ :
  // c'est l'invariant que docs/12 §2 impose, pas une décoration.
  await expect(page.locator("main")).toContainText("Français");
  await expect(page.locator("main")).toContainText("English");
  await expect(page.locator("main")).toContainText(/clés? de figure/);
});

/* ==================================================== passer le point de contrôle */

test("parcours — le point de contrôle montre ce sur quoi porte la décision", async ({ page }) => {
  await page.goto(`/livre/${scene.bookId}/checkpoint`);

  const ecran = page.getByTestId("ecran-checkpoint");
  await expect(ecran).toBeVisible();
  // La synthèse d'abord…
  await expect(ecran).toContainText("Ce que le Tribunal en dit");
  // …puis la lecture guidée, avec les DEUX extrêmes nommés.
  await expect(ecran).toContainText("Le chapitre le mieux noté");
  await expect(ecran).toContainText("Le chapitre le moins bien noté");
  // …les faits qui engagent l'auteur, source cliquable…
  await expect(ecran.getByRole("link", { name: "Backblaze Drive Stats 2024" })).toBeVisible();
  // …la couverture en situation, face avant ET full-wrap…
  await expect(ecran).toContainText("vignette Amazon");
  await expect(ecran).toContainText("Full-wrap déplié");
  // La géométrie affichée est celle de la composition, pas une valeur d'illustration.
  await expect(ecran).toContainText("322.6 × 236.0 mm");
  await expect(ecran).toContainText("148 pages");
  // …et la checklist avant envoi.
  await expect(ecran).toContainText("Previewer Kindle");
});

test("parcours — renvoyer ou valider le livre est refusé : le point de contrôle se lit seulement", async ({
  page,
}) => {
  const avant = await lignesEcrites();
  await page.goto(`/livre/${scene.bookId}/checkpoint`);
  await expect(page.getByRole("heading", { name: LIVRE.titre, level: 1 })).toBeVisible();
  for (const id of ["bouton-valider", "bouton-renvoyer", "notes-renvoi"]) {
    await expect(page.getByTestId(id), id).toHaveCount(0);
  }
  await expect(page.locator("form button[type=submit]")).toHaveCount(0);

  const prisma = clientDeScene();
  try {
    // Aucune commande d'approbation n'a été posée, et l'édition attend toujours (docs/02 §2).
    expect(await prisma.commandQueue.count({ where: { command: "approve-checkpoint" } })).toBe(0);
    const edition = await prisma.edition.findUniqueOrThrow({ where: { id: scene.editionId } });
    expect(edition.status).toBe("awaiting_review");
  } finally {
    await prisma.$disconnect();
  }
  expect(await lignesEcrites()).toEqual(avant);
});

/* ============================================ parcours NON EXÉCUTÉS, et pourquoi */

// « Créer un persona » et « lancer une mise à jour » ne sont plus ici : le lot 9 les a
// livrés, et ils sont exécutés pour de bon dans `mises-a-jour.spec.ts`. Les laisser en
// `fixme` aurait déclaré non exécuté un parcours qui l'est — l'inverse exact du service
// que rend un `fixme` nommé.

test("parcours — éditer ou réécrire un chapitre est refusé : le manuscrit se lit seulement", async ({
  page,
}) => {
  const avant = await lignesEcrites();
  await page.goto(`/livre/${scene.bookId}`);
  // Le manuscrit et ses différences restent lisibles ; l'éditeur, la réécriture et la
  // corbeille n'existent plus (3.8k).
  await expect(page.getByRole("heading", { name: LIVRE.titre, level: 1 })).toBeVisible();
  await expect(page.getByTestId(/^editer-/)).toHaveCount(0);
  await expect(page.getByTestId(/^champ-contenu-/)).toHaveCount(0);
  await expect(page.getByTestId(/^enregistrer-/)).toHaveCount(0);
  await expect(page.locator("textarea")).toHaveCount(0);
  await expect(page.locator("form button[type=submit]")).toHaveCount(0);
  expect(await lignesEcrites()).toEqual(avant);
});

test.fixme("parcours — télécharger le kit KDP depuis l'onglet Exports (lot 9, en cours)", () => {
  // Le kit est FABRIQUÉ depuis le lot 9 (`packages/fabrication/src/kit/`) ; c'est son
  // téléchargement depuis l'onglet Exports qui n'est pas encore câblé.
});
