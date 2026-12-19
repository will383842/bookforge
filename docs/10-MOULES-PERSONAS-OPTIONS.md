# 10 — Moules, personas, narration, publics : les options de lancement

## 1. Le formulaire de lancement (wizard, doc 14) — champs contractuels

| Champ | Type | Défaut | Effet |
|---|---|---|---|
| Titre (+ sous-titre optionnel) | texte | — | seule saisie OBLIGATOIRE |
| Moule | choix (9) | essai | structure, prompts additionnels, juges (annexe 99 L.2) |
| **Nombre de mots** | slider + saisie **5 000-50 000** | 25 000 | cascade complète doc 06 §3 |
| Nombre de chapitres | auto / forcé (mode avancé) | auto | l'architecte s'y plie |
| Persona (nom d'auteur) | choix + création rapide | dernier utilisé | voix + bio + nom publié |
| Profil de narration | choix / « analyser un narrateur… » | selon moule | mécaniques E1 |
| Public | choix (5) | grand-public | calibrage prompts + juges (L.2bis) |
| Curseurs | technicité, ton, densité, humour (0-100) | selon moule/public | injectés à la compilation |
| Langues | FR / FR+EN | FR | FR+EN est un choix explicite ; déclenche doc 12 |
| Formats | ebook / +print / +grands caractères / +audio(V1.1) | ebook+print | plan de fabrication |
| **Marque Axion-IA (toggle 3 niveaux)** | aucune / mention discrète / livre de marque | aucune | « aucune » : zéro référence à axion-ia.com, vérifié mécaniquement (scan du manuscrit) — la page « message aux lecteurs » (doc 09 §6) est alors sans invitation ni QR, la page de titre sans logo éditeur ; « mention discrète » : bio d'auteur + **page Axion-IA sobre en fin de livre (doc 09 §6 bis)** + page « message aux lecteurs » avec invitation et QR (doc 09 §6, surfaces autorisées hors décompte) + au maximum 2 références contextuelles naturelles dans le corps (comptées et bloquées au-delà — jamais de ton publicitaire, le Juge Voix y veille) ; « livre de marque » : corpus R6 complet, méthode AXION en fil rouge, page Axion-IA enrichie (doc 09 §6 bis), ton de la marque. Modifiable par édition (une mise à jour peut activer/désactiver la marque) |
| Couverture | IA (si clé) / import / SVG typographique | selon config | ADR-3 |
| Checkpoint sommaire | oui/non | **non** (le parcours par défaut va jusqu'au bout sans pause ; le sommaire reste visible et modifiable pendant la génération) | CHECKPOINT-1 (doc 06) |
| Plafonds | temps max, boucles max | config globale | garde-fous quota |

Tout sauf le titre a un défaut : « je colle un titre, je clique Générer » reste le parcours minimal.

## 2. Personas (`AuthorPersona`)

Création en 2 minutes dans l'UI : nom de plume, bio (contrôle N.14 : un juge vérifie qu'aucun diplôme/titre vérifiable n'est inventé ; suggestion de reformulation), style guide par formulaire guidé (exemples inclus) OU généré par interview éclair (5 questions), extraits d'étalonnage optionnels. Contrôle anti-homonymie : recherche web du nom de plume avec rapport (risque de confusion avec un auteur existant).

## 3. Profils de narration (`NarrationProfile`)

Seeds : 3 profils décrits mécaniquement (« Fable à deux mentors », « Frontal provocateur », « Anecdotes en rafale bienveillantes ») — descriptions analytiques, zéro extrait protégé (N.7). Bouton « Analyser un narrateur » : vous saisissez un nom/livre → agent d'analyse (recherche web de sources publiques d'analyse littéraire) → nouveau profil descriptif proposé, éditable, ajouté à la bibliothèque.

## 4. Moules (`Mold.config` — schéma zod `MoldConfig`)

Chaque moule déclare : structure (surcharge du gabarit doc 09), fourchette mots/chapitre, ratio visuels, **gabarits additionnels propres au moule** (ex. moule prompts-book : clés `P1-fiche-artefact`, `P2-cas-de-test`, `P3-variantes`, `P4-erreurs-classiques`), juges actifs + seuils surchargés, règles de fabrication (mise en page fiches pour les artefacts), règles buzz spécifiques. Règle de comptage SANS ambiguïté : le catalogue cœur compte **57 gabarits** (référentiel des tests) ; les gabarits de moule sont des `PromptTemplate` supplémentaires de phase `moule`, déclarés par la config du moule qui les possède — les tests vérifient « 57 + somme des gabarits déclarés par les moules seedés ». Ajouter un moule = ajouter un fichier de config + ses gabarits + seeds, AUCUN code nouveau (critère d'acceptation du lot 3).

## 5. Livres-artefacts : connecteurs du banc d'essai

Les tests multi-modèles (ChatGPT, Gemini) nécessitent des accès que l'abonnement Claude ne couvre pas. Implémentation : interface `TestRunner` avec `ClaudeRunner` (passerelle Max — toujours disponible), `OpenAiRunner`/`GeminiRunner` actifs seulement si clés fournies dans les réglages. Sans clés : les artefacts sont testés sur Claude uniquement et le livre l'affiche honnêtement (« testés sur Claude <version>, <date> ») — J16 adapte son verdict au périmètre réellement testé.
