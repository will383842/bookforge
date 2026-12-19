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
import { AUDIENCES, commandPayloadSchema } from "@bookforge/shared";
import { lireScene, URL_DOUBLURE_WS } from "./scene";
import { clientDeScene, LIVRE } from "./fixture";

const scene = lireScene();

/* =================================================== lancer et suivre un livre */

test("parcours — lancer un livre et arriver dans son atelier", async ({ page }) => {
  await page.goto("/");
  // /nouveau est l'assistant (3.8d) ; l'ancien formulaire est à /nouveau/ancien.
  await page.goto("/nouveau/ancien");

  await page.getByTestId("champ-titre").fill("Ranger sa vie numérique");
  await page.getByTestId("champ-sous-titre").fill("Trente minutes par semaine, pas plus");
  await page.getByTestId("bouton-suivant").click();

  // Étape 2 : les défauts sont pré-sélectionnés, on change tout de même un choix pour
  // prouver que le formulaire traverse les trois écrans sans rien perdre. La valeur
  // choisie appartient au référentiel partagé — c'est vérifié en base plus bas.
  await page.getByTestId("etape-2").getByText("Experts", { exact: true }).click();
  await page.getByTestId("bouton-suivant").click();

  // Étape 3 : le récapitulatif dit la vérité sur ce qui a été choisi, et annonce la
  // STRUCTURE que l'architecte planifiera réellement.
  const recap = page.getByTestId("etape-3");
  await expect(recap).toContainText("Ranger sa vie numérique");
  // Défaut de langue : français seul (tâche 2.1) ; l'anglais se demande ensuite.
  await expect(recap).toContainText("français");
  await expect(recap).not.toContainText("français, anglais");
  await expect(recap.getByTestId("structure")).toContainText(/\d+ chapitres d'environ/);
  await expect(recap.getByTestId("structure")).toContainText(/fenêtres? de quota/);
  await page.getByTestId("bouton-generer").click();

  await expect(page).toHaveURL(/\/livre\/[^/]+$/);

  const prisma = clientDeScene();
  try {
    // Le livre entre en base avec un public du RÉFÉRENTIEL : « experts », pas un mot
    // inventé par l'interface que le pipeline refuserait à sa première étape.
    const livre = await prisma.book.findFirstOrThrow({
      where: { title: "Ranger sa vie numérique" },
      select: { audience: true, locales: true, mold: { select: { key: true } } },
    });
    expect(AUDIENCES).toContain(livre.audience);
    expect(livre.audience).toBe("experts");
    // Défauts contractuels de docs/10 §1 : français seul (l'anglais est un choix explicite),
    // moule « essai ».
    expect(livre.locales).toEqual(["fr"]);
    expect(livre.mold.key).toBe("essai");

    // Le Studio n'a RIEN lancé lui-même : il a posé une commande que le worker prendra,
    // et cette commande porte un nom du contrat partagé.
    const commande = await prisma.commandQueue.findFirst({
      where: { command: "start-run" },
      orderBy: { createdAt: "desc" },
    });
    expect(commande).not.toBeNull();
    expect(commande?.status).toBe("pending");
    // La charge utile doit passer le schéma que le worker appliquera : une ligne qu'il
    // refuserait est une ligne que personne ne viendra jamais prendre.
    expect(commandPayloadSchema.safeParse(commande?.payload).success).toBe(true);
  } finally {
    await prisma.$disconnect();
  }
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

test("parcours — trancher un désaccord avec un juge, depuis l'écran Qualité (D-083)", async ({
  page,
}) => {
  /**
   * docs/08 §2.3 promet : « l'UI montre le désaccord et vous tranchez (`humanOverride`) ».
   * L'écran montrait le désaccord et n'offrait AUCUN geste — la commande existait dans le
   * worker, la colonne en base, le badge à l'affichage, et rien entre les deux. Un run gelé
   * par une non-convergence n'avait donc pas de sortie atteignable.
   */
  await page.goto(`/livre/${scene.bookId}/qualite`);

  // Le verdict recalé de la scène (J6 à 6,2) porte le geste ; il faut déplier pour le voir.
  const recale = page.locator("details", { hasText: "J6" }).filter({ hasText: "6.2" }).first();
  await recale.locator("summary").click();

  const ouvrir = recale.getByTestId(/^arbitrage-ouvrir-/);
  await expect(ouvrir).toBeVisible();

  // Passer outre est un geste lourd : il demande une confirmation, et elle DIT ce qu'elle
  // engage plutôt que de se contenter d'un « êtes-vous sûr ».
  await ouvrir.click();
  await expect(recale).toContainText("Passer outre publie le texte tel quel");
  await recale.getByTestId(/^arbitrage-accepter-/).click();
  // Le bandeau « problèmes du système » porte aussi role="status" : on vise LE message d’arbitrage.
  await expect(page.getByRole("status").filter({ hasText: "Arbitrage enregistré" })).toContainText(
    "vous passez outre ce juge",
  );

  const prisma = clientDeScene();
  try {
    const commande = await prisma.commandQueue.findFirst({
      where: { command: "arbitrate-verdict" },
      orderBy: { createdAt: "desc" },
    });
    expect(commande).not.toBeNull();
    // La charge utile doit passer le schéma que le worker appliquera : une ligne qu'il
    // refuserait est une ligne que personne ne viendra jamais prendre.
    const payload = commandPayloadSchema.parse(commande?.payload);
    expect(payload.decision).toBe("accept");
    expect(payload.verdictId).toBeTruthy();
    // Le Studio n'a RIEN forcé lui-même : l'override appartient au worker (docs/02 §2).
    const verdict = await prisma.verdict.findUniqueOrThrow({
      where: { id: String(payload.verdictId) },
      select: { humanOverride: true },
    });
    expect(verdict.humanOverride).toBe(false);
  } finally {
    await prisma.$disconnect();
  }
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

test("parcours — renvoyer sans notes est refusé, renvoyer avec notes pose la consigne", async ({
  page,
}) => {
  await page.goto(`/livre/${scene.bookId}/checkpoint`);

  // Sans notes : le navigateur refuse déjà l'envoi (champ requis). On retire la contrainte
  // côté client pour vérifier que le SERVEUR refuse aussi — c'est lui qui garantit qu'une
  // réécriture ne part jamais sans consigne.
  await page.getByTestId("notes-renvoi").evaluate((champ) => {
    (champ as HTMLTextAreaElement).removeAttribute("required");
    (champ as HTMLTextAreaElement).removeAttribute("minlength");
  });
  await page.getByTestId("bouton-renvoyer").click();
  await expect(page.getByTestId("erreur-renvoi")).toContainText("au moins une phrase");

  await page
    .getByTestId("notes-renvoi")
    .fill(
      "Le chapitre « Choisir son support » ne choisit rien : il faut des chiffres et une recommandation.",
    );
  await page.getByTestId("bouton-renvoyer").click();
  await expect(page.getByTestId("message-renvoi")).toContainText("consignes de la réécriture");

  const prisma = clientDeScene();
  try {
    const commande = await prisma.commandQueue.findFirst({
      where: { command: "approve-checkpoint" },
      orderBy: { createdAt: "desc" },
    });
    expect(commande).not.toBeNull();
    const payload = commandPayloadSchema.parse(commande?.payload);
    expect(payload.decision).toBe("reject");
    expect(payload.editionId).toBe(scene.editionId);
    expect(payload.note).toContain("Choisir son support");
  } finally {
    await prisma.$disconnect();
  }
});

test("parcours — une pièce cochée qui n'est pas du livre est refusée", async ({ page }) => {
  await page.goto(`/livre/${scene.bookId}/checkpoint`);

  // Les cases à cocher portent des identifiants de pièces. Ce sont des valeurs POSTÉES :
  // en forger une ferait réécrire le chapitre d'un autre livre, c'est-à-dire dépenser du
  // quota sur un texte que personne n'a soumis. Le serveur doit donc les confronter aux
  // pièces réelles du livre visé, et pas seulement à leur forme.
  await page.getByTestId("notes-renvoi").fill("Reprendre l'ouverture, elle promet trop.");
  await page.evaluate(() => {
    const champ = document.createElement("input");
    champ.type = "hidden";
    champ.name = "cibles";
    champ.value = "ckq1chapitre-d-un-autre-livre";
    document.querySelector('form:has([data-testid="bouton-renvoyer"])')?.appendChild(champ);
  });
  await page.getByTestId("bouton-renvoyer").click();

  await expect(page.getByTestId("erreur-renvoi")).toContainText("n'appartient pas à ce livre");
});

test("parcours — valider le livre pose la commande et rien d'autre", async ({ page }) => {
  await page.goto(`/livre/${scene.bookId}/checkpoint`);
  await expect(page.getByRole("heading", { name: LIVRE.titre, level: 1 })).toBeVisible();

  await page.getByTestId("bouton-valider").click();
  await expect(page.getByTestId("message-validation")).toContainText("Livre validé");

  const prisma = clientDeScene();
  try {
    const commande = await prisma.commandQueue.findFirst({
      where: { command: "approve-checkpoint" },
      orderBy: { createdAt: "desc" },
    });
    expect(commande).not.toBeNull();
    expect(commande?.status).toBe("pending");
    const payload = commandPayloadSchema.parse(commande?.payload);
    expect(payload.decision).toBe("accept");
    expect(payload.editionId).toBe(scene.editionId);

    // Et surtout : le Studio n'a PAS publié le livre lui-même. L'édition attend toujours
    // que le worker prenne la commande (docs/02 §2).
    const edition = await prisma.edition.findUniqueOrThrow({ where: { id: scene.editionId } });
    expect(edition.status).toBe("awaiting_review");
  } finally {
    await prisma.$disconnect();
  }
});

/* ============================================ parcours NON EXÉCUTÉS, et pourquoi */

// « Créer un persona » et « lancer une mise à jour » ne sont plus ici : le lot 9 les a
// livrés, et ils sont exécutés pour de bon dans `mises-a-jour.spec.ts`. Les laisser en
// `fixme` aurait déclaré non exécuté un parcours qui l'est — l'inverse exact du service
// que rend un `fixme` nommé.

test("parcours — éditer un chapitre, et voir ce qui a changé (docs/14 §2, D-032 payée)", async ({
  page,
}) => {
  /**
   * CE TEST ÉTAIT `fixme` DEPUIS LE LOT 8 — la dette D-032, la plus ancienne du projet.
   * L'éditeur et le diff existent maintenant : le laisser sauté déclarerait non exécuté un
   * parcours qui l'est, ce qui est l'inverse exact du service que rend un `fixme` nommé.
   */
  await page.goto(`/livre/${scene.bookId}`);

  // L'éditeur est REPLIÉ par défaut — on lit un manuscrit bien plus souvent qu'on ne le
  // corrige, et un champ ouvert sur chaque chapitre invite à taper dans un texte que le
  // pipeline va peut-être réécrire.
  const ouvrir = page.getByTestId(/^editer-/).first();
  await expect(ouvrir).toBeVisible();
  await ouvrir.click();

  // Le champ porte le pivot BRUT, balises comprises : c'est le seul endroit du produit où
  // l'on écrit du pivot à la main, et les masquer ferait produire du texte que le parseur
  // refuserait ensuite.
  const champ = page.getByTestId(/^champ-contenu-/).first();
  await expect(champ).toBeVisible();
  await expect(champ).not.toBeEmpty();

  // Le geste est annonçable : l'écran DIT que rien n'est écrasé et que les juges relisent.
  await expect(page.locator("main")).toContainText(/rien n'est écrasé/i);
  await expect(page.getByTestId(/^enregistrer-/).first()).toBeVisible();
});

test.fixme("parcours — télécharger le kit KDP depuis l'onglet Exports (lot 9, en cours)", () => {
  // Le kit est FABRIQUÉ depuis le lot 9 (`packages/fabrication/src/kit/`) ; c'est son
  // téléchargement depuis l'onglet Exports qui n'est pas encore câblé.
});
