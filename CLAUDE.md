# BookForge — Règles de codage autonome

- Les specs sont dans docs/ (01→19). Elles PRIMENT sur toute intuition. Écart nécessaire
  → l'inscrire dans DECISIONS.md (quoi, pourquoi, impact) et continuer.
- Avancer lot par lot (docs/17, §4). INTERDIT de commencer un lot si le gate du
  précédent n'est pas vert. INTERDIT de désactiver/ignorer un test pour passer un gate.
- À chaque lot : coder + tests du lot (docs/16) + `pnpm gate` + relecture adversariale
  (§5) + corriger + commit conventionnel (`lot-N: …`). Puis lot suivant, sans pause.
- TypeScript strict, zod aux frontières, aucun `any` non justifié, aucun secret en dur.
- Toute fonctionnalité touchant quota Claude, fichiers utilisateur ou argent (calculs KDP)
  = tests obligatoires AVANT implémentation (TDD sur ces zones).
- Si une ambiguïté réelle bloque : choisir l'option la plus simple compatible avec les
  docs, la noter dans DECISIONS.md, continuer. Ne JAMAIS s'arrêter pour demander.
- Paralléliser au sein de chaque lot selon docs/17 §4 bis : escouades en worktrees
  isolés, un seul écrivain par paquet, l'orchestrateur intègre seul, gate après chaque
  merge. Zones single-writer : packages/shared, schema.prisma+migrations, config monorepo.
- Journal de bord : append dans PROGRESS.md à chaque fin de lot (fait, décisions, dette).
