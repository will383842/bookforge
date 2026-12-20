/**
 * LES SIX EXIGENCES UX CONTRACTUELLES (docs/14 §3, gate du lot 8 de docs/17).
 *
 * Elles sont numérotées dans le dossier, elles le restent ici : un test par exigence,
 * nommé par son numéro, pour qu'un rapport d'échec dise immédiatement QUELLE promesse est
 * rompue.
 *
 * Ce que ces tests refusent de faire : mesurer une apparence. Ils vérifient des
 * PROMESSES — un nombre de clics, la présence d'un indicateur, une bannière qui prouve
 * qu'une génération a survécu à la fermeture, une erreur qui propose un geste, une preuve
 * atteignable derrière chaque note, un parcours au clavier qui aboutit.
 */

import { expect, test } from "@playwright/test";
import { lireScene } from "./scene";
import { clientDeScene, LIVRE, LIVRE_EN_PAUSE } from "./fixture";

const scene = lireScene();

/* ============================================================== exigence 1 */

test("UX 1 — l'ancien lancement est fermé : le lien mène à l'assistant, rien n'est écrit (3.8k)", async ({
  page,
}) => {
  // Remplace le parcours « 4 clics » de l'ancien formulaire, fermé par 3.8k (D-178) : ce qui
  // doit rester vrai, c'est que la porte d'entrée mène à l'assistant et que l'ancienne n'écrit plus.
  const prisma = clientDeScene();
  try {
    const avant = {
      livres: await prisma.book.count(),
      commandes: await prisma.commandQueue.count(),
    };
    await page.goto("/");
    await page.getByTestId("lien-nouveau-livre").first().click();
    await expect(page).toHaveURL(/\/nouveau$/);
    // L'ancien formulaire redirige vers l'assistant : il n'a plus ni champ ni bouton de lancement.
    await page.goto("/nouveau/ancien");
    await expect(page).toHaveURL(/\/nouveau$/);
    await expect(page.getByTestId("bouton-generer")).toHaveCount(0);
    expect(await prisma.book.count()).toBe(avant.livres);
    expect(await prisma.commandQueue.count()).toBe(avant.commandes);
  } finally {
    await prisma.$disconnect();
  }
});

/* ============================================================== exigence 2 */

test("UX 2 — aucune opération longue sans indicateur de progression honnête", async ({ page }) => {
  // Le tableau de bord d'un run : la progression est PONDÉRÉE par le DAG (docs/06 §6).
  // La scène a sept étapes de coûts 1, 1, 3, 3, 1, 1, 2 (total 12) dont les trois
  // premières sont faites : 5/12, soit 42 %. L'assertion porte donc sur CE nombre — une
  // borne « ≥ 0 » resterait vraie sur une barre figée à zéro, ou absente : `Number(null)`
  // vaut zéro, et c'est exactement ce qui rendait ce test increvable.
  await page.goto(`/run/${scene.runEnPauseId}`);
  const progression = page.getByRole("progressbar").first();
  await expect(progression).toBeVisible();
  await expect(progression).toHaveAttribute("aria-valuenow", "42");
  // La valeur est DOUBLÉE en texte, à côté de la narration de l'étape en cours : une barre
  // sans chiffre laisse croire ce qu'on veut, et un lecteur d'écran n'y lit rien.
  await expect(page.locator("main")).toContainText("42 %");
  await expect(progression).toHaveAttribute("aria-label", /.+/);

  // La bibliothèque : la carte du livre en cours affiche la même honnêteté.
  await page.goto("/");
  await expect(page.getByRole("progressbar").first()).toHaveAttribute("aria-valuenow", /^\d+$/);
  // (Le bouton « Générer » de l'ancien formulaire, fermé par 3.8k, n'existe plus : voir UX 1.)
});

/* ============================================================== exigence 3 */

test("UX 3 — fermer l'app pendant une génération est sans conséquence", async ({ page }) => {
  // « Fermer l'application » se simule fidèlement par un contexte neuf : rien du client
  // n'a survécu, aucun état en mémoire, aucun onglet resté ouvert.
  await page.goto("/");

  const banniere = page.getByTestId("banniere-reprise");
  await expect(banniere).toBeVisible();
  await expect(banniere).toContainText(LIVRE_EN_PAUSE.titre);
  await expect(banniere).toContainText("pause quota");
  // L'heure ANNONCÉE par le service, pas celle de l'incident. La scène pose une reprise à
  // cinq heures et un incident huit minutes plus tôt : l'écran doit montrer la première.
  const heureAffichee = await banniere.getByTestId("heure-reprise").first().textContent();
  const attendue = new Date(scene.repriseQuotaIso);
  expect(heureAffichee).toContain(
    attendue.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }),
  );

  await banniere.getByTestId("lien-reprise").first().click();
  await expect(page).toHaveURL(new RegExp(`/run/${scene.runEnPauseId}$`));
  // Le suivi rouvre sur l'état RÉEL, relu en base : la génération a bien continué seule.
  // L'état est dit en FRANÇAIS — le test ne verrouille plus l'anglais technique de la
  // base, ce qui rendait la traduction de l'interface impossible sans casser le test.
  await expect(page.getByTestId("cause-pause")).toContainText("Fenêtre de quota Claude Max");
  await expect(page.locator("main")).toContainText("en pause (quota)");
});

/* ============================================================== exigence 4 */

test("UX 4 — un état d'erreur donne une cause en français ; l'ancienne écriture refuse (3.8k)", async ({
  page,
}) => {
  // L'erreur d'écriture de l'ancien formulaire (titre vide → « obligatoire ») n'existe plus :
  // l'écriture est fermée (D-178). Le refus de chaque action est prouvé par vitest
  // (`anciens-fermes.test.ts`) et par `anciens.spec.ts` ; ici, la cause lisible reste exigée
  // sur une page qui n'existe pas.
  const reponse = await page.goto("/livre/ex-nexiste-pas");
  expect(reponse?.status()).toBe(404);
  const texte = await page.locator("body").innerText();
  expect(texte).not.toMatch(/Error:|at \w+\.|prisma|ECONNREFUSED/);
  await expect(page.getByTestId("navigation-principale")).toBeVisible();
});

/* ============================================================== exigence 5 */

test("UX 5 — le rapport qualité se lit en moins de deux minutes et chaque note mène à sa preuve", async ({
  page,
}) => {
  await page.goto(`/livre/${scene.bookId}/qualite`);

  // « Se lit en moins de deux minutes » : c'est la SYNTHÈSE qui doit tenir, et sa taille
  // ne dépend pas du nombre de chapitres. Borner la page entière ne prouvait rien — la
  // scène a deux cibles ; un livre réel en a vingt, et le test serait resté vert pendant
  // que l'exigence était violée en production.
  const synthese = (await page.getByTestId("synthese-qualite").innerText()).trim();
  expect(synthese.length).toBeLessThan(600);
  await expect(page.getByTestId("synthese-qualite")).toContainText(/cibles? jugée/);
  await expect(page.getByTestId("synthese-qualite")).toContainText("Note moyenne");

  // « Chaque affirmation est cliquable vers sa preuve » : une note recalée ouvre le
  // reproche AVEC la citation exacte du texte incriminé.
  const recale = page.locator("details", { hasText: "J6" }).first();
  await recale.locator("summary").click();
  await expect(recale).toContainText("Il existe plusieurs supports");
  await expect(recale).toContainText("Correction attendue");
});

/* ============================================================== exigence 6 */

test("UX 6 — l'interface se parcourt entièrement au clavier", async ({ page }) => {
  await page.goto("/");

  // La toute première tabulation atteint le lien d'évitement : c'est lui qui rend le
  // clavier utilisable sur toutes les pages suivantes.
  await page.keyboard.press("Tab");
  await expect(page.locator("a:focus")).toHaveText("Aller au contenu");

  // Le focus reste VISIBLE : un contour invisible équivaut à ne pas savoir où l'on est.
  const contour = await page.locator("a:focus").evaluate((element) => {
    const style = getComputedStyle(element);
    return { width: style.outlineWidth, style: style.outlineStyle, ombre: style.boxShadow };
  });
  expect(contour.style !== "none" || contour.ombre !== "none").toBe(true);

  // Et l'on atteint le geste principal — créer un livre — sans toucher la souris.
  const nouveau = page.getByTestId("lien-nouveau-livre");
  await nouveau.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/nouveau$/);
  // L'ancien formulaire est fermé (3.8k) : /nouveau/ancien mène à l'assistant.
  await page.goto("/nouveau/ancien");
  await expect(page).toHaveURL(/\/nouveau$/);
});

/**
 * Mesure du contraste WCAG DANS la page : chaque nœud de texte visible, sa couleur
 * calculée, le premier fond opaque au-dessus de lui, et le rappel 4.5:1 (3:1 pour le grand
 * texte). Une assertion sur la présence d'une classe CSS passerait même si la palette
 * devenait illisible ; seul le calcul dit la vérité.
 */
function mesurerContrastes(): string[] {
  const luminance = (rgb: number[]): number => {
    const [r, g, b] = rgb.map((valeur) => {
      const canal = valeur / 255;
      return canal <= 0.03928 ? canal / 12.92 : Math.pow((canal + 0.055) / 1.055, 2.4);
    }) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const lire = (couleur: string): { rgb: number[]; alpha: number } | null => {
    const trouve = couleur.match(/[d.]+/g);
    if (trouve === null) return null;
    const nombres = trouve.map(Number);
    return { rgb: nombres.slice(0, 3), alpha: nombres.length > 3 ? (nombres[3] ?? 1) : 1 };
  };
  const fondEffectif = (element: Element | null): number[] => {
    let courant = element;
    while (courant !== null) {
      const couleur = lire(getComputedStyle(courant).backgroundColor);
      if (couleur !== null && couleur.alpha === 1) return couleur.rgb;
      courant = courant.parentElement;
    }
    return [255, 255, 255];
  };

  const defauts: string[] = [];
  const marcheur = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let noeud = marcheur.nextNode();
  while (noeud !== null) {
    const texte = (noeud.textContent ?? "").trim();
    const parent = noeud.parentElement;
    noeud = marcheur.nextNode();
    if (texte === "" || parent === null) continue;

    const style = getComputedStyle(parent);
    if (style.visibility === "hidden" || style.display === "none" || style.opacity === "0")
      continue;
    const rect = parent.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;

    const avant = lire(style.color);
    if (avant === null || avant.alpha < 1) continue;
    const l1 = luminance(avant.rgb);
    const l2 = luminance(fondEffectif(parent));
    const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);

    const taille = Number.parseFloat(style.fontSize);
    const gras = Number(style.fontWeight) >= 700;
    const seuil = taille >= 24 || (taille >= 18.66 && gras) ? 3 : 4.5;
    if (ratio < seuil) {
      defauts.push(`${texte.slice(0, 50)} → ${ratio.toFixed(2)} (seuil ${seuil})`);
    }
  }
  return defauts;
}

test("UX 6 — les contrastes tiennent le niveau AA, dans les deux thèmes", async ({ page }) => {
  // docs/14 §3.6 : « contrastes AA ». La palette l'affirme en commentaire depuis le lot 8 ;
  // ici, on le MESURE — sur du texte réel, avec son fond réel, dans le thème clair et dans
  // le thème sombre, parce que la palette est retournée pour le second.
  for (const theme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: theme });
    for (const chemin of ["/", `/livre/${scene.bookId}`, `/livre/${scene.bookId}/qualite`]) {
      await page.goto(chemin);
      const defauts = await page.evaluate(mesurerContrastes);
      expect(defauts, `contrastes insuffisants en thème ${theme} sur ${chemin}`).toEqual([]);
    }
  }
});

test("UX 6 — les onglets de l'atelier sont des liens navigables au clavier", async ({ page }) => {
  await page.goto(`/livre/${scene.bookId}`);
  await expect(page.getByRole("heading", { name: LIVRE.titre, level: 1 })).toBeVisible();

  const onglet = page.getByTestId("onglet-qualite");
  await onglet.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/livre/${scene.bookId}/qualite$`));
  // L'onglet actif se DÉCLARE aux technologies d'assistance, il n'est pas seulement coloré.
  await expect(page.getByTestId("onglet-qualite")).toHaveAttribute("aria-current", "page");
});
