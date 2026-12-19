/**
 * LES PARCOURS DU LOT 9 : le menu « Mettre à jour » (docs/15 §1), les rappels programmés
 * (docs/15 §3) et l'écran Personas & Narrateurs (docs/14 §2, « Autres »).
 *
 * Trois de ces parcours étaient des `test.fixme` nommés du lot 8 : « lancer une mise à
 * jour », « créer un persona », et le bouton du run adapté. Ils sont exécutés ici.
 *
 * Deux règles tenues d'un bout à l'autre, parce que le lot 8 a montré ce que leur absence
 * coûte (reviews/lot-8.md, « sept verts menteurs ») :
 *
 * 1. **Aucune assertion qui ne peut pas échouer.** Chaque vérification d'une commande posée
 *    la relit en base ET la passe par `commandPayloadSchema` — le schéma que le worker
 *    appliquera. Une ligne qu'il refuserait est une ligne que personne ne viendra prendre.
 * 2. **La scène partagée n'est pas modifiée.** Les livres dont ce fichier a besoin (un run
 *    terminé vieux de deux ans, un artefact testable) sont créés ici et archivés à la fin :
 *    la fixture du lot 8 reste intacte, et les suites qui la lisent ensuite y retrouvent ce
 *    qu'elles y ont laissé.
 */

import { expect, test } from "@playwright/test";
import { commandPayloadSchema, styleGuideSchema } from "@bookforge/shared";
import { lireScene } from "./scene";
import { clientDeScene } from "./fixture";

const scene = lireScene();

/** Deux ans en arrière : n'importe quel rythme de rappel proposé est largement échu. */
const IL_Y_A_DEUX_ANS = new Date(Date.now() - 2 * 365 * 24 * 60 * 60_000);

const LIVRE_A_RAFRAICHIR = "Les chiffres du stockage, édition 2024";
const LIVRE_A_RETESTER = "Cinquante prompts pour trier ses mails";

/* ============================================== le menu « Mettre à jour » */

test("mise à jour — le menu propose les sept types, avec leur prix et leur refus", async ({
  page,
}) => {
  await page.goto(`/livre/${scene.bookId}/mises-a-jour`);

  const menu = page.getByTestId("menu-mises-a-jour");
  // Les sept types de docs/15 §1, aucun de plus : une carte de trop serait un run que le
  // worker ne sait pas construire.
  await expect(menu.locator("details")).toHaveCount(7);

  for (const kind of [
    "update-chapter",
    "update-visuals",
    "retest-artifacts",
    "refresh-facts",
    "translate-sync",
    "refabricate",
    "new-edition-full",
  ]) {
    const carte = page.getByTestId(`type-${kind}`);
    await carte.locator("summary").click();
    // Les deux phrases que docs/15 §1 ne donne pas et sans lesquelles sept boutons se
    // ressemblent : ce que ça coûte, ce que ça ne fait pas.
    await expect(carte).toContainText("Ce que ça coûte");
    await expect(carte).toContainText("Ce que ça ne fait PAS");
  }

  // La re-fabrication est la SEULE gratuite (docs/15 §1 : « 2 minutes, zéro LLM »).
  await expect(page.getByTestId("type-refabricate")).toContainText("zéro quota");
  await expect(page.getByTestId("type-new-edition-full")).toContainText("consomme du quota");
  // Et elle dit ce qu'elle refuse de faire, ce qui est la moitié de son intérêt.
  await expect(page.getByTestId("type-refabricate")).toContainText("N'écrit pas une ligne");
});

test("mise à jour — un périmètre vide est refusé avant toute dépense", async ({ page }) => {
  await page.goto(`/livre/${scene.bookId}/mises-a-jour`);

  const carte = page.getByTestId("type-update-chapter");
  await carte.locator("summary").click();
  await page.getByTestId("motif-update-chapter").fill("Les chiffres de coût datent de 2024.");
  // Aucune case cochée : `buildUpdateRunPlan` lèverait dans le worker, après la commande
  // posée et l'écran fermé. Le refus doit se voir ici.
  await page.getByTestId("lancer-update-chapter").click();

  await expect(page.getByTestId("erreur-update-chapter")).toContainText("au moins un chapitre");

  const prisma = clientDeScene();
  try {
    const commande = await prisma.commandQueue.findFirst({
      where: { command: "start-run" },
      orderBy: { createdAt: "desc" },
    });
    // Rien n'a été posé pour CE livre : le refus n'est pas cosmétique.
    const payload = commande === null ? null : commandPayloadSchema.parse(commande.payload);
    expect(payload?.bookId === scene.bookId && payload.runKind === "update-chapter").toBe(false);
  } finally {
    await prisma.$disconnect();
  }
});

test("mise à jour — un motif absent est refusé sur un run qui appelle le modèle", async ({
  page,
}) => {
  await page.goto(`/livre/${scene.bookId}/mises-a-jour`);

  const carte = page.getByTestId("type-update-chapter");
  await carte.locator("summary").click();
  await page.getByTestId("case-update-chapter-chapitre-1").check();
  // Le navigateur refuse déjà l'envoi (champ requis). On lève la contrainte côté client pour
  // vérifier que le SERVEUR refuse aussi : c'est lui qui garantit qu'aucun run payant ne
  // part sans qu'on ait dit pourquoi.
  await page.getByTestId("motif-update-chapter").evaluate((champ) => {
    (champ as HTMLTextAreaElement).removeAttribute("required");
    (champ as HTMLTextAreaElement).removeAttribute("minlength");
  });
  await page.getByTestId("lancer-update-chapter").click();

  await expect(page.getByTestId("erreur-update-chapter")).toContainText("au moins une phrase");
  // Et le refus n'efface RIEN. React remet un formulaire non contrôlé à zéro dès qu'une
  // action serveur se termine, refus compris : le chapitre coché aurait disparu avec le
  // message d'erreur, et l'utilisateur aurait tout recommencé sans savoir pourquoi.
  await expect(page.getByTestId("case-update-chapter-chapitre-1")).toBeChecked();
});

test("mise à jour — lancer une mise à jour de chapitre pose la commande, et rien d'autre", async ({
  page,
}) => {
  const prisma = clientDeScene();
  let runsAvant = 0;
  try {
    runsAvant = await prisma.pipelineRun.count({ where: { bookId: scene.bookId } });
  } finally {
    await prisma.$disconnect();
  }

  await page.goto(`/livre/${scene.bookId}/mises-a-jour`);
  const carte = page.getByTestId("type-update-chapter");
  await carte.locator("summary").click();

  // Les chapitres sont proposés par leur NUMÉRO de chapitre et leur titre, pas par un
  // identifiant : « Chapitre 1 » est la pièce de kind « chapitre », pas l'introduction.
  await expect(carte).toContainText("La règle des trois copies");
  await page.getByTestId("case-update-chapter-chapitre-1").check();
  await page
    .getByTestId("motif-update-chapter")
    .fill("Les coûts de stockage du chapitre ont doublé depuis la première édition.");
  await page.getByTestId("lancer-update-chapter").click();

  // Le message dit que le WORKER la prendra — pas que c'est fait.
  await expect(page.getByTestId("message-update-chapter")).toContainText("worker");

  const verif = clientDeScene();
  try {
    const commande = await verif.commandQueue.findFirst({
      where: { command: "start-run" },
      orderBy: { createdAt: "desc" },
    });
    expect(commande).not.toBeNull();
    expect(commande?.status).toBe("pending");

    // La charge utile passe le schéma que le worker appliquera. `commandPayloadSchema` est
    // `.strict()` : un champ inventé par l'écran serait refusé ici.
    const payload = commandPayloadSchema.parse(commande?.payload);
    expect(payload.bookId).toBe(scene.bookId);
    expect(payload.runKind).toBe("update-chapter");
    expect(payload.scope?.chapterPositions).toEqual([1]);
    expect(payload.scope?.reason).toContain("doublé");

    // Et surtout : le Studio n'a RIEN lancé. Aucun run n'est né de ce clic — c'est ce qui
    // rend vraie la règle « le Studio n'exécute rien » (docs/02 §2).
    expect(await verif.pipelineRun.count({ where: { bookId: scene.bookId } })).toBe(runsAvant);
  } finally {
    await verif.$disconnect();
  }
});

test("mise à jour — la re-fabrication part sans motif et sans périmètre", async ({ page }) => {
  await page.goto(`/livre/${scene.bookId}/mises-a-jour`);
  const carte = page.getByTestId("type-refabricate");
  await carte.locator("summary").click();
  await expect(carte).toContainText("Aucun périmètre à choisir");
  await page.getByTestId("lancer-refabricate").click();
  await expect(page.getByTestId("message-refabricate")).toContainText("worker");

  const prisma = clientDeScene();
  try {
    const commande = await prisma.commandQueue.findFirst({
      where: { command: "start-run" },
      orderBy: { createdAt: "desc" },
    });
    const payload = commandPayloadSchema.parse(commande?.payload);
    expect(payload.runKind).toBe("refabricate");
    // Aucun périmètre : c'est un run qui porte sur tout le livre, et prétendre le contraire
    // dans la charge utile ferait mentir le changelog de l'édition.
    expect(payload.scope).toEqual({});
  } finally {
    await prisma.$disconnect();
  }
});

test("mise à jour — resynchroniser refuse le français, la langue source", async ({ page }) => {
  await page.goto(`/livre/${scene.bookId}/mises-a-jour`);
  const carte = page.getByTestId("type-translate-sync");
  await carte.locator("summary").click();

  // Le livre de la scène est FR+EN : seul EN est proposé. Le français n'a pas de case, parce
  // qu'il n'y a rien à resynchroniser vers la source.
  await expect(page.getByTestId("case-translate-sync-langue-en")).toBeVisible();
  await expect(page.getByTestId("case-translate-sync-langue-fr")).toHaveCount(0);
});

/* ================================================= le rappel programmé */

test("rappel — régler un rythme l'enregistre, et ne lance rien", async ({ page }) => {
  await page.goto(`/livre/${scene.bookId}/mises-a-jour`);

  await expect(page.getByTestId("phrase-rappel")).toContainText("Aucun rappel programmé");
  await page.getByTestId("champ-rappel").selectOption("6");
  await page.getByTestId("enregistrer-rappel").click();
  await expect(page.getByTestId("message-rappel")).toContainText("tous les 6 mois");
  // La promesse de docs/15 §3 est écrite noir sur blanc : rien ne part sans l'utilisateur.
  await expect(page.getByTestId("message-rappel")).toContainText("Rien ne sera lancé sans vous");

  const prisma = clientDeScene();
  try {
    const livre = await prisma.book.findUniqueOrThrow({
      where: { id: scene.bookId },
      select: { updateReminderMonths: true },
    });
    expect(livre.updateReminderMonths).toBe(6);

    // Le run terminé de la scène date d'aujourd'hui : à six mois, l'échéance n'est PAS
    // atteinte, et aucun badge ne doit s'allumer.
    await page.goto("/");
    await expect(page.getByTestId(`badge-maj-${scene.bookId}`)).toHaveCount(0);

    // On retire le rappel : la scène repart comme elle était pour les suites suivantes.
    await page.goto(`/livre/${scene.bookId}/mises-a-jour`);
    await page.getByTestId("champ-rappel").selectOption("aucun");
    await page.getByTestId("enregistrer-rappel").click();
    await expect(page.getByTestId("message-rappel")).toContainText("Rappel retiré");
    const apres = await prisma.book.findUniqueOrThrow({
      where: { id: scene.bookId },
      select: { updateReminderMonths: true },
    });
    expect(apres.updateReminderMonths).toBeNull();
  } finally {
    await prisma.$disconnect();
  }
});

test("rappel — à l'échéance, la bibliothèque propose le run ADAPTÉ, sans rien lancer", async ({
  page,
}) => {
  const prisma = clientDeScene();
  const crees: string[] = [];
  try {
    const persona = await prisma.authorPersona.findFirstOrThrow({ select: { id: true } });
    const moule = await prisma.mold.findFirstOrThrow({
      where: { key: "guide" },
      select: { id: true },
    });

    /** Un livre produit il y a deux ans, avec un rappel semestriel : largement échu. */
    const semer = async (titre: string, avecArtefact: boolean): Promise<string> => {
      const livre = await prisma.book.create({
        data: {
          title: titre,
          personaId: persona.id,
          moldId: moule.id,
          audience: "grand-public",
          sliders: { technicite: 40, ton: 50, densite: 50, humour: 20 },
          brand: "aucune",
          targetWords: 20_000,
          locales: ["fr"],
          formats: ["ebook"],
          status: "published",
          updateReminderMonths: 6,
        },
        select: { id: true },
      });
      await prisma.pipelineRun.create({
        data: {
          bookId: livre.id,
          kind: "full",
          status: "completed",
          // La date du dernier run TERMINÉ est l'ancre du compte à rebours (docs/15 §3).
          createdAt: IL_Y_A_DEUX_ANS,
        },
        select: { id: true },
      });
      if (avecArtefact) {
        await prisma.bookArtifact.create({
          data: {
            bookId: livre.id,
            chapterPosition: 2,
            kind: "prompt",
            title: "Trieur de boîte de réception",
            body: "Tu es un assistant de tri. Classe chaque message en trois piles…",
          },
          select: { id: true },
        });
      }
      crees.push(livre.id);
      return livre.id;
    };

    const aRafraichir = await semer(LIVRE_A_RAFRAICHIR, false);
    const aRetester = await semer(LIVRE_A_RETESTER, true);

    await page.goto("/");

    // Le badge de docs/15 §3, sur les deux livres échus.
    await expect(page.getByTestId(`badge-maj-${aRafraichir}`)).toContainText(
      "Mise à jour disponible",
    );
    await expect(page.getByTestId(`badge-maj-${aRetester}`)).toBeVisible();

    // « Le bouton du RUN ADAPTÉ » : un livre à chiffres appelle le rafraîchissement des
    // faits, un livre d'artefacts appelle le banc d'essai (docs/15 §1, cas d'usage).
    await expect(page.getByTestId(`bouton-maj-${aRafraichir}`)).toContainText(
      "rafraîchissement des faits",
    );
    await expect(page.getByTestId(`bouton-maj-${aRetester}`)).toContainText(
      "re-test des artefacts",
    );

    // Le bouton MÈNE au menu, carte ouverte : il ne déclenche rien depuis la grille
    // d'accueil, où un clic mal placé dépenserait une fenêtre de quota.
    await page.getByTestId(`bouton-maj-${aRafraichir}`).click();
    await expect(page).toHaveURL(new RegExp(`/livre/${aRafraichir}/mises-a-jour`));
    await expect(page.getByTestId("type-refresh-facts")).toHaveAttribute("open", "");

    const commandes = await prisma.commandQueue.count({
      where: { payload: { path: ["bookId"], equals: aRafraichir } },
    });
    expect(commandes).toBe(0);
  } finally {
    // La scène partagée retrouve son état : les livres semés ici sont archivés (suppression
    // douce, docs/18 §4), donc invisibles de la bibliothèque pour les suites suivantes.
    if (crees.length > 0) {
      await prisma.book.updateMany({
        where: { id: { in: crees } },
        data: { deletedAt: new Date() },
      });
    }
    await prisma.$disconnect();
  }
});

/* =========================================== personas & narrateurs */

test("personas — l'écran montre les fiches du référentiel", async ({ page }) => {
  await page.goto("/personas");

  await expect(page.getByRole("heading", { name: /Personas/, level: 1 })).toBeVisible();
  // Le persona d'exemple des seeds (docs/03 §3), avec son guide de style RELU par son schéma
  // miroir : une carte vide passerait un test de présence, pas celui-ci.
  const camille = page.getByTestId("persona-Camille Roy");
  await expect(camille).toBeVisible();
  await expect(camille).toContainText("Chaleureux et direct");
  await expect(camille).toContainText("il est important de noter");

  // Les quatre profils de narration des seeds, avec leurs mécaniques.
  await expect(page.getByTestId("cartes-narrations").locator("> li")).toHaveCount(4);
  await expect(page.getByTestId("narration-Fable à deux mentors")).toContainText(
    "deux mentors qui ne sont pas d'accord",
  );
});

test("personas — créer un persona l'écrit dans la forme que le pipeline relira", async ({
  page,
}) => {
  const nomDePlume = "Nadia Vernet";
  await page.goto("/personas");
  await page.getByTestId("creation-persona").locator("summary").click();

  await page.getByTestId("champ-pen-name").fill(nomDePlume);
  await page.getByTestId("champ-ton").fill("Sobre et précis, jamais sentencieux");
  await page
    .getByTestId("champ-bio")
    .fill(
      "Nadia Vernet écrit sur la sécurité numérique pour les gens que la technique fatigue. Sa règle : si sa voisine décroche, le paragraphe est mauvais.",
    );
  await page.getByTestId("champ-mots-moyens").fill("13");
  await page.getByTestId("champ-mots-max").fill("26");
  await page.getByTestId("champ-interdits").fill("il est important de noter\nrévolutionnaire");
  await page.getByTestId("champ-analogies").fill("cuisine\nbricolage");
  await page.getByTestId("creer-persona").click();

  await expect(page.getByTestId("message-creer-persona")).toContainText(nomDePlume);
  // Une bio sans diplôme inventé ne déclenche AUCUN signalement N.14.
  await expect(page.getByTestId("alertes-creer-persona")).toHaveCount(0);

  const prisma = clientDeScene();
  try {
    const persona = await prisma.authorPersona.findUniqueOrThrow({
      where: { penName: nomDePlume },
    });
    // La colonne `Json` passe son schéma miroir : c'est la parade de D-032. Un objet inventé
    // par l'écran n'aurait protesté nulle part — il aurait rendu `undefined` à la
    // compilation des prompts, et le persona aurait écrit sans style.
    const style = styleGuideSchema.parse(persona.styleGuide);
    expect(style.sentence).toEqual({ averageWords: 13, maxWords: 26 });
    expect(style.forbidden).toEqual(["il est important de noter", "révolutionnaire"]);
    expect(style.analogyDomains).toEqual(["cuisine", "bricolage"]);

    // Le doublon est refusé en français, pas par une contrainte Postgres brute.
    await page.getByTestId("champ-pen-name").fill(nomDePlume);
    await page.getByTestId("champ-ton").fill("Un autre ton");
    await page
      .getByTestId("champ-bio")
      .fill("Une seconde biographie, assez longue pour passer la validation du formulaire.");
    await page.getByTestId("creer-persona").click();
    await expect(page.getByTestId("erreur-creer-persona")).toContainText("déjà le nom de plume");
  } finally {
    await prisma.$disconnect();
  }
});

test("personas — une bio qui revendique un diplôme est SIGNALÉE, pas bloquée (N.14)", async ({
  page,
}) => {
  const nomDePlume = "Théo Marchand";
  await page.goto("/personas");
  await page.getByTestId("creation-persona").locator("summary").click();

  await page.getByTestId("champ-pen-name").fill(nomDePlume);
  await page.getByTestId("champ-ton").fill("Direct, un peu sec");
  await page
    .getByTestId("champ-bio")
    .fill("Docteur en cryptographie, il enseigne la sécurité depuis quinze ans.");
  await page.getByTestId("creer-persona").click();

  // Le persona EST créé — refuser empêcherait un auteur réellement diplômé d'écrire sous son
  // nom. Mais l'écran dit ce que le juge N.14 lui reprochera, avant qu'un run soit payé.
  await expect(page.getByTestId("message-creer-persona")).toContainText(nomDePlume);
  await expect(page.getByTestId("alertes-creer-persona")).toContainText("N.14");

  const prisma = clientDeScene();
  try {
    expect(await prisma.authorPersona.count({ where: { penName: nomDePlume } })).toBe(1);
  } finally {
    await prisma.$disconnect();
  }
});

test("personas — créer un profil de narration exige ses trois mécaniques", async ({ page }) => {
  await page.goto("/personas");
  await page.getByTestId("creation-narration").locator("summary").click();

  await page.getByTestId("champ-nom-narration").fill("Journal de bord contrarié");
  await page.getByTestId("champ-structure").fill("Une entrée de journal par chapitre.");
  // Rythme et rapport au lecteur laissés vides : le navigateur les exige, on lève la
  // contrainte pour vérifier que le SERVEUR refuse aussi — un profil sans mécanique ne
  // pilote rien à l'étape E1 et se contente d'exister dans une liste déroulante.
  for (const champ of ["champ-rythme", "champ-rapport-lecteur"]) {
    await page.getByTestId(champ).evaluate((noeud) => {
      (noeud as HTMLTextAreaElement).removeAttribute("required");
    });
  }
  await page.getByTestId("creer-narration").click();
  await expect(page.getByTestId("erreur-creer-narration")).toContainText("Le rythme");
  // Le refus laisse en place ce qui était déjà saisi : corriger un champ ne doit pas coûter
  // la ressaisie des sept autres.
  await expect(page.getByTestId("champ-nom-narration")).toHaveValue("Journal de bord contrarié");
  await expect(page.getByTestId("champ-structure")).toHaveValue(
    "Une entrée de journal par chapitre.",
  );

  await page
    .getByTestId("champ-rythme")
    .fill("Entrées de 400 à 700 mots, une seule digression par entrée.");
  await page
    .getByTestId("champ-rapport-lecteur")
    .fill("Le lecteur lit par-dessus l'épaule : aucune adresse directe avant la chute.");
  await page.getByTestId("creer-narration").click();
  await expect(page.getByTestId("message-creer-narration")).toContainText(
    "Journal de bord contrarié",
  );

  const prisma = clientDeScene();
  try {
    const profil = await prisma.narrationProfile.findUniqueOrThrow({
      where: { name: "Journal de bord contrarié" },
      select: { inspiredBy: true },
    });
    // `inspiredBy` non renseigné vaut `null`, pas la chaîne vide : sinon la fiche afficherait
    // « à la manière de : » suivi de rien.
    expect(profil.inspiredBy).toBeNull();
  } finally {
    await prisma.$disconnect();
  }
});
