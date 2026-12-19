# Corrections du second contrôle (elles l'emportent)

## 1.1

Corriger les documents périmés du dépôt et prouver que le contrôle GitHub lance vraiment les tests avec base de données et Redis.

- Détail : REPRENDRE.md dit encore « Pas de crédits API », « couverture par OpenAI » et « lot 1 en cours ». Dans docs/chantiers/2026-12-19-PLAN-CLARTE.md, la ligne 329 déconseille les chapitres en parallèle : périmé. .prettierignore exclut docs mais ni avancement/ ni _cover/. Aucun dossier .github. Créer gate.yml avec docker compose (mêmes noms et ports qu'en local), pas avec services:. Le passage échoue si Postgres ou Redis ne répond pas, ou si un test d'intégration est ignoré.

## 2.1, 2.3 et 2.4

Basculer par défaut du compte A au B puis au C, comme Will l'a rappelé, et retirer l'idée d'interdire B et C.

- Détail : Supprimer le champ comptesAutorises et le test « B et C refusés ». Le passage du document moteur qui les demande est annulé. Clés ANTHROPIC_API_KEY, ANTHROPIC_API_KEY_2, ANTHROPIC_API_KEY_3, dans cet ordre.

## 2.3

Reconnaître correctement chaque panne de l'API et ne faire qu'une seule couche de nouvelles tentatives.

- Détail : packages/llm/src/quota.ts traite tout 429 comme un quota et ne connaît ni solde vide, ni 401, 402, 403, ni la limite mensuelle de dépense. api-key.ts n'utilise ni signal d'annulation ni flux et ne traite que stop_reason refusal. retry.ts abandonne l'attente sans annuler l'appel. À faire : classement par statut HTTP, AbortSignal réel, flux, lecture de stop_reason, maxRetries 0 dans le SDK, messages sans clé, trois comptes écartés = livre en pause sans perdre de tentative.

## 2.4 et 3.2

Ne jamais appeler l'API si la dépense réservée n'a pas pu être écrite, et compter aussi les réponses ratées.

- Détail : tolerantJournal (packages/llm/src/gateway.ts) avale les erreurs d'écriture : interdit pour la réserve d'argent. Refus, réponse vide ou coupée sont comptés. Une réserve jamais soldée est comptée comme dépensée. Garder une marge après restauration d'une sauvegarde. Test : coupure après l'appel, restauration, plafond toujours respecté.

## 2.2

Corriger la part Amazon du livre papier : 50 % sous le seuil de prix, 60 % à partir du seuil.

- Détail : packages/fabrication/src/kdp-pricing.ts applique 0,6 partout (rates.print), deux fois dans printRoyalty. Seuils lus le 2026-12-19 sur kdp.amazon.com/en_US/help/topic/G201834330 : 9,99 USD ; 9,99 EUR ; 7,99 GBP ; 13,99 CAD ; 13,99 AUD ; 1000 JPY ; 40 PLN ; 110 SEK. Le prix minimum se calcule par morceaux.

## 1.3, 4a.1, 4a.3, 5.4, 6.6 et 7.1

Empêcher qu'un nom d'auteur d'inspiration sorte dans le livre, et respecter le titre donné par Will.

- Détail : 1.3 : profil « Williams Jullin » et fuite fermée par narrationPourPrompt() dans context.ts. 4a.1 : choix du style au lancement. 4a.3 : analyse d'un titre déjà donné, sans le remplacer (poids 1 à 3). 5.4, 6.6, 7.1 : contrôle bloquant des noms dans le manuscrit, la fiche Amazon et la couverture.

## 5.3 et 5.4

Borner les corrections finales : une liste unique triée, deux tours au plus, le second seulement pour les défauts bloquants.

- Détail : Remplacer la ligne 41 du plan (« on corrige la consigne d'écriture avant de continuer ») par une note propre au livre, ajoutée une seule fois. Test d'arrêt : un relecteur qui trouve toujours un défaut ne provoque jamais un troisième tour.

## 5.1, 5.3, 5.4 et 6.2

Juger chaque schéma avec le texte qu'il illustre, et le rejuger dès que ce texte change.

- Détail : Le juge reçoit le passage et les autres schémas du livre. Trois refus = schéma retiré avec sa balise. Un texte corrigé en 5.4 remet le schéma lié en jugement. Test du livre piégé (5.1) : un chiffre changé dans le texte doit rendre le schéma faux. 5.4 dépend donc de 6.2.

## dépendances de avancement/fiches.json

Corriger l'ordre des tâches pour qu'aucun essai complet ne démarre avant ses pièces.

- Détail : 4b.4 attend 3.2, 3.4, 3.5, 3.6, 3.7, 4a.2, 4a.3, 4b.1, 4b.2, 4b.3. 5.4 attend 5.3 et 6.2. 3.5 attend 1.1 et 2.1. 6.6 attend 2.2 et 4a.1. 1.6 et 3.6 se codent tout de suite et se fusionnent après 1.1. 5.1 : le livre piégé démarre après 1.1, les vrais chapitres ratés arrivent en 5.2. Aucun cycle.

## 1.3, 4a.1, 4b.2, 5.1, 5.5, 6.4, 6.5 et 6.6

Rattacher à une tâche précise les changements retenus qui n'en avaient pas.

- Détail : Mesure sur les études : 1.3. Mythe connu dans le livre piégé : 5.1. Citations comparées à la source : 5.5. Mention Axion-IA.com et nom d'auteur : 4a.1. QR mort bloquant : 6.4. Exclusivité Kindle : 4b.2 et 6.6. Dépôt légal : 6.5. Lignes déjà comptées dans les changements retenus.

## toutes les tâches de code

Donner à chaque tâche sa liste de fichiers, avec un seul codeur à la fois sur les fichiers partagés.

- Détail : Fichiers à écrivain unique : apps/worker/src/context.ts, apps/worker/src/execute.ts, apps/worker/src/commands.ts, packages/shared/src/pipeline/plan.ts, packages/shared/src/schemas/book.ts, gabarits E2 et E3. Ordres imposés : 4a.4, puis 4a.3, puis 4a.2 ; et 3.5, puis 3.4, puis 4b.3.

## 3.7 (nouvelle)

Ajouter un livre simulé complet lancé sur GitHub, sans aucune dépense, avant le premier vrai livre.

- Détail : Après 3.2, 3.4 et 3.5. Passerelle simulée, mêmes tâches GitHub que pour un vrai livre, avec une coupure et une reprise. Rejoué après 4b.1 et avant 8.1.

## 1.5 et 1.7

Coder l'essai avec un texte inventé, et demander l'accord de Will seulement avant le vrai lancement.

- Détail : 1.5 n'attend personne et inclut un chapitre du milieu lu seul. Question avant 1.7 : « D'accord pour mettre dès maintenant les extraits du Second et la clé du compte A dans le dépôt privé ? » Le plan ne prévoyait cet accord qu'à l'étape 3.

## 4b.4 et 8.1

Faire de 4b.4 un simple essai, et lancer un livre neuf en 8.1.

- Détail : Un livre lancé garde son plan archivé : les améliorations des étapes 5 à 7 ne l'atteindraient pas. Cette règle remplace le point C37.

## 1.2 et 7.1

Dire à Will qu'au début il crée et corrige lui-même l'image de couverture dans ChatGPT, et prévoir les deux issues si elle est refusée.

- Détail : Import accepté pendant la pause du livre. En cas de refus : « autre image » ou « fond sans texte, titre posé par l'outil ». Les deux chemins sont testés. L'appel automatique de ChatGPT reste écarté tant que Will ne l'a pas accepté.

## 2.1

Écrire noir sur blanc le contenu de la migration unique de la base.

- Détail : Book.launchBrief, Book.checkpointTrial, Book.trimFormat, type de livre ; dans LlmCall : mode, compte, inputTokens, outputTokens, cacheTokens, costUsd ; dans PipelineRun : maxCostUsd. Un ajout ultérieur reste permis, jamais deux migrations en même temps.

## Écarté

- K19 : table d'état des comptes A, B, C en base. Réfuté : un état en mémoire suffit, comme dans le système déjà en place.
- K10 (en partie) : colonnes séparées pour faits, histoires et défauts. Réfuté : ces données vivent déjà dans StepState.output et dans launchBrief.
- K17 et K24 comme constats séparés : doublons de K1 et de K8.
- Dépendance de 6.2 vers 5.2 : facultative, elle ralentirait sans protéger un livre.
- K23, reprise d'un livre en cours avec un plan nouveau : un livre neuf est plus simple et plus sûr.
- Appel automatique de ChatGPT pour la couverture : écarté tant que Will ne l'a pas accepté.
- K13, K17, K21 et K23 ne sont pas bloquants : ce sont des précisions à mettre dans les tâches.

## Ajout du 19/12/2026 au soir (demande de Will)

- Interrupteur « Parler d'Axion-IA.com » pour chaque livre, éteint par défaut. Il pilote le réglage `brandLevel` qui existe déjà : éteint = `aucune`, « une page à la fin » = mention discrète, « dans tout le livre » = livre de marque. Les tâches 3.3, 3.8 et 4a.1 doivent le poser et le transmettre. Test attendu : éteint = aucune occurrence de la marque dans les pages de marque, les consignes et les fichiers finaux, pied de page et page « du même auteur » compris.
- Tâche 3.8 : écran moderne, une question à la fois, d'après `maquette/ecran.html`. Attendre l'accord de Will sur la maquette. Page locale légère, l'écriture reste sur GitHub.
- Attention : le réglage actuel « mention discrète » autorise aussi 2 mentions dans le texte et une invitation en page 5. Le choix « une page à la fin » promet « rien d'autre » : zéro mention dans les chapitres et pas d'invitation en page 5. À coder et à tester avec l'interrupteur.
- Style : le choix « comme un livre que j'aime » demande le titre ET l'auteur (plusieurs livres portent des titres proches). La question du style est posée au lancement de chaque livre. Quel que soit le style, « facile à lire dès 12 ans » passe avant.
- Console (décision de Will, 19/12 au soir) : menu à GAUCHE, jamais en haut. La tâche 3.8 fait évoluer la console existante `apps/studio` (menu, palette et composants gardés) au lieu de créer un autre écran. Cela annule R13 de `CHANGEMENTS.md` et la partie « Studio gelé » de la tâche 3.6 : le bandeau est retiré de la PR #3.
- À concevoir par Opus avant de coder 3.8 : la console lit aujourd'hui la base locale, alors que les nouveaux livres seront écrits sur GitHub. Un seul endroit doit commander un livre (GitHub) ; la console lance et affiche, sans rien faire tourner de lourd sur le PC. Les anciens livres restent lisibles. Poids 5 à revoir après cette conception.
- Types de livre (remarque de Will, 19/12 au soir) : les livres qu'il aime sont de la non-fiction, pas des romans. Six types à l'écran : histoires et leçons, principes de vie, business direct, changer sa façon de voir, guide pratique, histoire vraie. Remplace « un seul type nouveau » dans `CHANGEMENTS.md`. Relier chacun à un moule existant, n'en créer un que s'il manque (tâche 4a.1).
- Styles prêts à choisir : Williams Jullin, Alex Hormozi, Père riche père pauvre, Comment se faire des amis, L'autoroute du millionnaire, ou un autre livre (titre et auteur). Ces noms ne servent qu'à l'écran de Will : jamais dans les consignes d'écriture ni dans le livre. Réutiliser les profils de `narration.ts`, ajouter ceux qui manquent (4a.3). Le type règle la construction, le style règle le ton.
