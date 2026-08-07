# Relecture adversariale — lot 10 (audit FINAL du produit, docs/17 §5)

Commit audité : `621d069`. Ce n'est pas la relecture d'un lot mais celle du produit entier,
à la veille du retour à l'humain (docs/17 §6).

**Périmètre réellement couvert, et ce qui ne l'a pas été.** Deux relecteurs étaient prévus.
Le **Casseur** a mené son audit en entier. Le relecteur **Conformité** — celui qui relit les
dix-neuf documents contre le code — a été interrompu par une limite d'usage hebdomadaire
avant d'avoir produit son rapport. Une partie de son travail a été reprise à la main par
l'orchestrateur (les défauts de câblage ci-dessous en viennent), mais **la relecture
document par document des docs 01 à 19 n'a pas eu lieu**. C'est le trou le plus important de
cet audit, et il est nommé ici plutôt que comblé par une formule : personne n'a vérifié
exhaustivement que chaque exigence des documents est tenue. Le registre `docs/DETTE.md`,
lui, a bien été établi sur 76 points vérifiés dans le code.

---

## Ce que le Casseur a trouvé — 16 tests écrits, 16 rouges vérifiés

### CRITIQUE — corrigé

**C1. Le quota pendant une passe de réécriture brûlait une tentative au lieu de mettre le run
en pause.** `appliquerPasse` (`tribunal.ts`) enveloppait TOUT échec de passerelle dans
`LLM_OUTPUT_INVALID`, quota compris. C'était le dernier appel LLM du dépôt à ne pas faire la
distinction : le banc d'essai la fait, les visuels la font, les verdicts la font. Les passes
W1/W2/W3 partent pourtant jusqu'à trois fois par chapitre et par boucle. `executeStep` ne
reconnaît que `LLM_QUOTA_REACHED` : l'étape gardait son bail vingt minutes, la tentative
était consommée, le run n'était pas mis en pause — et trois fenêtres Max fermées d'affilée
condamnaient le chapitre, pour une ressource qui revenait toute seule.

Aggravant relevé par le Casseur, et il compte : ce chemin n'était exercé par **aucun** test.
`tribunal.casseur.test.ts` choisit délibérément un texte assez lisible pour qu'aucun W3 ne se
déclenche, et affirme même `callCount("W3") === 0`. Les passes de réécriture étaient
branchées au pipeline et jamais testées branchées.

**C2. `sourcePath` n'était confiné nulle part : un chemin venu de la base faisait entrer un
fichier arbitraire dans le dossier qu'on téléverse chez Amazon.** La destination de chaque
copie était doublement gardée ; l'origine ne l'était pas du tout. Or ces chemins sortent de
`Export.filePath`, une colonne libre. Un chemin pointant ailleurs — une clé sous `secrets/`,
un fichier personnel — était copié dans `kit-kdp/` sous le nom `livre.epub`, dans le seul
dossier que le README invite explicitement à téléverser. Rien ne le signalait : pour le
README, c'était l'EPUB.

Correction : `sourceRoot` est un champ **requis** de l'entrée du kit, et chaque `sourcePath`
est confiné dedans. Requis et non optionnel — un défaut « pas de racine, donc pas de
contrôle » aurait reconduit le trou en le rendant invisible. Le compilateur a nommé les deux
appelants qui devaient trancher.

**C3. Le kit imprimait la devise STOCKÉE à côté d'une redevance RECALCULÉE sur une autre
devise.** Un `{ marketplace: "fr", currency: "USD" }` produisait dans le document prêt à
coller : « 9,99 USD | 6,83 USD » sur une ligne `fr`. L'utilisateur saisit 9,99 dans le champ
euros d'amazon.fr en croyant lire du dollar, et lit une marge libellée dans une monnaie qui
ne lui sera jamais versée. Le kit refusait une redevance périmée d'un demi-centime et
laissait passer une devise entière.

Correction en deux temps : la table `marché → devise` est REMONTÉE dans `@bookforge/shared`
(elle vivait dans `@bookforge/fabrication`, que le schéma ne peut pas importer — d'où le
`z.string().min(1)` d'origine), et `verifyPrices` rend désormais la devise du calcul, pas
celle du stockage.

### IMPORTANT — corrigé

**I1. `co.uk` était facturé au barème EUROS et étiqueté GBP.** `printRoyalty` rendait
`{ currency: "GBP", printingCost: 3.15 }` où 3,15 est un montant en euros, et une redevance
valant `0,6 × prix£ − coût€`. Additionner deux devises ne donne pas un nombre légèrement
faux : il ne veut rien dire, et c'est celui sur lequel l'utilisateur aurait fixé son prix.
La table ne portant aucun barème britannique, il n'existe **aucune valeur juste à rendre** :
le broché `co.uk` est désormais REFUSÉ, avec le message qui dit pourquoi. Dire « je ne sais
pas » vaut mieux qu'un chiffre inventé sur une zone argent.

**I2. La progression 15 / 30 / 60 minutes de docs/06 §5 ne se produisait JAMAIS.**
`rearmerLesPausesQuota` lisait `costTokens.totals.quotaPauses` pour choisir l'attente ;
**aucun module de production n'écrivait jamais ce compteur**. Il valait `0` à vie, et
l'attente était toujours de quinze minutes : contre une fenêtre fermée cinq heures, vingt
réveils et vingt appels refusés au lieu de trois. La passerelle tenait bien un compteur, mais
en mémoire et par instance — deux progressions, dont celle qui décide du réveil était morte.

Le compteur s'incrémente maintenant au RÉVEIL, et seulement après un enfilage réussi. Deux
choix qui se justifient l'un l'autre : il compte les attentes déjà SUBIES (l'incrémenter à la
mise en pause aurait fait durer la première attente trente minutes au lieu de quinze), et un
réveil avorté faute de Redis n'est pas une pause de quota qui s'achève — il serait absurde de
faire payer à une panne d'infrastructure un cran de la progression du quota.

**I3. Deux étapes tombant sur le quota en même temps faisaient échouer le job.** La file
`render` tourne à quatre en parallèle ; la seconde demandait `paused_quota → paused_quota`,
transition illégale, et l'exception sortait du gestionnaire BullMQ : le job partait en échec
alors que le run venait d'être correctement mis en pause. Une tentative consommée pour avoir
réussi.

La correction ne consiste PAS à assouplir la machine à états — l'interdiction est juste, elle
empêche de réécrire une raison de pause déjà donnée. Elle consiste à ne demander la pause que
si le run est encore en cours : une garde qui existait déjà, écrite à la main dans
`drive.ts`, et qui manquait dans `main.ts`. Elle est désormais nommée
(`mettreEnPauseSiEnCours`) et partagée par les deux.

**I5 / I6 / I7. Le document « prêt à coller » était forgeable, et la table n'avait pas de
plancher.** Deux prix pour le même marché s'affichaient sans dire lequel vaut. Un titre
contenant `\n\n## Auteur\n\n…` ajoutait une seconde section « Auteur » dans un document dont
la consigne est « copiez-collez, ne reformulez pas ». Un `U+0000` traversait. Un titre de
10 000 signes était écrit intégralement, sans un mot sur la coupe à 200 caractères de KDP.
Une description contenant trois accents graves refermait le bloc au milieu : l'utilisateur
qui sélectionne « le bloc » ne collait qu'une PARTIE de sa description. Et `ebookRoyalty(0,01)`
rendait 0,00 alors qu'Amazon refuse de publier sous 0,99.

Tous corrigés à la frontière : les champs KDP sont bornés et refusent les caractères de
contrôle, la clôture du bloc de code s'allonge d'un accent grave de plus que la plus longue
suite du contenu, l'unicité des marchés est vérifiée, et le plancher de 0,99 est dans le
schéma comme dans la table.

### IMPORTANT — daté, non corrigé

**I4. Tout le calcul de redevance du BROCHÉ est du code mort.** `printingCost`, `printRoyalty`
et `royaltyGrid` ne sont appelés par aucun module de production. Le kit contient pourtant
`interieur-print.pdf` et un README dont l'étape 5 est « Le broché ». Sous le prix plancher
(impression ÷ 0,60), KDP refuse le prix — ou l'accepte à marge nulle. C'est le seul chiffre
d'argent que l'utilisateur ne peut pas deviner, le module qui sait le calculer existe, et il
n'est pas branché.

Le brancher demande une donnée que le kit n'a pas : le nombre de pages du PDF. Ce n'est donc
pas une retouche, et le lot 10 le DATE plutôt que de le bâcler sur une zone argent. Le test
qui l'accompagne fixe l'état RÉEL — il vérifie que le README ne parle pas de prix plancher —
et tombera le jour où la dette sera payée. C'est délibéré : voir ci-dessous.

**Corollaire à ne pas manquer** : le seuil de couverture 100 % armé sur `kdp-pricing.ts`
protège du code que le produit n'exécute jamais. La couverture est vraie ; la garantie
qu'elle suggère ne l'est pas.

---

## La trouvaille de fond : cinq tests d'ARGENT qui bloquaient leur propre correction

C'est le résultat le plus important de cet audit, et il ne porte sur aucune ligne de code de
production.

`schemas/fabrication.test.ts` et `kdp-pricing.casseur.test.ts` contenaient **cinq tests qui
certifiaient la forme du DÉFAUT**, tous sur l'argent, tous datés « à combler au lot 6 », tous
encore verts au lot 10 :

| Ce que le test verrouillait                     | Conséquence                               |
| ----------------------------------------------- | ----------------------------------------- |
| `currency: "bitcoin"` valide                    | racine directe de C3                      |
| `listPrice: 9.999`, `2.98765` valides           | écart entre le prix saisi et le versement |
| 49,99 € annoncé à 70 % valide                   | 34,99 € promis, 17,50 € versés            |
| `netRoyalty: 1000` sur un livre à 9,99 € valide | un chiffre qui ne se discute pas          |
| deux prix pour amazon.fr valides                | racine directe de I5                      |
| `ebookRoyalty(0,01) === 0` « documenté »        | racine directe de I7                      |

Ce ne sont pas des constats inertes : ce sont des **cliquets à l'envers**. Le jour où
quelqu'un ajoute l'enum des devises, le `.multipleOf(0.01)`, le `superRefine` reliant le taux
au prix ou l'unicité des marchés — c'est-à-dire exactement les corrections que leurs propres
commentaires réclamaient — la suite passe au rouge, le gate bloque, et la correction ne peut
pas être faite sans les réécrire. Quatre lots plus tard, les lacunes étaient encore dans le
produit.

C'est le mécanisme précis qui a laissé le Livre d'Or mentir six lots sur `testedModels`
(D-036 §11), appliqué ici à la seule zone que CLAUDE.md place sous test obligatoire.

**La règle qui en sort, et qu'il faut retenir : un défaut se note dans `DECISIONS.md` ou dans
`docs/DETTE.md`, jamais dans un `expect` qui affirme que le produit va mal.** Un test qui
verrouille un COMPORTEMENT de production défectueux est un piège. Un test qui verrouille une
ABSENCE — comme celui de I4 ci-dessus, dont le titre commence par « DETTE OUVERTE » et dont le
commentaire dit qu'il doit tomber le jour de la correction — n'en est pas un : il ne peut
empêcher aucune correction, seulement rappeler qu'elle n'a pas été faite.

---

## Le défaut que le gate a trouvé lui-même

`startCommandConsumer.close()` posait un drapeau et effaçait sa minuterie, puis rendait la
main. Un tour de file **déjà parti** continuait pourtant : il relevait des commandes posées
APRÈS la fermeture et les exécutait, sur un worker que l'utilisateur croyait arrêté. Et comme
`main.ts` enchaîne sur `prisma.$disconnect()`, ce tour finissait ses requêtes sur un client
fermé — une erreur au moment le plus déroutant, l'extinction.

Ce qui mérite d'être noté est la façon dont il s'est révélé. Le test qui le surveille est
tombé **trois fois** sur des exécutions complètes du gate, et passait en isolation à chaque
fois. La lecture facile était « test instable, machine chargée » — c'est d'ailleurs ce qui a
été écrit une première fois dans D-036 §12. La lecture juste était que la course EXISTE et
n'apparaît que lorsque le tour en vol dure plus longtemps que d'habitude. `close()` attend
désormais le tour en cours, et la boucle ne prend plus de nouvelle commande après une demande
d'arrêt — sans jamais interrompre une commande déjà prise, qui est `processing` en base.

Un test qui échoue sous charge et passe seul n'est pas forcément un test à réparer.

---

## Ce qui TIENT — la partie la plus utile du rapport

Tous ces angles ont été attaqués sur le code, pas supposés.

- **Les chemins** (`paths.ts`). `assertSafeSegment` valide ET rend le segment trimmé, donc
  aucun écart entre ce qui est vérifié et ce qui est joint. Séparateurs, `..`, octet nul,
  chemin absolu : tous refusés. La collision de casse NTFS/APFS est fermée. Un trou théorique
  subsiste sur les segments à point final, mais `versionLabel` est GÉNÉRÉ, jamais saisi : le
  trou est fermé par la génération, pas par la validation — il rouvrira le jour où un libellé
  d'édition deviendra saisissable.
- **Les noms de fichiers du kit.** Refusés à la frontière zod avant le premier octet écrit,
  puis re-refusés à la composition. Le titre du livre n'entre jamais dans un nom de fichier.
- **Le verrou « un seul run actif par livre ».** Index unique PARTIEL en SQL, pas une lecture
  applicative. Le TOCTOU est réel et assumé : c'est la base qui tranche par `P2002`, et le
  test de création parallèle le prouve. Aucun chemin vers deux runs actifs n'a été trouvé.
- **La prise de commande et le vol d'étape.** Un seul `UPDATE … FOR UPDATE SKIP LOCKED` avec
  le statut attendu dans le `WHERE`. Deux workers repartent avec deux lignes différentes.
- **La restauration.** `--single-transaction` + `ON_ERROR_STOP` : un dump tronqué laisse la
  base INCHANGÉE. Empreintes vérifiées avant restauration, décompression dans un `mkdtemp`
  effacé en `finally`.
- **La concurrence de sauvegarde.** `mkdir` non-recursive comme verrou et `writeFile` en `wx`
  pour le jeton de journée sont les bons primitifs, correctement employés.
- **Les secrets sur Windows.** Le faux positif évident — `mode & 0o077` appliqué à des modes
  Windows — est évité : le lecteur rend `undefined` hors POSIX, et la règle n'est définie
  qu'une fois.
- **La détection de quota elle-même.** `429` ancré par `\b`, dates de reprise incohérentes
  ignorées, compteur corrompu ramené à l'attente la plus COURTE, quota exclu des retries
  réseau. La reprise du Tribunal est idempotente par JUGE et non par boucle : une salve coupée
  est complétée sans rien repayer. C'est ce qui rend C1 d'autant plus visible — tout le chemin
  de quota avait été durci, sauf une fonction.

---

## Reste ouvert à la clôture du lot 10

1. **La relecture Conformité des docs 01 à 19 n'a pas eu lieu** (limite d'usage). C'est le
   premier travail à reprendre.
2. **I4** — le prix plancher du broché, daté dans `docs/DETTE.md`.
3. Les points MINEURS du Casseur : absence de borne haute de pages dans `kdp-specs.ts`
   (non atteignable aujourd'hui, `TARGET_WORDS_MAX` plafonne vers 300 pages) ; `restoreBackup`
   ne rétablit pas les fichiers si l'extraction échoue APRÈS le commit de la base (le message
   est honnête, l'état ne l'est pas) ; une commande dépassant cinq minutes peut être reprise
   et jouée deux fois ; `ACTIVE_RUN_STATUSES` réécrit en dur dans une action du Studio.
4. Le mode réel (`claude-max`, `api-key`) n'a **jamais été exécuté** : les SDK ne sont pas
   installés. Voir BLOCKED B-002 et docs/17 §6.
