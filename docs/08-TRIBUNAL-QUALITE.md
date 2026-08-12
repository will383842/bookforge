# 08 — Tribunal qualité : implémentation des 17 juges

## 1. Structure (`packages/tribunal`)

- Les 17 juges (J1-J16, annexe 99 PARTIE D + J16 en L.3, + **J17 ajouté par ce dossier**, absent de l'annexe) + les 5 juges fiction (J-F1 Intrigue, J-F2 Personnages, J-F3 Continuité, J-F4 Émotion, J-F5 Prose) existent en **FR et EN** : **44 `JudgeDefinition` seedées** (22 × 2 langues), chacune avec sa grille `rubric` : critères, ancres de notes concrètes (« 6/10 = … »), nombre minimal de reproches, seuil (défaut 7,5 depuis les arbitrages de Will du 2026-08-12, D-068 puis D-070 — surchargé par moule/options : ex. J1 à 9 si promesse de simplicité ; le moule fiction active J-F1..J-F5 à la place de J1/J3/J14).
**J17 — Juge Fluidité inter-chapitres** (bloquant, FR/EN) : il ne juge PAS les chapitres un par un mais la LECTURE CONTINUE. Il reçoit chaque paire (fin du chapitre N + début du chapitre N+1) et le manuscrit assemblé, et note : la transition est-elle naturelle (pas de rupture de ton, de rythme ou de sujet) ? le chapitre N+1 tient-il la promesse faite en fin de N (tremplins E8) ? les rappels sont-ils dosés (ni redite, ni amnésie) ? l'énergie de lecture monte-t-elle ou retombe-t-elle entre les deux ? Ses reproches citent les deux passages de la couture défaillante ; la réécriture ciblée ne touche que les fins/débuts concernés. Il complète le trio existant qui couvre déjà la vision d'ensemble : **J4 Cohérence** (contradictions, promesses non tenues sur TOUT le livre), **J5 Anti-redondance** (idées/exemples/formules recyclés entre TOUS les chapitres, par empreintes N.3), **J10 Structure** (équilibre, progression) — plus le double jury final qui relit le manuscrit complet assemblé. Harmonie, complémentarité et non-redondance de l'ensemble sont donc jugées quatre fois, sous quatre angles différents.

- Un juge = une fonction pure `judge(target, context) → VerdictPayload` qui construit son prompt depuis la grille et appelle la passerelle. Les juges ne voient JAMAIS les prompts d'écriture ni les verdicts des autres juges (indépendance) ; ils reçoivent le texte comme manuscrit anonyme + le contrat de lecture + (pour les juges comparatifs) les extraits d'étalonnage autorisés (N.7).

## 1 bis. Garde-fou chiffré de lisibilité (avant les juges, à chaque version)

L'annexe 99 exige des « indices de lisibilité calculés mécaniquement (Flesch adapté FR / Kandel-Moles) en garde-fou chiffré à chaque version ». Cette exigence n'était portée par **aucun** doc d'implémentation : elle l'est ici.

`packages/tribunal/readability.ts` calcule sur chaque `ChapterVersion`, **avant** tout appel LLM — donc gratuitement, et sur toutes les versions y compris intermédiaires : longueur moyenne de phrase, part de phrases > 25 mots, longueur moyenne des mots, part de mots hors liste de fréquence du français, densité de concepts nouveaux (termes du glossaire par millier de mots), et l'indice de lisibilité adapté au français.

Ces mesures ne remplacent pas J1, elles le **cadrent**. Un indice hors bornes déclenche W3 (`simplificateur-radical`) **sans consommer de boucle de juge** : trois allers-retours de Tribunal sur un texte dont on savait mécaniquement qu'il était trop dense sont trois allers-retours gaspillés. Les bornes (phrase moyenne ≈ 12 mots, jamais plus de 25 — annexe 99) vivent dans le moule et se durcissent quand le titre promet la simplicité, exactement comme le seuil de J1.

Les valeurs sont archivées dans `Edition.qualityReport` et affichées au checkpoint : elles rendent visible une dérive que les notes de juges lissent. Un livre dont la lisibilité se dégrade de chapitre en chapitre le montre ici avant de le montrer ailleurs.

Le calcul est **purement mécanique et testé** (doc 16 §1) : textes fixtures de difficulté connue, bornes vérifiées de part et d'autre. Aucun appel LLM, donc aucune variance entre deux exécutions.

## 2. Anti-complaisance câblée (pas juste promise)

1. **Reproches matériels vérifiés mécaniquement** : chaque reproche du verdict doit contenir une citation exacte présente dans le texte cible (vérif par recherche de sous-chaîne normalisée). Citation introuvable → verdict rejeté, juge relancé (1 fois), sinon `schema_error`.
2. **Étalonnage** : commande `bookforge calibrate` — fait noter par chaque juge un corpus de textes de qualité connue (vos livres exemples notés par VOUS + fixtures) et affiche l'écart juge/humain. Les seuils se règlent sur ces données, pas au doigt mouillé. À refaire quand les gabarits de juges changent.
3. **Convergence bornée** : 3 boucles max par cible. Non-convergence → `awaiting_human_arbitration` : l'UI montre le désaccord (texte, verdicts, historique) et vous tranchez (`humanOverride`). AUCUN abaissement automatique de seuil, jamais.
4. **Double jury final** : re-passage de J1/J4/J6/J7/J14/J15 sur le manuscrit COMPLET assemblé (la version exacte qui part en fabrication — N.5), chapitres en ordre mélangé pour re-tester la cohérence.

## 3. Cibles et déclencheurs

| Cible | Juges | Quand |
|---|---|---|
| ChapterVersion | J1-J10, J14, J15 (selon moule) | après E3 puis après chaque réécriture |
| Manuscrit complet | double jury + J5 inter-chapitres + J17 fluidité (toutes les coutures) + J13 buzz | après passes globales |
| Asset (image) | J11 (multimodal — la passerelle transmet l'image) | après chaque génération/regénération |
| BookArtifact | J16 (verdicts fondés sur `ArtifactTest`) | banc d'essai |
| Édition EN | Tribunal EN complet | après traduction |
| Segment audio (V1.1) | J12 | après synthèse |

## 4. Rapport qualité

`Edition.qualityReport` agrège tout : notes finales par juge, historique des boucles, reproches résolus/subsistants, overrides humains, comparaisons d'étalonnage. L'UI le rend lisible en 2 minutes (synthèse) et exhaustif au clic (détail par chapitre). C'est le document de confiance du checkpoint final.
