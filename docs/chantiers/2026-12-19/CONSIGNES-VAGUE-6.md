# Consignes de codage : 4a.1 à 4a.5, 5.2, 6.2 partie B

Racine : `C:\Users\willi\BookForge\`. Les numéros de ligne viennent de `lot-1-clarte` (87d5369). Cherche toujours le nom, la ligne peut bouger.
Je n'ai fait que lire : aucun test lancé. Les points marqués [À VÉRIFIER] sont à contrôler par le codeur avant d'écrire.

## 1. Problème et contraintes

La chaîne doit écrire un livre clair et captivant : fiche de chapitre précise, recette de style, faits et histoires honnêtes, peu de juges mais fiables, schémas propres. Un livre existant doit garder exactement ses consignes, son plan et ses empreintes.

- `context.ts`, `execute.ts`, `plan.ts`, `run.ts`, `tribunal.ts`, `commands.ts` appartiennent d'abord à 3.5 et 2.4 (vague 5).
- `computeInputHash(clé, valeurs)` (`packages/shared/src/pipeline/input-hash.ts` l.46) : une variable de plus dans un gabarit change l'empreinte et fait repayer des étapes finies.
- Le catalogue est figé à 57 gabarits (`packages/prompts/src/catalogue.test.ts`).
- `optionsFromBook` (`apps/worker/src/run.ts` l.68) est relue depuis la base à chaque étape : une option absente de la base est perdue.

## 2. Solution retenue

1. **Option** `chaine?: "clarte-1"`, dans `launchBriefSchema` (persistée sans migration) et `launchOptionsSchema`, recopiée par `optionsFromBook`. Absente = ancienne chaîne.
2. **Aucun gabarit modifié.** Les consignes nouvelles sont un bloc ajouté en fin de demande, seulement si `ctx.options.chaine === "clarte-1"`, comme `blocRemarques` de 3.5-a. Le bloc commence par « CONSIGNES DE CE LIVRE : elles l'emportent sur les règles précédentes en cas de désaccord ».
3. **Chaque tâche est coupée en deux** : partie A = modules purs et schémas (part tout de suite), partie B = branchement (en série).

Alternatives écartées :
- Colonne `chaine` en base : migration inutile.
- Déduire l'option de `launchBrief !== null` : pas explicite, un vieux livre pourrait basculer.
- Variables nouvelles dans A4/E2/E3 : change l'empreinte et le texte des livres existants.
- Gabarits en double : casse le compte de 57.

## 3. Ordre de lancement

| Temps | Partent ensemble | Condition |
|---|---|---|
| 0 | 4a.1-A, 4a.4-A, 4a.3-A, 4a.2-A, 5.2-A, 6.2-B1 | aucune, fichiers disjoints |
| 1 | 4a.4-B, seule | 3.5-b fusionnée (donc 2.4-b aussi), 4a.1-A et 4a.4-A prêtes |
| 2 | 4a.3-B, 5.2-B, 6.2-B2 | 4a.4-B prête ; aucune autre migration ouverte pour 5.2-B |
| 3 | 4a.2-B | 4a.3-B prête |
| 4 | 4a.1-B | 4a.2-B et 6.2-B2 prêtes |
| 5 | 4a.5 | 4a.1-B prête |

Jamais ensemble : 4a.3-B, 4a.2-B et 4a.1-B (même `clarte/consignes.ts`) ; 6.2-B2 et 4a.5 (même `plan.ts`) ; 6.2-B2 et 4a.1-B (même `fabrication.ts`).
L'ordre imposé 4a.4, 4a.3, 4a.2 est respecté.

## 4. Cadre commun à coller dans chaque consigne

- Reprends le cadre de `docs/chantiers/2026-12-19/CONSIGNES-VAGUE-2.md`. PR en brouillon vers `lot-1-clarte`.
- Base non fusionnée : pars de sa branche. Après sa fusion : `git rebase --onto origin/lot-1-clarte <ancienne> <nouvelle>`.
- Aucun appel payant, aucun extrait du livre « Le Second », aucun secret. N'affaiblis aucun test.
- Aucun nom d'auteur ou de livre d'inspiration dans une consigne, une fixture ou un livre.
- Une seule décision par sujet dans `DECISIONS.md`, au premier numéro libre (D-160 était le dernier vu). Prends le numéro au moment de la fusion.
- Ne modifie pas `packages/llm/fixtures/livre-dor/*`. Nouveau jeu : `packages/llm/fixtures/clarte-1/`.
- Tout fichier non listé dans « Autorisés » est interdit. Besoin d'un autre fichier : arrête-toi et dis-le.
- Les modules neufs du worker vivent dans `apps/worker/src/clarte/`.

**Test d'or, obligatoire dans toutes les parties B** : `apps/worker/src/clarte/ancienne-chaine.test.ts`, créé par 4a.4-B AVANT tout changement. Il fige, sans l'option, les clés et dépendances du plan, plus les demandes compilées et empreintes de A4, E2, E3, I2, Z5. Il doit rester vert, instantanés inchangés.

## Tâche 4a.4 : fiche de chapitre unique

### 4a.4-A, schémas
- Branche `claude/tache-4a-4a-fiche`, base `origin/lot-1-clarte`.
- Autorisés : `packages/shared/src/schemas/book.ts`, `packages/shared/src/schemas/prompts/architecture.ts`, leurs tests, `apps/worker/src/clarte/fiche.ts` et son test.

Étapes :
1. `book.ts` l.122 : ajoute à `chapterBriefSchema` (strict) une seule clé facultative `clarte`.
```ts
ficheClarteSchema = z.object({
  principe, questionLecteur, reponse, reprend, prepare,   // une phrase chacun
  histoiresReservees: z.array(z.string()),                // identifiants
  motsExpliques: z.array(z.object({ mot, explication, exempleLocal: z.boolean() }).strict()),
  personnagesDebut?, personnagesFin?, ideeRecue?, limite?, geste?,
}).strict()
```
   `exempleLocal` marque les exemples à adapter lors d'une traduction (LANGUES.md).
2. `architecture.ts` l.395-443 : `chapterBriefsSchema` reçoit `registre?` (personnages, mots maison, fils suivis) et `elementsTitre?: string[]`.
3. Dans `superRefine` : une histoire réservée n'apparaît que dans un chapitre ; un mot n'est expliqué qu'une fois.
4. `fiche.ts` : `controlerFiches(sortie, { histoiresConnues, nombreHistoires?, nombreTitre? }): string[]` rend les défauts en français. Fiche absente = défaut. Chapitre 1 : `reprend` peut dire « rien » ; dernier chapitre : `prepare` aussi.

Rouges avant : fiche complète acceptée ; histoire réservée deux fois refusée ; histoire inconnue signalée ; `elementsTitre` différent du nombre annoncé signalé.
Fin : la fixture A4 actuelle passe toujours sans `clarte`.
Relecture : 1 Sonnet + 1 Opus.

### 4a.4-B, branchement
- Branche `claude/tache-4a-4b-chaine`, base : branche de 3.5-b, plus 4a.1-A et 4a.4-A.
- Autorisés : `apps/worker/src/{run,context,execute,tribunal}.ts`, `packages/shared/src/pipeline/{plan,plan-partiel}.ts`, `apps/worker/src/clarte/{consignes,ancienne-chaine.test}.ts`, tests, fixtures `clarte-1`. Dans `tribunal.ts` : seulement `appliquerPasse`.

Étapes :
1. Écris et valide le test d'or.
2. `run.ts` `optionsFromBook` : lis `launchBrief.chaine`. `launchBrief` nul ou sans la clé : l'option reste absente de l'objet (pas `undefined` écrit).
3. `context.ts` `buildContext` (select l.419-438) : ajoute `launchBrief` et `bookType`. Pose `ctx.launchBrief` (validé) et `ctx.recette` (lue dans `mechanics.recette`). N'ajoute PAS `recette` à `CHAMPS_DE_NARRATION` (l.1492).
4. `clarte/consignes.ts` :
```ts
export function consignesClarte(stepKey: string, ctx: RunContext): string | null
export function empreinteClarte(bloc: string | null): { clarte?: string }
```
5. `execute.ts` l.713-745 : calcule le bloc avant `computeInputHash`, mets-le dans l'empreinte, ajoute-le après la compilation et avant le lint. Ordre final : gabarit, bloc clarté, remarques de l'auteur, rappel d'échec. Même traitement dans `appliquerPasse`.
6. Bloc A4 : demande `clarte`, `registre`, `elementsTitre`, avec leur forme JSON exacte.
7. Bloc E2 et E3 : répondre à la question du chapitre, suivre la fiche, expliquer chaque mot à sa première apparition, n'utiliser que les histoires réservées, rappeler le sujet tôt, « facile à lire dès 12 ans ». Reprends les consignes utiles de E8 et E10.
8. `controlerStructure` (l.130) : appelle `controlerFiches` pour A4 en `clarte-1`. Défaut = échec avec reprise et rappel.
9. `plan.ts` : en `clarte-1`, pas d'étapes E8 ni E10. Adapte l.483, 484, 500, 536.
10. `context.ts` l.930 `punchLines` : en `clarte-1`, phrase « aucune liste fournie : choisis les phrases dans le texte ». Cherche tout autre lecteur de E8 et E10 : `grep -rn '"E8"\|"E10"' apps packages`.

Rouges avant : plan `clarte-1` sans E8/E10 et valide par `validatePlan` ; bloc présent dans E2/E3 ; fiche incomplète refusée puis reprise ; Z5 se compile sans E10 ; option conservée après relecture en base.
Fin : un livre simulé `clarte-1` va au manuscrit complet ; test d'or inchangé ; aucune demande ne dépasse son `maxChars` (A4 185 000, E2 124 000, E3 220 000).
Relecture : Sonnet exactitude, Sonnet données/reprise, 1 Opus.

## Tâche 4a.3 : recette de style

### 4a.3-A, recettes
- Branche `claude/tache-4a-3a-recettes`, base `origin/lot-1-clarte`.
- Autorisés : `packages/shared/src/schemas/persona.ts`, `packages/db/src/seed/narration.ts`, `packages/db/src/seed.test.ts` (profils seulement), tests.

Étapes :
1. `narrationMechanicsSchema` (l.67, strict) : ajoute `recette?` = `{ ouverture, moteur, histoiresParChapitre: {min,max}, placeDuPrincipe, fin }`.
2. Remplis la recette des quatre profils existants.
3. Ajoute le profil manquant pour « L'autoroute du millionnaire », avec un nom neutre qui décrit la mécanique.
4. Sources d'inspiration seulement dans `analysisSources`, jamais dans `recette`.

Rouges avant : chaque profil a une recette valide ; aucun nom d'inspiration dans une recette (réutilise `analysisSources` comme liste de noms).
Fin : `narrationPourPrompt()` rend le même objet qu'avant pour les profils existants.
Relecture : 1 Sonnet.

### 4a.3-B, transmission
- Branche `claude/tache-4a-3b-recette`, base 4a.4-B + 4a.3-A.
- Autorisés : `clarte/consignes.ts`, `clarte/recette.ts`, tests, fixtures `clarte-1`.

Étapes :
1. `recettePourPrompt(recette): string`, texte sans nom.
2. Ajoute-la aux blocs A1, A3, A4, E2, E3, E5. Les clés d'étape d'A1 sont A1a/b/c [À VÉRIFIER dans `plan.ts` l.377].
3. Pour E2, dis que la recette remplace la règle 1 (scène concrète) ; sans recette, la règle 1 reste. Le sujet est toujours nommé tôt.
4. Passe `histoiresParChapitre` à `controlerFiches`.
5. Style « d'après un livre » : le bloc ne contient ni titre ni auteur. Tant qu'aucune recette n'est dérivée, prends la recette du profil choisi.

Rouges avant : deux styles donnent deux blocs différents ; aucun nom d'inspiration dans toutes les demandes d'un livre simulé (étends l'idée de `controleInspiration` de 1.5) ; E2 sans recette inchangé.
Relecture : 1 Sonnet.

## Tâche 4a.2 : faits sûrs et histoires honnêtes

### 4a.2-A, modules purs
- Branche `claude/tache-4a-2a-faits`, base `origin/lot-1-clarte`.
- Autorisés : `apps/worker/src/clarte/{faits,histoires}.ts` et tests.

```ts
faitsUtilisables(r2, r3): { faits: FaitPourPrompt[]; ecartes: string[] }
// refute -> exclu ; precaution -> gardé avec reserve ; absent de R3 -> gardé avec reserve
type StatutHistoire = "sourcee" | "racontee" | "inventee"
histoiresDuLivre(r4, recitsAuteur): HistoirePourPrompt[]   // id, statut, texte, consigne
```
1. Types d'entrée structurels : n'attends pas 4a.1-A.
2. Les récits de l'auteur ne passent PAS par `trueStorySchema` : `source` y est obligatoire et `storyHuntSchema` exige 10 histoires. Identifiants stables `auteur-1`, `auteur-2`.
3. « racontee » : ne rien ajouter, garder l'incertitude ; noms changés par défaut, sauf accord de publication donné.
4. « inventee » : toujours annoncée au lecteur (« imagine », « prenons un exemple »).
5. Histoire de R4 fondée sur un fait réfuté : écartée. Le lien se fait seulement par identifiant ou adresse de source identique ; sinon, garde-la avec réserve.

Rouges avant : chaque statut de `CROSS_CHECK_STATUSES` ; fait sans recoupement ; histoire liée à un fait réfuté ; récit sans accord.
Relecture : 1 Sonnet.

### 4a.2-B, branchement
- Branche `claude/tache-4a-2b-faits`, base 4a.3-B + 4a.2-A.
- Autorisés : `context.ts`, `clarte/consignes.ts`, tests, fixtures `clarte-1`.

Étapes, toutes sous l'option :
1. `facts` (l.727), `factsDigest` (l.751), `factsForVisual` (l.754) et `researchFindings` (l.942) passent par `faitsUtilisables`. R3 continue de recevoir tous les faits par `factsToCrossCheck`.
2. `stories` (l.959) et `chapterStories` (l.960) passent par `histoiresDuLivre`, filtrées par `histoiresReservees` à l'écriture d'un chapitre.
3. Blocs R4, E2, E3, W5 : statut et consigne de chaque histoire ; R4 ne recherche pas à nouveau les récits de l'auteur.
4. Les faits saisis par l'auteur partent à R1-R3 comme « à vérifier », jamais comme établis.
5. Un brief d'A4 citant un fait écarté : défaut via `controlerStructure`. Si cela exige `execute.ts`, fais-le dans `controlerFiches` avec un paramètre `faitsEcartes`.

Rouges avant : un fait réfuté est absent des demandes E2, E3, E5, W5, I3 ; la réserve est visible ; un récit de l'auteur garde son statut jusqu'à E3.
Fin : test d'or inchangé ; aucun texte d'histoire dans les journaux.
Relecture : Sonnet exactitude, Sonnet données personnelles, 1 Opus.

## Tâche 4a.1 : questionnaire, types, styles, marque, nom d'auteur

### 4a.1-A, règles partagées
- Branche `claude/tache-4a-1a-questionnaire`, base `origin/claude/tache-2-1-reglages-base`.
- Autorisés : `packages/shared/src/schemas/{launch-brief,launch}.ts`, `packages/shared/src/questionnaire/{types-de-livre,styles,conversion,index}.ts` (neufs), `packages/shared/src/index.ts`, tests.

Étapes :
1. `launch-brief.ts`, tout facultatif : `chaine`, `placeMarque` (`aucune`, `fin`, `livre`), et sur chaque histoire `accordPublication`, `nomsChanges`. Garde `version: 1`.
2. `launch.ts` : `chaine?: z.literal("clarte-1")`, sans défaut.
3. `TYPES_DE_LIVRE` : clé, libellé, moule.

| Type | Moule |
|---|---|
| Guide pratique, business direct | `guide` |
| Histoires et leçons, principes de vie, changer sa façon de voir, histoire vraie | `essai` |

   Aucun moule nouveau ; la fiction n'est pas listée.
4. `STYLES` : clé stable, libellé (écran de l'auteur seulement), nom du profil de narration. Choix « d'après un livre » : titre ET auteur obligatoires.
5. `questionnaireVersLivre(saisie): { options, brief }` :
   - `aucune` donne `brand: "aucune"` ;
   - `fin` donne `mention-discrete` et `brandMentions: 0` ;
   - `livre` donne `livre-de-marque` ;
   - tout nouveau livre reçoit `chaine: "clarte-1"`.
6. `nombreAnnonce(titre): number | null` (chiffres et lettres, suivi d'un nom comptable ; ignore les années et « 12 ans »).

Rouges avant : les six types existent ; titre rendu au caractère près ; style sans auteur refusé ; ancien brief toujours valide ; `nombreAnnonce`.
Fin : aucun écran touché. Préviens 3.8d : elle lit `TYPES_DE_LIVRE` et `STYLES`.
Relecture : 1 Sonnet + 1 Opus (contrat partagé).

### 4a.1-B, branchement
- Branche `claude/tache-4a-1b-marque`, base 4a.2-B + 6.2-B2.
- Autorisés : `context.ts`, `clarte/consignes.ts`, `clarte/controles-marque.ts`, `apps/worker/src/{qr-pages,fabrication,visuals}.ts` (dans `visuals.ts` : `runBrandControl` seul), `scripts/creer-livre.ts`, le schéma de sortie de S3, tests.
- Interdit : `apps/studio/src/app/nouveau/**` (à 3.8d).

Étapes sous l'option :
1. `exigencesDuLivre` (l.1467) et `interdits` (l.2106) : marque éteinte ou `fin`, ne cite plus le nom. Écris « aucune référence à une société, un site ou une méthode propriétaire de l'auteur ».
2. `qr-pages.ts` l.76 : en place `fin`, ne compose que le QR `axion-ia`. `fabrication.ts` l.111 : attendus adaptés ; pas d'invitation page 5 (l.446-459).
3. `runBrandControl` : plafond 0 dans les chapitres pour `aucune` et `fin`.
4. Contrôle sur les fichiers finaux (EPUB, PDF, textes Amazon, bio, page « du même auteur ») avec `aucune` : zéro occurrence, insensible à la casse, aux tirets et aux espaces. Seule exception : la raison sociale légale de l'éditeur (`EDITEUR`, l.386).
5. Nom d'auteur affiché : `launchBrief.nomAuteur` s'il existe, sinon celui d'aujourd'hui.
6. Titre : S3 cherche un homonyme et rend `homonymes?`. Alerte seulement. Z1 ne modifie jamais `Book.title` : test.
7. `nombreTitre` transmis à `controlerFiches`.
8. `creer-livre.ts` : construit un livre par `questionnaireVersLivre`, sans casser les arguments actuels.

Rouges avant : pour chacune des trois places, recherche dans les demandes ET les fichiers simulés ; homonyme = alerte sans changement de titre.
Relecture : 1 Sonnet exactitude, 1 Sonnet sécurité/fuite de noms, 1 Opus.

## Tâche 4a.5 : « Le livre en 1 minute »

- Branche `claude/tache-4a-5-une-minute`, base 4a.1-B.
- Autorisés : `plan.ts`, `apps/worker/src/clarte/une-minute.ts`, `context.ts` si nécessaire, `apps/studio/src/app/livre/[id]/accord/**` (neuf), tests.
- Interdits : `commands.ts`, `run.ts`, `checkpoint/page.tsx`.

3.5-b fait déjà les deux refus séparés (promesse ou sommaire). Ici : la porte et la page.
1. `plan.ts` en `clarte-1` : CHECKPOINT-1 dépend de A4 ; A5 et E1 dépendent de CHECKPOINT-1 ; les chapitres attendent E1 et A5. On ne paie ni A5 ni E1 avant l'accord.
2. Vérifie que `rejouerEtapes` de 3.5-b accepte A5 et E1 encore en attente. Sinon, arrête-toi et demande à 3.5.
3. `uneMinute(sorties): { pourQui, probleme, promesse, idee, chapitres: {titre, principe}[], homonymes }`, depuis S5, l'architecture retenue (`architectureRetenue`, `context.ts` l.2014), A4 et S3. Aucun appel au modèle.
4. Page simple qui affiche ces données. La console définitive est 3.8e : dis-lui le nom de la fonction.

Rouges avant : plan sans accord inchangé ; avec accord, A5 et E1 attendent ; données exactes ; S5 manquant donne un message clair.
Relecture : 1 Sonnet + 1 Opus (reprise et dépense).

## Tâche 5.2 : quatre juges et lecteur

### 5.2-A, définitions et outil
- Branche `claude/tache-5-2a-juges`, base `origin/claude/tache-1-5-outil-essai` + `origin/lot-1-clarte`.
- Autorisés : `packages/db/src/seed/judges.ts`, `packages/db/src/seed.test.ts`, `packages/db/src/seed.integration.test.ts`, `packages/cli/src/{index.ts,commands/calibrate.ts,lib/pieges.ts}`, fichiers `piege-*` et `temoin-*`, tests.

L'outil `calibrate --pieges` existe déjà (tâche 5.1). Manquent les juges et le plafond.
1. Ajoute cinq juges FR et EN, sans toucher aux 23 actuels :

| Clé | Rôle | Reçoit |
|---|---|---|
| `L12-clarte` | compris dès 12 ans, sujet nommé, mots expliqués | le texte seul, jamais la fiche |
| `H-harmonie` | suite, répétitions, contradictions | bible, résumés, fiche |
| `X-exactitude` | faits, histoires, promesses | faits utilisables, statuts |
| `V-voix` | ton et recette | voix de l'auteur, recette sans nom |
| `L-lecteur` | envie de continuer, passage ennuyeux cité | le texte seul |

   Les comptes des tests passent de 23 à 28 et de 46 à 56 : mise à jour légitime, à dire dans la PR.
   Vérifie qu'aucun code ne charge toutes les définitions en bloc : `grep -rn JUDGE_SEEDS apps packages`.
2. L'étalonnage classique (sans `--pieges`) garde les anciens juges seulement.
3. Rattache chaque piège à un nouveau juge, en gardant l'ancien : ajoute `jugesClarte` au schéma du piège. `voix-differente` n'attend plus ; `chiffre-schema` reste en attente (6.2-B2).
4. `--real --pieges` exige `--plafond` : réutilise `validerPlafond`, `Budget`, `PasserelleBornee`. Sans plafond : refus avant tout appel. Plafond atteint = « non exécuté », jamais « réussi ».
5. Seuils : 3/3 pour fait faux et contradiction, 2/3 ailleurs, témoin jamais refusé, citation vérifiée par code.

Rouges avant : `--real --pieges` sans plafond refusé ; plafond atteint ; nouveau juge qui rate un piège = échec.
Relecture : 2 Sonnet (exactitude, argent) + 1 Opus.

### 5.2-B, tribunal
- Branche `claude/tache-5-2b-tribunal`, base 4a.4-B + 4a.2-A + 4a.3-A + 5.2-A.
- Autorisés : `tribunal.ts`, `clarte/juges.ts`, `packages/db/prisma/schema.prisma` + UNE migration, tests, fixtures `clarte-1`.

1. Migration : `Verdict.textHash String?`. Nul = ancien verdict. Aucune reprise de données.
2. `clarte/juges.ts` : `jugesDuChapitre(options)` et `contexteDuJugeClarte(cle, ctx, n)`. Sans l'option : `CHAPTER_JUDGES` intact.
3. `runChapterTribunal` (l.346-396, `dejaRendus`) : en `clarte-1`, un verdict ne compte que si `textHash` est l'empreinte sha256 du texte jugé. Texte corrigé = tous les juges repassent.
4. Garde la limite de boucles actuelle : un verdict périmé ne remet pas le compteur à zéro.
5. `L-lecteur` conseille, il ne bloque pas avant l'essai réel. Les quatre autres bloquent.
6. Pièces, `runRejudgeDiff`, `runDoubleJury` : écris aussi `textHash`, sans changer leurs juges (suite en 5.3 et 5.4).

Rouges avant : reprise sur texte modifié rejuge ; reprise sur même texte ne repaie pas ; L12 ne contient aucun champ de la fiche ; fait réfuté absent du contexte de X ; ancienne chaîne = douze juges.
Fin : la contradiction entre J3 actuel et les faits filtrés n'existe plus en `clarte-1`.
Relecture : Sonnet exactitude, Sonnet données/migration, Sonnet argent, 1 Opus.

## Tâche 6.2 partie B : schémas dans le worker

### 6.2-B1, module pur
- Branche `claude/tache-6-2b1-module`, base `origin/claude/tache-6-2a-modeles-schemas` + `origin/lot-1-clarte`.
- Autorisés : `apps/worker/src/clarte/{schemas,retrait-schema}.ts`, tests.

1. `schemaVisuelSchema = { figKey, schema: schemaModeleSchema }` : le modèle de 6.2-A n'a pas de `figKey`.
2. `consigneDuSchema({...}): string` : arbre de choix entre comparaison, étapes, arbre de décision, liste ; message unique ; mots du passage ; « refuse si le schéma n'aide pas ». Construite en code, comme `buildJudgePrompt` de `packages/tribunal/src/verdict.ts` : aucun gabarit ajouté.
3. `rendreSchema(schema, format)` : `dessiner` puis `controlerSchema`. Défaut mécanique = refus sans appel payé. `TexteTropLongError` = consigne de raccourcir.
4. `contexteDuJugeSchema(...)` : passage et autres schémas du livre.
5. `retirerSchema(texte, figKey, phraseDeRenvoi?): string` : ôte balise, légende et renvoi en une fois. Phrase de renvoi introuvable telle quelle : ôte la balise et signale ; ne devine pas.

Rouges avant : les quatre modèles rendus ; chevauchement refusé ; retrait sans ligne orpheline ; autres balises intactes ; retrait rejoué sans effet.
Relecture : 1 Sonnet.

### 6.2-B2, branchement
- Branche `claude/tache-6-2b2-schemas`, base 4a.4-B + 6.2-B1.
- Autorisés : `visuals.ts`, `execute.ts`, `plan.ts`, `fabrication.ts`, `maquette.ts` si besoin, tests, fixtures `clarte-1`.

Étapes sous l'option :
1. `execute.ts`, avant l'idempotence (l.712) : `I2:visuel:n` prend un chemin dédié avec `consigneDuSchema` et `schemaVisuelSchema`. Garde `promptKey` I2, `claimStep`, empreinte, lint et archivage de la demande. Note dans DECISIONS que le gel du lancement montre encore le gabarit Mermaid.
2. `runVisualRender` (l.228) : modèle de 6.2-A à la place de Mermaid. `Asset.source` : vérifie les valeurs admises avant d'en écrire une nouvelle ; aucune migration ici.
3. `plan.ts` : schémas dessinés et jugés après le dernier chapitre et AVANT `ASSEMBLAGE` (qui attend I5). `avantVisuels` (l.566) reste la porte de la couverture I6.
4. Nouvelle étape `CONTROLE-SCHEMAS` après `DOUBLE-JURY` (et `CONTROLE-MARQUE`), avant la fabrication : rejuge seulement les schémas dont le passage a changé.
5. L'empreinte du passage jugé et la liste des schémas retirés vivent dans `StepState.output` de I5 et `CONTROLE-SCHEMAS`.
6. `runJ11Control` (l.376) : passage et autres schémas donnés au juge ; trois refus = retrait. `replierSurGabarit` (`approved: true`) n'est jamais appelé en `clarte-1`. Même règle pour les graphiques.
7. Retrait : nouvelle `ChapterVersion` et asset écarté dans une même transaction. Reprise sûre.
8. `fabrication.ts` l.331 `imagesPourEpub` : seulement les approuvées. L.717 : enlève les schémas retirés de `plannedFigKeys`, sinon la validation EPUB bloque.
9. Au plus 8 schémas, aucun minimum.

Rouges avant : trois refus = livre fabriqué sans image, sans balise, sans phrase orpheline ; passage modifié = rejugé ; passage identique = aucun appel ; coupure au milieu du retrait puis reprise ; ancienne chaîne toujours en Mermaid.
Fin : piège `chiffre-schema` branché.
Relecture : Sonnet exactitude, Sonnet données/reprise, 1 Opus.

## 5. Désaccords entre conception et code

| Constat | Décision |
|---|---|
| `lancer` (3.8a) porte `mentionAxionIa` booléen, alors que l'écran 3.8d fait choisir la place | 3.8a ajoute la place ; d'ici là vrai = `fin` |
| `lancer` accepte sujet et lecteur à 2 000 caractères, 50 histoires de 5 000 ; le brief 500, et 30 de 2 000 | Aligner `lancer` sur le brief, jamais couper en silence. À 3.8a/3.3 |
| `lancer` n'a ni promesse, ni faits, ni biographie ; le brief exige promesse et biographie | Conversion en 3.3 : biographie depuis la fiche auteur ; promesse à demander ou à rendre facultative dans le brief |
| Les rédacteurs reçoivent R2 brut, sans le verdict R3 | Corrigé en 4a.2, nouveaux livres seulement |
| Les dangers de S1 sont lus comme un tableau mais sont un objet, donc jamais transmis (`interdits`, vers l.2100) | Hors périmètre ; corriger sous l'option en 4a.1-B, avec test |
| Un verdict ne dit pas quel texte il a jugé | Migration en 5.2-B |
| Trois refus valent approbation d'un schéma de secours | Retrait en `clarte-1` |

## 6. Simulé maintenant, réglé après l'essai 1.7

- **Prouvé en simulé** : schémas, plan, blocs, filtres, reprise, migration, plafond, retrait, marque, absence de noms.
- **À régler après 1.7** : texte exact des règles E2/E3, nombre d'histoires par style, seuils des juges, `L-lecteur` bloquant ou non, taille réelle des demandes, étalonnage réel des cinq juges, vrais chapitres ratés (gardés hors dépôt).
- Aucun livre payant en `clarte-1` avant cet étalonnage. Une fixture verte ne prouve pas la qualité d'écriture.

## 7. Pièges à surveiller

- **Dépense** : test d'or rouge = étapes finies repayées. Ne mets jamais l'instantané à jour pour passer.
- **Plans archivés** : un livre lancé garde son plan ; toute étape nouvelle doit tolérer son absence.
- **Seeds** : ne synchronise pas juges et profils pendant qu'un livre tourne.
- **Juges manquants** : `loadJudges` échoue si une définition manque ; vérifie la mise à jour de la base avant le premier livre `clarte-1`.
- **Données personnelles** : histoires jamais dans les journaux, titres de PR ou fixtures.
- **Migration** : `gh pr list` avant d'ouvrir 5.2-B ; une seule à la fois.

## 8. Décisions de Will (aucune ne bloque le codage)

1. Histoires racontées : noms changés par défaut, vrais noms seulement avec accord. C'est déjà la règle prévue ; à confirmer à l'écran.
2. Types et moules : quatre types partagent le moule `essai` et se distinguent par la recette. À revoir après lecture de l'essai.
3. Marque éteinte : la raison sociale de l'éditeur reste dans les mentions légales. Confirmer que cette exception lui convient.

## Ajout à 6.2-B2 (relecture de la PR 39)

Le schéma est conçu et dessiné pour le format de papier du livre, jamais pour un 6×9 supposé. Passer la zone de texte réelle (`zoneTexteDuFormat`) à `packages/visuals/src/postprocess.ts`, au concepteur de schémas (I2), au juge de maquette (J18) et à `apps/worker/src/context.ts`. Test : un livre au format poche reçoit un schéma dont les textes imprimés restent au-dessus du minimum lisible. Les gabarits existants ne changent pas pour un livre lancé sans l'option `chaine`.

## Complément du pilote pour le temps 2 (20/12/2026, l'emporte sur ce qui précède)

Commun aux trois tâches :

- Elles partent ensemble de `origin/claude/tache-4a-4b-chaine` (PR 51, contrôle complet en cours). Avant le contrôle complet final : `git fetch`, puis **fusionne** `origin/lot-1-clarte` dans ta branche (pas de rebase, pas de push forcé). Si la PR 51 a reçu de nouveaux commits entre-temps, fusionne-la d'abord.
- Décisions : 4a.3-B = D-195, 5.2-B = D-196, 6.2-B2 = D-197.
- Le contrôle de la base demande que tout nouveau test d'intégration soit inscrit dans la liste `exigences` de `.github/workflows/gate.yml` : ajout d'une ligne autorisé.
- `ancienne-chaine.test.ts` : instantanés inchangés. `empreinteClarte` et `VERSION_CLARTE` (`clarte/consignes.ts`) : lis leur commentaire avant de toucher aux blocs.

4a.3-B, en plus :

1. La recette entre dans l'empreinte des étapes où elle est servie (son contenu change ce qui est écrit), alors que le texte des règles n'y entre pas. Test : deux styles = deux empreintes ; règle reformulée = même empreinte.
2. Tests manquants de la PR 51 : le raccordement de `alignerChaine` (`execute.ts`, vers l.741) et le second argument de `briefValide` (vers l.689). Chaque test doit rougir si le raccordement est retiré. `execute.ts` n'est pas modifié.
3. Contradiction dans les règles d'E3. Arbitrage : la question du chapitre est posée tôt et reçoit sa réponse claire DANS le chapitre ; seule la tension entre chapitres reste ouverte, par la dernière phrase qui donne envie de lire la suite. Réécris les trois règles dans ce sens, à formulation provisoire. `VERSION_CLARTE` ne change pas : aucun livre n'est encore écrit en `clarte-1`.

5.2-B, en plus :

1. C'est la seule migration ouverte. Vérifie `gh pr list` avant de la créer.
2. Le sha256 du texte jugé est calculé par UNE fonction exportée de `clarte/juges.ts` (ou la fonction existante si elle est déjà dans le dépôt) : 5.7 la réutilisera.

6.2-B2, en plus :

1. `context.ts` est autorisé, seulement pour passer la zone de texte réelle (`zoneTexteDuFormat`).
2. Elle est la seule à modifier `execute.ts`, `plan.ts`, `visuals.ts`, `fabrication.ts` pendant ce temps 2. Elle ne touche ni à `tribunal.ts` ni à `clarte/consignes.ts`.
3. Juger les schémas avant `ASSEMBLAGE` ne change le plan que pour `clarte-1` ; un plan archivé sans `CONTROLE-SCHEMAS` finit normalement.

## Ajout à la tâche 4a.5 (restes de la PR 61)

- `jugerJusquAuRetrait` (`apps/worker/src/visuals.ts`) : un refus sans reproche, avec seulement `regenerationBrief`, perd sa consigne et fait repayer une régénération après une coupure. Ranger `regenerationBrief` dans les `charges` du verdict quand elles sont vides. Test rouge d'abord.
- « Réessayer cette étape » (`apps/worker/src/commands.ts` ~1116-1123) remet `attempt` à 0 mais pas `dessinsRefuses` : le remettre à 0 aussi. Test rouge d'abord.
