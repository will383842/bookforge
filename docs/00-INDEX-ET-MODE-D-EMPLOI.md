# BOOKFORGE — Dossier d'implémentation v1.3 (FINALE)
*(v1.0 → audit adversarial : 18 constats corrigés en v1.1. v1.2 : J17 Fluidité, E10 phrases-choc, toggle Axion-IA. v1.3 : vérification finale de bout en bout — 19/19 exigences tracées par audit indépendant, 6 derniers défauts corrigés. Historique complet : doc 19 §3. Référentiel : 57 prompts cœur + gabarits de moule, 17 juges + 5 fiction = 44 seeds.)*

## Index et mode d'emploi

**Objectif de ce dossier** : tout ce qu'il faut pour lancer le codage complet de BookForge en autopilot, sans décision d'architecture restante, avec vérifications continues. Chaque document est un contrat d'implémentation : le code doit s'y conformer, les tests le vérifient.

**Contexte produit** : outil LOCAL, mono-utilisateur (Will), tournant sur votre ordinateur. Vous donnez un titre + quelques options → BookForge génère un livre complet (structure imposée : couverture, sommaire, résumé, préambule, introduction, chapitres avec « À retenir », conclusion, « L'essentiel du livre », lexique), le fait juger par le Tribunal, le traduit en anglais natif, le fabrique dans tous les formats, et gère les mises à jour d'éditions. La génération passe par votre **abonnement Claude Max** (Agent SDK), pas par des crédits API.

## Les documents

| Doc | Contenu | Consommé par |
|---|---|---|
| 01 | Vision, périmètre, décisions d'architecture (ADR) | Tout le monde |
| 02 | Architecture système locale (monorepo, modules, flux) | Lots 0-1 |
| 03 | Stack, prérequis machine, installation | Lot 0 |
| 04 | **Base de données — schéma Prisma complet annoté** | Lot 1 |
| 05 | **Intégration Claude Max (Agent SDK, quotas, passerelle LLM)** | Lot 2 |
| 06 | Pipeline éditorial — machine à états, jobs, reprise | Lot 3 |
| 07 | Catalogue des 57 prompts — contrats d'E/S | Lots 3-4 |
| 08 | Tribunal qualité — 17 juges, grilles, convergence | Lot 4 |
| 09 | **Structure du livre — gabarit complet imposé** | Lots 3, 6 |
| 10 | Moules éditoriaux, personas, narrateurs, publics | Lot 3 |
| 11 | Atelier images et studio couverture | Lot 5 |
| 12 | Traduction anglaise niveau natif | Lot 7 |
| 13 | Fabrication (EPUB/PDF/audio) et validation | Lot 6 |
| 14 | **UI/UX — écrans, parcours, design system** | Lot 8 |
| 15 | Mises à jour et éditions | Lot 9 |
| 16 | Stratégie de tests (unit, intégration, e2e, golden) | Tous les lots |
| 17 | **PLAYBOOK AUTOPILOT — l'ordre de codage, les gates, le prompt maître** | Point d'entrée du codage |
| 18 | Sécurité, sauvegardes, observabilité locale | Lots 1, 10 |
| 19 | Risques, compromis, points de vigilance | Relecture |
| 99 | Annexe : dossier d'architecture fonctionnelle V2.3 (l'intention produit) | Référence |

## Comment lancer le codage en autopilot

1. Lire le doc 17 (Playbook) — il contient le **prompt maître** à donner à Claude Code dans un dépôt vide, ainsi que le fichier `CLAUDE.md` à placer à la racine.
2. Le Playbook découpe le codage en **11 lots ordonnés**, chacun avec ses critères d'acceptation EXÉCUTABLES (commandes qui doivent passer). L'autopilot ne franchit jamais un lot dont les gates ne sont pas verts.
3. Chaque lot se termine par : typecheck + lint + tests du lot + tests de non-régression + **relecture adversariale par un agent indépendant** + commit. C'est le « nombreux tests et croisements » demandé, câblé dans le processus.
4. Le fil rouge de validation est le **Livre d'Or** : un mini-livre de test (3 chapitres, mode LLM simulé) généré de bout en bout dès le lot 3, enrichi à chaque lot, qui prouve en continu que la chaîne complète fonctionne.

## Règles de conformité du code (rappel permanent)

- Ce dossier prime sur toute intuition de l'implémenteur ; un écart = une justification écrite dans `DECISIONS.md` du repo.
- Tout ce qui touche l'argent, le compte KDP ou les quotas Claude Max est traité comme critique : jamais de contournement silencieux.
- Français impeccable dans l'UI (c'est un outil d'édition — l'UI est une vitrine de l'exigence).
