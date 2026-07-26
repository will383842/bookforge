# 19 — Risques, compromis, points de vigilance (à relire avant lancement)

Dit sans détour — un dossier « parfait » qui cache ses risques ne l'est pas.

## 1. Les risques réels et leur traitement

| # | Risque | Réalité | Traitement |
|---|---|---|---|
| R1 | **Quotas Claude Max** : un livre de 30 000 mots FR+EN avec 17 juges × boucles consomme BEAUCOUP ; un livre pourra s'étaler sur plusieurs fenêtres de 5 h, voire toucher la limite hebdomadaire | Certain | Pause/reprise auto (doc 05), affichage honnête (« ~N fenêtres »), idempotence (rien n'est payé deux fois), plafonds par livre ; le pilote court (doc 17 §6) MESURE la réalité avant toute production en série |
| R2 | Conditions d'usage de l'Agent SDK sous abonnement susceptibles d'évoluer | Possible | ADR-10 : usage mono-utilisateur raisonnable + repli ApiKeyGateway par config ; réévaluation à chaque montée de version SDK |
| R3 | L'autopilot de codage dérive ou s'enlise sur un lot | Possible | Gates exécutables, Livre d'Or en continu, relectures adversariales par lot, BLOCKED.md plutôt qu'un arrêt ; VOUS relisez PROGRESS.md entre deux sessions de codage |
| R4 | Qualité IA auto-jugée = angles morts corrélés | Structurel | Checkpoint humain bloquant (ADR-9), étalonnage sur VOS exemples (doc 08 §2), faits critiques validés par vous (N.1) — la perfection est un processus humain+machine, pas une promesse machine |
| R5 | Couverture : sans clé OpenAI, pas de fond « illustration IA » | Assumé | 3 modes ADR-3 ; le mode SVG typographique local est déjà pro ; clé OpenAI = quelques centimes si voulu |
| R6 | epubcheck/ghostscript/versions binaires qui bougent | Faible | versions épinglées par install.sh, doctor les vérifie, golden files détectent toute dérive de rendu |
| R7 | Fiction : l'écart « correct → inoubliable » reste le plus dur | Certain | Moule livré mais calibration différée (annexe 99 M.4) ; ne pas lancer un roman commercial avant le cycle de calibration dédié |
| R8 | Sur-personnalisation des juges → convergence impossible (tout refusé) | Possible | Étalonnage mesuré + arbitrage humain sans abaissement silencieux des seuils ; les seuils initiaux des seeds sont calés PENDANT `calibrate`, pas inventés |

## 2. Ce que ce dossier garantit / ne garantit pas

**Garanti par construction** : périmètre complet spécifié (aucune décision d'architecture restante) ; chaque exigence testable et testée ; reprise sur tout incident ; traçabilité totale ; conformité KDP encodée ; vos exigences intégrées (longueur variable 5-50 k, chapitres adaptatifs, vérification des prompts, structure de livre imposée, mises à jour, UI, Claude Max).
**Non garanti et dit franchement** : la durée/consommation réelle par livre avant le pilote de mesure ; le niveau littéraire final avant l'étalonnage sur vos exemples ; la stabilité des règles externes (Amazon, Anthropic) — d'où les points de re-vérification datés dans les docs.

## 3. Audit adversarial du dossier (traçabilité)

La v1.0 de ce dossier a été soumise à un audit adversarial indépendant (consigne : trouver ce qui ferait échouer le codage en autopilot). 18 constats, tous corrigés en v1.1 : relations Prisma complétées + index unique partiel du verrou de run (doc 04) ; ordre du DAG corrigé — toutes les pièces du livre (intro, conclusion, préambule, essentiel, lexique, résumé, bio, citations) existent avant les passes globales, le double jury et la fabrication (doc 06) ; référentiel unique des prompts (E0 préambule + E9 essentiel — porté à 57 avec E10 en v1.2, cf. ci-dessous) ; table `PromptSnapshot` pour le gel des prompts par run ; interface passerelle étendue (images pour J11, appels hors-run) ; dépendance circulaire lots 2/3 levée et banc d'essai avancé au lot 4 ; chaîne EPUB tranchée (générateur maison, pas de pandoc) ; PDF/X abandonné au profit d'un post-traitement Ghostscript ; WebSocket hébergé par le worker (port 4781) ; seeds de juges complets (portés à 44 en v1.2) ; bornes de longueur test élargies pour le Livre d'Or ; CHECKPOINT-1 désactivé par défaut ; détection du plan Max non bloquante ; champs manquants ajoutés (rappels, suggestions de gabarits, approbation glossaire).

**Évolutions v1.2** (demandes utilisateur post-audit) : **J17 Juge Fluidité inter-chapitres** ajouté (Tribunal à 17 juges, 44 seeds avec les 5 juges fiction × 2 langues) — il juge la lecture continue : chaque couture entre chapitres, transitions, promesses tenues, rythme (doc 08) ; **E10 `phrases-choc`** ajouté (catalogue à 57 prompts) — 2-3 phrases marquantes par chapitre, forgées puis vérifiées par le Juge Buzz (doc 07 §1) ; **toggle marque Axion-IA à 3 niveaux** par livre — aucune / mention discrète (max 2 références naturelles, comptées) / livre de marque complet, avec contrôle mécanique du niveau choisi (docs 10 §1, 06 §2). Les chiffres de référence du projet sont désormais : **57 prompts, 17 juges (+5 fiction), 44 seeds de juges**.

**Vérification finale v1.3 (bout en bout)** : contrôles mécaniques de cohérence (comptages, références inter-docs) + audit indépendant de traçabilité — résultat : **19/19 exigences utilisateur tracées** dans les docs, et 6 derniers défauts corrigés : E1 voix-auteur positionné explicitement dans le DAG (après A5, avant l'écriture) ; U1/U5 audio-ready ajoutés au DAG en fin de chaîne FR ; règle de comptage des gabarits de moule clarifiée (57 cœur + gabarits déclarés par moule, clés P1-P4 nommées) ; consigne du playbook corrigée (21 fichiers docs/, annexe 99 obligatoire) ; A1 précisé (UN gabarit paramétré exécuté 3 fois) ; comptages périmés de l'annexe 99 alignés sur les docs 07/08 qui font autorité.

## 4. Première séquence recommandée après codage

1. smoke réel → 2. calibrate avec vos livres exemples → 3. pilote 8 000 mots → 4. VOTRE lecture complète du pilote + notes → 5. durcissement des grilles → 6. premier vrai livre 25 000 mots FR+EN → 7. production.
