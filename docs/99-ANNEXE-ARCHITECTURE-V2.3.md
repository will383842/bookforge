# BOOKFORGE V2 — Dossier d'architecture exhaustif

## Usine complète de livres de référence : texte, images, audio, buzz — pilotée par juges qualité

**Version :** 2.3 — 26 juillet 2026 — remplace intégralement la V1 ; auditée par passe adversariale indépendante (PARTIE N)
**Principe :** vous donnez un titre → le système fabrique un livre parfait dans TOUS les formats (ebook Kindle, broché, livre audio) avec couverture, visuels, traduction anglaise et kit de lancement conçu pour faire le buzz. Rien ne sort de l'usine sans avoir été validé par un tribunal de juges IA indépendants.

---

# PARTIE A — LES 6 USINES DU SYSTÈME

Le système n'est pas « un pipeline » : c'est une usine avec 6 ateliers spécialisés, chacun avec ses propres agents, ses propres prompts et ses propres contrôles qualité. Aucun atelier ne fait confiance au précédent : tout est re-vérifié.

```
                    ┌──────────────────────────────┐
   TITRE  ──────►   │  0. LE COMPILATEUR DE PROMPTS │  (adapte TOUS les prompts au titre)
                    └──────────────┬───────────────┘
        ┌───────────────┬─────────┴──────┬───────────────┬──────────────┐
        ▼               ▼                ▼               ▼              ▼
  1. ATELIER       2. ATELIER       3. ATELIER      4. ATELIER     5. BUREAU
     TEXTE            IMAGES           AUDIO          FABRICATION      DU BUZZ
  (recherche,      (direction       (réécriture     (EPUB, PDF,    (titre, hook,
   écriture,        artistique,      orale, voix,    print, méta-   description,
   réécriture)      schémas,         mastering)      données)       lancement)
        │            couverture)         │               │              │
        └───────────────┴────────────────┴───────────────┴──────────────┘
                                    ▼
                    ┌──────────────────────────────┐
                    │   LE TRIBUNAL QUALITÉ         │  (16 juges — rien ne passe
                    │   (transversal, permanent)    │   sous 8,5/10, boucles de
                    └──────────────────────────────┘   réécriture automatiques)
```

---

# PARTIE B — LE COMPILATEUR DE PROMPTS (l'adaptation au titre)

C'est la réponse à votre exigence « selon le titre du livre, les prompts s'adaptent ». Les prompts ne sont **jamais statiques** : la bibliothèque de prompts est un ensemble de **gabarits maîtres** (versionnés en base de données, éditables dans la console), et un agent chef — le **Compilateur** — les spécialise pour chaque livre avant le premier mot écrit.

## B.1 Fonctionnement

1. **Analyse du titre** : le Compilateur (Claude Opus) reçoit le titre et produit la **Carte d'Identité du Livre** : sujet exact, sous-genre (vulgarisation, guide pratique, essai, livre de marque…), lecteur cible et son niveau, promesse implicite du titre, ton attendu, angle qui fera la différence, dangers spécifiques à ce sujet (clichés à éviter, erreurs factuelles fréquentes, sujets sensibles).
2. **Compilation** : pour chacun des 54 gabarits de prompts de la bibliothèque, il injecte la Carte d'Identité et génère la **version spécialisée** : le prompt d'écriture d'un livre « L'IA expliquée à ma grand-mère » n'a rien à voir avec celui de « Axion-IA : la méthode qui démystifie l'IA en entreprise » — analogies imposées différentes, interdits différents, exemples différents, juges calibrés différemment.
3. **Dossier de prompts du livre** : les 54 prompts spécialisés sont stockés avec le livre (table `PromptSet`), consultables et éditables dans la console AVANT le lancement. Vous pouvez corriger un prompt à la main : votre version devient prioritaire.
4. **Apprentissage** : quand vous éditez un prompt ou rejetez un résultat, l'écart est journalisé ; un agent hebdomadaire propose des améliorations des gabarits maîtres (validées par vous).

## B.2 Ce que le Compilateur adapte concrètement

| Dimension | Exemple d'adaptation selon le titre |
|---|---|
| Registre de langue | « expliqué aux débutants » → interdiction totale de jargon ; « pour dirigeants » → vocabulaire business autorisé, jamais de code |
| Analogies fil rouge | Livre grand public → analogies cuisine/sport/famille ; livre de marque → cas clients PME |
| Structure | Guide pratique → chapitres orientés action avec exercices ; essai → progression argumentative |
| Juges renforcés | Titre promettant la simplicité → le Juge Enfant de 10 ans devient bloquant à 9/10 au lieu de 8,5 |
| Recherche | Sujet à actualité chaude → quota de sources < 12 mois relevé ; sujet intemporel → priorité aux études de fond |
| Buzz | Le Bureau du Buzz reçoit le positionnement exact pour calibrer hook, description et mots-clés sur les recherches Amazon réelles de la niche |

---

# PARTIE C — LA BIBLIOTHÈQUE DE PROMPTS (catalogue complet)

Chaque prompt est un fichier séparé, versionné, avec : rôle, modèle utilisé, entrées, sortie attendue (format JSON ou Markdown strict), et critères d'auto-vérification. Voici le catalogue complet des **54 prompts** de la V2. (Les textes intégraux des prompts seront rédigés au lot 1 du développement — ce catalogue définit leur contrat.)

## C.1 Phase stratégie (6 prompts — modèle : Opus)

| # | Prompt | Rôle |
|---|---|---|
| S1 | `carte-identite-livre` | Titre → Carte d'Identité du Livre (cf. B.1) |
| S2 | `compilateur-de-prompts` | Spécialise les 54 gabarits pour ce livre (57 avec E0/E9/E10 du dossier d'implémentation — doc 07, qui fait autorité) |
| S3 | `etude-de-marche` | Analyse des livres comparables sur Amazon (best-sellers de la niche, notes, critiques négatives = opportunités), via recherche web |
| S4 | `positionnement-buzz` | Définit la promesse, l'ennemi commun, l'idée contre-intuitive centrale — les 3 ingrédients d'un livre dont on parle |
| S5 | `contrat-de-lecture` | Rédige le « contrat » : ce que le lecteur saura faire/comprendre à la fin, chapitre par chapitre — référence pour tous les juges |
| S6 | `mecaniques-bestseller` | Applique l'ADN des best-sellers de référence (cf. PARTIE E.0) au livre : concept-signature nommé, mantra central, structure de transformation du lecteur |

## C.2 Phase recherche (6 prompts — modèle : Sonnet + recherche web)

| # | Prompt | Rôle |
|---|---|---|
| R1 | `plan-de-recherche` | Génère 20-40 requêtes de recherche couvrant le sujet sous tous les angles (état de l'art, chiffres, histoires vraies, controverses, futur) |
| R2 | `extracteur-de-faits` | Page web → faits atomiques {affirmation, source, date, fiabilité 1-5} |
| R3 | `verificateur-croise` | Chaque fait important doit être confirmé par 2 sources indépendantes ; sinon marqué « à n'utiliser qu'avec précaution » |
| R4 | `chasseur-histoires` | Cherche spécifiquement des histoires vraies, anecdotes et exemples humains — un livre qui fait le buzz raconte des histoires, pas des concepts |
| R5 | `banque-analogies` | Construit 30+ analogies du quotidien pour les concepts du livre, testées sur le critère « un enfant de 10 ans visualise immédiatement » |
| R6 | `corpus-marque` | (Livres Axion-IA uniquement) Injecte et structure votre corpus : méthode AXION, cas, positionnement, ton de la marque |

## C.3 Phase architecture (5 prompts — modèle : Opus)

| # | Prompt | Rôle |
|---|---|---|
| A1 | `architecte-A / B / C` | 3 architectures de sommaire candidates, générées par 3 prompts aux philosophies différentes (pédagogique progressive / narrative / orientée problèmes) |
| A2 | `juge-architectures` | Compare les 3 sur 10 critères, sélectionne et fusionne le meilleur des trois |
| A3 | `bible-du-livre` | Glossaire imposé (chaque concept = UN seul mot, le plus simple, utilisé partout), personnages/exemples fil rouge, arcs, règles de style |
| A4 | `briefs-chapitres` | Pour chaque chapitre : objectif, promesse, faits mobilisés, histoire d'ouverture, visuels prévus, transition, mots cibles |
| A5 | `plan-des-visuels` | Décide où un schéma vaut mieux que 500 mots : liste des visuels avec type, message unique de chaque visuel, données sources |

## C.4 Phase écriture (8 prompts — modèle : Sonnet, sauf E1 Opus)

| # | Prompt | Rôle |
|---|---|---|
| E1 | `voix-auteur` | Compile le persona (style guide + extraits calibrés) en instructions d'écriture opérationnelles |
| E2 | `ouverture-chapitre` | Écrit les 300 premiers mots de chaque chapitre SÉPARÉMENT — une histoire ou une question qui accroche, jamais « Dans ce chapitre nous allons » |
| E3 | `redacteur-chapitre` | Écrit le chapitre depuis le brief + bible + résumés des chapitres précédents + faits sourcés + analogies de la banque |
| E4 | `resumeur-continuite` | Après chaque chapitre : résumé de 200 mots + état du glossaire + promesses faites au lecteur (pour les chapitres suivants) |
| E5 | `intro-magistrale` | Écrite EN DERNIER : l'introduction est la page la plus lue sur Amazon (« Feuilleter ») — elle est traitée comme une page de vente du livre entier |
| E6 | `conclusion-envol` | Conclusion écrite en dernier : récapitulation émotionnelle + premier pas concret du lecteur + ouverture |
| E7 | `titres-internes` | Réécrit tous les titres de chapitres/sections pour qu'ils donnent envie (curiosité, bénéfice) sans jargon |
| E8 | `tension-narrative` | Passe dédiée « tenir en haleine » : boucles ouvertes (une question posée tôt, résolue plus tard), fins de chapitre en tremplin vers le suivant, promesses d'avance (« vous allez découvrir au chapitre 7 pourquoi… ») |

## C.5 Phase réécriture (6 prompts — modèle : Sonnet)

| # | Prompt | Rôle |
|---|---|---|
| W1 | `chirurgien-du-fond` | Applique les verdicts des juges de fond : combler les manques, couper les longueurs, renforcer les arguments faibles |
| W2 | `styliste` | Passe de style : rythme, musicalité, variété — élimine les tics IA (symétries mécaniques, listes réflexes, « il est important de noter ») |
| W3 | `simplificateur-radical` | Réécrit toute phrase que le Juge Enfant a signalée : une idée par phrase, mots du quotidien, analogie si besoin — SANS appauvrir le fond |
| W4 | `harmonisateur` | Passe globale sur le livre entier : cohérence de terminologie, chasse aux répétitions inter-chapitres, fluidité des transitions |
| W5 | `verificateur-final-faits` | Re-croise chaque affirmation du texte final avec la FactBase — toute affirmation sans source est réécrite ou supprimée |
| W6 | `polisseur-typographique` | Typographie française parfaite : espaces insécables, guillemets « », tirets cadratins, nombres, majuscules — puis équivalent anglais pour la traduction |

## C.6 Phase images (6 prompts — détail en PARTIE F)

| # | Prompt | Rôle |
|---|---|---|
| I1 | `directeur-artistique` | Définit la charte visuelle du livre (palette, style, typo des schémas) à partir de la Carte d'Identité |
| I2 | `concepteur-schema` | Concept → code Mermaid/SVG épuré (message unique, 7 éléments max par schéma) |
| I3 | `concepteur-graphique` | Données chiffrées sourcées → spécification Chart.js (type de graphe choisi selon le message) |
| I4 | `prompteur-illustration` | Brief d'illustration → prompt DALL-E/gpt-image optimisé, cohérent avec la charte |
| I5 | `juge-visuel` | Agent VISION : regarde chaque image produite et note lisibilité, cohérence charte, absence de texte déformé, compréhension du message en 3 secondes |
| I6 | `prompteur-couverture` | 4 directions créatives de couverture argumentées (cf. F.4) |

## C.7 Phase audio (5 prompts — détail en PARTIE G)

| # | Prompt | Rôle |
|---|---|---|
| U1 | `adaptateur-oral` | Réécrit le livre POUR L'OREILLE : phrases plus courtes, « voici le schéma » → description parlée, énumérations reformulées, transitions orales |
| U2 | `didascalies-voix` | Ajoute le balisage prosodique (pauses, emphase, rythme) au format du moteur TTS choisi |
| U3 | `decoupeur-audio` | Chapitrage, intro/outro audio, crédits, annonce légale de narration numérique |
| U4 | `juge-ecoute` | Analyse la transcription re-générée depuis l'audio (STT) : mots écorchés, nombres mal lus, sigles mal prononcés → liste de corrections |
| U5 | `lexique-prononciation` | Dictionnaire de prononciation du livre (noms propres, anglicismes, sigles) appliqué au TTS |

## C.8 Phase traduction (4 prompts — modèle : Sonnet + juge Opus)

| # | Prompt | Rôle |
|---|---|---|
| T1 | `bible-traduction` | Traduit d'abord la bible du livre : glossaire FR→EN figé, adaptation des analogies à la culture anglophone (une référence au bac ne parle pas à un Américain) |
| T2 | `traducteur-chapitre` | Traduction chapitre par chapitre — consigne : « réécris comme un auteur natif, ne traduis pas » |
| T3 | `harmonisateur-en` | Passe globale sur la version anglaise |
| T4 | `juge-natif` | Juge « lecteur américain » : tout ce qui « sent la traduction » est signalé et réécrit |

## C.9 Phase buzz (8 prompts — détail en PARTIE E)

| # | Prompt | Rôle |
|---|---|---|
| Z1 | `optimiseur-titre` | 10 variantes de titre/sous-titre notées sur 6 critères de marché |
| Z2 | `hook-premiere-page` | La première page doit être partageable en capture d'écran — écrite et testée comme telle |
| Z3 | `description-amazon` | Description HTML Amazon en copywriting (structure AIDA), pas en résumé |
| Z4 | `mots-cles-categories` | 7 mots-clés + 3 catégories à partir de l'étude de marché S3 |
| Z5 | `citations-partageables` | Extrait 20 phrases du livre reformulées pour être citées/partagées ; les 10 meilleures sont réinjectées DANS le livre à des endroits stratégiques |
| Z6 | `plan-de-lancement` | Checklist de lancement : prix de lancement, séquence des 7 premiers jours, demande d'avis, posts réseaux prêts à publier |
| Z7 | `page-auteur` | Bio d'auteur crédible et attachante pour Amazon Author Central |
| Z8 | `juge-buzz` | Verdict final : « ce livre a-t-il réuni les ingrédients du bouche-à-oreille ? » (grille en E.3) — bloquant |

**Total : 54 prompts, tous séparés, tous spécialisés par livre, tous éditables.**

---

# PARTIE D — LE TRIBUNAL QUALITÉ (16 juges)

C'est l'organe central. Les juges sont des appels IA **indépendants** : ils ne voient jamais les prompts d'écriture (pas de complaisance), reçoivent le texte comme un manuscrit anonyme, et chacun ne juge QUE sa spécialité avec une grille chiffrée. Un chapitre doit obtenir **≥ 8,5/10 chez chaque juge bloquant** ; sinon, verdict motivé → réécriture ciblée (W1-W4) → nouveau jugement. 3 boucles max, puis escalade dans la console avec le dossier du désaccord.

## D.1 Les 16 juges

Chaque juge existe en **version française ET version anglaise** (J1-EN calibré sur les listes de fréquence de l'anglais, J9 devient « Juge Langue anglaise » avec ses propres règles typographiques, etc.) : la version anglaise du livre passe devant le Tribunal COMPLET, pas seulement devant les juges de traduction T3/T4.

| # | Juge | Ce qu'il note | Bloquant |
|---|---|---|---|
| J1 | **Juge Enfant de 10 ans** (« Léo ») | Simule un lecteur de 10 ans : chaque phrase incomprise est citée ; mesure aussi longueur des phrases, mots rares, densité de concepts. Objectif : TOUT le livre compréhensible sans bagage technique | ✔ (9/10 si le titre promet la simplicité) |
| J2 | **Juge Anti-jargon** | Zéro terme technique non expliqué par une analogie dans la même page ; liste noire compilée par livre (ex. « paramètres », « inférence », « API » interdits sauf reformulés) | ✔ |
| J3 | **Juge Exactitude** | Croise chaque affirmation avec la FactBase ; toute statistique, date, nom sans source = faute majeure | ✔ |
| J4 | **Juge Cohérence** | Contradictions inter-chapitres, promesses non tenues (via le contrat-de-lecture S5), terminologie qui dérive | ✔ |
| J5 | **Juge Anti-redondance** | Détecte idées et formules répétées entre chapitres (comparaison croisée systématique) | ✔ |
| J6 | **Juge Ennui** | Note chaque page sur « ai-je envie de tourner la page ? » ; signale tout passage sans histoire, exemple ou surprise pendant plus de 600 mots | ✔ |
| J7 | **Juge Originalité** | Chasse les généralités que contiennent tous les livres IA du marché (repérées dans l'étude S3) ; exige l'angle contre-intuitif promis par S4 | ✔ |
| J8 | **Juge Voix d'auteur** | Compare au style guide du persona : le livre entier doit sonner comme UN auteur humain, pas comme un modèle | ✔ |
| J9 | **Juge Langue française** | Grammaire, typographie, niveau de langue, chasse aux tics IA résiduels | ✔ |
| J10 | **Juge Structure** | Équilibre des chapitres, progression, qualité des ouvertures/transitions/titres | ✔ |
| J11 | **Juge Visuel** (I5) | Chaque image : lisible, utile, conforme charte, comprise en 3 s | ✔ |
| J12 | **Juge Écoute** (U4) | Version audio : naturel, prononciation, rythme | ✔ (pipeline audio) |
| J13 | **Juge Buzz** (Z8) | Verdict marketabilité final (grille E.3) | ✔ |
| J14 | **Juge Transformation** | Le juge le plus exigeant : à la fin de chaque chapitre, qu'est-ce que le lecteur SAIT ou SAIT FAIRE qu'il ne savait pas avant ? Il l'écrit noir sur blanc ; un chapitre sans transformation nette est refusé. Sur le livre entier : le lecteur referme-t-il le livre avec la sensation d'avoir énormément appris et l'envie d'en parler ? | ✔ |
| J15 | **Juge Tension** | Note le « tenir en haleine » page par page : y a-t-il toujours une boucle ouverte (question non résolue) qui tire le lecteur en avant ? Chaque fin de chapitre donne-t-elle envie de commencer le suivant immédiatement ? Simule un lecteur du soir : « à quelle page aurais-je posé le livre ? » — la réponse doit être « jamais » | ✔ |
| J16 | **Juge Banc d'Essai** | (Livres-artefacts : prompts, skills, automatisations — cf. PARTIE L.3) Aucun prompt/skill/automatisation ne figure dans le livre sans avoir été réellement exécuté et validé sur les modèles cibles | ✔ (moules artefacts) |

## D.2 Mécanique anti-complaisance (crucial)

Un juge IA a tendance à mettre 8/10 à tout. Contre-mesures intégrées :

- **Anti-redondance à trois niveaux** (J5) : détection à l'intérieur d'un chapitre (formules répétées), entre chapitres (idées et exemples recyclés, comparaison croisée systématique de tous les couples de chapitres), et entre livres d'une même collection (mémoire inter-livres, lot 4) — avec la nuance E.0 : le mantra central DOIT revenir, ses formulations jamais.

- **Grilles ancrées** : chaque note est définie par des exemples concrets (« 6/10 = un lecteur motivé finit le chapitre mais ne le recommande pas »), pas par des adjectifs.
- **Obligation de charge** : un juge DOIT produire au minimum N reproches précis, cités, localisés (chapitre, paragraphe) — un jugement sans citations est rejeté et relancé.
- **Jugement comparatif** : les juges clés (J1, J6, J7) notent le chapitre CONTRE un extrait des meilleurs comparables du marché (issus de S3, puis de vos livres exemples) : « meilleur ou moins bon que ceci, et pourquoi ».
- **Double jury sur le final** : le manuscrit complet passe une seconde fois devant J1, J4, J6, J7 avec température différente et ordre des chapitres mélangé pour re-tester la cohérence.
- **Rapport qualité** : chaque livre sort avec son rapport complet (toutes les notes, toutes les boucles, tous les verdicts) — votre garantie visible dans la console.

## D.3 Le standard « lisible par un enfant de 10 ans »

Traduit en règles mesurables, appliquées par W3 et jugées par J1/J2 :

- Phrases de 12 mots en moyenne, jamais plus de 25.
- Une seule idée par phrase, un seul concept nouveau par page.
- Tout concept nouveau = d'abord l'analogie du quotidien, ensuite le mot exact.
- Mots du vocabulaire courant (liste de fréquence du français) ; tout mot rare doit se justifier.
- Des histoires et des personnages : chaque chapitre s'ouvre sur du concret vécu, jamais sur une définition.
- Indices de lisibilité calculés mécaniquement (Flesch adapté FR / Kandel-Moles) en garde-fou chiffré à chaque version.

---

# PARTIE E — LE BUREAU DU BUZZ

Votre exigence : « des agents pour vérifier que tout est réuni pour faire le buzz ». Le buzz ne se décrète pas, mais ses ingrédients sont connus et vérifiables. Le Bureau travaille en 3 temps.

## E.0 L'ADN des best-sellers de référence (le modèle à atteindre)

Vos références sont les bonnes : *L'autoroute du millionnaire*, *Père riche père pauvre*, *Comment se faire des amis*. Ces livres ne sont pas devenus des références par hasard — ils partagent des mécaniques précises, que le prompt S6 impose à chaque livre et que J14/J15 vérifient :

| Mécanique | Comment elle marche chez eux | Comment le système l'impose |
|---|---|---|
| **Le concept-signature nommé** | « Fastlane vs Slowlane », « Quadrant du cashflow », « Père riche / père pauvre » : une idée simple, baptisée d'un nom mémorable, qu'on ne peut plus désapprendre | S6 exige que chaque livre crée 1 à 3 concepts-signatures nommés (ex. pour un livre IA : un nom maison pour distinguer « ceux qui subissent l'IA » et « ceux qui la font travailler ») — c'est CE que les lecteurs répètent, c'est le moteur n°1 du bouche-à-oreille |
| **L'histoire porteuse** | Kiyosaki raconte deux pères, Carnegie raconte des centaines d'anecdotes vécues : le concept arrive TOUJOURS enveloppé dans une histoire humaine | R4 (chasseur d'histoires) alimente chaque chapitre ; J6 refuse tout passage de +600 mots sans histoire |
| **Le mantra répété SANS redondance** | L'idée centrale revient dans chaque chapitre, mais à chaque fois sous un angle neuf, dans une histoire neuve — répétition de l'IDÉE, jamais des phrases | C'est exactement la frontière que J5 (anti-redondance) fait respecter : le mantra doit revenir (J14 le vérifie), les formulations et exemples jamais (J5 le vérifie) |
| **La transformation du lecteur, pas l'information** | On ne ressort pas de ces livres « informé », on en ressort CHANGÉ : une croyance a basculé | S5 (contrat de lecture) définit la bascule visée par chapitre ; J14 la mesure |
| **L'ennemi commun** | La « voie lente », la « course des rats », la critique gratuite : chaque livre désigne ce dont il libère le lecteur | S4 impose un ennemi commun par livre (le jargon, la peur de l'IA, les vendeurs de rêve…) |
| **La tension permanente** | Chapitres courts, questions ouvertes, promesses d'avance, fins de chapitre en tremplin | E8 (tension narrative) l'écrit, J15 le juge page par page |
| **L'action immédiate** | Le lecteur peut appliquer quelque chose DÈS CE SOIR — c'est ça, la « satisfaction énorme » à la fermeture du livre | Chaque chapitre se clôt sur un pas concret réalisable en 10 minutes ; J14 vérifie qu'il est réellement actionnable |

Ces 3 livres (et d'autres du même calibre, dont vos exemples à venir) seront intégrés au **corpus d'étalonnage** : les juges comparatifs (J1, J6, J7, J14, J15) notent chaque chapitre CONTRE des extraits de ce corpus — « meilleur ou moins bon que ça, et pourquoi ». Le standard n'est donc pas « bon pour un livre IA », mais « au niveau des classiques ».

## E.1 AVANT l'écriture (le buzz se construit dans le livre, pas après)

- **S3 étude de marché** : scan des best-sellers de la niche sur Amazon ; les critiques 1-3 étoiles des concurrents = la liste exacte de ce que votre livre doit réussir.
- **S4 positionnement** : les 3 ingrédients d'un livre dont on parle — une promesse claire en une phrase, un « ennemi commun » (la peur de l'IA, le jargon, les vendeurs de rêve), une idée centrale contre-intuitive qu'on a envie de répéter à quelqu'un.
- **Z1 titre** : 10 variantes notées sur : clarté de la promesse, curiosité, recherchabilité Amazon, mémorabilité, lisibilité en vignette 80 px, potentiel de bouche-à-oreille. Vous choisissez dans la console (ou mode auto).

## E.2 PENDANT l'écriture

- **Z5 citations partageables** : 10 phrases « à surligner » placées aux endroits stratégiques (fin de chapitre, première page) — c'est ce que les lecteurs Kindle surlignent et partagent.
- **Z2 première page** : traitée comme une page de vente ; testée par un agent simulant un acheteur qui clique « Feuilleter ».
- **J6 Juge Ennui** en continu : un livre qui buzze est un livre qu'on finit.

## E.3 APRÈS l'écriture — la grille du Juge Buzz (J13, bloquant)

| Critère | Question posée |
|---|---|
| Promesse | Peut-on dire en UNE phrase ce que ce livre apporte ? Cette phrase donne-t-elle envie ? |
| Répétabilité | Y a-t-il 3 idées qu'un lecteur va répéter à un collègue dès demain ? Lesquelles ? (citées) |
| Concepts-signatures | Les concepts nommés (E.0) sont-ils mémorables, réutilisés dans tout le livre, impossibles à oublier ? |
| Satisfaction finale | Après la dernière page : le lecteur a-t-il la sensation d'avoir énormément appris ET de pouvoir agir ? Liste exigée de ce qu'il retient |
| Émotion | Le livre fait-il ressentir quelque chose (soulagement, excitation, « enfin je comprends ») ou seulement comprendre ? |
| Surlignabilité | Les 10 citations Z5 sont-elles réellement les meilleures phrases du livre ? |
| Première page | Un inconnu qui feuillette achète-t-il ? Simulation argumentée |
| Couverture + titre | Test de la vignette : compréhensible et désirable en 1 seconde à 80 px de large ? |
| Avis anticipés | Rédige les 3 avis 5★ et les 3 avis 1★ les plus probables — les 1★ prévisibles déclenchent des corrections AVANT publication |
| Différence | Si on masque le titre, ce livre est-il distinguable des 10 concurrents ? Preuve exigée |

## E.4 Kit de lancement (Z6)

Livré avec chaque livre : calendrier des 7 premiers jours (prix de lancement, bascule), textes prêts pour vos réseaux et la page Axion-IA, e-mail type pour demander des avis, description A+ (images incluses, produites par l'Atelier Images), et checklist Amazon Ads de démarrage (mots-clés issus de Z4).

---

# PARTIE F — L'ATELIER IMAGES (détaillé)

## F.1 Direction artistique par livre

Le prompt I1 produit la **charte visuelle du livre** : palette (issue de votre marque pour les livres Axion-IA), style d'illustration unique, typographie des schémas, style des légendes. TOUTES les images du livre passent par cette charte → un livre visuellement cohérent, pas un patchwork d'images IA.

## F.2 Les 4 familles de visuels

| Famille | Production | Contrôle |
|---|---|---|
| **Schémas conceptuels** (le cœur : expliquer sans jargon) | Concept → I2 → Mermaid/SVG épuré → rendu PNG 300 DPI aux couleurs de la charte | J11 : message compris en 3 s, ≤ 7 éléments |
| **Graphiques de données** | Chiffres sourcés (FactBase) → I3 → Chart.js → PNG haute résolution | J3 vérifie les chiffres, J11 la lisibilité |
| **Illustrations d'ambiance** | Brief → I4 → API image (gpt-image/DALL-E) → recadrage/traitement automatique | J11 vision : cohérence charte, aucun texte généré dans l'image (interdit — le texte est toujours ajouté en SVG par-dessus), aucune main à 6 doigts |
| **Images A+ / marketing** | Dérivées de la couverture et des citations Z5 | J13 |

Règles ebook : images en pleine largeur, PNG/JPG optimisés < 5 Mo chacun, texte alternatif systématique, lisibilité testée en niveaux de gris (liseuses e-ink !) — un schéma illisible sur Paperwhite est refusé par J11.

## F.3 Boucle qualité image

Chaque image générée est **regardée** par le juge vision J11 (modèle multimodal) : note + défauts précis → régénération automatique avec prompt corrigé (3 essais) → sinon remplacement par un schéma SVG maîtrisé. Aucune image ne rentre dans le livre sans avoir été vue.

## F.4 Studio couverture

1. I6 propose **4 directions créatives argumentées** (pas 4 variations de la même idée) : concept visuel, symbolique, palette, référence de best-sellers de la niche.
2. Génération des 4 fonds (API image, SANS texte — le texte généré par IA est le marqueur n°1 de l'amateurisme).
3. Composition typographique en **template SVG à couches** : titre, sous-titre, auteur, bandeau marque — polices premium, hiérarchie testée en vignette 80 px.
4. **Éditeur dans la console** : choisir un fond, régénérer avec prompt modifié, uploader votre image, déplacer/retailler chaque bloc de texte, changer polices/couleurs, aperçu vignette Amazon en direct.
5. Exports : JPG 2560×1600 (ebook), full-wrap PDF 300 DPI avec dos calculé (broché), carré 3000×3000 (audio).
6. J13 teste la couverture finale en situation réelle : mockup de page de résultats Amazon à côté des 5 concurrents.

---

# PARTIE G — L'ATELIER AUDIO (le format que la V1 n'avait pas)

Oui, le livre audio fait partie des formats — et c'est une opportunité : la niche IA s'écoute beaucoup (trajets, sport). Mais un livre audio n'est PAS un texte lu : c'est une adaptation.

## G.1 Pipeline

1. **U1 Adaptation orale** : réécriture complète pour l'oreille — phrases raccourcies encore, énumérations reformulées en phrases, chaque schéma/graphique remplacé par sa description parlée (« imaginez trois boîtes… »), transitions orales ajoutées.
2. **U5 Lexique de prononciation** : tous les sigles, anglicismes et noms propres du livre avec leur prononciation phonétique imposée.
3. **U2 Balisage prosodique** : pauses, emphases, rythme, au format du moteur TTS.
4. **Synthèse** : moteur TTS premium (ElevenLabs ou équivalent au moment du développement — voix FR et EN naturelles, clonage possible d'une voix de marque pour Axion-IA). Une « voix » par persona d'auteur, cohérente sur tous ses livres.
5. **Mastering automatique** (ffmpeg) : normalisation RMS -18 à -23 dB, plafond -3 dB, suppression des silences anormaux, 192 kbps 44,1 kHz mono/stéréo constant, chapitrage, intro/outro, mention légale de narration numérique.
6. **U4 Juge Écoute** : l'audio est retranscrit (STT) et comparé au texte source → mots écorchés, nombres mal lus, phrases au rythme anormal → corrections ciblées et re-synthèse des segments fautifs uniquement.
7. **Contrôle final humain facultatif** : la console présente les 20 segments les plus « risqués » à écouter en 5 minutes.

## G.2 Canaux de distribution audio (état vérifié juillet 2026)

| Canal | Narration IA | Conditions |
|---|---|---|
| **Amazon/Audible via KDP Virtual Voice** | ✔ mais **anglais uniquement**, réservé aux ebooks déjà sur KDP, badge « virtual voice » | Gratuit, le plus simple pour la version EN |
| **ACX (Audible classique)** | ✘ narration IA tierce refusée (hors répliques de narrateurs pro) | Réservé à une éventuelle narration humaine future |
| **Spotify (Spotify for Authors)** | ✔ avec déclaration de narration numérique | FR et EN — canal principal pour le français |
| **Kobo Writing Life** | ✔ déclaré « Synthesized Voice » | FR et EN, sans exclusivité |
| **Google Play Books** | ✔ (outil d'auto-narration intégré, français supporté) | Alternative/complément FR |

Stratégie retenue : **EN → KDP Virtual Voice** (présence Audible/Amazon) + **FR → ElevenLabs → Spotify + Kobo + Google Play**. L'outil produit les fichiers et métadonnées conformes à chaque canal ; la politique de chaque plateforme est re-vérifiée automatiquement (agent de veille mensuel) car ces règles bougent vite.

---

# PARTIE H — FORMATS LIVRÉS PAR LIVRE

Chaque livre sort de l'usine en **2 langues × tous ces formats** :

1. **EPUB 3 reflowable** validé epubcheck (zéro erreur) + contrôle Kindle Previewer → couvre TOUS les appareils/applis Kindle (KDP n'accepte plus le MOBI ; l'EPUB est LE format de soumission ebook).
2. **PDF intérieur 6×9"** + couverture full-wrap → version brochée KDP (impression à la demande).
3. **Édition grands caractères** (option, même source, CSS/PDF dédiés) — niche rentable et alignée avec l'accessibilité.
4. **Livre audio** masterisé + pochette carrée + métadonnées par canal (G.2).
5. **Kit KDP** : description HTML, 7 mots-clés, 3 catégories, prix conseillé, bio auteur.
6. **Kit de lancement buzz** (E.4) + **rapport qualité complet** (D.2).

---

# PARTIE I — ARCHITECTURE TECHNIQUE

## I.1 Stack (inchangée dans ses fondations, type Axion-IA, pas de Laravel)

Monorepo **TypeScript** : Next.js 15 (console) · BullMQ + Redis (orchestration : chaque prompt du catalogue = un type de job ; les juges d'un même chapitre tournent en parallèle, l'écriture reste séquentielle) · PostgreSQL + Prisma · S3 (assets) · API Claude (Opus = stratégie/juges/architecture, Sonnet = écriture/traduction/adaptation) · API images OpenAI · TTS premium · Pandoc + epubcheck + Kindle Previewer + ffmpeg sur le worker.

## I.2 Ajouts au modèle de données V1

```
PromptTemplate  gabarit maître versionné (les 54)         PromptSet      les 54 prompts compilés d'un livre
JudgeVerdict    juge, cible, note, reproches cités,        BuzzReport     grille E.3 complète + verdict
                boucle n°                                   AudioSegment   segment, statut, retranscription, corrections
MarketStudy     comparables, critiques négatives minées    LaunchKit      éléments Z1-Z8
Persona.voiceId voix TTS attachée au persona               ChannelPolicy  état des règles par canal audio (veille)
```

## I.3 Coûts et durée estimés par livre (FR + EN, tous formats)

| Poste | Estimation |
|---|---|
| Claude (54 prompts, 16 juges × boucles, traduction, Tribunal EN complet) | à modéliser précisément au lot 1 — ordre de grandeur prudent : 150-400 € par livre complet (cf. N.3) |
| Images (couverture ×4 directions, 15-25 visuels, A+) | ~5-10 € |
| TTS premium (2 × ~30 000 mots ≈ 2 × 3,5 h d'audio) | ~30-60 € |
| Durée totale de traitement autonome | ~6-12 h |

Plafond de coût configurable par livre ; le rapport qualité affiche le coût réel par étape.

## I.4 Roadmap révisée

- **Lot 1 — L'usine à texte + le Tribunal** (le cœur de la qualité) : compilateur de prompts, recherche, écriture, les 16 juges, boucles, EPUB validé. Livrable : un livre pilote FR jugé et son rapport qualité + le modèle de coûts réel mesuré.
- **Lot 2 — Images + couverture + console** : ateliers visuels, studio couverture, dashboard, éditeurs, checkpoints.
- **Lot 3 — Audio + traduction EN + Bureau du Buzz complet** : pipeline audio multi-canaux, version anglaise, kits de lancement.
- **Lot 4 — Calibration sur vos livres exemples + mémoire de collection** : ingénierie inverse de vos exemples (grilles de qualité « à surpasser » injectées dans les juges comparatifs), anti-répétition entre les livres d'une même collection, tableau de bord des ventes.

**Prérequis** : clés API Anthropic + OpenAI + recherche (Brave/Tavily) + TTS, serveur avec Redis/PostgreSQL, Pandoc/epubcheck/Kindle Previewer/ffmpeg sur le worker.

---

# PARTIE J — CE QU'IL FAUT DIRE HONNÊTEMENT

Deux points de lucidité, parce qu'un dossier « extrême perfection » qui promet tout sans réserve serait un mensonge :

1. **L'upload final reste manuel** (KDP, Spotify, Kobo : ~10-15 min par livre avec les kits). Aucune API publique de publication n'existe ; l'automatisation par navigateur violerait les CGU d'Amazon et risquerait la fermeture de votre compte KDP — le pire scénario possible pour ce projet.
2. **Le buzz a des ingrédients, pas de garantie.** Le système garantit que chaque ingrédient mesurable est présent et vérifié (c'est déjà 10× plus que 99 % des livres publiés) ; la traction dépend ensuite du lancement (kit fourni) et du marché. Le Juge Buzz vous dit AVANT publication si un livre est faible — c'est votre vraie assurance.

**Prochaine étape décisive : vos livres exemples.** Toute la calibration des juges comparatifs (le niveau « à surpasser ») en dépend. Ensuite : lot 1, et un livre pilote complet pour juger sur pièce.

---

# PARTIE K — CONFORMITÉ KINDLE COMPLÈTE (audit vérifié — juillet 2026)

Résultat de l'audit de complétude demandé : les règles Amazon ci-dessous étaient absentes des versions précédentes du dossier. Elles sont maintenant intégrées au système. C'est la différence entre « un beau pipeline » et « un outil qui ne met jamais votre compte KDP en danger ».

## K.1 Déclaration de contenu IA — OBLIGATOIRE (le point le plus critique du projet)

La politique KDP distingue :

- **AI-generated (à déclarer)** : texte, images ou **traductions** créés par l'IA — même retravaillés ensuite. Nos livres sont dans cette catégorie pour les trois.
- **AI-assisted (pas de déclaration)** : IA utilisée pour brainstormer, corriger, éditer un contenu créé par l'humain.

À la soumission, trois cases distinctes : texte IA / images IA / traduction IA — chacune doit être répondue précisément. **Risques réels : livre supprimé en cas de non-déclaration détectée, restrictions de compte en cas de récidive, suspension définitive en cas de multi-comptes.** La déclaration n'est PAS affichée publiquement sur la fiche produit ; elle n'a aucun impact commercial connu — il n'y a donc aucune raison de tricher, et toutes les raisons de déclarer.

**Intégration dans l'outil** : le Kit KDP (Z-prompts) génère la fiche de déclaration pré-remplie exacte pour chaque livre (texte : IA avec supervision éditoriale ; images : IA + composition ; traduction : IA avec révision). Un livre ne peut pas être marqué « prêt à publier » dans la console sans sa fiche de déclaration.

À savoir aussi : les livres avec images IA subissent un examen renforcé (3 à 7 jours) ciblant les artefacts visuels (anatomies déformées, texte illisible dans les images). Notre Juge Visuel J11 contrôle exactement ces critères AVANT soumission — c'est notre assurance de passage.

## K.2 Limite de volume : 3 nouveaux titres par jour

Limite KDP par compte (les mises à jour ne comptent pas). Impact direct sur votre stratégie de collection : l'usine peut produire plus vite que le droit de publier. Le planificateur de la console intègre cette limite (file d'attente de publication, étalement automatique du calendrier). Interdiction absolue de contourner par multi-comptes : suspension permanente.

## K.3 Prix, redevances et poids du fichier (décisif pour un livre illustré)

- **70 % de redevances** : prix entre 2,99 et 12,99 $ (2,69 à 12,99 € en France et en Allemagne, 1,77 à 12,99 £ au Royaume-Uni ; barème KDP en vigueur depuis le 07/07/2026), MOINS **0,15 $ par Mo de fichier**. Un ebook illustré mal optimisé de 20 Mo perd 3 $ par vente — plus que la marge de beaucoup de livres.
- **35 %** : hors fourchette de prix, sans frais de livraison.
- **Intégration dans l'outil** : module d'optimisation du poids en fin de fabrication — compression des images ebook à 150 DPI (300 DPI réservé au print), conversion WebP/JPEG optimisée, **budget de poids cible < 5 Mo par livre**, affichage du coût de livraison et de la redevance nette par prix dans la console. Le calculateur de prix du Kit KDP (Z6) utilise ces chiffres réels.
- **Broché** : 50 % du prix hors taxe sous 9,99 $ ou € (7,99 £), 60 % à partir de ce seuil, moins coût d'impression (~2,75 $ pour 200 pages N&B 6×9"). Nos intérieurs print restent en noir et blanc de haute qualité (la couleur ferait presque tripler le coût d'impression) — les schémas de la charte sont donc TESTÉS en N&B par J11, pour l'e-ink ET pour le print. **Relié (hardcover)** disponible sur KDP également — option activable par livre.
- **KDP Select / Kindle Unlimited** : exclusivité ebook Amazon 90 jours contre visibilité KU (rémunération ~0,004-0,005 $/page lue). Décision STRATÉGIQUE par livre, proposée avec analyse dans le Kit de lancement — attention : Select est incompatible avec la vente de l'ebook sur Kobo/Google Play (l'audio n'est pas concerné).

## K.4 Le tour complet des formats Kindle (vérifié)

| Format | Statut dans l'outil |
|---|---|
| **Ebook reflowable** (EPUB 3 soumis, converti par Amazon, Enhanced Typesetting) | ✔ format principal — couvre liseuses, applis, tablettes ; MOBI n'est plus accepté |
| **Ebook fixed-layout** | Non pertinent pour nos livres (réservé BD/albums jeunesse) — écarté volontairement, l'Enhanced Typesetting exige du reflowable |
| **Broché** (POD, N&B 6×9") | ✔ PDF intérieur + couverture full-wrap |
| **Relié / hardcover** (POD) | ✔ option par livre (full-wrap recalculé) |
| **Grands caractères** | ✔ option (édition dédiée) |
| **Livre audio** | ✔ EN via KDP Virtual Voice (Audible/Amazon) ; FR via Spotify/Kobo/Google Play (cf. G.2) |
| **Série KDP** | ✔ les collections sont déclarées en série Amazon (page série = ventes croisées) |
| **A+ Content** | ✔ modules images générés par l'Atelier Images pour chaque fiche produit |
| **X-Ray** | Géré par Amazon sur l'ebook ; nos glossaires structurés le favorisent |
| **ISBN** | Ebook : non requis (ASIN). Print : ISBN gratuit KDP attribué automatiquement, ou vos ISBN AFNIL si vous voulez la marque éditeur Axion-IA au catalogue — champ prévu |

## K.5 Auteur, droit et Europe

- **Pseudonymes : autorisés par KDP** (plusieurs par compte, champ libre — exactement votre besoin), à une limite près : ne pas usurper l'identité d'une personne réelle ou d'un auteur connu. Le générateur de personas inclut un contrôle « ce nom d'auteur existe-t-il déjà sur Amazon/Google ? » avant validation.
- **Droit d'auteur du contenu IA** : dans plusieurs juridictions (dont les États-Unis), un contenu 100 % généré par IA sans apport créatif humain peut être difficile à protéger par le droit d'auteur. Vos choix éditoriaux (titres, validation, édition, direction) constituent l'apport humain — la console journalise d'ailleurs toutes vos interventions. Point à valider avec votre conseil habituel ; je ne suis pas juriste.
- **GPSR (règlement européen sécurité des produits, appliqué depuis fin 2024)** : pour les livres IMPRIMÉS vendus en UE, une « personne responsable UE » et ses coordonnées doivent être renseignées dans KDP. En tant qu'éditeur établi en France (SAS AXION-IA), vous remplissez ce rôle naturellement — champs à compléter une fois dans le compte KDP, checklist fournie.
- **TVA / prix par marché** : prix ebook fixés par marketplace (Amazon gère la TVA ebook) ; le calculateur de prix propose les prix par marché (fr, com, co.uk, de).

## K.6 La checklist de publication finale (générée par livre)

Chaque livre sort avec sa checklist exhaustive, cochée automatiquement quand l'outil a vérifié le point, à cocher manuellement sinon : EPUB zéro erreur epubcheck ✓ rendu validé Kindle Previewer (liseuse/tablette/téléphone, clair/sombre) ✓ poids < 5 Mo ✓ visuels lisibles en N&B ✓ couverture 2560×1600 conforme ✓ déclaration IA préparée ✓ métadonnées complètes (titre, sous-titre, auteur, série, description HTML, 7 mots-clés, 3 catégories) ✓ prix par marché calculés ✓ choix Select/large diffusion arbitré ✓ GPSR renseigné (print) ✓ pas plus de 3 titres ce jour ✓ pages légales et mentions de narration numérique (audio) ✓.

## K.7 Alors, « extrême perfection » ?

Ce que ce dossier garantit : **rien n'a été oublié dans la conception** — contenu, qualité, formats, images, audio, buzz, conformité Amazon, risques de compte. C'est vérifiable point par point ci-dessus.

Ce qu'aucun dossier ne peut garantir : que le premier livre sorti soit parfait. La perfection réelle se prouve sur pièce et s'atteint par calibration : vos livres exemples → livre pilote → vos retours durcissent les juges → deuxième itération. C'est exactement pour ça que le lot 1 se termine par un pilote jugé, pas par une promesse. Un outil qui prétendrait la perfection dès le premier essai, sans boucle de calibration sur VOS standards, vous mentirait.

---

# PARTIE L — LES COMMANDES DU LIVRE : ton du narrateur, type de livre, et le Banc d'Essai

Vous ne donnez pas seulement un titre : vous donnez un titre **+ vos choix** (tous optionnels — sans choix, le Compilateur décide seul et vous montre sa décision). Le formulaire de lancement d'un livre dans la console :

## L.1 Le choix du narrateur (la voix)

Trois façons de choisir le ton, cumulables :

1. **Un persona de votre bibliothèque** (cf. Partie C, prompt E1) — vos auteurs maison, avec leur nom de plume.
2. **Un profil de narration « inspiré de »** : la bibliothèque contient des **profils de style décortiqués** des grands narrateurs — celui de *Père riche père pauvre* (récit autobiographique à deux figures opposées, leçons incarnées, ton de confidence), celui de *L'autoroute du millionnaire* (frontal, provocateur, métaphores routières, démolition des idées reçues), celui de *Comment se faire des amis* (anecdotes en rafale, bienveillance, principes numérotés), et tout autre narrateur que vous demandez : vous donnez un nom ou un livre → un agent d'ingénierie inverse lit/analyse son style et produit le profil (structure des phrases, mécanique des histoires, rapport au lecteur, tics, rythme) qui est ajouté à la bibliothèque. **Nuance importante et assumée : on imite une manière de raconter (un style n'appartient à personne), on ne signe jamais du nom d'un auteur réel et on ne copie jamais son contenu** — le livre sort sous VOTRE nom de plume, avec la mécanique narrative qui a fait ses preuves.
3. **Les curseurs manuels** : technicité (grand public ↔ expert — le Juge Enfant de 10 ans reste bloquant en grand public, il devient consultatif en mode expert où c'est le Juge Exactitude qui se durcit), ton (complice ↔ autorité), densité (contemplatif ↔ dense en action), humour (aucun ↔ présent).

Le Compilateur de Prompts (Partie B) reçoit ces choix et spécialise les prompts ET les grilles des juges en conséquence (comptages de référence : doc 07 et doc 08 du dossier d'implémentation, qui font autorité) : c'est le même moteur, ce sont vos commandes.

## L.2 Les moules éditoriaux (le type de livre)

Chaque type de livre a son **moule** : structure imposée, prompts additionnels, juges recalibrés. Moules prévus au lancement (extensibles — un moule = un fichier de configuration, vous pourrez en créer) :

| Moule | Structure et exigences spécifiques |
|---|---|
| **Vulgarisation / essai** (défaut) | Le pipeline décrit dans ce dossier |
| **Guide pratique** | Chapitres orientés action, exercices, plans étape par étape, récapitulatifs |
| **Livre de marque** (Axion-IA) | Corpus maison prioritaire (R6), cas clients, méthode AXION en fil rouge, ton de la marque |
| **Livre technique** | Jargon autorisé mais défini, exemples reproductibles, exactitude durcie (J3 à 9,5/10), conventions à jour |
| **Livre de prompts** | Catalogue structuré par cas d'usage — chaque prompt = un artefact TESTÉ (cf. L.3) |
| **Livre de skills** | Bibliothèque de skills complets — chaque skill = un artefact TESTÉ (cf. L.3) |
| **Idées d'automatisation** | Chaque idée = problème, solution, outils actuels, difficulté, gain estimé — faisabilité VÉRIFIÉE (cf. L.3) |
| **Workbook / cahier d'exercices** | Ratio exercices/théorie inversé, progression pédagogique, corrigés |
| **Roman / fiction** | Usine narrative dédiée — pipeline, bible et juges spécifiques (cf. PARTIE M) |

Le moule change aussi la fabrication (un livre de prompts a une mise en page de fiches, avec encadrés copiables) et le Bureau du Buzz (on ne vend pas un catalogue de prompts comme un essai).

## L.2bis Le public cible (troisième commande du livre)

Au lancement, vous choisissez aussi À QUI le livre s'adresse — et tout le système s'y plie :

| Public | Ce qui change concrètement |
|---|---|
| **Dirigeants / chefs d'entreprise** | Exemples = situations d'entreprise (PME d'abord, cohérent avec le positionnement Axion-IA), vocabulaire business autorisé, chiffres ROI, chapitres courts (lecteur pressé), pas de code — le Juge Enfant reste actif sur les CONCEPTS (un dirigeant non plus ne veut pas de jargon technique) |
| **Particuliers / grand public** | Analogies du quotidien, zéro prérequis, Juge Enfant bloquant à son niveau maximal |
| **Débutants d'un domaine** | Progression pas à pas, glossaire renforcé, chaque acquis re-mobilisé |
| **Experts / praticiens** | Moule technique : profondeur exigée, Juge Originalité durci (un expert détecte le réchauffé immédiatement) |
| **Tous publics** | Le plus difficile — architecture à deux niveaux : le fil principal lisible par tous + encadrés « pour aller plus loin » ; les deux niveaux sont jugés séparément |

Le public cible est transmis au Compilateur (prompts), au Tribunal (calibrage des juges), au Bureau du Buzz (la description Amazon d'un livre pour dirigeants ne ressemble pas à celle d'un livre grand public) et à l'Atelier Images (styles visuels différents). Un même titre peut d'ailleurs être décliné en DEUX livres pour deux publics — la console gère ces déclinaisons comme des livres liés (avec J5 anti-redondance inter-livres pour qu'ils ne se cannibalisent pas).

## L.3 LE BANC D'ESSAI — la règle d'or des livres-artefacts (prompts, skills, automatisations)

Votre intuition est exactement la bonne, et c'est LE point qui séparera vos livres de tous les livres de prompts médiocres du marché : **un prompt qui n'a pas été exécuté n'existe pas ; un skill qui n'a pas été validé n'existe pas.** Ces livres ne passent pas seulement par le Tribunal — ils passent par le Banc d'Essai, un atelier de tests RÉELS :

**Pour un livre de prompts :**
1. Chaque prompt est rédigé selon les meilleures pratiques d'ingénierie de prompt en vigueur (rôle, contexte, contraintes, format de sortie, exemples) — vérifiées par recherche à la date de production, pas figées dans l'outil.
2. Chaque prompt est **réellement exécuté** sur les modèles cibles (Claude, ChatGPT, Gemini — cohérent avec le périmètre d'outils Axion-IA), sur 2-3 cas d'entrée différents.
3. Un juge note les SORTIES obtenues (le résultat fait-il ce que le livre promet ?) — pas le prompt lui-même.
4. Prompt raté → réécriture → nouveau test, jusqu'à réussite constante. Les sorties d'exemple montrées dans le livre sont de VRAIES sorties, pas des sorties inventées.
5. Chaque fiche prompt du livre est complète : objectif, prompt copiable, variables à remplacer, exemple réel d'entrée/sortie, variantes, erreurs classiques.

**Pour un livre de skills :** chaque skill est construit selon les bonnes pratiques du format (déclencheur clair, instructions complètes, cas limites couverts, exemples), puis **testé en conditions réelles** : le Banc d'Essai le charge et lui soumet des scénarios de déclenchement et d'exécution ; un juge de complétude vérifie qu'aucune étape implicite ne manque (le test ultime : un débutant peut-il l'utiliser sans rien deviner ?).

**Pour un livre d'idées d'automatisation :** chaque idée est vérifiée en faisabilité AU MOMENT de la production (les outils cités existent, les capacités décrites sont réelles — recherche web systématique), chiffrée honnêtement (temps de mise en place, gain), et au moins les automatisations phares sont reproduites en test avant publication.

---

# PARTIE M — L'USINE À ROMANS (le moule fiction)

La fiction n'est pas un moule de plus : c'est une usine sœur, parce qu'un roman n'obéit à AUCUNE des lois d'un livre de savoir. Pas de FactBase qui pilote l'écriture, pas de contrat d'apprentissage — mais une exigence encore plus dure : la cohérence d'un monde inventé et l'émotion. Ce que le moule Roman remplace :

## M.1 La bible narrative (remplace la bible du livre)

Avant le premier mot : **personnages** (fiche complète chacun — passé, désir, blessure, voix propre en dialogue, arc de transformation), **monde** (lieux, règles, époque — surtout pour la SF/anticipation IA, votre terrain naturel), **chronologie** maîtresse (chaque événement daté — l'arme n°1 contre les incohérences), **intrigue** structurée (actes, points de bascule, mystères ouverts et où chacun se referme, plants & payoffs : tout ce qui est « planté » au chapitre 2 doit servir avant la fin).

## M.2 Le pipeline fiction

Architecture en 3 actes/scènes → génération **scène par scène** (pas chapitre par chapitre : la scène est l'unité de la fiction — objectif, conflit, changement d'état à chaque scène) avec contexte roulant (bible + état émotionnel des personnages + promesses narratives en cours) → passes dédiées : **show don't tell** (montrer par l'action et le dialogue, jamais expliquer les émotions), dialogues (chaque personnage doit être reconnaissable à sa voix seule, test à l'aveugle), rythme (alternance tension/respiration).

## M.3 Le jury fiction (remplace une partie du Tribunal)

J3-Exactitude, J14-Transformation et le Juge Enfant laissent place à : **Juge Intrigue** (le lecteur peut-il prédire la suite ? si oui à plus de 60 %, réécriture), **Juge Personnages** (sont-ils vivants, contradictoires, attachants — ou des fonctions ?), **Juge Continuité** (LE fléau des romans IA : yeux qui changent de couleur, distances impossibles, personnage qui sait une chose qu'il n'a pas apprise — vérification systématique contre la bible et la chronologie), **Juge Émotion** (qu'est-ce que cette scène fait RESSENTIR ? une scène qui ne fait rien ressentir est coupée), **Juge Prose** (la langue comme matière : images, musicalité, zéro cliché — comparaison contre des extraits de romans de référence du genre). J5-Anti-redondance, J8-Voix, J15-Tension restent, recalibrés fiction (J15 devient le juge du page-turner).

## M.4 Spécificités fiction assumées

Longueur par genre (une novella de 25 000 mots et une saga de 90 000 mots sont deux objets différents — le moule ajuste tout, y compris le prix conseillé), genres paramétrables (thriller, anticipation, comédie… chacun avec ses codes vérifiés par le Juge Intrigue), séries avec mémoire inter-tomes (la bible narrative est partagée par la saga), Bureau du Buzz recalibré fiction (accroche de quatrième de couverture, tropes de genre porteurs, comparables — « pour les lecteurs de… »). Le Banc d'Essai et la FactBase restent disponibles en appui léger : un thriller qui cite une technologie réelle la cite juste.

**Honnêteté sur l'état de l'art** : la fiction est le terrain le PLUS difficile pour un système automatisé — c'est là que l'écart entre « correct » et « inoubliable » est le plus grand, et un roman moyen n'a aucune valeur marchande (le marché en déborde). Le moule fiction est conçu dans l'architecture dès le départ, mais je recommande de le calibrer en lot 5, APRÈS que l'usine non-fiction aura prouvé son niveau — et de le lancer sur votre terrain de légitimité (anticipation/thriller autour de l'IA) où votre expertise nourrit le monde du roman.

## M.5 Matrice de couverture complète (tous types × tous publics)

| | Dirigeants | Grand public | Débutants | Experts | Tous |
|---|---|---|---|---|---|
| Vulgarisation/essai | ✔ | ✔ | ✔ | ✔ | ✔ |
| Guide pratique | ✔ | ✔ | ✔ | ✔ | ✔ |
| Livre de marque | ✔ | ✔ | ✔ | — | ✔ |
| Technique | ✔ (sans code) | — | ✔ | ✔ | — |
| Prompts / Skills / Automatisations | ✔ | ✔ | ✔ | ✔ | ✔ |
| Workbook | ✔ | ✔ | ✔ | ✔ | ✔ |
| Roman / fiction | ✔ (fables business) | ✔ | — | — | ✔ |

Hors périmètre initial, assumé : livres jeunesse illustrés (fixed-layout, un pipeline images totalement différent — possible en extension future), poésie, mémoires/biographies personnelles (exigent VOS souvenirs comme matière première — possible mais sur interviews, pas sur simple titre). Tout le reste du marché du livre est couvert par les moules ci-dessus.

**Conséquence sur l'architecture** : le Banc d'Essai est un atelier à part entière (jobs d'exécution sur les API des modèles cibles, sandbox de test, table `ArtifactTest` : artefact, cas de test, sortie obtenue, verdict, itérations). Coût additionnel réel (~10-25 € par livre-catalogue pour les exécutions de test) — c'est le prix de la promesse « tout ce qui est dans ce livre fonctionne, prouvé ». C'est le rôle du **Juge Banc d'Essai (J16**, bloquant pour ces moules**)** — aucun artefact non testé ne peut figurer dans le livre. Limite assumée et affichée dans le livre : les tests passent par les API des modèles, qui sont un très bon proxy mais pas la copie exacte des interfaces grand public (versions et options peuvent différer) — chaque livre-artefact indique les versions de modèles testées et leur date.

## L.4 Fraîcheur : la date de péremption des livres-artefacts

Un livre de prompts 2026 peut être obsolète en 2027. Deux garde-fous : chaque livre-artefact embarque un chapitre « principes durables vs recettes datées » (les juges vérifient que le gros de la valeur est durable), et la console propose un **rappel de re-test** périodique : re-passage du Banc d'Essai sur un livre publié → rapport de ce qui a vieilli → mise à jour de l'édition (les mises à jour KDP ne comptent pas dans la limite des 3 titres/jour).

---

# PARTIE N — AUDIT ADVERSARIAL ET CORRECTIONS (V2.3)

Le dossier complet a été soumis à un audit adversarial indépendant (consigne : trouver ce qui manque, ce qui est faux, ce qui est fragile — sans complaisance). 20 problèmes ont été identifiés, dont 8 critiques. Voici chaque problème et la correction intégrée à l'architecture. C'est cette partie qui transforme un beau dossier en un système qui tiendra en production.

## N.1 Vérification factuelle en circuit fermé (CRITIQUE)

*Problème : la FactBase est construite par le même LLM qui écrit — une hallucination « bien sourcée » traverse tout le Tribunal.*
**Correction :** trois ruptures de circuit. (1) Les faits critiques (chiffres, études, citations) exigent la **citation exacte du passage source**, stockée avec l'URL — vérifiable d'un clic dans la console. (2) Le Juge Exactitude ne lit PAS la FactBase pour les 20 affirmations les plus importantes du livre : il refait sa propre recherche web indépendante et compare. (3) Un **échantillon humain obligatoire** : la console présente les 15 faits les plus décisifs avec leurs sources ; vous les validez en ~10 minutes avant publication.

## N.2 Aucune relecture humaine obligatoire (CRITIQUE)

*Problème : tous les juges sont des instances de Claude jugeant du Claude — leurs angles morts sont corrélés ; un livre médiocre mais conforme aux grilles pourrait sortir « validé ».*
**Correction :** la publication a désormais un **checkpoint humain BLOQUANT** (non désactivable, même en mode « full auto » qui ne concerne plus que la production) : lecture guidée de ~30-45 minutes par livre — la console vous présente l'introduction, la conclusion, le meilleur et le pire chapitre selon les juges, les 15 faits critiques, la couverture en situation, et le rapport qualité complet. Votre validation est la 17e signature, la seule qui compte. Corollaire assumé : la perfection revendiquée est « perfection du processus + votre standard », pas « l'IA se note toute seule ».

## N.3 Coûts et durées sous-estimés, rate limits ignorées (CRITIQUE)

*Problème : « 40-90 € » et « 6-12 h » ne sont étayés par aucun calcul ; l'anti-redondance en O(n²), le double jury et le Tribunal EN complet pèsent lourd ; les limites de débit de l'API Anthropic ne sont pas gérées.*
**Correction :** l'estimation est retirée et remplacée par un **ordre de grandeur prudent de 150-400 € par livre complet** (FR+EN, tous formats), à modéliser précisément au lot 1 : le pilote produit le comptage réel de tokens par étape, qui devient le modèle de coût affiché avant chaque lancement (avec plafond dur configurable — le pipeline s'arrête proprement au plafond). Architecture : file de requêtes globale avec régulation de débit alignée sur votre palier API Anthropic, priorités par étape, et l'anti-redondance passe d'une comparaison de tous les couples de chapitres à une **comparaison par empreintes** (embeddings + n-grammes) en O(n), le LLM n'arbitrant que les paires suspectes.

## N.4 Aucune stratégie de reprise sur erreur (CRITIQUE)

*Problème : un run autonome de plusieurs heures sans machine à états, sans idempotence, sans checkpoints.*
**Correction :** ajout au dossier de la **machine à états du livre** : chaque artefact (chapitre, image, segment audio, verdict) a un état persisté en base (`à produire → en cours → produit → jugé → validé/refusé`) ; tous les jobs BullMQ sont idempotents (relancer un job produit le même artefact versionné, jamais un doublon) ; retries exponentiels sur erreurs d'API, dead-letter queue avec alerte console, et **reprise à mi-parcours garantie** : un pipeline interrompu redémarre exactement où il s'est arrêté, y compris après redéploiement.

## N.5 Les passes globales invalident les verdicts (CRITIQUE)

*Problème : harmonisation (W4), typographie (W6) et réinjection des citations (Z5) modifient des chapitres déjà validés — les verdicts deviennent caducs.*
**Correction :** ordre de production figé et re-jugement par delta : les passes globales s'exécutent AVANT le double jury final ; toute modification post-verdict déclenche un **re-jugement ciblé sur diff** (seuls les chapitres modifiés repassent, uniquement devant les juges concernés par la nature du changement — un changement typographique ne re-convoque pas le Juge Intrigue). Le double jury final juge TOUJOURS la version définitive exacte du manuscrit, celle qui part en fabrication.

## N.6 Contradiction sur l'audio anglais (CRITIQUE)

*Problème : la Partie H promettait « notre audio masterisé en 2 langues », mais le canal Amazon EN retenu est Virtual Voice — c'est le TTS d'Amazon, pas nos fichiers ; et ACX refuse notre audio IA.*
**Correction (le dossier est corrigé ainsi) :** deux produits audio distincts et assumés. (1) **Audible/Amazon EN** : via Virtual Voice uniquement — voix d'Amazon, pas la nôtre, avec ses contraintes propres (éligibilité, fourchette de prix, marchés — vérifiées au lot 3 au moment de l'implémentation). (2) **Notre audio maison** (ElevenLabs, mastering complet, U1-U5) : distribué en FR **et en EN** sur Spotify, Kobo et Google Play. Conséquence honnête : il n'existe aujourd'hui AUCUN canal Audible pour notre audio IA maison — si Audible est stratégique pour un titre EN, c'est Virtual Voice ou une narration humaine via ACX.

## N.7 Risque juridique du corpus d'étalonnage et des profils « inspiré de » (CRITIQUE)

*Problème : injecter des extraits de livres sous droit d'auteur dans les prompts des juges, et « faire lire » des livres entiers à un agent, pose un vrai risque juridique.*
**Correction :** règle stricte intégrée : **aucune reproduction d'extraits sous droits dans le système**. Les profils de narration sont des **descriptions analytiques des mécaniques** (structure, rythme, rapport au lecteur — des idées, non protégeables) rédigées à partir de connaissances publiques et d'analyses, sans stockage de texte protégé. Le corpus d'étalonnage comparatif utilise : vos propres livres exemples (vos droits), des œuvres du domaine public, et les extraits légalement consultables (échantillons publics). L'agent d'ingénierie inverse n'ingère jamais un livre entier piraté — si un style exige une analyse approfondie, elle passe par l'achat du livre et une analyse à sortie purement descriptive.

## N.8 Kindle Previewer n'existe pas sous Linux (CRITIQUE)

*Problème : la chaîne « validation automatique Kindle Previewer sur le worker » est irréalisable sur un serveur Linux.*
**Correction :** la validation devient à deux étages : **automatique sur le worker** (epubcheck zéro erreur + rendu de contrôle via moteur EPUB headless + règles de compatibilité Kindle connues) puis **semi-automatique** : Kindle Previewer tourne sur votre poste (macOS/Windows) via une petite app compagnon qui récupère l'EPUB, lance les contrôles et renvoie le rapport — intégré à votre checkpoint humain N.2, donc zéro friction ajoutée.

## N.9 Étude de marché Amazon : pas de scraping (IMPORTANT)

*Problème : miner les best-sellers et critiques Amazon automatiquement = pas d'API publique, scraping contraire aux CGU.*
**Correction :** S3 est réécrit : sources = recherche web classique (articles, palmarès publics, pages produit indexées), **services de données marché légaux** si souscrits (type outils d'étude de niche KDP), et un **mode assisté** : la console vous guide pour coller en 5 minutes les éléments clés de 5 fiches concurrentes que vous consultez vous-même — l'analyse (critiques négatives = opportunités) reste automatisée. Aucun robot ne touche Amazon.

## N.10 → N.20 Autres corrections intégrées

| # | Problème (audit) | Correction |
|---|---|---|
| N.10 | Tribunal calibré FR uniquement | Corrigé en D.1 : chaque juge existe en version EN ; la version anglaise passe le Tribunal complet |
| N.11 | Incohérences de comptage (50/52/54 prompts, 15/16 juges) | Corrigées dans tout le dossier : **54 prompts, 16 juges** |
| N.12 | Juges « Goodhart-isables », risque de non-convergence | Ajouts : les reproches doivent citer le texte exact (vérifié mécaniquement) ; calibration des juges sur des textes de qualité connue (vos exemples notés par vous) avec suivi du taux de faux positifs ; après 3 boucles sans convergence → arbitrage humain dans la console, jamais de seuil abaissé en silence |
| N.13 | Dépôt légal et mentions oubliés | Ajout à la fabrication : page de copyright complète générée (éditeur SAS AXION-IA, ISBN, année, mention IA choisie) + **dépôt légal BnF** pour les livres imprimés dans la checklist K.6 |
| N.14 | Sujets sensibles et bios d'experts fictifs | Politique éditoriale bloquante : pas de conseils médicaux/financiers/juridiques présentés comme émanant d'un expert qualifié fictif ; les bios de personas n'inventent JAMAIS de diplômes, titres ou expériences vérifiables ; disclaimers automatiques par catégorie de sujet ; un juge de conformité éditoriale scanne ces risques |
| N.15 | Aucun contrôle de plagiat | Ajout d'une étape bloquante avant fabrication : contrôle de similarité (n-grammes + recherche web d'extraits) contre les œuvres existantes ET contre vos propres livres déjà publiés |
| N.16 | Banc d'Essai survendu | Recadré en L.3 : tests via API = proxy assumé, versions et dates de test affichées dans le livre |
| N.17 | Accessibilité européenne (EAA, applicable aux ebooks depuis juin 2025) | La fabrication produit des **EPUB accessibles** : structure sémantique, métadonnées d'accessibilité, alt-texts, contrastes, navigation — intégré à la checklist K.6 (c'est aussi un argument qualité) |
| N.18 | Périmètre énorme pour un fondateur solo, zéro NFR | Reconnu : la roadmap par lots est la réponse (chaque lot est utilisable seul, le lot 1 prouve la valeur avant d'investir la suite) ; ajout des exigences non-fonctionnelles : gestion des secrets (les clés API ne transitent jamais en clair), sauvegardes base + assets, monitoring des runs (alertes échec/coût), journal d'audit complet. L'effort de développement sera chiffré lot par lot au démarrage de chaque lot |
| N.19 | Contraintes Virtual Voice non vérifiées | Marquées « à vérifier à l'implémentation » en G.2/N.6 — les règles Amazon bougent ; l'agent de veille mensuel les couvre |
| N.20 | Détails techniques fragiles | Corrigés : rendu Chart.js via Chromium headless (ajouté à la stack) ; le Juge Écoute croise DEUX moteurs STT pour distinguer erreur de synthèse et erreur de transcription ; l'anti-redondance inter-livres est avancée au lot où les déclinaisons multi-publics apparaissent |

## N.21 Ce que cet audit change à la promesse

La promesse tient — mais elle est désormais **prouvable** : chaque point faible identifié a une réponse d'architecture, et les deux compromis irréductibles sont affichés au lieu d'être cachés : (1) votre checkpoint de 30-45 minutes par livre — c'est le prix d'une qualité que l'IA ne peut pas s'auto-certifier ; (2) l'audio maison n'a pas de canal Audible aujourd'hui. Un dossier qui n'aurait pas survécu à cet audit n'aurait pas mérité le mot « perfection ».
