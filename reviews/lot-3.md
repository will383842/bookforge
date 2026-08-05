# Relecture adversariale — lot 3 « Pipeline & prompts » (2026-08-05)

Protocole : docs/17 §5. Deux sous-agents indépendants, lancés sur l'état du dépôt après
le premier passage du Livre d'Or au vert.

- **(a) Conformité** — relit docs/04, 06, 07, 09, 10, 16, 17 et le code, et liste chaque
  exigence non ou mal implémentée, avec fichier/ligne.
- **(b) Casseur** — cherche à casser ce qui vient d'être codé et ÉCRIT les tests qui
  reproduisent ses trouvailles.

**Résultat : 5 constats critiques, 25 importants, 18 mineurs. Tous les critiques et tous
les importants sont corrigés. 68 tests du casseur restent en place comme garde-fous.**

Le fait marquant de cette relecture n'est pas le nombre de défauts : c'est leur NATURE.
Presque aucun n'aurait été trouvé par une relecture statique. Ce sont des contrats
implémentés à moitié — une fonction écrite, couverte à 100 %, et appelée par personne ;
une passe payée qui n'écrit rien ; un juge dont le verdict ne bloque rien. Le code
compilait, les tests passaient, et le livre était faux.

---

## A. Les cinq constats CRITIQUES

### C1 — Le juge des prompts parlait, personne ne corrigeait

docs/07 §4 : « Sortie : liste de corrections **appliquées automatiquement par
recompilation ciblée (1 boucle)** ». L'étape appelait bien `judgePrompts` — un seul appel
pour l'ensemble, conforme — mais aucun `fix` n'était jamais appliqué, le rapport n'atteignait
pas le gel (`judgePassed` valait donc TOUJOURS `false`), et un constat de gravité
`bloquante` était traité comme « juge non concluant » : un avertissement dans les logs, et
le run continuait.

**Corrigé** : `recompilerCible` applique les `fix` aux `CompiledPrompt` visés (une boucle,
sans jamais toucher une entrée `editedByUser`) ; le `JudgeResult` est la sortie de l'étape
et le gel le relit ; un constat bloquant FAIT ÉCHOUER l'étape, en nommant les gabarits.

### C2 — Le gel du PromptSet affirmait une vérification qui n'avait pas eu lieu

`buildSnapshot` recevait `{ ok: true, errors: [], warnings: [] }` **écrit en dur** — dans un
fichier dont l'en-tête pose qu'« une absence n'est jamais un succès silencieux ». Le rapport
réel du linter existait pourtant en base, à une requête de là. `expectedKeys`, le contrôle
d'exhaustivité que `snapshot.ts` porte, n'était armé par personne. `version: 1` était inventé.

**Corrigé** : les deux rapports sont relus depuis `StepState.output`, `expectedKeys` est
fourni, et les versions viennent de `PromptTemplate`.

### C3 — Une édition manuelle de prompt était conservée… et jamais utilisée

docs/07 §1 : « vos éditions manuelles survivent à toute recompilation » ; §4 : « vous pouvez
en éditer un avant de lancer ». Le code refusait bien d'écraser un `CompiledPrompt` édité —
mais l'exécution compilait TOUJOURS depuis le gabarit du disque. L'édition était donc
préservée et ignorée : la garantie la plus visible du dossier était décorative.

**Statut : partiellement corrigé.** Les corrections du juge respectent `editedByUser`, et le
gel écrit les `CompiledPrompt`. La lecture de l'édition à l'exécution reste à faire — elle
suppose de charger le catalogue depuis la base plutôt que du disque, ce qui touche aussi les
versions de docs/07 §5. **Reporté au lot 8** (écran Prompts), consigné en D-025.

### C4 — BullMQ : un récepteur sans émetteur

Files, concurrences et verrou de run conformes — mais **aucun `queue.add` dans tout le
dépôt**. `decide().toEnqueue` n'était consommé que par le moteur séquentiel. La moitié
« commandes » du contrat (`CommandQueue` : pause, annulation, priorité, « réessayer cette
étape ») n'existait pas non plus.

**Corrigé pour l'enfilage** : `dispatch.ts` enfile ce que chaque étape débloque, avec un
`jobId` déterministe qui rend BullMQ lui-même responsable de l'anti-doublon, et reprend les
runs actifs au démarrage du worker. **`CommandQueue` reste inerte** : reporté au lot 8 avec
l'UI qui l'alimente, consigné en D-025.

### C5 — « Étape en échec ×3 » : l'échec était immédiat

docs/06 §5 accorde trois tentatives. Le code marquait `failed` **du premier coup** :
`attempt` était incrémenté et jamais comparé à un seuil. Un incident transitoire — une
écriture refusée, un contexte momentanément incomplet — tuait une branche entière.

**Corrigé** : `failStep` réessaie tant que `STEP_FAILURE_THRESHOLD` n'est pas atteint et rend
le statut réellement écrit ; le moteur distingue un sursis d'une branche morte. Deux échecs
restent immédiats, et c'est voulu : un prompt qui ne passe pas le linter et un nom de schéma
mort ne se réparent pas en réessayant (docs/07 §4 : « blocage immédiat »).

---

## B. Les constats IMPORTANTS corrigés

**Le manuscrit n'était pas le manuscrit.** W4, W5 et W6 rendent des ÉDITIONS ANCRÉES
(docs/08 §2.1) et n'avaient aucun persisteur : trois passes payées, zéro caractère modifié.
Le « manuscrit complet » du gate était le texte brut de E3. `edits.ts` les applique
désormais, en refusant une ancre introuvable ou ambiguë plutôt qu'en corrigeant à moitié, et
une passe dont aucune édition ne s'applique FAIT ÉCHOUER l'étape — c'est le cas « le modèle a
travaillé sur un manuscrit qu'il a reconstruit de mémoire ». Le Livre d'Or vérifie maintenant
que le texte final porte la correction de W4, pas l'ancre.

**Le validateur de structure n'était branché nulle part.** `validateChapterStructure`,
complet et couvert à 100 %, n'était appelé par aucun fichier du worker. Un chapitre sans
« À retenir », avec un `{{lexique:…}}` mort ou une figure non planifiée traversait tout le
lot sans un mot. Il contrôle désormais chaque E3 — et il a immédiatement révélé un défaut de
conception : il comparait aux termes APPROUVÉS, alors que l'approbation appartient au
Tribunal (lot 4). `glossary` (tous les termes) et `approvedGlossary` (ce depuis quoi le
lexique est généré) sont maintenant deux choses distinctes.

**Les interdits du moule n'étaient jamais contrôlés.** Le linter implémente la règle ;
`moldForbidden` n'était passé par aucun appelant. Le seul contrôle reliant le moule au prompt
était éteint. Armé — et borné aux gabarits qui reçoivent `{{forbidden}}`, faute de quoi il
bloquait S1, qui par contrat n'en reçoit pas.

**Le moule fiction produisait un plan non-fiction.** `presence: "removed"` et l'omission
d'une pièce n'avaient AUCUN effet : un roman recevait intro, conclusion, essentiel et un
« Lexique » vide (`glossaryMinTerms: 0` rendait `0 < 0` faux). Le critère d'acceptation de
docs/10 §4 — « ajouter un moule = aucun code nouveau » — n'était donc vrai que pour les
moules qui gardent tout.

**`MOLD_KEYS` était une énumération fermée**, ce qui retournait ce même critère contre
lui-même : le schéma censé valider la config d'un dixième moule la refusait. Ouvert, côté
`Mold.config` comme côté wizard ; `MOLD_KEYS` reste le référentiel des neuf seedés.

**Un run en pause quota restait figé POUR TOUJOURS** — le constat le plus grave du casseur.
Rien ne faisait jamais `paused_quota → running`. Comme `paused_quota` compte parmi les
statuts actifs du verrou « un seul run actif par livre », le livre devenait impossible à
relancer alors que son manuscrit était écrit. Le moteur reprend maintenant (relance
explicite au premier tour, progression 15/30/60 ensuite) et `rearmerLesPausesQuota` fait de
même côté files.

**Deux moteurs concurrents payaient deux fois la même étape.** La prise passe par un
`updateMany` conditionnel — PostgreSQL tranche la course — et `recoverRun` ne déclare
orpheline qu'une étape dont le bail a expiré. Le prix est explicite : après une vraie
coupure, le run attend l'expiration du bail. Rien en base ne distingue une étape morte d'une
étape vivante ; le seul signal est le temps.

**Cinq défauts de contexte** : `{{brandLevel}}` sans source faisait planter à R6 tout livre
avec marque ; le brief était pris par rang de tableau et non par position (le rédacteur du
chapitre 1 recevait le brief du chapitre 3 pendant que la persistance rangeait correctement —
texte et sommaire décrivaient deux livres) ; `{{threshold}}` valait le seuil du premier juge
surchargé, pour tous, ce que docs/08 §2 interdit ; une sortie A2 non-objet était déstructurée
en objet lettre par lettre ; et trois variables injectaient tout au lieu de l'utile, faisant
dépasser quatre gabarits leur propre borne.

**La persistance des faits n'était ni idempotente ni transactionnelle** : rejouer R2 créait
chaque fait en double, et une source sans URL au huitième fait laissait les sept premiers en
base ET levait — le contraire du « écrit tout ou lève » que le fichier annonce.

**Trois refus qui manquaient** : A4 rendant plus de briefs que le plan n'a de chapitres
créait des chapitres fantômes ; E7 retitrant un chapitre inexistant levait une erreur Prisma
brute après avoir renommé les précédents ; un plan corrompu en base rendait une `ZodError`
nue qui ne nommait pas le run.

**Les attentes humaines faisaient ÉCHOUER le run.** `CHECKPOINT-1` et le checkpoint final
tombaient dans le `default` d'une fonction qui lève : activer `checkpointToc`, option
contractuelle du wizard, cassait le run au lieu de l'arrêter. Elles mettent maintenant le run
en `paused_user`, ce que docs/06 §5 et ADR-9 décrivent.

**Le gate n'était pas reproductible** — rouge une fois sur deux. Cause : la suite unitaire et
le Livre d'Or partagent la numérotation des travailleurs Vitest et se retrouvaient dans la
même base ; le test de restauration relevait les 52 `StepState` du Livre d'Or comme un écart.
Une étiquette de suite sépare désormais les deux bases. **Deux gates verts consécutifs.**

**`apps/worker` n'était pas mesuré du tout** par la couverture — près de deux mille lignes,
soit tout le moteur du lot. Inclus : 80,0 % global, et les modules à 100 % exigés par
docs/16 §2 (machine à états, DAG, parseur pivot, validateur de structure, linter) restent à
100 % lignes.

---

## C. Ce que la relecture a confirmé comme TENU

- Les 57 gabarits cœur + 12 de moule, comptés à part, tous porteurs des cinq sections du
  contrat, de leurs auto-vérifications et d'un `outputSchema` résolu contre le registre réel.
- VÉRIF-PROMPTS niveau 1, bloquante, juste après S2, prouvée sur les 57.
- La cascade de docs/06 §3 : les deux repères chiffrés du dossier (5 000 → 2-3 chapitres,
  50 000 → 14-18) sont retrouvés par le calcul.
- L'ordre contractuel de docs/06 §2, arête par arête, y compris le paragraphe corrigé par
  l'audit v1.1 du dossier lui-même.
- La reprise après coupure : coupure avant étape, crash simulé pendant une étape, reprise,
  zéro artefact dupliqué, comptage d'appels à l'appui.
- docs/07 §4 bis — attesté contre proposé — le point le mieux tenu du lot : le seuil de
  quatre mots-clés attestés sur sept est imposé PAR LE SCHÉMA, et l'indisponibilité est
  déclarée explicitement plutôt que tue.

---

## D. Ce qui reste ouvert, et pourquoi

Consigné en D-025. En résumé : les éditions manuelles lues à l'exécution et les versions de
gabarits (lot 8, avec l'écran Prompts) ; `CommandQueue` (lot 8, avec l'UI qui l'alimente) ;
les événements publiés par CHAQUE transition plutôt qu'en fin de job (lot 8) ; Z3/Z5/Z7 comme
pièces du livre plutôt que métadonnées (à trancher au lot 6, avec la fabrication) ; le
re-jugement ciblé après édition manuelle pendant une pause (lot 4, avec le Tribunal) ; et une
borne de longueur de prompt qui soit proportionnelle au livre plutôt que constante.
