# Consignes de codage, huitième vague (4b.1, 5.3-B, 5.4)

Lu le 20/12/2026 : `lot-1-clarte` à `35ce4d0` et la chaîne `claude/tache-4a-4b-chaine` (PR 51) à `930fa64`. Les numéros de ligne sont ceux de la chaîne, sauf mention. **Les revérifier avant de coder.** Aucun test n'a été lancé pour écrire ce texte.
« Vérifié » = lu dans le code. « Supposé » = à confirmer par l'exécutant avant de coder l'étape.

## 1. Le problème

Aujourd'hui un livre s'écrit chapitre après chapitre, avec trois boucles de juges, puis une relecture finale dans l'ordre inversé, sans correction. Le plan (PLAN.md l.23 à 49) veut : trois chapitres à la fois, une correction par chapitre, une par groupe de trois, puis une question à l'auteur ; enfin une lecture du livre dans l'ordre, avec ses schémas, et un contrôle final où « non fait » bloque.

## 2. Cadre commun

- Appliquer `CONSIGNES-VAGUE-2.md` (l.3), le § 1 de `CONSIGNES-FIN-DE-LIVRE.md` et le § 1 de `CONSIGNES-VAGUE-7.md`, dans `docs/chantiers/2026-12-19/`.
- PR en brouillon vers `lot-1-clarte`. Avant le contrôle complet : `git fetch`, puis **fusionner** `origin/lot-1-clarte` dans la branche. Ni rebase, ni push forcé.
- Tout est sous l'option `chaine: "clarte-1"`. Sans elle, rien ne change à l'octet : `ancienne-chaine.test.ts` reste vert et **n'est pas modifié**.
- Aucune migration dans cette vague. Besoin d'une colonne : « ESCALADE ».
- Aucun gabarit nouveau : le catalogue reste à 57.
- Fichier à modifier non listé : arrêt et « ESCALADE ».
- Tests écrits d'abord ; montrer dans la PR qu'ils échouent avant le code. Déterministes : passerelle simulée, horloge injectée, barrières (promesses) et non des attentes en millisecondes.
- Aucun appel payant, aucun extrait du livre « Le Second », aucun secret. N'affaiblir aucun test. Aucun vrai nom d'inspiration, même dans un test. Journaux : jamais de titre, de remarque ni de texte du livre.
- Fixtures dans `packages/llm/fixtures/clarte-1/`, jamais dans `livre-dor`.
- Tout nouveau test d'intégration s'inscrit dans `exigences` de `.github/workflows/gate.yml` (l.98-113), sinon il peut être sauté sans bruit.
- Preuves à coller : `pnpm vitest run <fichier>`, `pnpm typecheck`, `pnpm eslint` et `pnpm prettier --check` sur les fichiers touchés.
- Livré « partiel » dans PROGRESS.md, jamais « fait ». Une fois gate.yml complet et vert, ne plus rien pousser.

### Ordre
- **Dès maintenant, ensemble** : lots A1, A2, A3 et A4. Deux fichiers neufs chacun (module et test) dans `apps/worker/src/clarte/`. Purs : ni base, ni réseau, ni horloge, ni IA. Entrées jamais modifiées. Aucune collision. Décision sans numéro, dans le texte de la PR.
- **Ensuite, l'un après l'autre** : 4b.1-B (D-198), 5.3-B (D-199), 5.4-B (D-200). Les trois touchent `tribunal.ts` : jamais deux à la fois.
- **4b.1-B attend la fusion de** : chaîne 4a.4-B (PR 51) ; 5.2-B (`tribunal.ts`, `clarte/juges.ts`, `Verdict.textHash`) ; 6.2-B2 (`plan.ts`, `execute.ts`, `context.ts`) ; 3.2-b (`garde-livre.ts`, `passerelle.ts`, `garde-depense.ts`, `packages/llm`). Coder avant = conflits certains.
- 4a.1-B, 4a.2-B et 4a.5 touchent `context.ts` ; 4a.3-B et les deux premières touchent `consignes.ts` ; 4a.5 touche `plan.ts`. Elles passent avant 4b.1-B, ou après 5.4-B. Jamais pendant.

### Solution retenue et solutions écartées
- Retenu : des vagues de trois étapes dans `driveRun`, un seul processus, une porte `PASSAGES` après chaque groupe.
- Écarté, tout le livre en parallèle : les passages et les répétitions ne seraient jamais contrôlés à temps.
- Écarté, plusieurs ouvriers BullMQ : plusieurs processus écriraient le statut du run, et le passage GitHub n'en a qu'un.
- Écarté, trois parties d'un même chapitre en parallèle : contraire au plan.
- Écarté, chaque équipe voit le brouillon des deux autres : le contenu dépendrait de la vitesse, donc des étapes repayées.
- Écarté, monter `MAX_CONCURRENCY` pour tous : ADR-10 protège le forfait.

## 3. Défauts trouvés dans le code actuel (vérifiés par lecture)

1. `context.ts` l.2051, `resumesPrecedents` : découpe par **rang** et non par position. S'il manque un chapitre, un mauvais résumé est servi, même celui d'un chapitre futur. Même défaut dans `contexteHarmonie` de `clarte/juges.ts` (branche 5.2-B).
2. `tribunal.ts` vers l.440 : une passe est dite « déjà appliquée » si son appel a répondu, pas si le texte a changé. Coupure entre la réponse et `upsertPiece` : correction payée et perdue.
3. `appliquerPasse` (l.869) et les juges ne relisent pas `reponseDejaPayee` (`execute.ts` l.485) : coupure = appel repayé.
4. `appliquerPasse` : `Math.max(1, boucle)` donne à W3 hors boucle (boucle 0) la même clé que W3 de la boucle 1.
5. `restaurerMeilleureVersion` (l.1092) : notes gardées en mémoire seulement, perdues après une reprise.
6. `packages/llm/src/queue.ts` l.15 et l.40 : une file partagée de largeur 1 pour tous les modes. Paralléliser `driveRun` seul n'accélère donc rien.
7. `garde-livre.ts` : une seule variable `motif`, remise à zéro au début de chaque étape. À trois, le motif d'un chapitre efface celui d'un autre.
8. `demanderArbitrage` (l.1220), `runRejudgeDiff` (l.1601) et `runDoubleJury` (l.1744) écrivent `paused_user` directement. Deux refus simultanés : transition illégale, et l'étape devient `failed`.
9. `commands.ts` l.1789 : après un arbitrage, « refuser » ou « réécrire » ne relance rien. Le livre reste bloqué.
10. `runRejudgeDiff` ne voit que les chapitres produits par W4, W5 ou W6 et emploie les anciens juges.

### Argent : pourquoi trois appels à la fois restent sûrs
`reserver` (`garde-depense.ts`) ouvre une transaction, verrouille la ligne `Book` (`FOR UPDATE`), additionne les coûts et les réserves, compare au plafond, puis crée la réserve, **tout sous le verrou**. La deuxième réserve voit donc la première. Le plafond ne peut pas être dépassé, tant que le montant réservé est bien un maximum. Deux effets restent à traiter :
- près du plafond, une réserve peut être refusée alors que l'argent réel suffirait (étape B4) ;
- la sauvegarde de 3.2-b : trois appels peuvent la demander ensemble. « Une seule à la fois » est à prouver par test (cas 11).

---

# PARTIE A, à coder dès maintenant

## 4. Lot A1 : groupes, vagues et arrêts

Branche `claude/tache-4b-1a-groupes`. Fichiers : `clarte/groupes.ts`, `clarte/groupes.test.ts`. Relecture : une Sonnet.

```ts
export const TAILLE_GROUPE = 3;
export interface Groupe { numero: number; chapitres: readonly number[] }
/** Chapitre 1 seul, hors groupe. Groupe 1 = 2,3,4 ; groupe 2 = 5,6,7 ; le dernier peut être incomplet. */
export function groupesDeChapitres(total: number): Groupe[];
export function groupeDuChapitre(n: number, total: number): Groupe | undefined;
/** Positions visibles pour écrire ou juger le chapitre n : tout ce qui précède SON groupe. */
export function chapitresVisibles(n: number, total: number): number[];
/** Étapes à lancer ensemble, dans l'ordre reçu. Au moins une si la liste n'est pas vide. */
export function choisirVague(pretes: readonly string[], total: number, largeur: number): string[];
export type Arret = "argent" | "question" | "attente";
export function arretPrioritaire(arrets: readonly Arret[]): Arret | undefined;
```

Règles :
- `choisirVague` part de la première étape prête. Si ce n'est pas une étape `E2`, `E3`, `E4` ou `TRIBUNAL` d'un chapitre de groupe, elle part seule. Sinon on ajoute les étapes prêtes du **même groupe**, une par chapitre, jusqu'à `largeur`.
- Clés reconnues : `E2:chapitre:n`, `E3:chapitre:n`, `E4:chapitre:n`, `TRIBUNAL:chapitre:n`, égalité complète. Une clé avec suffixe ou langue part seule.
- Priorité : argent, puis question, puis attente. Raison : `paused_quota` vers `paused_user` n'est pas une transition permise ; il faut choisir avant d'écrire.
- `total` ou `largeur` non entier ou inférieur à 1 : `RangeError`.

Tests : totaux 1, 2, 4, 5, 11 ; `chapitresVisibles(3, 11)` vaut `[1]`, `chapitresVisibles(6, 11)` vaut `[1,2,3,4]` ; largeur 1 = une étape ; jamais deux étapes du même chapitre ; jamais deux groupes mélangés ; les six ordres des trois arrêts donnent le même choix.
Doit rougir : remplacer `chapitresVisibles` par « 1 à n-1 ».

## 5. Lot A2 : les passages entre chapitres

Branche `claude/tache-4b-1a-passages`. Fichiers : `clarte/passages.ts`, `clarte/passages.test.ts`. Relecture : une Sonnet.

```ts
export interface ChapitreLu { position: number; titre: string; texte: string }
export interface Couture { de: number; vers: number; fin: string; debut: string }
export const MOTS_PAR_BORD = 300;
/** Triées par POSITION. Une paire dont un chapitre manque va dans `manquantes`. */
export function couturesDuGroupe(
  chapitres: readonly ChapitreLu[], groupe: readonly number[],
): { coutures: Couture[]; manquantes: { de: number; vers: number }[] };
export function texteDesCoutures(coutures: readonly Couture[]): string;
/** À qui appartient un reproche : le chapitre du groupe dont le bord contient la citation. */
export function chapitreDuReproche(
  citation: string, coutures: readonly Couture[], groupe: readonly number[],
): { position: number } | { probleme: "introuvable" | "ambigu" };
```

Règles :
- Le groupe 2,3,4 contrôle 1 vers 2, 2 vers 3 et 3 vers 4. La couture avec le groupe précédent compte.
- Citation trouvée des deux côtés d'une même couture : le chapitre d'**arrivée** est corrigé. Celui d'avant est déjà accepté ou jugé.
- Citation trouvée seulement dans un chapitre **hors du groupe** : `introuvable`. On ne corrige jamais un groupe fermé.
- Comparaison avec `normaliserTypographie` de `@bookforge/shared`. Citation vide : `introuvable`.
- Couper par mots, en gardant les retours à la ligne du texte.

Tests : chapitres reçus en désordre ; chapitre de moins de 300 mots ; chapitre 3 absent = deux paires manquantes ; apostrophes droites et courbes ; citation dans les chapitres 2 et 4 = `ambigu`.
Doit rougir : numéroter par rang comme `buildSeams` (`tribunal.ts` l.217).

## 6. Lot A3 : décider des tours de correction

Branche `claude/tache-5-3b0-tours`. Fichiers : `clarte/tours.ts`, `clarte/tours.test.ts`. Relecture : une Sonnet et une Opus (règle d'arrêt, donc argent).

```ts
export type Etage = "chapitre" | "groupe" | "final";
export const TOURS_MAX: Readonly<Record<Etage, number>> = { chapitre: 1, groupe: 1, final: 2 };
export type Suite =
  | { faire: "accepter" }
  | { faire: "corriger"; bloquantsSeulement: boolean }
  | { faire: "passer-au-groupe" }  // étage chapitre seulement
  | { faire: "demander" };
export function suiteApresJugement(
  etage: Etage, correctionsFaites: number, refus: { bloquants: number; autres: number },
): Suite;
export interface VersionJugee { version: number; textHash: string; bloquants: number; moyenne: number }
/** Moins de bloquants, puis meilleure moyenne ; à égalité, la plus ANCIENNE. */
export function meilleureVersion(versions: readonly VersionJugee[]): VersionJugee | undefined;
export interface VersionEcrite { version: number; producedBy: string }
/** Corrections d'un étage, pour ce run, depuis la dernière ÉCRITURE du chapitre. */
export function correctionsFaites(
  versions: readonly VersionEcrite[], etage: Etage, runId: string,
): number;
export function marqueCorrection(etage: Etage, numero: number, runId: string): string;
export function marqueRestauration(runId: string): string;
/** Même juge et même critère dans trois chapitres différents au moins. */
export function defautRepete(
  refus: readonly { position: number; judgeKey: string; critere: string }[],
): { judgeKey: string; critere: string; positions: number[] } | undefined;
```

Règles :
- `refus` ne compte que les juges bloquants : `bloquants` = défauts `majeur`, `autres` = le reste. `L-lecteur` conseille ; il ne lance jamais une correction à lui seul.
- Aucun refus : `accepter`.
- Chapitre : refus, une correction, puis `passer-au-groupe`. Groupe : une correction, puis `demander`.
- Final : tour 1 pour tous les refus ; tour 2 pour les défauts bloquants seulement ; ensuite `demander` s'il reste un défaut bloquant, sinon `accepter`. Jamais de tour 3.
- « Depuis la dernière écriture » : une version qui n'est ni une correction ni une restauration remet le compte à zéro. Un chapitre réécrit à la demande de l'auteur a droit à une nouvelle correction.
- Nombre négatif ou non entier : `RangeError`.

Tests : table complète des étages et des tours ; correction moins bonne = ancienne version ; égalité = ancienne ; correction, restauration puis écriture = 0 ; marque d'un autre run non comptée ; même critère deux fois dans un chapitre compté une fois.
Doit rougir : un relecteur simulé qui refuse toujours fait au plus 1, 1 et 2 corrections.

## 7. Lot A4 : lecture finale et contrôle final

Branche `claude/tache-5-4a-controle-final`. Fichiers : `clarte/controle-final.ts`, `clarte/controle-final.test.ts`. Relecture : une Sonnet et une Opus (dernière porte avant l'accord).

```ts
import type { EtatControle } from "./inspiration";
export interface PieceLue { position: number; titre: string; texte: string }
export interface SchemaLu { id: string; position: number; ancre: string; titre: string; legende: string; etiquettes: readonly string[] }
/** Livre dans l'ordre. Chaque schéma est décrit en texte juste après le paragraphe de son ancre. */
export function livreALire(
  pieces: readonly PieceLue[], schemas: readonly SchemaLu[],
): { texte: string; schemasNonPlaces: string[] };
export const POINTS_CONTROLE: readonly { cle: string; libelle: string }[];
export interface ResultatPoint { cle: string; etat: EtatControle; detail: string }
export function bilanFinal(recus: readonly ResultatPoint[]): {
  pret: boolean; points: ResultatPoint[]; bloquants: string[];
};
```

Les 16 points. PLAN.md l.28 les cite en une phrase, sans liste numérotée. Ce découpage est **retenu** (§ 12) :
1. sujet compris dès le début ; 2. page ouverte au hasard comprise ; 3. lisible à 12 ans ; 4. pas de jargon ; 5. faits sourcés ; 6. citations fidèles aux sources ; 7. histoires vraies ou annoncées inventées ; 8. pas de redite ; 9. pas de contradiction ; 10. une chose apprise par chapitre ; 11. style respecté ; 12. passages où l'on décroche relevés ; 13. aucun nom d'inspiration ; 14. schémas d'accord avec le texte ; 15. toutes les pages vérifiées ; 16. fichiers valides.

Règles :
- `bilanFinal` rend toujours les 16 points, dans l'ordre. Point absent : `non_fait`. Clé en double : le pire état gagne (`echec`, puis `non_fait`, puis `reussi`). Clé inconnue : `RangeError`.
- `non_fait` et `echec` bloquent. Exception : le point 12 en `echec` avertit sans bloquer ; en `non_fait` il bloque. `pret` est vrai si `bloquants` est vide.
- Ancre absente ou présente deux fois : le schéma va dans `schemasNonPlaces`, jamais placé au hasard.

Tests : liste vide = 16 bloquants ; 15 réussis et un absent = bloqué ; ordre croissant même si l'entrée est inversée ; le texte d'origine est intact quand on retire les descriptions.
Doit rougir : traiter un point absent comme réussi.

---

# PARTIE B, après les fusions citées au § 2

## 8. 4b.1-B : trois chapitres à la fois (D-198)

Branche `claude/tache-4b-1b-trois-equipes`.

Fichiers autorisés :
- `packages/shared/src/pipeline/plan.ts`, `plan-partiel.ts` et leurs tests ;
- dans `apps/worker/src/` : `drive.ts`, `execute.ts`, `context.ts`, `tribunal.ts`, `run.ts`, `cles-etapes.ts`, `garde-depense.ts` (classement des clés seulement), `passerelle.ts`, `clarte/juges.ts` (défaut 1), `clarte/groupes.ts`, `clarte/passages.ts` ;
- dans `scripts/lib/ecrire-livre/` : `garde-livre.ts`, `moteur-prisma.ts`, `executeur.ts` ;
- les tests de ces fichiers, fixtures `clarte-1`, `docs/chaine.md`, `DECISIONS.md`, `PROGRESS.md`, `gate.yml` (liste `exigences`).
Interdits : `schema.prisma`, migrations, `packages/prompts`, `packages/llm/src` (donc `queue.ts`), `livre.yml`, `commands.ts`.

**B1. Le plan.** Dans la boucle de `plan.ts` (l.400-490), sous `clarte-1` :
- les `E2` d'un groupe dépendent tous de la porte d'avant : `TRIBUNAL:chapitre:1` (ou `CHECKPOINT-DEBUT`), puis `PASSAGES:groupe:k-1` ;
- `PASSAGES:groupe:k` (étape mécanique, file `llm`) dépend des tribunaux du groupe ;
- les moules d'un chapitre de groupe attendent la porte du groupe, pas le tribunal : la porte peut encore changer le texte ;
- après la boucle, `precedent` (l.490) est la dernière porte.
Test `plan-clarte.test.ts` : livres de 1, 3, 4 et 11 chapitres, plan sans cycle, aucune étape finale avant la dernière porte. Doit rougir : `precedent` laissé sur un seul tribunal.

**B2. Mise à jour d'un chapitre.** Dans `plan-partiel.ts`, `porteUneDonnee` (l.168) : `PASSAGES:groupe:k → E2:chapitre:j` est un simple ordre. Régler `PORTES` (l.143) et `etapesCibles` (l.222) pour rejouer la porte du chapitre modifié, et celle du groupe suivant si ce chapitre est le dernier de son groupe.
Test : mise à jour du chapitre 3 sur 8, aucun `E2`, `E3` ni `E4` d'un autre chapitre. Doit rougir : sans la règle, tous les suivants sont repayés.

**B3. Contexte figé.** Sous `clarte-1`, pour une étape de chapitre, `context.ts` ne sert que les pièces, résumés et sorties des chapitres de `chapitresVisibles`, plus les siens. Revoir `resumesPrecedents`, `fichesPrecedentes`, `stepOutputs` et `contexteHarmonie` : filtre par **position**. L'ancienne chaîne garde le filtre par rang : le corriger changerait ses empreintes.
Test : même `computeInputHash` pour `E3:chapitre:3`, que le chapitre 2 soit vide, à moitié écrit ou fini. Doit rougir sans le filtre.

**B4. La vague.** Dans `driveRun` :
- option `largeur`, défaut 1 = chemin actuel inchangé. Elle vaut 3 si `clarte-1` **et** mode API. Forfait = 1 : « un seul appel à la fois » ;
- vague = `choisirVague(decision.toEnqueue, …)`. `stopBefore` est consulté pour chaque étape **avant** de lancer : stop à la première, on rend la main ; stop à une suivante, on réduit la vague ;
- `Promise.all` sur `executerAvecFilet`, qui ne lève jamais : toujours attendre toute la vague, aucune étape abandonnée en vol ;
- puis **une seule** décision d'arrêt, par `arretPrioritaire`. En vague, `demanderArbitrage` ne fait plus `markRun` : il rend `awaiting_human`, et `driveRun` écrit la pause ;
- résultats rangés dans l'ordre de la vague, pas dans l'ordre d'arrivée ; `maxSteps` compte les étapes ;
- refus `plafond` dans une vague de plusieurs étapes : attendre la fin, puis rejouer cette étape **seule, une fois**. Second refus = arrêt argent. Ce refus ne consomme aucune tentative et ne laisse pas l'étape `failed`.

**B5. La file et le motif.**
- `LlmQueue` ramène sans bruit toute largeur à 2 (vérifié, `queue.ts`). Ne pas y toucher. Dans `passerelle.ts`, écrire une sous-classe `FileTroisEquipes extends LlmQueue` qui redéfinit `run` et `pending` : 3 tâches au plus, premier arrivé premier servi, place rendue même si la tâche échoue. Une seule par processus. La passer à la passerelle (`options.queue`, `gateway.ts` l.294) en mode API et `clarte-1` seulement.
- `garde-livre.ts` : un motif par étape, par un contexte `AsyncLocalStorage` ouvert autour de chaque étape. Ne pas deviner l'étape en découpant la clé d'appel.
- Tester `BasculeCles` avec deux échecs de crédit au même instant : une seule bascule, aucun compte sauté. Si elle échoue : « ESCALADE » (`packages/llm` est interdit ici).

**B6. Rien de payé deux fois.** Sous `clarte-1`, dans `tribunal.ts` :
- juges et passes relisent `reponseDejaPayee` (clé, gabarit et demande exacts) si `reutiliserReponses` est vrai. Supposé : la ligne `LlmCall` « ok » d'un juge porte la demande complète dans `request`. La garde, elle, crée sa ligne avec `request: ""`. Vérifier d'abord ; si la demande manque : « ESCALADE » ;
- une passe est « appliquée » si une `ChapterVersion` porte sa marque dans `producedBy`, et non si l'appel a répondu ;
- W3 hors boucle a sa propre clé, avec son constructeur dans `cles-etapes.ts`.

**B7. La porte.** Nouvelle fonction `runPassages` dans `tribunal.ts`, appelée par `runMechanicalStep` (`execute.ts` vers l.1147) :
- `H-harmonie` juge `texteDesCoutures(…)`, clé `cleJugePassages(groupe, tour)` ; verdict enregistré avec l'empreinte de ce texte ;
- chapitre manquant : l'étape échoue avec un message clair, jamais « réussi » ;
- un refus demande l'avis de l'auteur. La correction de groupe arrive en 5.3-B.

**B8. Test de bout en bout**, `clarte/trois-equipes.integration.test.ts`, livre de 8 chapitres, passerelle simulée :
1. trois `E3` du groupe en vol au même instant (barrière), jamais quatre ;
2. le chapitre 5 ne commence pas avant `PASSAGES:groupe:1` ;
3. coupure au milieu du groupe (2 fini, 3 en vol, 4 en attente), puis reprise : aucun appel répondu n'est refait ;
4. coupure après la réponse de W1, avant l'écriture : correction appliquée, zéro nouvel appel ;
5. pause demandée pendant la vague : les trois étapes finissent, puis gel ;
6. commande reçue pendant la vague (`commande_en_attente`) : `paused_quota`, rien de perdu ;
7. deux refus humains simultanés : un seul `paused_user`, aucune étape `failed` ;
8. un refus argent et une attente : l'argent gagne, dans les deux ordres d'arrivée ;
9. plafond où deux réserves passent et pas trois : la troisième est rejouée seule et réussit ;
10. plafond vraiment atteint : arrêt, et coûts plus réserves jamais au-dessus ;
11. trois sauvegardes demandées ensemble : une seule faite, les trois appels repartent ;
12. livre identique en largeur 1 et en largeur 3 ;
13. forfait : un seul appel à la fois.
Doivent rougir sur le code d'avant : 1, 3, 4 et 7.

Acceptation : les 13 cas verts ; `ancienne-chaine.test.ts` non modifié et vert ; D-198 écrit, avec la dérogation à ADR-10.
Relecture : trois Sonnet en parallèle (exactitude, argent, reprise et données) et une Opus.

## 9. 5.3-B : une correction, puis une question (D-199)

Branche `claude/tache-5-3b-corrections`. Attend 4b.1-B et le lot A3.

Fichiers autorisés : dans `apps/worker/src/`, `tribunal.ts`, `context.ts`, `execute.ts`, `cles-etapes.ts`, `commands.ts` (`arbitrate-verdict` seulement), `clarte/tours.ts`, `clarte/consignes.ts` ; tests, fixtures, docs, `gate.yml` (liste).
Interdits : `packages/tribunal/src/loop.ts` (ses trois boucles servent l'ancienne chaîne), `plan.ts`, migrations, gabarits.

1. **Chapitre**, dans `runChapterTribunal` : jugement ; `suiteApresJugement` ; si refus, `choisirCorrections` (5 reproches au plus) ; **une** passe, celle du reproche le plus grave (`passeDuJuge`), qui reçoit les 5 ; second jugement ; `meilleureVersion`, notes relues dans `Verdict` par `textHash`. Pas de W3 automatique hors boucle : ce serait une seconde correction.
2. Si l'ancienne version gagne : la réécrire par `upsertPiece` avec `marqueRestauration`. Ses verdicts comptent encore, car l'empreinte est la même.
3. Un chapitre encore refusé n'arrête pas les deux autres : `TRIBUNAL:chapitre:n` finit `done` avec ses refus dans sa sortie, et la porte les reprend. Le chapitre 1, hors groupe, pose la question tout de suite.
4. **Groupe**, dans `runPassages` : réunir les refus restants et ceux des coutures ; un seul tour, avec une passe au plus par chapitre touché ; rejuger ces chapitres et les coutures ; garder la meilleure version ; sinon `awaiting_human`.
5. **Question** : réutiliser `humanOverride` et les messages d'arbitrage. Un seul arrêt par groupe, avec tous les passages.
6. **Réponse**, dans `commands.ts` : `accept` inchangé. `reject` ou `rewrite` sous `clarte-1` : enregistrer la note comme remarque du chapitre (mécanisme 3.5-a, après `refusInspirationDuLivre`), puis `rejouerEtapes` (déjà employé l.1645) sur `E3`, `E4`, `TRIBUNAL` du chapitre et sa porte. Sans note : refus avec un message clair. Ancienne chaîne : inchangée.
7. **Note propre au livre** : à la porte, `defautRepete` sur les refus du livre. La première fois, une consigne pour les groupes **suivants** ; la seconde, une question. Elle se range dans la sortie de l'étape `PASSAGES` et n'entre que dans l'empreinte des groupes suivants, sinon tout chapitre fini est repayé.

Tests `clarte/corrections.integration.test.ts` : juge qui refuse toujours = une correction par chapitre, une au groupe, puis `paused_user` ; correction moins bonne = texte d'avant à l'octet ; coupure entre correction et second jugement = compte toujours 1, rien repayé ; trois chapitres refusés = un seul arrêt ; `rewrite` du chapitre 3 ne repaie ni 2 ni 4 ; note du groupe 1 absente des empreintes 1 à 4, présente au 5 ; `L-lecteur` seul ne corrige rien.
Doivent rougir : le premier (aujourd'hui trois boucles) et `rewrite` (aujourd'hui bloqué).
Relecture : trois Sonnet (exactitude, argent, données) et une Opus.

## 10. 5.4-B : lecture complète et contrôle final (D-200)

Branche `claude/tache-5-4b-lecture-finale`. Attend 5.3-B, 6.2-B2 et le lot A4.

Fichiers autorisés : `packages/shared/src/pipeline/plan.ts`, `plan-partiel.ts` ; dans `apps/worker/src/`, `tribunal.ts`, `execute.ts`, `context.ts`, `cles-etapes.ts`, `clarte/controle-final.ts` ; tests, fixtures, docs, `gate.yml` (liste).
Interdits : `fabrication.ts`, `visuals.ts`, migrations, gabarits, console.

1. **Garder la clé `DOUBLE-JURY`** et y exécuter `runLectureFinale` en `clarte-1`. Raison : ses arêtes, `PORTES` et `CONTROLE-SCHEMAS` (placé après elle par 6.2-B2) restent justes. Garder l'appel à `ecrireRapportQualite`. Libellé affiché : « Lecture complète ».
2. **Lecture** : `livreALire`, pièces par position, schémas relus en base. `H-harmonie` et `L-lecteur` lisent le livre entier ; les trois autres juges ont déjà lu chaque chapitre. Schéma non placé : défaut bloquant. Demande trop longue (`exigerPromptConforme`) : découper en suites de chapitres entiers, avec un chapitre en commun. Ne jamais couper en silence.
3. **Corrections** : `suiteApresJugement("final", …)`. Tour 1, tous les refus ; tour 2, les bloquants. Cinq reproches et une passe au plus par chapitre touché et par tour. Après chaque tour : rejuger ces chapitres et leurs coutures, puis relire le livre. Ensuite : question.
4. **`REJUGEMENT-DIFF`** en `clarte-1` : juges de `jugesDuChapitre`, sur tout chapitre dont le texte courant n'a pas de verdict valable (`verdictCompte`). Plus de filtre W4, W5, W6.
5. **Noms d'inspiration** : après la dernière correction, `chercherInspirations` sur tout le manuscrit (titres, légendes, pièces d'ouverture), noms tirés de `nomsInterditsDuLivre` (`remarques.ts` l.212 de `lot-1-clarte`), **pas** de `analysisSources`, qui n'a pas de vrais noms. `echec` ou `non_fait` bloque. Ne pas écrire le nom dans les journaux.
   Attention : un bref illisible rend une liste vide, et une liste vide vaut `reussi`. Bref illisible doit passer `undefined`, donc `non_fait`.
6. **`CONTROLE-FINAL`**, nouvelle étape mécanique sans IA : elle reprend les dépendances de `CHECKPOINT-FINAL` (l.880), et celle-ci dépend d'elle. Elle remplit les 16 points avec ce qui est **en base** : verdicts du texte courant, W5, citations, histoires, schémas, marque, fabrication. Aucun résultat = `non_fait`. Bilan bloqué : `awaiting_human`, liste en français simple. L'ajouter à `PORTES`.
7. L'auteur peut accepter un défaut (`humanOverride`), sauf les points 13, 15 et 16 et une erreur de fait : il faut corriger.
8. Contrôles pas encore branchés (5.5-A1, 5.5-A2, 5.7) : ils restent `non_fait` et bloquent. Ne pas les passer à `reussi` pour avancer. Les lister dans PROGRESS.md.

Tests `clarte/lecture-finale.integration.test.ts` : ordre croissant et schémas présents dans la demande ; relecteur qui refuse toujours = deux tours puis question ; tour 2 ignore les défauts non bloquants ; texte corrigé = schéma lié rejugé ; nom inventé dans une légende = bloqué ; bref illisible = `non_fait` ; contrôle effacé de la base = `CHECKPOINT-FINAL` non atteint ; coupure entre les deux tours = rien repayé.
Doivent rougir : l'ordre (aujourd'hui inversé) et le contrôle effacé.
Relecture : trois Sonnet (exactitude, argent, données) et une Opus.

## 11. Pièges

- **Empreintes** : un contenu ajouté à une étape finie la fait repayer. Après chaque étape B, rejouer un livre fini : zéro appel.
- **Clés nouvelles** : `garde-depense.ts` range la dépense par langue d'après la clé. Constructeur dans `cles-etapes.ts` et cas dans `garde-depense.test.ts`, sinon la dépense peut échapper au bon plafond.
- **`producedBy`** s'affiche dans le studio (`editeur.tsx` l.56) : les marques y seront visibles. Les garder courtes et lisibles. `runRejudgeDiff` (l.1629) le lit aussi.
- **Plans figés** : un livre `clarte-1` déjà planifié n'a pas de porte. Sans `PASSAGES` dans le plan : largeur 1. À tester.
- **Base** : jusqu'à 20 s d'attente sur le verrou du livre. Vérifier le nombre de connexions Prisma dans le passage GitHub.
- **Sauvegarde au milieu d'un groupe** : photo cohérente, supposé. Rejouer les cas 3 et 4 sur une copie restaurée (3.7).
- **Échéance GitHub** : une vague dure autant que son étape la plus lente. La tester avant la vague.
- **Vrai livre** : pas de largeur 3 avant 5.3-B et l'étalonnage réel des juges (PLAN.md l.49).

## 12. Arbitrage du pilote (20/12/2026, l'emporte sur le reste)

Will a demandé de décider selon les recommandations, sans l'interrompre. Plus rien n'attend sa réponse ici.

1. Largeur 3 en mode API et `clarte-1` seulement, forfait à 1 : **oui**. Dérogation à ADR-10 écrite dans D-198. Aucun vrai livre en largeur 3 avant 5.3-B et l'étalonnage réel.
2. Lecture finale par `H-harmonie` et `L-lecteur` à la place des neuf du double jury, en `clarte-1` : **oui**. `L-lecteur` conseille, il ne bloque pas seul.
3. 4a.2-B, 4a.1-B et 4a.5 passent **avant** 4b.1-B.
4. Les 16 points du § 7 sont **retenus tels quels** : ils découpent PLAN.md l.28, complété par `CORRECTIONS.md` (citations, schémas, noms d'inspiration, fichiers). A4 part donc maintenant.
5. « Une correction par groupe de trois » = un seul tour, qui peut toucher les trois chapitres, une passe au plus par chapitre.
6. Chapitre 1, hors groupe : `suiteApresJugement` peut rendre `passer-au-groupe` ; l'appelant sans groupe le traite comme `demander`. À écrire en commentaire dans A3 et à tester en 5.3-B.
7. `bilanFinal` : si une clé arrive en double, garder aussi le détail du pire état. Un `reussi` avec un détail vide est permis ; un `echec` ou un `non_fait` sans détail reçoit une phrase par défaut en français simple, jamais une ligne vide.
8. Le défaut 1 du § 3 dans `contexteHarmonie` est corrigé à la relecture de 5.2-B si possible ; sinon en 4b.1-B.
9. Les lots A n'écrivent pas dans `DECISIONS.md` ; une ligne dans `PROGRESS.md` suffit.

## 13. Pièges trouvés aux relectures des parties A (à traiter dans les parties B)

**4b.1-B (groupes et passages)**

- `choisirVague` ne vérifie pas les clés déjà lancées : ne lui passer que des étapes vraiment prêtes.
- `ambigu` se traite comme `demander`.
- La recherche de passage se fait par sous-chaîne (« aub » trouve « l'aube ») et la typographie est normalisée à la française pour toutes les langues.
- Les positions non entières sont acceptées en silence : les valider avant l'appel.
- Tests à ajouter pour `passages.ts` : `deuxCotes.push` sans condition, `dansGroupe.has(couture.vers)`, tri de `texteDesCoutures`, `premiersMots` aplati et non rogné, chapitre en double.

**5.3-B (corrections)**

- Une passe qui s'abstient avec une raison n'écrit pas de version : le tour compte zéro et la boucle ne finit jamais. Compter ce tour, ou s'arrêter.
- Le compte est par chapitre mais le tour est par groupe ou par livre : prendre le tour le plus avancé de tous les chapitres concernés.
- `restauration-boucle-N` et `Z2-hook-premiere-page` ressemblent à des écritures : utiliser `marqueRestauration`, et vérifier que Z2 ne passe pas entre deux tours.
- Après une restauration, comparer `textHash`, pas `version`.

**5.4-B (lecture finale)**

- `schemasNonPlaces` et un livre vide rendent les points 14 et 15 non réussis : c'est à l'appelant de le faire.
- L'avis de `L-lecteur` ne compte qu'au point 12.
- L'état s'écrit `echoue`, jamais `echec`.

**Première tâche qui touche `tribunal.ts` après 5.2-B (4a.2-B)**

- Deux lectures sans ordre, même défaut que le glossaire (D-201) : `artifactTest.findMany({ distinct: ["input"] })` (vers l.2047, l'ordre des cas entre dans la demande et son empreinte) et `bookArtifact.findMany` (vers l.2028). Ajouter `orderBy: [{ createdAt: "asc" }, { id: "asc" }]`, avec un test rouge avant.
