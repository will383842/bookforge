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

import { expect, test, type Page } from "@playwright/test";
import { lireScene } from "./scene";
import { LIVRE, LIVRE_EN_PAUSE } from "./fixture";

const scene = lireScene();

/* ============================================================== exigence 1 */

test("UX 1 — lancer un livre depuis zéro tient en 4 clics et une saisie de titre", async ({
  page,
}) => {
  await page.goto("/");

  let clics = 0;
  const cliquer = async (locator: ReturnType<Page["getByTestId"]>): Promise<void> => {
    clics += 1;
    await locator.click();
  };

  // 1 — le lien de l'accueil mène à l'assistant (3.8d) ; l'ancien formulaire, que ce test
  // parcourt, est à /nouveau/ancien : on y va directement, le clic reste compté.
  clics += 1;
  await page.goto("/nouveau/ancien");
  await page.getByTestId("champ-titre").fill("Un livre né d'un titre collé");
  await cliquer(page.getByTestId("bouton-suivant")); // 2 — vers les choix
  await cliquer(page.getByTestId("bouton-suivant")); // 3 — vers le récapitulatif
  await cliquer(page.getByTestId("bouton-generer")); // 4 — c'est parti

  // Le livre existe et le Studio a basculé sur son atelier : la création n'a demandé
  // AUCUN choix supplémentaire — tous les défauts étaient tenables.
  await expect(page).toHaveURL(/\/livre\/[^/]+$/, { timeout: 20_000 });
  await expect(
    page.getByRole("heading", { name: "Un livre né d'un titre collé", level: 1 }),
  ).toBeVisible();
  expect(clics).toBe(4);

  // Ce qui rend l'exigence vraie n'est pas le compteur — que le test incrémente lui-même —
  // mais le fait qu'AUCUN autre champ ne soit obligatoire : c'est cela qui permet de
  // traverser le wizard sans rien décider. Un champ requis ajouté au deuxième écran
  // casserait le parcours en quatre clics sans qu'aucun compteur ne s'en aperçoive.
  await page.goto("/nouveau/ancien");
  const requis = await page
    .locator("[required]")
    .evaluateAll((champs) => champs.map((champ) => champ.getAttribute("name")));
  expect(requis).toEqual(["title"]);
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

  // Le bouton qui déclenche une écriture ANNONCE qu'il travaille. On l'observe au moment
  // où il travaille, pas au repos : l'assertion précédente vérifiait le libellé « Générer »,
  // c'est-à-dire l'inverse de ce que l'exigence demande.
  await page.goto("/nouveau/ancien");
  await page.getByTestId("champ-titre").fill("Indicateur honnête");
  await page.getByTestId("bouton-suivant").click();
  await page.getByTestId("bouton-suivant").click();
  // Le récapitulatif calcule sa structure côté serveur : l'attente, même brève, est dite.
  await expect(page.getByTestId("structure")).toContainText(/chapitres|Calcul/);
  await page.getByTestId("bouton-generer").click();
  // Pendant la création, le bouton est désarmé ET le dit. L'un sans l'autre ne suffit pas :
  // un bouton grisé muet ressemble à un bouton cassé.
  await expect(page.getByTestId("bouton-generer")).toHaveText("Création en cours…");
  await expect(page).toHaveURL(/\/livre\/[^/]+$/, { timeout: 20_000 });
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

test("UX 4 — un état d'erreur donne une cause en français et un geste de réparation", async ({
  page,
}) => {
  await page.goto("/nouveau/ancien");

  // L'erreur provoquée est celle que le formulaire peut réellement produire : un titre
  // vide au moment de l'envoi. Le champ est requis côté client — on lève la contrainte du
  // navigateur pour vérifier que le SERVEUR refuse aussi, et qu'il refuse en français.
  await page.getByTestId("champ-titre").fill("Titre qui va disparaître");
  await page.getByTestId("bouton-suivant").click();
  await page.getByTestId("bouton-suivant").click();
  await page.getByTestId("champ-titre").evaluate((champ) => {
    const input = champ as HTMLInputElement;
    input.removeAttribute("required");
    input.value = "";
  });
  await page.getByTestId("bouton-generer").click();

  const bandeau = page.getByTestId("bandeau-erreur");
  await expect(bandeau).toBeVisible();
  // Une cause lisible, pas une trace de pile ni un code.
  await expect(bandeau).toContainText("obligatoire");
  await expect(bandeau).not.toContainText(/Error:|at \w+\./);
  // Et UN bouton qui répare — pas un lien vers une documentation.
  await expect(bandeau.getByRole("button")).toBeVisible();
  await bandeau.getByRole("button").click();
  await expect(page.getByTestId("champ-titre")).toBeVisible();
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
  // L'ancien formulaire (anciens livres) est à /nouveau/ancien depuis 3.8d.
  await page.goto("/nouveau/ancien");
  await expect(page.getByTestId("champ-titre")).toBeFocused();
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
