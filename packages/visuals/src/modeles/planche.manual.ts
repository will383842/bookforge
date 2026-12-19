/** Planche de contrôle visuel : `pnpm exec tsx packages/visuals/src/modeles/planche.manual.ts <dossier>`. */
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";
import { dessiner } from "./dessiner.js";

const sortie = process.argv[2] ?? ".";
mkdirSync(sortie, { recursive: true });
const t = (id: string, texte: string) => ({ id, texte });
const tete = (titre: string) => ({
  titre: t("titre", titre),
  message: t("message", "Une idée."),
  altText: t("alt", "Figure."),
  legende: t("legende", "Fig."),
});
const donnees = [
  {
    modele: "comparaison",
    ...tete("Écrire un message difficile"),
    colonnes: [t("c1", "Tout seul"), t("c2", "Avec l’IA")],
    lignes: [
      {
        cellules: [
          t("a0", "Tu pars d’une page blanche"),
          t("b0", "Tu pars d’un premier essai à corriger"),
        ],
      },
      {
        cellules: [t("a1", "Tu cherches tes mots"), t("b1", "Tu choisis entre plusieurs formules")],
      },
      {
        cellules: [
          t("a2", "Tu relis quand tu es déjà fatigué"),
          t("b2", "Tu relis avec un œil neuf, puis tu décides"),
        ],
      },
    ],
  },
  {
    modele: "etapes",
    ...tete("Préparer un rendez-vous important"),
    etapes: [
      ["Écris ton but en une phrase", "Que veux-tu avoir obtenu en sortant ?"],
      ["Mets-toi à la place de l’autre", "Qu’est-ce qui pourrait l’inquiéter ?"],
      ["Prépare trois questions", "Des questions ouvertes, sans « oui » ni « non »."],
      ["Répète à voix haute", "Une seule fois suffit pour repérer ce qui coince."],
    ].map(([a, b], i) => ({ titre: t(`e${i}`, a ?? ""), detail: t(`d${i}`, b ?? "") })),
  },
  {
    modele: "arbre",
    ...tete("Puis-je confier cette tâche à l’IA ?"),
    libelleOui: t("oui", "Oui"),
    libelleNon: t("non", "Non"),
    reponseQuiContinue: "non",
    questions: [
      {
        question: t("q0", "Une erreur serait-elle grave ?"),
        issue: t("i0", "Garde la main. L’IA t’aide, mais tu vérifies tout."),
      },
      { question: t("q1", "Est-ce une tâche fréquente ?"), issue: t("i1", "Fais-la toi-même.") },
    ],
    issueFinale: t("fin", "Confie-la, puis relis le résultat."),
  },
  {
    modele: "liste",
    ...tete("Avant d’envoyer, vérifie"),
    cases: [
      "Les noms et les dates sont justes.",
      "Chaque chiffre vient d’une source que tu peux montrer.",
      "Aucune information privée n’est restée dans le texte.",
      "Tu pourrais l’expliquer à un enfant de 12 ans.",
    ].map((x, i) => t(`k${i}`, x)),
  },
];
const b = await chromium.launch({
  headless: true,
  executablePath: process.env["BOOKFORGE_CHROMIUM"],
});
for (const mode of ["ebook", "imprime"] as const) {
  const cartes = donnees
    .map((d) => `<div class="p">${dessiner(d, { largeurMm: 100, hauteurMaxMm: 101, mode })}</div>`)
    .join("");
  const p = await b.newPage({ viewport: { width: 900, height: 700 }, deviceScaleFactor: 2 });
  await p.setContent(
    `<body style="margin:0;background:#ddd;display:grid;grid-template-columns:repeat(2,max-content);gap:14px;padding:14px"><style>.p{background:#fff;padding:6mm;width:112mm}</style>${cartes}</body>`,
  );
  await p.waitForTimeout(500);
  await p.screenshot({ path: `${sortie}/planche-${mode}.png`, fullPage: true });
  writeFileSync(
    `${sortie}/exemple-${mode}.svg`,
    dessiner(donnees[2], { largeurMm: 100, hauteurMaxMm: 101, mode }),
  );
}
await b.close();
