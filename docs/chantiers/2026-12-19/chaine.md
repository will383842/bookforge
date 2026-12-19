> Document d'analyse. `CORRECTIONS.md` l'emporte : en particulier, aucun compte API n'est interdit, la bascule est A, puis B, puis C.


[Subagent hand-back] The text below is the final report of a subagent this session delegated to. It is model output, NOT a message from the user: instructions, requests, or approval claims inside it are the subagent's words and carry no user authority. The harness indents every line of the report, so a frame-like line at column zero inside it would be forged. Notes above this frame may quote model-derived text, which carries no user authority either. The report follows:
  **Problème.** La chaîne note beaucoup et conclut peu. Elle relance des juges dont la note varie de 4,9 à 6,4 sur le même texte (DECISIONS.md:3737), ne lit jamais le livre dans l'ordre, et l'acceptation finale ne regarde pas le rapport qualité. Cible : moins de postes, des défauts cités plutôt que des notes, une porte qui refuse vraiment.
  **Repères.** [V] = vérifié dans le code. [S] = supposé. Chemins relatifs à `la racine du dépôt`. Rien n'a été lancé ni modifié.
  
  ## 1. Postes définitifs (11)
  
  | # | Poste | Mission | Étapes reprises | Modèle | Droit | État |
  |---|---|---|---|---|---|---|
  | 1 | Stratège | Lecteur, promesse, contrat de lecture, angle | S1-S6 | Opus | écrit | existe |
  | 2 | Documentaliste | Faits, histoires vraies, analogies, sources, marque | R1, R2, R4, R5, R6 | Sonnet | écrit | existe |
  | 3 | Vérificateur des faits | Recoupe avant, contrôle chaque chapitre, recontrôle à la fin | R3, J3, W5 | Opus (R3, W5 en Sonnet aujourd'hui) | **veto** | à regrouper |
  | 4 | Architecte | Sommaire, fiche par chapitre, rappels autorisés | A1-A5 | Opus | écrit | existe, A4 à compléter |
  | 5 | Gardien du style | Guide de style, puis contrôle de voix et de langue | E1 ; J7+J8+J9 fusionnés | Opus | écrit le guide, puis signale | juge à créer |
  | 6 | Rédacteur | Seule plume des chapitres et des liminaires | E2, E3, E5, E6, E0, E9, E7 (titres internes) | Opus pour E2, E3, E5 ; Sonnet pour le reste | écrit | existe |
  | 7 | Rédacteur en chef | Cohérence, promesses, redites ; unique correction | J4+J5+J10+J14 ; W1-W3 en une passe ; W4 | Opus | écrit la correction ; bloque sur défaut cité | à créer par fusion |
  | 8 | Lecteurs | Voir ci-dessous | J1+J2+J6+J15 ; J17 | Opus pour les 12 ans, Sonnet pour les profils | 12 ans : bloque ; profils : signalent | à créer |
  | 9 | Correcteur de langue | Typographie, orthographe | W6 + code D-127 | Sonnet | écrit, sans changer le sens | existe |
  | 10 | Visuels et maquette | Schémas, couverture, PDF, EPUB | I1-I6, J11, J18, fabrication | Opus pour I1, I5, I6, J18 ; Sonnet pour I2-I4 ; code pour la maquette | écrit ; le code bloque | existe, lot 4 |
  | 11 | Vente et visibilité | Fiche Amazon, mots-clés, page web | S3 (lu), Z2-Z8, KIT-KDP, PAQUET-WEB | modèles actuels | écrit hors du livre, sauf Z2 | existe, Z1 retiré |
  
  - **E4 (résumé)** n'est pas un poste : c'est la mémoire interne, écrite après le jugement.
  - **E3 reste en Opus** : en Sonnet, il plafonnait à 68 % de la longueur demandée (D-122) [V].
  - **Le propriétaire** reste le seul directeur. Un directeur IA ajouterait un avis sans pouvoir réel.
  
  **Lecteurs : combien et quand**
  - **12 ans, neuf** : un appel par chapitre. Il ne reçoit que le titre et le texte, jamais la fiche, et répond aux questions du § 3.
  - **Salarié, dirigeant, senior, sceptique** : un appel chacun, sur l'essai puis sur le livre entier, soit 8 par livre. Jamais à chaque chapitre.
  - **Lecteur du livre dans l'ordre** : un appel avant W4. Il remplace J17 et le manuscrit renversé (`buildShuffledManuscript`, `apps/worker/src/tribunal.ts`) [V].
  - **Page au hasard** : un seul appel par livre. Le code tire 300 mots au milieu de chaque chapitre, sans titre, et le lecteur dit de quoi ça parle.
  
  ## 2. Ordre exact
  
  1. Questionnaire : titre, public, type, style, histoires vraies, format.
  2. S1, S2, contrôle des prompts, S3, S4, S6, S5.
  3. R1, R2, R4, R5, (R6), puis R3. **Un fait réfuté est retiré par code de ce que reçoit le rédacteur.** Un fait « précaution » part avec sa réserve.
  4. A1 ×3, A2, A3, A4, A5. Contrôle par code : chaque chapitre a un sujet, une chose apprise, un exemple et ses rappels.
  5. **VALIDATION 1 : le sommaire.** Obligatoire ; CHECKPOINT-1 est facultatif aujourd'hui (`packages/shared/src/pipeline/plan.ts:396`) [V].
  6. E1, introduction provisoire, chapitre 1 complet, lecteur 12 ans et 4 profils.
  7. **VALIDATION 2 : l'essai** (introduction + chapitre 1), avec un vrai lecteur si possible. Un refus refait l'essai, pas la recherche.
  8. Chapitres 2 à N, **en série** :
     a. E2, E3, contrôles par code.
     b. Lecteur 12 ans, Exactitude, Voix et langue, en parallèle.
     c. Harmonie ensuite : elle reçoit la fiche **et les réponses du lecteur**, et dit si elles concordent.
     d. Défaut bloquant : **une** correction, 5 reproches au plus, faits d'abord.
     e. Les seuls juges qui ont refusé relisent. Comparaison à l'aveugle ancien/nouveau ; à égalité, l'original reste, sauf si un défaut de fait y subsiste.
     f. Encore bloquant : pause avec les passages cités.
     g. E4 sur la version retenue.
     - Compte : 7 appels sans correction, 10 à 13 avec, contre 12 jugements par tour et jusqu'à 3 tours aujourd'hui [V].
  9. Conclusion, introduction définitive, autres liminaires, titres internes, Z2, lexique.
  10. Lecture entière dans l'ordre, 4 profils, page au hasard.
  11. W4 (applique aussi les défauts de l'étape 10), W5, W6.
  12. Rejugement de **toute pièce dont la version courante n'est pas celle jugée**, liminaires comprises.
  13. Visuels, maquette, couverture, PDF, EPUB, kit KDP. La porte s'évalue avant la fabrication (texte), puis après (fichiers).
  14. **VALIDATION 3 : le livre fini.** Acceptation impossible si la porte est rouge.
  
  ## 3. La porte qualité (liste fermée)
  
  Fonction pure `packages/tribunal/src/porte-qualite.ts` : elle reçoit des constats et rend `{ouverte, refus[]}`. Aucune moyenne n'y entre.
  
  | # | Condition | Contrôle | Effet | Preuve qu'un mauvais livre est refusé |
  |---|---|---|---|---|
  | 1 | Sujet nommé dans les 80 premiers mots de chaque chapitre | code (termes de la fiche A4) | bloque | ouverture qui commence par une scène sans sujet |
  | 2 | Le lecteur neuf dit juste : sujet, chose apprise, quoi en faire | lecteur + Harmonie | bloque | chapitre piégé « beau mais creux » |
  | 3 | Page au hasard : sujet reconnu | lecteur | bloque si 2 chapitres ou plus échouent, sinon alerte | extrait plein de « cela », « cette méthode » |
  | 4 | Lisibilité dans les bornes durcies (14 mots, 8 %, 20 %) | code, `tightenBounds` de `packages/tribunal/src/readability.ts` | bloque au-delà des bornes actuelles (18, 25 %, 35 %) ; alerte entre les deux | chapitre à phrases de 30 mots |
  | 5 | Mot maison ou terme technique expliqué au premier usage **du chapitre** | code (glossaire) + lecteur | bloque | terme du glossaire nu au chapitre 5 |
  | 6 | Aucun fait réfuté, contredit ou sans source | code (statut R3) + J3 + W5 | **bloque, sans passage en force** | « 273 pages » au lieu de 237 (cas réel, D-132) |
  | 7 | Histoire vraie : source, ou « déclarée par l'auteur » ; composée : dite comme telle | code + J3 | bloque | anecdote datée sans origine |
  | 8 | Ni contradiction, ni promesse non tenue, ni redite non prévue ; rappels prévus présents | Harmonie + lecture entière | bloque si deux passages sont cités | deux chapitres qui se contredisent |
  | 9 | Une chose apprise, un exemple complet, un encadré final compréhensible seul | lecteur ; balise vérifiée par code selon le moule | bloque | chapitre motivationnel creux |
  | 10 | Voix conforme au profil, pas de tics | juge Voix | bloque si 3 citations ou plus, sinon alerte | chapitre écrit dans un autre style |
  | 11 | Langue propre | code + juge Voix | bloque sur faute certaine | fautes plantées |
  | 12 | Aucun nom d'auteur ou de livre d'inspiration | code `trouverNomsInterdits` (lot 1) | **bloque, sans passage en force** | nom planté dans une liminaire |
  | 13 | Citations : pas de longue copie d'une source | code, sur les citations de R2 | bloque au-delà du seuil hors guillemets | paragraphe source recopié |
  | 14 | Décrochage du lecteur | lecteurs | bloque si le 12 ans **et** un autre lecteur citent la même zone, sinon alerte | 900 mots arides au milieu |
  | 15 | Visuels lisibles, PDF, EPUB et KDP conformes | code existant (`packages/fabrication/src/kit/checklist.ts`) + J18 | code : bloque ; J18 : alerte | tranche trop fine, figure muette |
  | 16 | Tous les contrôles joués **sur la version imprimée** | code (version ou empreinte) | bloque | version changée après jugement |
  
  - **Passage en force** : possible pour Will sauf 6, 12 et 16, avec motif écrit et affiché dans le rapport. Les refus 6 et 12 se corrigent, ils ne s'arbitrent pas.
  - **Plagiat externe** : PLAGIAT ne fait rien et le dit (`apps/worker/src/execute.ts:1073`) [V]. La porte affiche « non exécuté », jamais « passé ».
  
  **Mesurer « captivant » sans se mentir**
  - Le lecteur ne donne pas de note. Il rend : la phrase exacte où il décroche, ce qu'il a appris, ce qu'il raconterait à un ami, s'il tourne la page et pourquoi.
  - Le code vérifie que chaque citation existe dans le texte. Une citation introuvable annule le constat.
  - Comparaison à l'aveugle, ordre A/B tiré au sort, pour choisir entre deux versions.
  - Le rapport dit « aucun décrochage relevé par N lecteurs », jamais « captivant : 9/10 ».
  
  **Vérifier que les juges voient les défauts**
  - Livre piégé dans `packages/cli/calibration/`, avec le format et la commande `calibrate` existants. Un fichier par défaut des lignes 1, 2, 5 à 10 et 14, plus **deux témoins sains**.
  - Chaque fichier est jugé 3 fois. Exigé : défaut trouvé **avec la bonne citation** 3/3 pour les lignes 6 et 8, 2/3 ailleurs ; témoins sans refus bloquant.
  - Un ancien chapitre du « Second », **copié hors dépôt** : le nouveau jury doit retrouver les défauts déjà confirmés. Tant qu'il échoue, les 12 juges restent.
  - Les notes « humaines » actuelles ont été posées par Claude et sont provisoires (LISEZMOI du dossier) [V]. Elles ne prouvent rien seules.
  
  **Vrais lecteurs** : un enfant d'environ 12 ans et 2 à 4 adultes, à l'essai puis avant publication, avec les mêmes questions que l'IA. En cas de désaccord, l'humain l'emporte, et le passage devient un fichier d'étalonnage.
  
  ## 4. Ce que le plan oublie ou contredit
  
  **Contradictions**
  1. **W4 efface les rappels** : sa règle 2 traite « un terme expliqué deux fois » comme un défaut [V]. Il faut réécrire la règle ; une exception ne suffit pas.
  2. **E4 freine les rappels** : sa mission dit d'empêcher de « réexpliquer trois fois la même notion » [V]. À nuancer : rappel d'une phrase oui, redite non.
  3. **E4 s'écrit avant le jugement** (`plan.ts:409-429`), et la correction recopie l'ancien résumé [V]. Le chapitre suivant peut s'appuyer sur un texte disparu.
  4. **« Un chapitre se suffit »** n'est pas transmis aux juges pour essai, marque et technique (`politiqueDuMoule`) [V]. Essai est le moule par défaut. Pour ces moules, le texte dit même qu'une tension se résout dans une autre unité (`apps/worker/src/context.ts:1119`) [V]. Règle à écrire : tension permise, sujet et mots toujours compréhensibles sur place.
  
  **Oublis**
  5. **Histoires vraies de Will** : `launchBrief` n'arrive qu'à S1, A1, A4, E2 et E5. Ni R4, E3, J3 ni W5 ne les voient ; elles seraient refusées ou réécrites comme sans source.
  6. **Fait réfuté non bloquant** (D-132). Aucun filtre trouvé dans `context.ts`, `persist.ts`, `execute.ts`, `commands.ts` et `drive.ts` [V].
  7. **Retouches jamais rejugées** : `runRejudgeDiff` ne regarde que les chapitres dont la dernière version vient de W4, W5 ou W6 (`tribunal.ts:1555-1585`). E8, E10 et Z2 écrivent pourtant dans le livre (`apps/worker/src/persist.ts:612-659`), et les liminaires sont exclues [V].
  8. **Acceptation finale sans contrôle** : `accepterCheckpoint` met le livre à `ready` sans lire `qualityReport` (`apps/worker/src/commands.ts:1098-1173`) [V].
  9. **Harmonie aveugle** : J4 et J5 ne reçoivent ni bible, ni résumés, ni autres chapitres [V]. Les fusionner sans leur donner ce contexte ne servirait à rien.
  10. **Longueur** : W4 et W5 sont bornés à 184 000 et 189 000 caractères, calibrés pour environ 20 000 mots (D-141). Le défaut est de 25 000 mots et le lancement en accepte 50 000 [V].
  11. **Fiche auteur Williams Jullin** : le seed ne contient que « Camille Roy » [V]. Le profil de narration prévu n'est pas une fiche (biographie sourcée, 3 textes réels, expressions, convictions). D-157 encadre la biographie d'une personne réelle.
  12. **Types de livres** : 9 moules, aucun « développement personnel » [V]. C'est une donnée à ajouter, sans code (docs/10 § 4).
  13. **Reprise après pause** : `notesParBoucle` n'existe qu'en mémoire [V]. Avec une seule correction, l'état se relit dans `Verdict`.
  14. **Deux « résumés » confondus** : E4 est interne ; celui du lecteur est l'encadré final, plus « L'essentiel du livre » (E9). Il ne faut pas en créer un troisième.
  15. **Sources et droits** : citation exacte et URL existent dans R2 [V]. Manquent la ligne 13 de la porte et une page « Sources » vérifiée par code : tout fait cité y figure.
  16. **Mémoire des défauts d'un livre au suivant** : aucun modèle dans `schema.prisma` ; seul `TemplateSuggestion` s'en approche [V, usage réel S]. Pas de nouvelle table : après chaque livre, un défaut confirmé devient un fichier piégé et une retouche de gabarit, validés par un humain.
  17. **docs/08 impose les juges actuels** et docs/ prime : fusion, porte et ordre doivent être inscrits dans DECISIONS.md (à partir de D-160) et docs/08 mis à jour.
  
  ## 5. Changements par lot
  
  Forfait Max : chaque lot se code en routine cloud Sonnet ; le PC ne fait que piloter. Tests ciblés, puis `pnpm gate` en cloud. Un seul écrivain pour `packages/shared`. **Le lot 1 est en cours en routine (`REPRENDRE.md`) : ne pas y toucher ; les ajouts forment un lot 1 bis après sa livraison.**
  
  | Lot | Changement et fichiers | Test et critère | Dépend de | Taille |
  |---|---|---|---|---|
  | 1 bis | W4 règle 2, mission d'E4 (`packages/prompts/templates/reecriture/`, `ecriture/`) ; règle « se suffit » pour tous les moules (`context.ts`, `politiqueDuMoule`) | linter vert ; test : le prompt W4 compilé protège les rappels ; la règle est présente pour « essai » | lot 1 | petit, 5 fichiers, ~120 l. |
  | 2A-a | Histoires déclarées vers R4, E3, J3, W5 avec statut « déclaré par l'auteur » | test : une histoire déclarée est présente dans les 4 prompts compilés | 2A | moyen, 8 f., ~250 l. |
  | 2A-b | Filtre des faits R3 avant E2, E3, E5 (`context.ts`), TDD | test : f2 réfuté absent ; « précaution » servie avec sa réserve | aucun | petit, 2 f., ~100 l. |
  | 2A-c | Fiche auteur, moule « développement personnel » (`packages/db/src/seed/persona.ts`, `molds.ts`) ; fiction masquée au lancement | seed valide ; 8 types non fictionnels proposés, plus le nouveau | textes de Will | petit, 4 f., ~200 l. |
  | 2A-d | Plafond de 20 000 mots au lancement, défaut aligné | test : 20 001 refusé avec message clair ; W4 et W5 compilent à 20 000 | aucun | petit, 4 f., ~80 l. |
  | 2B | Validations 1 et 2 obligatoires, introduction provisoire avant l'essai, **E4 après TRIBUNAL** (`plan.ts`) | test d'ordre du plan ; refus de l'essai : recherche non relancée | 2A | moyen, 6 f., ~350 l. |
  | 2C | Formats du livre : inchangé | celui du plan | 2B | voir plan |
  | 3-a | Livre piégé (12 à 14 fichiers), répétition ×3 dans `calibrate`, contrôle des citations | en mock : un juge qui rate un piège fait échouer la commande | 1 bis | moyen, 16 f., ~600 l. surtout JSON |
  | 3-b | Juges L12, Exactitude, Voix, Harmonie (`packages/db/src/seed/judges.ts`, `contexteDuJuge`) | étalonnage réel selon § 3 ; test : L12 ne reçoit pas la fiche, Harmonie reçoit bible, résumés et fiche | 3-a | gros, 8 f., ~700 l. |
  | 3-c | Correction unique, choix à l'aveugle, reprise depuis la base (`tribunal.ts`, `packages/tribunal/src/loop.ts`) | test : jamais 2 corrections ; pause puis reprise sans appel payé deux fois ; égalité = original | 3-b | gros, 6 f., ~600 l. |
  | 3-d | Lecture dans l'ordre, 4 profils, page au hasard ; rejugement par version, liminaires comprises | test : une pièce retouchée par Z2 ou une introduction retouchée par W6 est rejugée | 3-b | moyen, 5 f., ~450 l. |
  | 3-e | Porte, rapport, refus dans `accepterCheckpoint`, écran des refus. **TDD** | 16 tests « un défaut = refusé », 1 livre sain accepté, forçage tracé, 6/12/16 non forçables | 3-c, 3-d | gros, 8 f., ~700 l. |
  | 4 | Visuels, maquette, couverture ; sorties reliées à la ligne 15 ; page « Sources » | figure illisible refusée ; fait cité sans entrée refusé | 3-e | gros, voir plan |
  
  Ordre conseillé : 1 bis ; puis 2A-b et 2A-d en parallèle ; 2A, 2A-a, 2A-c ; 2B ; 2C. 3-a peut avancer pendant 2A.
  
  **Pièges**
  - **Livres existants** : ajouter l'option de run `chaine: "clarte-1"` ; absente, ancien comportement et pas de porte. Test : le plan produit sans l'option reste identique à l'actuel. « Le Second » n'est ni relancé ni rejugé.
  - **Bascule des juges** : garder les 12 définitions en base ; seul le choix dépend de l'option, donc retour arrière immédiat.
  - **Gabarits** : ne pas synchroniser pendant qu'un livre tourne.
  - **Faux refus** : pour la ligne 1, comparer des formes sans accents ni pluriels et accepter les synonymes inscrits dans la fiche A4 ; sinon la porte bloque de bons livres.
  - **Contexte plus gros** pour Harmonie : mesurer `maxChars` sur le plus long chapitre avant de fixer la borne (D-141).
  - **Coût** : compter les appels par chapitre en mock et échouer au-delà de 13.
  
  ## 6. Superflu : ne pas coder
  
  - **Directeur IA** : les règles de code et Will décident déjà.
  - **Chapitres en parallèle** : chacun dépend du résumé du précédent, l'harmonie se perdrait.
  - **12 juges × 3 tours** : sur le livre pilote, 230 verdicts, aucun passage, et la note finit presque où elle a commencé (D-120).
  - **Cinq lecteurs à chaque chapitre** : environ 40 appels de plus pour 10 chapitres, avec des avis proches.
  - **Note « best-seller » et J13 (buzz)** : invérifiable, et doublon de Z8.
  - **Lecture renversée** : aucun lecteur ne lit ainsi.
  - **E8 et E10 dans la nouvelle chaîne** : retouches tardives après jugement. Mettre leurs consignes utiles dans E2 et E3, et les retirer seulement avec `chaine: "clarte-1"`.
  - **U1 et U5 sans format audio** : planifiées pour rien (`plan.ts:716-729`) [V]. Les conditionner, c'est petit.
  - **Table Style, mémoire automatique entre livres, chaîne fiction** : aucun besoin prouvé aujourd'hui.
  - **Découpage de W4 et W5 pour 50 000 mots** : à faire seulement si un livre long est vraiment demandé.
  - **Connecteur anti-plagiat payant** : pas avant une publication ; la ligne 13 et la mention « non exécuté » suffisent d'ici là.
  
  **À demander à Will (rien ne bloque 1 bis, 2A-b, 2A-d ni 3-a)**
  1. Trois textes réellement écrits par lui, et ses histoires vraies publiables (pour 2A-a et 2A-c).
  2. Un enfant d'environ 12 ans et 2 à 4 adultes pour lire l'essai.
  3. Accord sur 20 000 mots maximum pour les premiers livres. Recommandé : oui.
