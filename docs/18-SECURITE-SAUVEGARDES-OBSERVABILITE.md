# 18 — Sécurité, sauvegardes, observabilité (contexte : machine personnelle)

## 1. Secrets

- Jeton Claude : géré par le CLI Claude lui-même (la passerelle ne le lit ni ne le stocke). Clé OpenAI éventuelle : `~/BookForge/secrets/` chmod 600, chargée en mémoire au démarrage, JAMAIS en base, jamais dans les logs (filtre de rédaction dans le logger : motifs `sk-…` masqués), jamais dans les exports ni les rapports.
- Le repo ne contient aucun secret ; `.env.example` documente tout ; `bookforge doctor` vérifie les permissions du dossier secrets.

## 2. Sauvegardes (vos livres sont un actif)

- Quotidien automatique (au premier démarrage du jour) : dump PostgreSQL compressé + archive incrémentale de `assets/` et `exports/` → `~/BookForge/backups/` (rotation : 7 quotidiennes, 4 hebdomadaires, 6 mensuelles).
- `bookforge backup` (manuel) et `bookforge restore <date>` — restore TESTÉ en CI (doc 16) : c'est le test qui compte.
- Rappel UI discret si le dossier backups n'est pas couvert par une sauvegarde externe (Time Machine/cloud perso) — recommandation, pas d'implémentation cloud.

## 3. Observabilité locale

- Logs structurés (pino) → fichier tournant `~/BookForge/logs/` + niveau warn/error répliqué dans `AppEvent` (visible écran Journal).
- Métriques simples en base : durée/étape, boucles/chapitre, consommation estimée/fenêtre quota — affichées dans le rapport qualité et l'écran Réglages (santé du système).
- Alerte UI (bandeau + notification système) sur : run failed, arbitrage requis, disque < 5 Go, sauvegarde en échec, session Claude expirée.

## 4. Intégrité

- Toute écriture disque (assets/exports) suivie d'une vérification de taille/checksum enregistrée.
- Transactions Prisma autour de toute transition d'état multi-tables (run + steps + artefacts).
- `Book.deletedAt` : la suppression d'un livre est douce + purge explicite séparée (« vider la corbeille ») qui exige confirmation et fait une sauvegarde préalable.
