# 15 — Mises à jour et éditions

Exigence : « si on veut générer des mises à jour, que ce soit facilement faisable ». Réponse : les éditions sont un objet de première classe (doc 04), et toute mise à jour est un **run partiel** du même pipeline — même machine à états, même Tribunal, même fabrication.

## 1. Types de mises à jour (menu « Mettre à jour » d'un livre)

| Type (`PipelineRun.kind`) | Ce qui tourne | Cas d'usage |
|---|---|---|
| `update-chapter` | réécriture ciblée (chapitres choisis + consigne libre) → juges sur diff → passes globales allégées → re-fabrication | corriger, moderniser, enrichir un chapitre |
| `update-visuals` | régénération de visuels choisis → J11 → re-fabrication | rafraîchir schémas/graphiques |
| `retest-artifacts` | banc d'essai complet → rapport « ce qui a vieilli » → réécriture des artefacts échoués | livres de prompts/skills (péremption — annexe 99 L.4) |
| `refresh-facts` | re-vérification web des faits datés → liste des faits périmés → réécritures ciblées | chiffres et actualité |
| `translate-sync` | retraduction des seuls chapitres FR modifiés (doc 12 §2) | après toute mise à jour FR |
| `refabricate` | fabrication seule (couverture changée, thème, correction typo manuelle) | 2 minutes, zéro LLM |
| `new-edition-full` | re-run complet avec les gabarits de prompts actuels | seconde édition majeure |

## 2. Mécanique d'édition

- Une mise à jour crée `Edition` v suivante (`1.0` → `1.1` ; majeure si contenu significatif) ; l'ancienne passe `superseded`, jamais supprimée. `changelog` généré (diff par chapitre) et éditable — il sert aussi de texte « ce qui change » pour la page produit.
- L'idempotence par `inputHash` (doc 04) fait que tout ce qui n'a pas changé est réutilisé tel quel : une mise à jour d'un chapitre sur douze ne coûte qu'un douzième du quota.
- Checkpoint humain proportionné : mise à jour mineure = revue du diff uniquement.
- Côté KDP : le kit de l'édition contient le rappel des étapes de mise à jour Amazon (remplacement du fichier, les mises à jour ne comptent pas dans la limite des 3 titres/jour) ; numéro de version affiché en page copyright.

## 3. Rappels programmés

Réglage par livre : « me proposer un re-test/refresh tous les N mois » → à l'échéance, le livre affiche le badge « mise à jour disponible » en bibliothèque avec le bouton du run adapté (jamais de lancement automatique — c'est vous qui déclenchez, quota oblige).
