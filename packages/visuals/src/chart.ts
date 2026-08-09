/**
 * Rendu d'un graphique Chart.js en PNG (docs/11 §1.3) : « I3 → spec Chart.js JSON
 * (validée zod) → rendu Chromium headless (Playwright) 2x → PNG. »
 *
 * La spec I3 (`chartSpecSchema`) est traduite ici en configuration Chart.js — la
 * traduction est une fonction PURE et testée séparément du navigateur : c'est elle qui
 * porte les décisions (axe à zéro, séries en niveaux de gris distincts, libellés).
 *
 * CE QUE CE FICHIER A CESSÉ DE FAIRE, et pourquoi. Il produisait un Chart.js par défaut :
 * barres d'un seul aplat, grilles sur les deux axes, axe des valeurs répétant ce que les
 * barres montrent déjà, aucun titre — et `spec.message`, le SEUL énoncé qui dise ce que la
 * figure démontre, n'atterrissait sur aucun pixel. Les quatre décisions qui l'ont remplacé
 * sont les règles ordinaires d'une figure de livre imprimé :
 *
 * 1. LE TITRE PORTE LA CONCLUSION, pas le nom de la variable. Un titre de figure qui dit
 *    « Part des incidents » oblige le lecteur à refaire l'analyse ; « La panne matérielle
 *    domine » la lui donne. C'est `spec.message`, écrit en toutes lettres.
 * 2. ÉTIQUETAGE DIRECT : la valeur est écrite sur sa marque. Dès lors, l'axe des valeurs et
 *    ses grilles ne disent plus rien de neuf — ils sont retirés. Un graphique se lit sans
 *    aller-retour entre la barre et la graduation.
 * 3. UNE SEULE MARQUE EN ACCENT, le reste en neutre. Un aplat unique donne à toutes les
 *    barres le même poids visuel alors que le message n'en désigne qu'une.
 * 4. LA NOTE DE SOURCE EN PIED, en petit corps : le chiffre publié dit d'où il vient.
 *
 * La contrainte e-ink (docs/11 §1.2, « niveaux de gris, contraste vérifié ≥ 4.5:1 ») est
 * servie par les mêmes décisions : la valeur écrite identifie chaque marque sans recourir à
 * la couleur, et le neutre est choisi (`couleurNeutre`) pour s'écarter en GRIS de l'accent.
 */

import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import type { Browser } from "playwright";
import type { ArtDirection, ChartSpec } from "@bookforge/shared";
import { hexToRgb, melangeHex, relativeLuminance, wcagContrastRatio } from "./color.js";

const require = createRequire(import.meta.url);
// La carte `exports` de chart.js ne publie pas ses fichiers `dist/` : on résout le point
// d'entrée officiel, puis le bundle UMD est son voisin de répertoire.
const CHART_DIST = join(dirname(require.resolve("chart.js")), "chart.umd.js");

/** Rendu logique 900×600, capturé à 2x (docs/11 §1.3) → 1800×1200 pixels. */
export const CHART_VIEWPORT = { width: 900, height: 600 } as const;

/**
 * Écart de clarté visé, sur 100, entre la marque en accent et les marques neutres une fois
 * l'image passée en niveaux de gris. La valeur reprend la règle e-ink que les chartes I1
 * écrivent d'elles-mêmes (« deux gris porteurs d'information doivent différer d'au moins
 * 30 points »). Elle n'est pas toujours atteignable — voir `couleurNeutre`.
 */
export const SEPARATION_EINK = 30;

/**
 * Contraste minimal d'une marque neutre sur le fond. 1,5:1 est délibérément SOUS le seuil de
 * 4,5:1 : ce seuil-là régit le TEXTE, pas un aplat de plusieurs centimètres carrés. Une
 * barre grise claire sur un fond crème se voit sans effort ; l'imposer à 4,5:1 la rendrait
 * presque noire et supprimerait toute hiérarchie entre l'accent et le reste.
 */
const CONTRASTE_NEUTRE_MINIMAL = 1.5;

/**
 * Contraste minimal de la marque d'ACCENT sur le fond, et la mesure la plus concrète de ce
 * fichier — celle qu'un rendu a démentie avant d'être corrigée.
 *
 * `toEinkVariant` sépare l'image en deux populations (seuil d'Otsu) et compare leurs
 * luminances : c'est le contrôle e-ink de docs/11 §1.2, seuil 4,5:1. Une première version de
 * cette refonte peignait la barre d'accent dans l'accent BRUT de la charte (un bleu moyen)
 * et les autres dans un gris médian : les deux formaient ensemble une population intermédiaire
 * qu'Otsu regroupait avec l'encre, la moyenne « sombre » remontait à 148 sur 255, et le
 * graphique tombait à 2,8:1 — ILLISIBLE en niveaux de gris, alors même que l'image paraissait
 * très correcte à l'écran.
 *
 * D'où la règle, qui n'a rien d'esthétique : l'accent doit être de l'ENCRE (6:1 sur le fond,
 * une marge au-dessus du seuil) et le neutre doit être un gris CLAIR (1,5:1), assez pâle pour
 * qu'Otsu le range du côté du fond. Les deux populations sont alors franches, la mesure passe
 * largement, et l'écart de clarté entre accent et neutre dépasse enfin les 30 points visés.
 */
const CONTRASTE_ACCENT_MINIMAL = 6;

/** Au-delà, les valeurs écrites se chevauchent : l'axe des valeurs reprend son office. */
const POINTS_MAX_ETIQUETES = 24;

/**
 * Espace fine insécable (U+202F) — la typographie française l'exige entre un nombre et son
 * unité comme entre les tranches de milliers. Écrite en séquence d'échappement : un
 * caractère invisible posé tel quel dans une source ne survit pas au premier copier-coller.
 */
const ESPACE_FINE = "\u202f";

function roleHex(charte: ArtDirection, role: string, defaut: string): string {
  return charte.palette.find((entry) => entry.role === role)?.hex ?? defaut;
}

/** Clarté d'une couleur sur 100 — la luminance WCAG, qui EST sa valeur en niveaux de gris. */
function clarte(hex: string): number {
  return relativeLuminance(hexToRgb(hex)) * 100;
}

/**
 * Une couleur de la charte ENCRÉE jusqu'à contraster d'au moins `CONTRASTE_ACCENT_MINIMAL`
 * avec le fond.
 *
 * La couleur est retenue TELLE QUELLE dès qu'elle satisfait déjà la contrainte — la couleur
 * du livre reste la couleur du livre. Sinon elle est mêlée d'encre par pas de 5 %, ce qui la
 * fonce sans changer sa teinte : un bleu reste bleu, il devient un bleu d'imprimeur. Mêler
 * vers l'encre marche aussi sur une charte à fond sombre : l'encre y est claire par
 * construction, puisqu'elle doit s'y lire.
 */
function encrerJusquAuContraste(couleur: string, encre: string, fond: string): string {
  for (let part = 100; part >= 0; part -= 5) {
    const candidat = melangeHex(couleur, encre, part / 100);
    if (wcagContrastRatio(candidat, fond) >= CONTRASTE_ACCENT_MINIMAL) return candidat;
  }
  return encre;
}

/** La couleur de la marque mise en avant : l'accent de la charte, encré si besoin. */
export function couleurAccent(charte: ArtDirection): string {
  const encre = roleHex(charte, "encre", "#1a1a1a");
  return encrerJusquAuContraste(
    roleHex(charte, "accent", encre),
    encre,
    roleHex(charte, "fond", "#ffffff"),
  );
}

/**
 * Le gris des marques NON mises en avant : la dilution d'encre la plus PÂLE qui reste visible
 * sur le fond (`CONTRASTE_NEUTRE_MINIMAL`) tout en s'écartant de l'accent d'au moins
 * `SEPARATION_EINK` points de clarté.
 *
 * Le sens de balayage — du pâle vers l'encré — n'est pas indifférent : c'est lui qui range le
 * neutre du côté du fond au moment de la mesure e-ink (voir `CONTRASTE_ACCENT_MINIMAL`). À
 * défaut de candidat satisfaisant les deux contraintes, on garde le meilleur écart obtenu
 * plutôt que d'échouer : la valeur écrite sur chaque marque reste, elle, toujours lisible.
 */
export function couleurNeutre(charte: ArtDirection): string {
  const encre = roleHex(charte, "encre", "#1a1a1a");
  const fond = roleHex(charte, "fond", "#ffffff");
  const clarteAccent = clarte(couleurAccent(charte));
  let meilleur = encre;
  let meilleureSeparation = -1;
  for (let part = 2; part <= 100; part += 2) {
    const candidat = melangeHex(encre, fond, part / 100);
    if (wcagContrastRatio(candidat, fond) < CONTRASTE_NEUTRE_MINIMAL) continue;
    const separation = Math.abs(clarte(candidat) - clarteAccent);
    if (separation >= SEPARATION_EINK) return candidat;
    if (separation > meilleureSeparation) {
      meilleureSeparation = separation;
      meilleur = candidat;
    }
  }
  return meilleur;
}

/**
 * La marque que le message désigne : la valeur extrême de la première série. Départage par
 * le plus petit indice — deux barres égales ne peuvent pas être toutes deux « la » plus
 * significative, et un rendu doit être déterministe.
 */
export function indexRemarquable(spec: ChartSpec): number {
  const points = spec.datasets[0]?.points ?? [];
  let index = 0;
  let extreme = -Infinity;
  for (const [i, point] of points.entries()) {
    const amplitude = Math.abs(point.value);
    if (amplitude > extreme) {
      extreme = amplitude;
      index = i;
    }
  }
  return index;
}

/**
 * Une valeur telle qu'elle s'imprime : milliers séparés par une espace fine, virgule
 * décimale, deux décimales au plus, unité collée par une espace fine insécable. Écrit à la
 * main plutôt que confié à `toLocaleString` : le rendu doit être identique quelle que soit
 * la version d'ICU du poste, sinon deux fabrications du même livre diffèrent au pixel.
 */
export function formatValeur(valeur: number, unit: string): string {
  const arrondi = Math.round(valeur * 100) / 100;
  const absolu = Math.abs(arrondi);
  const entier = Math.trunc(absolu);
  const centiemes = Math.round((absolu - entier) * 100);
  const groupes = String(entier).replace(/\B(?=(\d{3})+(?!\d))/g, ESPACE_FINE);
  const decimales =
    centiemes === 0 ? "" : `,${String(centiemes).padStart(2, "0").replace(/0$/, "")}`;
  const signe = arrondi < 0 ? "-" : "";
  return `${signe}${groupes}${decimales}${ESPACE_FINE}${unit}`;
}

/**
 * Découpe un titre en lignes d'au plus `maxCaracteres`. Aucune troncature : un message
 * coupé n'est plus le message. Un titre long mange la hauteur du tracé, ce qui se voit —
 * un titre amputé ne se voit pas.
 */
export function couperEnLignes(texte: string, maxCaracteres: number): string[] {
  const lignes: string[] = [];
  let courante = "";
  for (const mot of texte.trim().split(/\s+/).filter(Boolean)) {
    const candidate = courante.length === 0 ? mot : `${courante} ${mot}`;
    if (candidate.length > maxCaracteres && courante.length > 0) {
      lignes.push(courante);
      courante = mot;
    } else {
      courante = candidate;
    }
  }
  if (courante.length > 0) lignes.push(courante);
  return lignes.length > 0 ? lignes : [texte];
}

/**
 * Couleurs des séries quand il y en a plusieurs — l'accent d'abord : c'est le sujet. Elles
 * passent toutes par `couleurAccent` pour la même raison que la marque mise en avant : une
 * série peinte dans un ton médian se dissout en niveaux de gris.
 */
function paletteSeries(charte: ArtDirection): string[] {
  const fond = roleHex(charte, "fond", "#ffffff");
  const encre = roleHex(charte, "encre", "#1a1a1a");
  const roles = ["accent", "encre", "accent-secondaire", "trame"];
  const hex = roles
    .map((role) => charte.palette.find((entry) => entry.role === role)?.hex)
    .filter((valeur): valeur is string => valeur !== undefined)
    .map((couleur) => encrerJusquAuContraste(couleur, encre, fond));
  return hex.length > 0 ? hex : ["#1a1a1a"];
}

/** Tirets de série : ce qui distingue deux courbes une fois la couleur retirée. */
const TIRETS: readonly (readonly number[])[] = [[], [7, 4], [2, 3], [10, 4, 2, 4]];

/** Les marqueurs de points, second signal non coloré (docs/11 §1.2, règles e-ink). */
const MARQUEURS = ["circle", "rect", "triangle", "rectRot"] as const;

interface Etiquette {
  text: string;
  color: string;
}

/**
 * La configuration Chart.js dérivée de la spec I3 et de la charte. Types stricts inutiles
 * ici : l'objet part au navigateur en JSON — c'est le schéma zod d'I3 qui a validé la
 * frontière, la traduction n'invente aucune donnée.
 *
 * Les deux clés `bookforge…` de `options.plugins` ne sont pas des options Chart.js : ce sont
 * les CHARGES UTILES des deux greffons maison définis dans `renderChartPng` (étiquettes de
 * données, note de source). Elles vivent ici pour que la décision — quoi écrire, où,
 * de quelle couleur — reste dans la fonction pure et donc testable sans navigateur.
 */
export function chartConfigFromSpec(spec: ChartSpec, charte: ArtDirection): object {
  const couleurs = paletteSeries(charte);
  const encre = roleHex(charte, "encre", "#1a1a1a");
  const fond = roleHex(charte, "fond", "#ffffff");
  const accent = couleurAccent(charte);
  const neutre = couleurNeutre(charte);
  // Le gris de service (sous-titre, note de source, graduations) : présent, jamais dominant.
  const secondaire = melangeHex(encre, fond, 0.62);
  const trameLegere = melangeHex(encre, fond, 0.14);

  const premier = spec.datasets[0];
  const labels = premier ? premier.points.map((point) => point.label) : [];
  const remarquable = indexRemarquable(spec);
  const serieUnique = spec.datasets.length === 1;
  const totalPoints = spec.datasets.reduce((total, jeu) => total + jeu.points.length, 0);
  const valeursEcrites = totalPoints <= POINTS_MAX_ETIQUETES;

  /**
   * La couleur d'une part d'anneau. Les parts non désignées descendent une échelle de gris
   * RÉGULIÈRE : en niveaux de gris, c'est l'ORDRE des nuances qui les rend identifiables —
   * le mécanisme que docs/11 §1.2 appelle « survivre en e-ink », en plus de la valeur écrite.
   */
  const partAnneau = (i: number): string =>
    i === remarquable ? accent : melangeHex(encre, fond, 0.9 - i * 0.16);

  const datasets = spec.datasets.map((dataset, index) => {
    const couleur = couleurs[index % couleurs.length] ?? encre;
    // Une série seule : l'accent ne va qu'à la marque que le message désigne, le reste
    // recule en neutre. Plusieurs séries : chacune garde son identité de bout en bout.
    const couleurParPoint = dataset.points.map((_, i) => (i === remarquable ? accent : neutre));
    const remplissage =
      spec.chartType === "doughnut"
        ? dataset.points.map((_, i) => partAnneau(i))
        : spec.chartType === "bar" && serieUnique
          ? couleurParPoint
          : couleur;
    return {
      label: `${dataset.label} (${dataset.unit})`,
      data:
        spec.chartType === "scatter"
          ? dataset.points.map((point) => ({ x: point.label, y: point.value }))
          : dataset.points.map((point) => point.value),
      backgroundColor: remplissage,
      borderColor: spec.chartType === "doughnut" ? fond : couleur,
      borderWidth: spec.chartType === "doughnut" ? 2 : spec.chartType === "bar" ? 0 : 2.5,
      // Angles adoucis : la seule coquetterie de la figure, et elle ne déforme aucune donnée.
      borderRadius: spec.chartType === "bar" ? 4 : 0,
      // Des barres plus étroites que leur emplacement : l'air entre elles est ce qui
      // distingue une figure composée d'un histogramme de tableur.
      categoryPercentage: 0.72,
      barPercentage: 0.68,
      maxBarThickness: 96,
      borderDash: [...(TIRETS[index % TIRETS.length] ?? [])],
      pointStyle: MARQUEURS[index % MARQUEURS.length],
      pointRadius: spec.chartType === "scatter" ? 6 : 4,
      pointBackgroundColor: couleur,
      // Aucune courbe lissée : une interpolation invente des valeurs entre deux faits.
      tension: 0,
      showLine: spec.chartType !== "scatter",
      fill: false,
    };
  });

  /**
   * L'étiquette écrite SUR un aplat prend, des deux couleurs de la charte, celle qui s'y
   * détache le mieux — mesuré, pas supposé : un seuil de clarté fixe choisit le blanc sur un
   * gris moyen où l'encre contraste davantage.
   */
  const encreOuFondSur = (aplat: string): string =>
    wcagContrastRatio(encre, aplat) >= wcagContrastRatio(fond, aplat) ? encre : fond;

  const marques: Etiquette[][] = spec.datasets.map((dataset) =>
    dataset.points.map((point, i) => ({
      text: formatValeur(point.value, dataset.unit),
      // Écrite à côté de la marque, l'étiquette est sur le fond du graphique : elle reste à
      // l'encre. Écrite sur l'anneau, elle est sur l'aplat de sa part.
      color: spec.chartType === "doughnut" ? encreOuFondSur(partAnneau(i)) : encre,
    })),
  );

  const axeDesValeurs = spec.indexAxis === "y" ? "x" : "y";
  const axeDesCategories = spec.indexAxis === "y" ? "y" : "x";
  const axes =
    spec.chartType === "doughnut"
      ? {}
      : {
          scales: {
            [axeDesCategories]: {
              // Type imposé en nuage de points SEULEMENT : l'axe des catégories y porte les
              // libellés des faits et non un indice — un « 0, 1, 2 » en pied de figure ne
              // désigne rien. Partout ailleurs, Chart.js déduit le type des données.
              ...(spec.chartType === "scatter" ? { type: "category" } : {}),
              // Courbes et nuages : les points extrêmes rentrent d'une demi-catégorie au lieu
              // de se coller aux bords, sans quoi leur valeur écrite déborde de l'image. Le
              // réglage est POSÉ, jamais nié : les barres l'ont déjà par défaut, et l'écrire
              // à `false` pour elles décalerait la première et la dernière d'un demi-pas.
              ...(spec.chartType === "line" || spec.chartType === "scatter"
                ? { offset: true }
                : {}),
              grid: { display: false },
              border: { color: trameLegere },
              // Pas de titre d'axe : les libellés se nomment eux-mêmes, et le titre de la
              // figure porte déjà le message. Un « Cause » sous des causes est du bruit.
              title: { display: false },
              ticks: { color: encre, padding: 8, font: { size: 13 } },
            },
            [axeDesValeurs]: {
              // L'axe et sa grille ne survivent QUE si les valeurs ne sont pas écrites.
              display: !valeursEcrites,
              beginAtZero: spec.beginAtZero,
              grid: { display: !valeursEcrites, color: trameLegere, drawTicks: false },
              border: { display: false },
              title: { display: false },
              ticks: { color: secondaire, padding: 8, font: { size: 12 } },
              // Un peu d'air au-dessus de la plus haute marque : l'étiquette de valeur s'y
              // pose, et sans cette réserve elle serait rognée par le bord du tracé.
              grace: valeursEcrites ? "10%" : "2%",
            },
          },
        };

  return {
    type: spec.chartType,
    data: { labels, datasets },
    options: {
      // Ni animation ni réactivité : un rendu s'exécute une fois, à taille fixe, et la
      // capture n'attend pas une interpolation.
      animation: false,
      responsive: false,
      indexAxis: spec.indexAxis,
      // Le bas du cadre est réservé à la note de source, que le greffon y écrit.
      layout: { padding: { top: 4, right: 20, bottom: 34, left: 4 } },
      plugins: {
        legend: {
          // Une série unique se nomme dans le titre et sur l'axe : une légende d'un seul
          // article est une ligne de plus à lire pour rien.
          display: spec.datasets.length > 1 || spec.chartType === "doughnut",
          position: "top",
          align: "start",
          labels: {
            color: encre,
            usePointStyle: true,
            boxWidth: 10,
            boxHeight: 10,
            padding: 16,
            font: { size: 13 },
          },
        },
        title: {
          display: true,
          text: couperEnLignes(spec.message, 58),
          color: encre,
          align: "start",
          font: { size: 23, weight: "700", lineHeight: 1.25 },
          padding: { top: 2, bottom: 10 },
        },
        subtitle: {
          // Ce que mesurent les chiffres, une fois l'axe des valeurs retiré.
          display: true,
          text: spec.indexAxis === "y" ? spec.axes.xLabel : spec.axes.yLabel,
          color: secondaire,
          align: "start",
          font: { size: 13 },
          padding: { bottom: 18 },
        },
        tooltip: { enabled: false },
        bookforgeLabels: {
          display: valeursEcrites,
          fontPx: 15,
          weight: "600",
          offsetPx: 8,
          placement:
            spec.chartType === "doughnut"
              ? "sur-la-marque"
              : spec.indexAxis === "y"
                ? "a-droite"
                : "au-dessus",
          marks: marques,
        },
        bookforgeFooter: {
          text: /^sources?\b/i.test(spec.sourceNote.trim())
            ? spec.sourceNote.trim()
            : `Source : ${spec.sourceNote.trim()}`,
          color: secondaire,
          fontPx: 11,
          xPx: 4,
          marginPx: 8,
        },
      },
      ...axes,
    },
  };
}

/** Rend la spec en PNG (2x). Une spec que Chart.js refuse LÈVE — jamais un canvas vide. */
export async function renderChartPng(
  browser: Browser,
  spec: ChartSpec,
  charte: ArtDirection,
): Promise<Buffer> {
  const fond = roleHex(charte, "fond", "#ffffff");
  const page = await browser.newPage({ viewport: CHART_VIEWPORT, deviceScaleFactor: 2 });
  try {
    await page.setContent(
      `<!doctype html><html><body style="margin:0;background:${fond}">` +
        `<canvas id="chart" width="${CHART_VIEWPORT.width}" height="${CHART_VIEWPORT.height}"></canvas>` +
        `</body></html>`,
    );
    await page.addScriptTag({ path: CHART_DIST });
    await page.evaluate(
      ({ config, family }) => {
        /*
         * DEUX GREFFONS MAISON, écrits ici et pas installés depuis npm.
         *
         * `chartjs-plugin-datalabels` ferait le premier, mais un greffon est une valeur avec
         * des FONCTIONS : il ne traverse pas `page.evaluate`, qui ne transporte que des
         * données. Le code doit donc de toute façon vivre côté navigateur ; une dépendance
         * de plus n'y changerait rien et ajouterait une surface à surveiller. Ce qui se
         * DÉCIDE (quoi écrire, où, de quelle couleur) reste dans `chartConfigFromSpec`, pur
         * et testé ; ce qui se DESSINE est ici.
         */
        interface ContexteCanvas {
          save(): void;
          restore(): void;
          fillText(texte: string, x: number, y: number): void;
          measureText(texte: string): { width: number };
          font: string;
          fillStyle: string;
          textAlign: string;
          textBaseline: string;
        }
        interface ElementGraphique {
          x: number;
          y: number;
          tooltipPosition(): { x: number; y: number };
        }
        interface OptionsEtiquettes {
          display: boolean;
          fontPx: number;
          weight: string;
          offsetPx: number;
          placement: "au-dessus" | "a-droite" | "sur-la-marque";
          marks: { text: string; color: string }[][];
        }
        interface OptionsNote {
          text: string;
          color: string;
          fontPx: number;
          xPx: number;
          marginPx: number;
        }
        interface GraphiqueRendu {
          ctx: ContexteCanvas;
          width: number;
          height: number;
          chartArea: { top: number; bottom: number; left: number; right: number };
          data: { datasets: unknown[] };
          options: {
            plugins?: { bookforgeLabels?: OptionsEtiquettes; bookforgeFooter?: OptionsNote };
          };
          getDatasetMeta(index: number): { data: ElementGraphique[]; hidden?: boolean | null };
        }

        const etiquettes = {
          id: "bookforge-etiquettes",
          // APRÈS les jeux de données : une étiquette dessinée avant serait recouverte par
          // la barre qu'elle annote.
          afterDatasetsDraw(chart: GraphiqueRendu): void {
            const options = chart.options.plugins?.bookforgeLabels;
            if (options === undefined || !options.display) return;
            const ctx = chart.ctx;
            ctx.save();
            ctx.font = `${options.weight} ${options.fontPx}px ${family}`;
            for (let i = 0; i < chart.data.datasets.length; i += 1) {
              const meta = chart.getDatasetMeta(i);
              if (meta.hidden === true) continue;
              const marques = options.marks[i] ?? [];
              for (let j = 0; j < meta.data.length; j += 1) {
                const element = meta.data[j];
                const marque = marques[j];
                if (element === undefined || marque === undefined) continue;
                ctx.fillStyle = marque.color;
                if (options.placement === "sur-la-marque") {
                  const centre = element.tooltipPosition();
                  ctx.textAlign = "center";
                  ctx.textBaseline = "middle";
                  ctx.fillText(marque.text, centre.x, centre.y);
                } else if (options.placement === "a-droite") {
                  const largeur = ctx.measureText(marque.text).width;
                  const dehors = element.x + options.offsetPx + largeur > chart.chartArea.right;
                  ctx.textAlign = dehors ? "right" : "left";
                  ctx.textBaseline = "middle";
                  ctx.fillText(
                    marque.text,
                    dehors ? element.x - options.offsetPx : element.x + options.offsetPx,
                    element.y,
                  );
                } else {
                  // Au-dessus de la marque, sauf si le sommet frôle le haut du tracé :
                  // l'étiquette bascule alors sous le sommet plutôt que d'être rognée.
                  const haut = element.y - options.offsetPx - options.fontPx;
                  const dedans = haut < chart.chartArea.top;
                  ctx.textAlign = "center";
                  ctx.textBaseline = dedans ? "top" : "bottom";
                  ctx.fillText(
                    marque.text,
                    element.x,
                    dedans ? element.y + options.offsetPx : element.y - options.offsetPx,
                  );
                }
              }
            }
            ctx.restore();
          },
        };

        const noteDeSource = {
          id: "bookforge-note",
          afterDraw(chart: GraphiqueRendu): void {
            const options = chart.options.plugins?.bookforgeFooter;
            if (options === undefined || options.text.length === 0) return;
            const ctx = chart.ctx;
            ctx.save();
            ctx.font = `${options.fontPx}px ${family}`;
            ctx.fillStyle = options.color;
            ctx.textAlign = "left";
            ctx.textBaseline = "bottom";
            // Une note plus large que le cadre est raccourcie plutôt que débordée : un texte
            // coupé net au bord de l'image ressemble à un bogue de rendu.
            const largeurUtile = chart.width - options.xPx * 2;
            let texte = options.text;
            if (ctx.measureText(texte).width > largeurUtile) {
              while (texte.length > 1 && ctx.measureText(`${texte}…`).width > largeurUtile) {
                texte = texte.slice(0, -1);
              }
              texte = `${texte}…`;
            }
            ctx.fillText(texte, options.xPx, chart.height - options.marginPx);
            ctx.restore();
          },
        };

        // `globalThis` est la fenêtre du navigateur dans `page.evaluate` (tsconfig Node,
        // sans lib DOM).
        const fenetre = globalThis as unknown as {
          Chart: (new (canvas: unknown, config: unknown) => unknown) & {
            defaults: { font: { family: string; size: number } };
          };
          document: { querySelector(selector: string): unknown };
        };
        // Les champs sont posés un à un : remplacer l'objet entier effacerait les défauts
        // que Chart.js lit encore (graisse, hauteur de ligne) et rendrait des textes sans
        // hauteur.
        fenetre.Chart.defaults.font.family = family;
        fenetre.Chart.defaults.font.size = 14;
        new fenetre.Chart(fenetre.document.querySelector("#chart"), {
          ...config,
          plugins: [etiquettes, noteDeSource],
        });
      },
      { config: chartConfigFromSpec(spec, charte), family: charte.typography.schemaFamily },
    );
    const canvas = page.locator("#chart");
    return await canvas.screenshot({ type: "png" });
  } finally {
    await page.close();
  }
}
