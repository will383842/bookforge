/**
 * COMPOSITION DE LA COUVERTURE « Le Second » sur le fond fourni par Will.
 *
 * Le fond (3759 × 2775, 300 ppi) porte l'illustration de face avant, l'aplat de 4e, la
 * photo d'auteur et la zone code-barres réservée en blanc. Il ne porte AUCUN texte : tout
 * le texte est composé ici, en vectoriel, puis rasterisé à 300 ppi.
 *
 * C'est ce qui rend la couverture rejouable : le jour où la pagination bouge, seul le dos
 * change de largeur, et cette composition se recalcule. Aucune image à régénérer.
 *
 * Géométrie reprise du dépôt (`fullWrapDimensions`, 6×9, 124 pages, papier blanc) :
 *   4e   x 0 → 1838 px      dos x 1838 → 1921 px      1re x 1921 → 3759 px
 *   dos 0,2792 in = 7,09 mm — texte autorisé (≥ 80 pages)
 *   zone code-barres : x 1163 → 1762, y 2303 → 2662 — laissée VIERGE
 *   marge de sécurité : 0,25 in après rognage, soit 112 px du bord du fichier
 */
import { readFileSync, writeFileSync } from "node:fs";
import sharp from "sharp";
import { chromium } from "playwright";

const D = "C:/Users/willi/Bookforge/_cover";
const FOND = "C:/Users/willi/Downloads/couverture-full-wrap-3759x2775.png";

const W = 3759;
const H = 2775;
const X_DOS = 1838;
const X_AVANT = 1921;
const W_DOS = X_AVANT - X_DOS;
const SECU = 112;
/** Zone que KDP réserve à son code-barres : rien ne doit y être composé. */
const CB = { x0: 1163, y0: 2303, x1: 1762, y1: 2662 };

const f = (n) => readFileSync(`${D}/fonts/${n}`).toString("base64");
const playfair400 = f("playfair-400.woff2");
const playfair700 = f("playfair-700.woff2");
const cormorant = f("cormorant-400.woff2");

const CREME = "#f7edda";

const OR_VRAI = "#d99a3f";

const html = `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{font-family:"Play";src:url(data:font/woff2;base64,${playfair400}) format("woff2");font-weight:400}
@font-face{font-family:"Play";src:url(data:font/woff2;base64,${playfair700}) format("woff2");font-weight:700}
@font-face{font-family:"Corm";src:url(data:font/woff2;base64,${cormorant}) format("woff2");font-weight:400}
html,body{margin:0;padding:0;background:transparent}
#c{width:${W}px;height:${H}px;position:relative;font-kerning:normal}

/* ---------------------------------------------------------------- 4e de couverture */
#cadre{position:absolute;left:${SECU + 18}px;top:${SECU + 18}px;
       width:${X_DOS - 2 * (SECU + 18)}px;height:${H - 2 * (SECU + 18)}px;
       border:3px solid ${OR_VRAI};opacity:.85}
#cadre::after{content:"";position:absolute;inset:14px;border:1.5px solid ${OR_VRAI};opacity:.7}

.eyebrow{position:absolute;left:${SECU + 70}px;width:${X_DOS - 2 * (SECU + 70)}px;top:${SECU + 78}px;
  font-family:"Corm",serif;font-size:40px;letter-spacing:.20em;text-transform:uppercase;
  color:${OR_VRAI};text-align:center;line-height:1.55}

/* Bloc de droite : accroche + pitch, à côté de la photo (photo x 181→705, y 365→1019) */
#droite{position:absolute;left:790px;top:352px;width:${1726 - 790}px;color:${CREME};font-family:"Corm",serif}
#droite .accroche{font-size:86px;line-height:1.06;margin:0 0 34px}
#droite p{font-size:45px;line-height:1.44;margin:0 0 26px}

/* Bloc nom, sous la photo */
#nom{position:absolute;left:130px;top:1090px;width:640px;text-align:center;font-family:"Play",serif}
#nom .n1{font-size:72px;letter-spacing:.20em;color:${CREME}}
#nom .n2{font-size:62px;letter-spacing:.30em;color:${OR_VRAI};margin-top:12px}
.orn{display:flex;align-items:center;justify-content:center;gap:22px;margin:26px 0}
.orn i{display:block;height:2px;width:150px;background:${OR_VRAI};opacity:.85}
.orn b{display:block;width:14px;height:14px;border-radius:50%;background:${OR_VRAI}}
#nom .wj{font-size:78px;color:${OR_VRAI};letter-spacing:.05em;font-weight:700}

/* Bas de 4e : puces, périmètre, citation, bio */
#bas{position:absolute;left:${SECU + 70}px;top:1560px;width:${X_DOS - 2 * (SECU + 70)}px;
     color:${CREME};font-family:"Corm",serif}
#bas ul{list-style:none;padding:0;margin:0}
#bas li{font-size:47px;line-height:1.62}
#bas li::before{content:"— ";color:${OR_VRAI}}
.filet{height:2px;background:${OR_VRAI};opacity:.55;margin:34px 0}
#bas .per{font-size:45px;line-height:1.42;margin:0}
#bas .cit{font-size:44px;line-height:1.44;font-style:italic;margin:26px 0 0}
#bas .bio{font-size:41px;line-height:1.42;margin:0}

/* ------------------------------------------------------------------------- le dos */
#dos{position:absolute;left:${X_DOS}px;top:0;width:${W_DOS}px;height:${H}px}
#dosTexte{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;
  justify-content:center;gap:130px}
.rot{writing-mode:vertical-rl;text-orientation:mixed;white-space:nowrap;font-family:"Play",serif}
.rot.t{font-size:52px;color:${CREME};letter-spacing:.01em}
.rot.a{font-size:34px;color:${OR_VRAI};letter-spacing:.24em}
#dosWj{position:absolute;bottom:132px;left:0;width:${W_DOS}px;text-align:center;
  font-family:"Play",serif;font-weight:700;font-size:40px;color:${OR_VRAI}}

/* ------------------------------------------------------------- 1re de couverture */
#titre{position:absolute;left:${X_AVANT + 90}px;top:150px;width:${W - X_AVANT - 180}px;
  text-align:center;font-family:"Play",serif;font-weight:400;color:#fdf5e6;
  font-size:300px;line-height:.94;text-shadow:0 10px 44px rgba(60,18,0,.5)}
.ornF{position:absolute;left:${X_AVANT + 180}px;width:${W - X_AVANT - 360}px;
  display:flex;align-items:center;justify-content:center;gap:26px}
.ornF i{display:block;height:2px;flex:1;background:${OR_VRAI};opacity:.9}
.ornF b{display:block;width:16px;height:16px;border-radius:50%;background:${OR_VRAI}}
#soustitre{position:absolute;left:${X_AVANT + 120}px;width:${W - X_AVANT - 240}px;top:820px;
  text-align:center;font-family:"Corm",serif;font-size:76px;color:#fdf5e6;letter-spacing:.012em;
  text-shadow:0 4px 26px rgba(40,12,0,.55)}
#auteurAvant{position:absolute;left:${X_AVANT + 120}px;width:${W - X_AVANT - 240}px;bottom:150px;
  text-align:center;font-family:"Play",serif;font-size:74px;letter-spacing:.16em;color:#fdf5e6;
  text-shadow:0 4px 26px rgba(40,12,0,.6)}
#auteurAvant .or{color:${OR_VRAI}}
</style></head><body><div id="c">

  <div id="cadre"></div>
  <div class="eyebrow">Guide pratique —<br>direction et délégation</div>

  <div id="droite">
    <p class="accroche">On ne configure<br>pas un second.<br>On le recrute.</p>
    <p>Vous avez demandé un résumé à un assistant. Le résultat était correct, et tiède. Vous en avez conclu que l’outil manquait de finesse. Il manquait un mandat.</p>
    <p>Un second s’installe comme un arrivant dans votre équipe : fiche de poste, période d’essai, délégation progressive, revue de sortie. Neuf chapitres, neuf gestes. Le premier se pose lundi matin.</p>
  </div>

  <div id="nom">
    <div class="n1">WILLIAMS</div>
    <div class="n2">JULLIN</div>
    <div class="orn"><i></i><b></b><i></i></div>
    <div class="wj">WJ</div>
  </div>

  <div id="bas">
    <ul>
      <li>Choisir la tâche qui revient à l’identique.</li>
      <li>Écrire le mandat, poser la ligne rouge.</li>
      <li>Contrôler le rendu, recadrer en une ligne.</li>
    </ul>
    <div class="filet"></div>
    <p class="per">Ni déploiement d’entreprise, ni comparatif d’outils : votre bureau.</p>
    <p class="cit">« Votre second ne vous a pas déçu. Il vous a obéi. » — Chapitre 4</p>
    <div class="filet"></div>
    <p class="bio">Williams Jullin est le fondateur et CEO d’Axion-IA.com, cabinet de conseil en IA pour les TPE, PME et ETI françaises.</p>
  </div>

  <div id="dos">
    <div id="dosTexte">
      <div class="rot t">Le Second</div>
      <div class="rot a">WILLIAMS JULLIN</div>
    </div>
    <div id="dosWj">WJ</div>
  </div>

  <div id="titre">Le<br>Second</div>
  <div class="ornF" style="top:790px"><i></i><b></b><i></i></div>
  <div id="soustitre">L’employé IA qui ne dort jamais</div>
  <div class="ornF" style="top:945px"><i></i><b></b><i></i></div>
  <div id="auteurAvant">WILLIAMS <span class="or">JULLIN</span></div>

</div></body></html>`;

const nav = await chromium.launch();
const page = await nav.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
await page.setContent(html);
await page.waitForTimeout(900);
const texte = await page.locator("#c").screenshot({ type: "png", omitBackground: true });
await page.close();
await nav.close();

/* La zone code-barres est REPOSÉE par-dessus le texte : rien ne doit s'y composer, et
   c'est vérifié plutôt que promis — on recolle le blanc du fond original. */
const codeBarres = await sharp(FOND)
  .extract({ left: CB.x0, top: CB.y0, width: CB.x1 - CB.x0, height: CB.y1 - CB.y0 })
  .png()
  .toBuffer();

const wrap = await sharp(FOND)
  .composite([
    { input: texte, top: 0, left: 0 },
    { input: codeBarres, top: CB.y0, left: CB.x0 },
  ])
  .withMetadata({ density: 300 })
  .png()
  .toBuffer();

writeFileSync(`${D}/wrap-final.png`, wrap);
const m = await sharp(wrap).metadata();
console.log(`wrap : ${m.width} × ${m.height}, ${m.density} ppi`);
await sharp(wrap).resize({ width: 1700 }).png().toFile(`${D}/wrap-apercu.png`);
console.log("aperçu : _cover/wrap-apercu.png");
