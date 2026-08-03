# 14 — UI/UX : le Studio BookForge

Ambition : moderne, chaleureux, d'une simplicité radicale — le parcours cœur tient en une phrase : **je colle un titre, je clique, je reviens valider un livre fini.** Tout le reste est accessible mais jamais imposé.

## 1. Design system

- Next.js + Tailwind 4 + shadcn/ui, thème clair/sombre auto. Personnalité visuelle : studio d'édition premium — fond neutre chaud, une couleur d'accent (indigo profond), typographie éditoriale (Inter UI + une serif d'affichage pour les titres de livres), beaucoup d'air, cartes « couverture » partout où on parle d'un livre.
- Micro-animations sobres (framer-motion) : progression, transitions d'états, jamais de gadget. États vides soignés (premier lancement = écran d'accueil qui explique en 3 cartes). Toute action destructive = confirmation + annulable quand possible. Raccourcis clavier (Cmd+N nouveau livre, Cmd+K palette de commandes).
- Langue : FR impeccable (l'UI d'un outil d'édition est sa première preuve de sérieux).

## 2. Les écrans

**Bibliothèque (accueil)** — grille de couvertures avec statut vivant (badge : en génération 42 % · en pause quota, reprise 14:30 · à valider · prêt · publié · mise à jour disponible). Barre système discrète en haut : état Claude Max (fenêtre de quota), docker, disque, dernière sauvegarde — vert = invisible, problème = bandeau clair avec le bouton qui répare (`doctor`).

**Nouveau livre (wizard 3 étapes, 60 secondes)** — 1) Titre (+ suggestion de sous-titres en un clic). 2) Les choix (doc 10) présentés en cartes visuelles avec défauts intelligents pré-sélectionnés ; mode avancé replié (chapitres forcés, curseurs, plafonds). 3) Récapitulatif honnête : structure prévue, estimation temps/fenêtres de quota, ce qui sera demandé (checkpoints) → **Générer**.

**Génération (le tableau de bord vivant)** — timeline verticale du pipeline (étapes cochées, en cours animée, à venir), narration en langage humain (« Le Tribunal relit le chapitre 4 — 2e boucle : le Juge Ennui veut plus d'histoires »), compteurs (mots écrits/objectif, chapitres validés, boucles), flux des événements. Boutons : pause, voir les prompts compilés (rapport VÉRIF-PROMPTS), arrêter proprement. En pause quota : affichage clair de la reprise auto. Notification système (+ son discret optionnel) aux checkpoints et à la fin.

**Livre (l'atelier)** — onglets : **Manuscrit** (sommaire à gauche, lecture/édition au centre — éditeur Markdown en rendu riche, diff entre versions, bouton « régénérer cette section avec consigne » ; scores des juges par chapitre en marge, cliquables vers les reproches cités) · **Visuels** (galerie, régénérer/remplacer/uploader) · **Couverture** (studio doc 11 ; deux vues commutables — **face avant** avec aperçu Amazon et vignette 80 px, **full-wrap déplié** avec 4e éditable, zones de sécurité et emplacement du code-barres matérialisés, doc 11 §4) · **Faits** (les faits critiques à valider — N.1) · **Prompts** (les 57 compilés, éditables, rapport de vérification) · **Qualité** (rapport complet lisible) · **Traduction EN** (miroir du manuscrit) · **Exports** (kit KDP téléchargeable, **paquet web** — doc 13 §3 bis, checklist) · **Éditions** (historique, mises à jour — doc 15 ; **écran « Publication »** par édition : saisie ASIN/URL/ISBN broché et coche « page du site en ligne » — doc 15 §2 bis, avec signalement visible tant que le paquet web est incomplet).

**Checkpoint final (l'écran le plus important)** — parcours guidé de 30-45 min conçu comme une lecture plaisante : intro + conclusion + meilleur/pire chapitre, 15 faits critiques (source d'un clic), couverture en situation (**face avant ET full-wrap déplié** — la 4e se relit là, pas ailleurs), extraits EN, checklist Previewer, rapport qualité synthétique. Deux issues : **Valider → prêt à publier** (le kit s'ouvre) ou **Renvoyer avec notes** (vos notes deviennent des consignes de réécriture ciblée).

**Autres** — Personas & Narrateurs (cartes, création guidée) · Réglages (connexion Claude Max avec état du plan, clés optionnelles, dossiers, sauvegardes, plafonds) · Journal (AppEvents filtrables).

## 3. Exigences UX contractuelles (testées Playwright — doc 16)

1. Lancer un livre depuis zéro : ≤ 4 clics + saisie du titre.
2. Aucune opération > 2 s sans indicateur de progression honnête.
3. Fermer l'app pendant une génération est SANS CONSÉQUENCE (bannière de reprise au retour).
4. Tout état d'erreur affiche : cause en français simple + action de réparation en un bouton.
5. Le rapport qualité synthétique se lit en < 2 minutes ; chaque affirmation est cliquable vers sa preuve.
6. Accessibilité de l'UI : navigation clavier complète, contrastes AA.
