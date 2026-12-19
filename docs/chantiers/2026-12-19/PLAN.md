# BookForge complet : le plan

**But : chaque livre est clair, captivant et bien présenté, du questionnaire jusqu'aux fichiers prêts pour Amazon.** Contrôlé deux fois, codage lancé le 19/12/2026. « Best-seller » est l'objectif, personne ne peut le garantir.

## Où tout se passe
- **Coder BookForge** : dans le cloud, avec ton forfait Max. Les tests tournent sur GitHub.
- **Écrire les livres** : sur GitHub, dépôt privé, sans serveur à toi. Crédits API par défaut, passage au forfait Max possible entre deux étapes sans rien refaire.
- **Ton PC** : Chrome seulement. Ni Docker ni travail lourd, donc mémoire épargnée. Les crédits API seuls ne suffisaient pas : il faut déplacer tout l'outil.
- **Ton écran** : la console BookForge qui existe déjà (apps/studio), avec son menu à gauche, rendue plus simple. Elle s'ouvre dans Chrome depuis ton PC, sans serveur. On garde son menu, ses couleurs et ce qui sert, on ne refait pas un second écran à côté. Une question à la fois, puis le suivi de chaque livre (étape, dépense, textes à lire) avec deux boutons, « Oui, continue » et « À revoir ». L'écriture reste sur GitHub. Le formulaire GitHub est construit d'abord et reste en secours. Rien n'est codé pour cet écran avant ton accord sur la maquette.
- **Parler d'Axion-IA.com** : un interrupteur pour chaque livre, éteint par défaut. Éteint : aucune page, aucune mention. Allumé : une page à la fin, ou citée aussi dans les chapitres.

## L'équipe : 11 postes, aucun à ajouter
- **Préparer** : stratège (promesse, « Le livre en 1 minute »), documentaliste (faits, histoires, questions des lecteurs), vérificateur des faits (avant et après l'écriture), architecte (une fiche détaillée par chapitre).
- **Écrire** : gardien du style (une recette de chapitre par style), rédacteur (trois équipes), rédacteur en chef (logique et harmonie du livre entier).
- **Contrôler** : lecteurs (12 ans, salarié, dirigeant, senior, sceptique), correcteur (dernière passe après toutes les retouches).
- **Finir** : visuels et mise en page, vente et visibilité.
- **Ordre de priorité** : clarté, puis vérité, puis type de livre, puis style.

## L'ordre pour chaque livre
1. Questionnaire : ton titre, jamais changé, le nom d'auteur, le type de livre, le sujet, le lecteur, tes histoires vraies, le style, parler ou non d'Axion-IA.com, le format. Résumé à confirmer avant toute dépense.
2. Stratégie, vraies questions des lecteurs, recherches, sommaire. Les faits faux sont retirés avant d'écrire. **Ton accord n° 1** : promesse et sommaire, chacun refusable séparément.
3. Introduction et chapitre 1, lus par les lecteurs. **Ton accord n° 2.**
4. Trois équipes écrivent trois chapitres à la fois, à partir du même dossier. Contrôle, correction, puis vérification des passages entre chapitres avant les trois suivants.
5. Faits et schémas, puis lecture du livre entier dans l'ordre, corrections ciblées, orthographe et mise en page.
6. Couverture : BookForge prépare la demande, tu déposes l'image ChatGPT, il ajoute le dos et l'arrière.
7. Contrôle final en 16 points, puis **ton accord n° 3** sur le livre complet.

**Contrôle final** : sujet compris dès le début, page ouverte au hasard comprise, 12 ans, pas de jargon, faits sourcés, histoires vraies ou annoncées comme inventées, ni redite ni contradiction, une chose apprise par chapitre, style respecté, passages où l'on décroche, toutes les pages vérifiées. Une erreur de fait, un auteur d'inspiration cité ou un fichier défectueux bloque le livre.

**La logique du livre, vérifiée à quatre moments**
- **Avant d'écrire** : l'architecte fixe ce que chaque chapitre apprend, ce qu'il reprend du précédent et ce qu'il prépare pour le suivant.
- **Pendant** : le juge « harmonie » compare chaque chapitre à ce plan et aux chapitres déjà écrits : passage de l'un à l'autre, redites, contradictions, promesses non tenues.
- **À la fin** : le rédacteur en chef lit le livre entier dans l'ordre. Tout passage modifié est rejugé.
- **Pour les schémas** : chacun est jugé avec le passage qu'il illustre (mêmes mots, mêmes chiffres, même message, bon endroit), puis tous sont comparés entre eux. Si le texte change, son schéma est revérifié. Après trois refus, il est retiré, jamais accepté d'office.

**Corriger sans tourner en rond**
- **Quatre arrêts intermédiaires** : sommaire, introduction et chapitre 1, chaque chapitre, puis chaque groupe de trois chapitres. Un défaut est corrigé avant d'écrire la suite.
- **Une correction par chapitre, puis une par groupe de trois**, cinq reproches au plus, les plus graves d'abord. La nouvelle version n'est gardée que si elle est meilleure.
- **À la fin** : des lecteurs lisent tout le livre dans l'ordre. Leurs remarques sont réunies en une seule liste, sans doublon, puis triées : « bloquant » ou « simple goût ».
- **Seuls les passages touchés sont réécrits et revérifiés**, avec les liens vers les chapitres voisins. Jamais tout le livre.
- **Deux tours de correction finale au plus**, le second pour les défauts bloquants seulement. S'il en reste, l'outil s'arrête, te montre les passages et te laisse décider.
- **Un même défaut dans trois chapitres** : on ajoute une note propre à ce livre, une seule fois, puis on te demande.

## Les étapes (part du travail estimée, en lignes de code)
1. **Textes clairs et essai, 9 %** (960 lignes). Contrôle automatique sur GitHub d'abord. Le rédacteur reçoit enfin les histoires de son chapitre et les règles de ses juges. Essai sur l'introduction, le chapitre 1 et un chapitre du milieu du « Second », lu par toi, un enfant d'environ 12 ans et un adulte. **Sans ton oui, on corrige avant la suite de l'écriture.**
2. **Crédits API et argent, 10 %** (1 350 lignes). Accès fiable, bascule automatique compte A, puis B, puis C, comme dans le système existant d'Axion-IA.com : compte vide ou clé refusée, on passe au suivant ; simple ralentissement, on attend. Le même appel n'est jamais payé deux fois, et le plafond compte les trois comptes ensemble. Montant réservé avant chaque appel, plafond par livre, droits Amazon corrigés sous 9,99 €.
3. **Écriture sur GitHub, formulaire et suivi, 13 %** (1 880 lignes). Reprise seule après arrêt, sauvegarde toutes les 20 minutes, e-mail quand le livre t'attend, seul ton compte peut répondre. Réparer les réponses sans effet. Un livre simulé complet, sans dépense, passe avant le premier vrai livre.
4. **Questionnaire et équipes, 21 %** (3 130 lignes), en deux parties : 4a questionnaire, histoires, recettes de style, fiches de chapitre et accord n° 1 ; 4b trois équipes en parallèle et « à revoir » ciblé.
5. **Relecteurs et contrôle final, 20 %** (3 030 lignes). Quatre juges au lieu de douze, testés sur un livre piégé et sur de vrais chapitres ratés. Une correction par chapitre, une par groupe de trois, puis question à toi. Les trois équipes ne servent sur un vrai livre qu'une fois ces juges prêts.
6. **Présentation et visibilité, 15 %** (2 200 lignes). Ton format habituel d’abord, un format poche (11 × 18 cm), un bouton pour changer la taille d’un livre déjà écrit, schémas que tu valides, accord entre schémas et texte, toutes les pages contrôlées, page légale, sources, fiche Amazon, page pour Google, Bing et les IA.
7. **Couverture, 4 %** (480 lignes). Fond blanc, une image forte, texte intégré. Tu crées et corriges l'image dans ChatGPT avec la demande préparée par l'outil. Si elle est refusée : autre image, ou titre posé par l'outil.
8. **Preuve finale, 8 %**. Deux vrais livres courts, de types et de styles différents, sans toucher au code entre les deux, lus par de vrais lecteurs, avec une épreuve papier avant la vente.

Les étapes 2, 3 et une partie des 5 et 6 avancent pendant que tu lis l'essai.

## Plusieurs langues, quand tu le demandes
- Le livre français est d'abord terminé. Ensuite tu ajoutes une langue, le jour même ou des mois plus tard. Aucune ne part seule, et le français n'est jamais modifié.
- **Claude traduit, avec son modèle le plus fort** à toutes les étapes, pas un traducteur phrase par phrase. Il lit tout le livre avant d'écrire, puis réécrit chaque chapitre comme un auteur du pays.
- **Deux contrôles séparés** : un relecteur natif cherche ce qui sonne étranger, un autre compare au français (oubli, contresens, chiffre changé). Puis lecture du livre entier.
- **Le premier livre de chaque langue est lu par un vrai natif** avant la vente.
- Environ 10 à 15 $ par langue, à mesurer. Plafond proposé : 20 $.

## L'auteur du livre
- Le nom d'auteur est choisi à la première question, pour chaque livre : Williams Jullin, un autre nom de plume, ou un nouveau.
- **Une fiche par auteur**, remplie une seule fois et réutilisée : nom, photo, parcours vrai, site. Le style d'écriture se choisit à part.
- **La fiche se remplit dans la console, page « Auteurs » du menu à gauche.** Tu la modifies ou l'étoffes quand tu veux. Les nouveaux livres prennent la dernière version ; un livre fini ne change que si tu cliques sur « Mettre à jour la biographie ».
- BookForge en tire quatre textes adaptés au sujet : trois lignes au dos du livre, une page « À propos de l'auteur » à la fin, un court « Pourquoi j'ai écrit ce livre » au début, et le texte de la page auteur d'Amazon.
- Uniquement des faits fournis par toi : aucun diplôme, client ou chiffre inventé, même pour un nom de plume. Tu valides ces textes avec le livre fini.
- Ces pages suivent le livre dans chaque langue.

## Interface et moteur en harmonie
- Chaque question du formulaire est réellement utilisée par le moteur.
- Chaque pause affiche un message et une réponse possible.
- Un test par réponse vérifie l'effet réel, pas seulement le message. Puis un livre d'essai simulé subit coupure, refus, plafond atteint et passage API/forfait.

## Qualité du code, coût et durée
- On ne repart pas de zéro : BookForge compte environ 117 000 lignes, tests compris, et son moteur est gardé.
- 47 tâches, environ 14 000 lignes (sans compter l'écran moderne, ajouté ensuite) à écrire ou à modifier (estimation). Le croisement de 19 agents en a ajouté environ 4 400 : 87 remarques contrôlées, 77 confirmées, 8 déjà prévues, 2 fausses. Un second contrôle de 8 agents : 26 remarques, 24 confirmées et intégrées, 2 fausses. Sonnet code, Opus conçoit et relit l'argent, les clés et les données. Une relecture par tâche, davantage pour ces trois sujets.
- **Par livre** : 20 à 75 $ de crédits API, probablement 35 à 40 $. C'est un calcul, la mesure viendra avec le premier livre. Plafond proposé : 60 $, alerte à 40 $.
- **Durée** : écrire ce code représente environ 20 minutes de calcul pour moi. Les tests, les relectures, les corrections et tes lectures s'ajoutent et prendront bien plus. Je donnerai une durée totale après l'étape 1, mesurée.
- **Fiche d'avancement habituelle** : pourcentage total, par étape, une ligne par tâche, dates, ce que j'attends de toi. Créée, dans `BookForge/avancement`.

## Écarté, car inutile maintenant
Serveur, 12 juges sur 3 tours, directeur IA en plus, 5 styles de mise en page, roman, livre relié, publication automatique sur Amazon, note de « best-seller », titres proposés par l'outil, dessin obligatoire par chapitre, image filée sur tout le livre (une des causes de la confusion du « Second »), nouveaux postes.

## Ce que j'attendrai de toi
- **Étape 1** : lire l'essai, avec un enfant d'environ 12 ans et un adulte si possible. Trois textes écrits par toi et tes histoires vraies aideraient beaucoup le style.
- **Avant l'essai** : ton accord pour mettre des extraits du « Second », puis tes manuscrits, et les clés des comptes A, B et C dans le dépôt privé. Tu saisis les clés toi-même, et un jeton du forfait Max si tu veux pouvoir basculer.
- **Avant le premier vrai livre** : le plafond de dépense et le format papier habituel. Pour le style « L'art de la manipulation », le nom exact de l'auteur, car plusieurs livres portent un titre proche.
- **Étape 8** : un lecteur d'environ 12 ans et deux adultes, puis le dépôt sur Amazon, que tu fais avec une fiche pas à pas.
- **Après** : dire si on refait « Le Second » en entier. Le livre actuel reste intact.
