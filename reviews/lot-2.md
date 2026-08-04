# Relecture adversariale — Lot 2 (Passerelle LLM)

Procédure : docs/17 §5. Un agent **Conformité** (relit docs/05 et liste les exigences non ou
mal implémentées) et un agent **Casseur** (cherche à casser, écrit les tests qui reproduisent).
Spec : docs/05 §1-§6, ADR-2/7/8/10, docs/02 §2, docs/06 §5, docs/19 R1-R2, docs/16 §1.

Particularité de ce lot : les deux agents ont travaillé **pendant** que je corrigeais, si
bien que le Casseur a vu disparaître sous ses yeux deux défauts qu'il venait de reproduire.
Il les a documentés quand même — c'est la bonne conduite, et ça a permis de vérifier que les
correctifs tenaient sous ses propres sondes.

---

## (a) Rapport CONFORMITÉ

### Conforme, vérifié

Interface `LlmGateway` fidèle à docs/05 §1 ; session éphémère et system prompt minimal ;
relance de schéma bornée à deux passages avec citation des champs fautifs ; journalisation
avant retour, succès comme échec ; appels hors-run acceptés et journalisés ; quotas avec
progression 15/30/60, remise à zéro et priorité à l'heure annoncée ; plafond de concurrence
non franchissable ; retries exponentiels sans sommeil après la dernière tentative ; minuteur
toujours nettoyé ; mapping intention → modèle centralisé avec repli déclaré ; ADR-2 respecté
(Claude Agent SDK en production, SDK API confiné au repli ADR-10) ; docs/02 §2 respecté
(aucun accès base direct).

### CRITIQUE — corrigés

**C-1. `attachments` déclaré mais jamais transmis.** Le gate exige nommément le « support
attachments images ». Le champ existait dans le type et aucun transport ne le lisait : un
juge multimodal J11 aurait reçu son appel **sans son image**, sans la moindre erreur.
→ **Corrigé** dans les deux transports. Côté Claude Max, cela impose le **mode flux** : la
documentation du SDK est explicite, le mode « message unique » ne supporte pas les images.

**C-2. La passerelle de production lisait un champ qui n'existe pas, et n'avait aucun test.**
Le message final du SDK porte son texte dans `result` ; le code lisait `text`. Chaque appel
réel serait donc tombé dans « aucun texte rendu ». Trois facteurs rendaient le défaut
invisible : le SDK n'est pas installé, **la déclaration de types est écrite par le projet
lui-même** (elle validait donc la lecture erronée), et `smoke --real` ne tourne jamais en CI.
→ **Corrigé** (lecture de `result`, tolérance à `text`) et surtout **`claude-max.test.ts`
créé** : le seul chemin ADR-2 du projet n'avait aucun test, alors que tous les autres
modules en avaient.

**C-3. `packages/llm/fixtures/` n'existait pas et le mode RECORD n'était câblé à rien.**
Le message d'erreur du mock désignait un dossier inexistant, et `RecordingTransport`
n'était activable par aucun chemin.
→ **Corrigé** : dossier créé avec son README et une fixture de démonstration, chargeur
`loadFixtures()` branché par défaut sur le mock, RECORD activable par
`BOOKFORGE_LLM_RECORD` et câblé dans `createClaudeMaxGateway`.

### IMPORTANT — corrigés

- **Budget par étape faux dans les deux cas qui coûtent du quota** : `approxTokens` était
  **écrasé** au lieu d'être additionné (une relance de schéma = deux appels payés, un seul
  compté) et **absent des échecs** (un appel payé puis raté était journalisé à consommation
  nulle). Le modèle de coût du wizard aurait sous-évalué précisément les appels les plus
  chers. → Corrigé.
- **La « file UNIQUE » n'était pas unique** : une file par instance de passerelle. Dès le
  lot 3, worker et éditeur interactif coexistent — deux files, donc une concurrence réelle
  de 2 sans que le plafond s'en aperçoive, c'est-à-dire un contournement de quota par
  construction (ADR-10). → Corrigé par `getSharedQueue()`.
- **Dépendance `@bookforge/db` déclarée et inutilisée** dans `packages/llm` : exactement la
  porte que la frontière docs/02 §2 interdit, ouverte sans garde-fou. → Retirée.
- **`--real` absent de l'aide** alors que le gate exige qu'il soit documenté ; en-tête du
  CLI se contredisant sur `smoke`. → Corrigés.
- **Règle « un `stepKey` qui échoue 3 fois → `failed` » sans porteur** : elle appartient à
  la machine à états (docs/06 §5, lot 3), mais ce report n'était écrit nulle part. → Inscrit
  dans le code (`STEP_FAILURE_THRESHOLD`) et en D-021.

---

## (b) Rapport CASSEUR

### CRITIQUE — corrigés

**A-1. Une panne du journal transformait un appel RÉUSSI, déjà payé, en exception.**
`await this.#journal(...)` n'était protégé par rien. Le pire cas n'est pas la ligne perdue :
c'est un `quota_exhausted` correctement détecté puis **effacé** par l'échec d'écriture — la
machine à états ne passerait jamais en `paused_quota`, l'appelant relancerait, et on
obtiendrait martèlement (ADR-10) et double paiement (docs/19 R1).
Ironie relevée par l'agent : `tolerantJournal` existait, avec un commentaire citant
docs/19 R1… et n'était appelé nulle part.
→ **Corrigé** : le journal est désormais toujours enveloppé, et `runSmoke` ne parie plus
sur l'absence d'exception.

**A-2. Mon propre correctif précédent faisait payer deux appels pour rien.** En comblant le
point I-2 du rapport Conformité (« la passerelle exige les sources »), j'avais rendu
obligatoire un tableau `sources` non vide dès qu'un appel utilise la recherche web —
**indépendamment du schéma déclaré**. Un prompt dont le schéma ne prévoit pas `sources`, a
fortiori s'il est `.strict()`, était condamné : passe 1 rejetée, relance, passe 2 rejetée,
deux appels réellement payés pour zéro résultat, à chaque exécution. Avec 57 schémas au
lot 3, un seul oubli aurait doublé le coût de chaque étape de recherche.
→ **Corrigé** : l'exigence ne s'applique que si le schéma déclare `sources`. Que les schémas
de R1-R5/S3/N.1 le déclarent est un contrôle de **rédaction** des prompts (docs/07,
VÉRIF-PROMPTS), pas une sanction payante à l'exécution.

### IMPORTANT — corrigés

- **`parseResetHint` sans plafond** : `resets at 2027` mettait le run en pause **cinq mois**,
  `resets at 9999` pour huit mille ans. Le plafond de 60 min de `quotaDelayMs` était
  soigneusement justifié… puis contourné par ce chemin. → Plafonné à sept jours (la plus
  longue fenêtre réelle, limite hebdomadaire) ; au-delà, on retombe sur la progression.
- **Faux positif quota sur la sous-chaîne `429`** : `req_0114293ab` ou `502 Bad Gateway 4290`
  suffisaient à faire passer une panne réseau de deux secondes pour une limite
  d'abonnement — 15 minutes de pause et une raison fausse à l'écran. → Motif ancré `\b429\b`.
- **`extractJson` échouait sur une sortie commentée** : « première `{` … dernière `}` » ne
  survit pas à une accolade traînante (« Remarque : { voir plus haut } »), pourtant fréquente.
  Une relance payée pour un JSON parfaitement exploitable. → Balayage d'accolades
  équilibrées respectant les chaînes. `extractJson(undefined)` levait de surcroît un
  `TypeError`, démentant la garantie annoncée. → Corrigé.
- **`bypassPermissions` sans `allowDangerouslySkipPermissions`** : le SDK l'exige
  (« Required when using permissionMode: 'bypassPermissions' »). Sans lui, **aucun appel
  réel ne démarre** — faux vert structurel, puisque `--real` ne tourne jamais en CI.
  → Ajouté, après vérification directe de la documentation.
- **Et surtout : `allowedTools` ne restreint RIEN.** Vérifié mot pour mot dans la doc du
  SDK — « does NOT restrict Claude to only these tools ; unlisted tools fall through to
  `permissionMode` ». Mon raisonnement d'origine était donc faux : sous `bypassPermissions`,
  `Read`, `Write` et `Bash` étaient auto-approuvés. → `disallowedTools` explicite et étendu
  (14 outils), `settingSources: []`. C'est une **denylist**, donc une liste à tenir : toute
  nouvelle primitive du SDK sera autorisée par défaut. Inscrit en dette (D-021).

### MINEURS — corrigés

`schemaErrorOnce` ne s'appliquait pas « une fois » mais à chaque `run()` (test sur la
correction au lieu du compteur d'appels) ; `anonymise` laissait passer jetons GitHub, JWT,
`Bearer`, adresses IP et tout chemin Windows hors `C:\Users\` ; `quotaDelayMs(Infinity)`
rendait le délai le plus COURT.

### Ce qui a résisté

`LlmQueue` sous 100 tâches mêlées (ordre correct, `pending` exact, tâche jetant de façon
synchrone rejetée proprement, créneau libéré, bornes robustes) ; `withRetry` (exactement
deux sommeils pour trois tentatives) ; `withTimeout` (aucun minuteur pendu) ; `#quotaStreak`
sous appels parallèles ; relance de schéma bornée sur tous les chemins ; `fixtureFileName`
(aucune évasion de dossier) ; déterminisme du mock entre instances.

### Différé, consigné

**Aucune annulation propagée au transport** : `withTimeout` abandonne l'attente mais
n'interrompt pas la session Claude, qui continue de consommer du quota pendant que le
pipeline considère l'appel perdu. Le SDK expose `interrupt()` sur l'objet `Query` ;
le brancher demande de tenir la référence de la session. → D-021, à traiter au lot 3 avec
la machine à états, qui est le porteur naturel de l'annulation.

---

## Verdict

**2 défauts CRITIQUES de conformité, 2 CRITIQUES de robustesse et 12 IMPORTANTS corrigés
avant commit.** Deux enseignements qui dépassent ce lot :

1. **Un type que personne ne lit ment.** `attachments` était déclaré, documenté, et
   parfaitement inerte. Le gate le demandait ; seule une recherche d'usage l'a montré.
2. **Une déclaration de types écrite par nous-mêmes ne prouve rien.** `claude-agent-sdk.d.ts`
   validait une lecture erronée du SDK : le typage confirmait ce que le code croyait, pas ce
   que la bibliothèque fait. La seule parade a été d'aller lire la documentation officielle
   — ce qui a aussi révélé que `allowedTools` ne restreignait rien.

Gate après corrections : **VERT** — 611 tests, 1 ignoré, couverture 89,6 %, 73 s.
`bookforge smoke` (mock) opérationnel ; `smoke --real` reste **à exécuter une fois** avant
de considérer le chemin ADR-2 comme prouvé (D-021).
