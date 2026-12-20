# 06 — Pipeline éditorial : machine à états, jobs, reprise

## 1. La machine à états (source de vérité : `StepState`)

Un `PipelineRun` est un DAG d'étapes déclaré par un **plan de run** généré au lancement à partir du moule + des options du livre. Chaque étape :

```
pending ──► running ──► done
               │
               ├──► failed  (après 3 tentatives ; n'arrête que sa branche)
               └──► pending (reprise après pause quota / redémarrage machine)
Run : running ──► paused_quota | paused_user ──► running ──► completed | failed | cancelled
```

Exception `done → pending` : refuser le sommaire, la promesse (à CHECKPOINT-1) ou le début (à CHECKPOINT-DEBUT) remet en attente, dans le MÊME run et une seule transaction, les étapes concernées (`rejouerEtapes`), même `done`, `failed` ou `skipped` ; leurs réponses déjà payées sont neutralisées, et une étape remise en attente ne part pas tant qu'un ancêtre attend, tourne, est `failed` ou `skipped`. Aucune étape `running` ne peut être remise en attente (le refus est alors rejeté, rien n'est changé).

Règles : une étape ne démarre que si ses dépendances sont `done` ; toute étape est idempotente par `inputHash` (doc 04) ; le worker qui redémarre remet les `running` orphelins en `pending` puis reprend le DAG — c'est le test de robustesse n°1 (doc 16).

## 2. Le DAG type (génération complète, moule non-fiction)

```
S1 carte-identité → S2 compilation des 57 prompts → VÉRIF-PROMPTS (doc 07 §4)
  → S3 étude marché ∥ S4 positionnement ∥ S6 mécaniques best-seller
  → S5 contrat de lecture
  → R1..R5 recherche (web via passerelle) [∥ R6 corpus marque si brand]
  → A1×3 architectures candidates (UN gabarit A1 paramétré par {{philosophie}}, exécuté 3 fois
     — le comptage des 57 gabarits n'est pas affecté) → A2 juge → A3 bible → A4 briefs → A5 plan visuels
  → E1 voix-auteur (compile persona + profil de narration en instructions d'écriture opérationnelles,
     injectées dans tous les prompts d'écriture/réécriture suivants)
  → [CHECKPOINT-1 optionnel : validation humaine du sommaire+bible — désactivé par défaut (doc 10)]
  → pour chaque chapitre i (SÉQUENTIEL) :
        E2 ouverture → E3 rédaction → E4 résumé continuité
        → boucle qualité : [juges du chapitre en ∥] → si échec : W1/W2/W3 ciblées → re-juges (max 3)
        → [CHECKPOINT-DEBUT optionnel, après le chapitre 1 seulement (accord « début », `checkpointTrial`) :
           validation humaine du début ; les gabarits de moule du chapitre 1 et le chapitre 2 l'attendent ;
           absent du plan par défaut]
  → E7 titres ∥ E8 tension narrative ∥ E10 phrases-choc (passes globales)
  → E5 introduction → E6 conclusion → E0 préambule → E9 essentiel
  → LEXIQUE (généré depuis GlossaryEntry approuvées) → juges sur les nouvelles pièces
  → buzz Z1-Z8 (le résumé/4e de couv Z3, la bio Z7 et les citations Z5 ENTRENT dans le livre)
  → W4 harmonisation → W5 vérif faits → W6 typographie   (sur le manuscrit COMPLET assemblé)
  → re-jugement sur diff (N.5) → double jury final + J17 fluidité sur toutes les coutures
     (la version exacte qui part en fabrication) → [contrôle marque si toggle ≠ livre de marque]
  → visuels (doc 11) ∥ couverture ∥ [banc d'essai si moule artefact]
  → contrôle plagiat (N.15) → fabrication FR (doc 13) → kit KDP (métadonnées, prix, déclaration IA)
     + paquet web (doc 13 §3 bis)
  → U1 adaptation orale + U5 lexique de prononciation (texte audio-ready archivé — synthèse en V1.1)
  → traduction EN (doc 12) → Tribunal EN → fabrication EN
  → CHECKPOINT FINAL humain (bloquant, ADR-9) → ready
```

Ordre contractuel à retenir : TOUTES les pièces du livre (préambule, intro, conclusion, essentiel, lexique, résumé, bio, citations) existent AVANT les passes globales W4-W6, qui précèdent le double jury, qui précède la fabrication — rien de ce qui figure dans le livre n'échappe au jugement final, et la fabrication n'attend jamais un élément non produit.

Le moule fiction remplace la branche écriture/juges par sa variante (annexe 99, PARTIE M). Les runs de mise à jour (doc 15) génèrent des DAG partiels.

## 3. Longueur, chapitres et sommaire VARIABLES (exigence utilisateur)

- `targetWords` est un réglage par livre, **5 000 → 50 000 mots** (slider + saisie libre dans le wizard, défaut 25 000, bornes configurables).
- Le nombre de chapitres n'est PAS fixe : l'architecte (A1/A2) le calcule depuis `targetWords` et le moule — table indicative dans `MoldConfig` (ex. essai : ~2 200-3 000 mots/chapitre → 5 000 mots = 2-3 chapitres compacts ; 50 000 = 14-18). Vous pouvez FORCER un nombre de chapitres dans le wizard (mode avancé) ; l'architecte s'y plie et adapte la densité.
- Tout s'adapte en cascade : sommaire, briefs (mots cibles par chapitre), nombre de visuels (ratio ~1/1 200 mots, borné par moule), profondeur du lexique, longueur de l'Essentiel, seuils du Juge Structure (équilibre des chapitres ±20 %).
- Garde-fous : < 8 000 mots → l'UI signale « format court : sera présenté comme guide compact/essai bref » ; > 40 000 → avertissement durée/quota. Le compteur de mots réel est suivi par chapitre et le Juge Structure bloque si l'écart au contrat dépasse ±15 % du total.

## 4. Orchestration BullMQ

- Files : `llm` (concurrence 1-2 — doc 05), `render` (schémas/graphiques/PDF, concurrence 4), `fabrication` (1), `commands` (UI). Les juges d'un même chapitre sont des jobs `llm` distincts mais la file les sérialise — le parallélisme logique du DAG reste correct, le débit est celui du quota.
- Chaque job = exécution d'UNE étape `StepState` ; le job lit tout depuis la base, écrit tout en base/disque, publie un événement de progression. Aucun état en mémoire entre jobs.
- Verrou de run : un seul run actif par livre (contrainte en base) ; les commandes UI sur un livre en cours passent par `CommandQueue` (pause, annulation, priorité).

## 5. Reprise et pauses — comportements contractuels (testés, doc 16)

| Situation | Comportement exigé |
|---|---|
| Quota Max atteint | run → `paused_quota`, reprise auto (15/30/60 min), UI affiche l'heure estimée |
| Machine éteinte/crash | au redémarrage : `running`→`pending`, le DAG reprend exactement où il était, zéro artefact dupliqué |
| Étape en échec ×3 | branche marquée `failed`, le reste continue si indépendant, alerte UI avec bouton « réessayer cette étape » |
| Pause utilisateur | fin propre de l'étape en cours puis gel ; reprise au clic |
| Édition manuelle d'un chapitre pendant pause | nouvelle `ChapterVersion` `producedBy:"user"` ; à la reprise, re-jugement ciblé du chapitre modifié |

## 6. Événements et suivi

Chaque transition publie `{runId, stepKey, status, progress, message}` → websocket → timeline UI (doc 14). `progress` global = étapes done pondérées par coût estimé, pour une barre honnête (pas de « 99 % » qui dure une heure).
