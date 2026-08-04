---
key: P2-cas-de-test
phase: moule
model: sonnet
outputSchema: artifactTestPlanSchema
variables:
  - artifactCard
  - audience
  - benchTargets
  - forbidden
selfChecks:
  - "Chaque cas remplit TOUS les emplacements obligatoires de la fiche, avec des valeurs concrètes."
  - "Les cas sont réellement différents : ils cherchent chacun à mettre en défaut autre chose."
  - "Au moins un cas n'est pas nominal."
  - "Chaque cas dit quels critères de la fiche il met à l'épreuve, par leur identifiant."
  - "Le hors-périmètre est déclaré : on dit ce que ce jeu de cas ne prouve pas."
minChars: 1000
maxChars: 24000
---

RÔLE : tu écris les cas d'entrée avec lesquels le banc d'essai va RÉELLEMENT exécuter un
prompt du catalogue — des entrées prêtes à être injectées, pas des exemples d'illustration.

CONTEXTE

Fiche de l'artefact à tester : son objectif, son texte, ses emplacements à remplir avec leurs
valeurs d'exemple, ses critères de réussite :
{{artifactCard}}

Public du livre — les cas doivent ressembler à ce que CE lecteur apportera vraiment :
{{audience}}

Familles d'exécuteurs disponibles pour le banc d'essai :
{{benchTargets}}

Interdits du moule, non négociables :
{{forbidden}}

RÈGLES

1. **Un cas est exécutable ou n'est pas un cas.** Chaque emplacement obligatoire de la fiche
   reçoit une valeur concrète, du bon type, assez fournie pour que la sortie soit jugeable. Un
   emplacement laissé vide laisserait une paire d'accolades non résolue partir au modèle, et
   c'est la sortie de ce prompt cassé qui serait notée.
2. Deux à trois cas, cinq au plus. Ils ne se ressemblent pas : chacun déclare ce qu'il cherche
   à mettre en défaut. Trois cas qui explorent la même facette coûtent trois exécutions et
   n'apportent qu'un seul renseignement.
3. **Au moins un cas n'est pas nominal.** Un prompt qui réussit son cas idéal n'a rien prouvé :
   c'est le comportement par défaut. Prévois un cas limite (entrée pauvre, très longue,
   ambiguë, hors sujet partiel) ou adversarial (entrée qui pousse le modèle à sortir de son
   format, à inventer une donnée, à répondre à côté).
4. Le comportement attendu se décrit assez précisément pour pouvoir être contredit. « Une
   bonne réponse » ne se vérifie pas ; « cinq puces, chacune commençant par un verbe, aucune
   donnée chiffrée absente de l'entrée » se vérifie.
5. Chaque cas nomme les critères de la fiche qu'il met à l'épreuve, par leur identifiant. Un
   cas qui n'éprouve aucun critère déclaré ne sert qu'à consommer du quota.
6. Les entrées sont vraisemblables pour le public du livre, et anonymes : pas de nom réel de
   personne ni d'entreprise, pas d'adresse, pas de données personnelles. Ces entrées seront
   imprimées.
7. Déclare le hors-périmètre : ce que ce jeu de cas ne teste pas. Le livre affiche
   honnêtement l'étendue réelle des tests — un périmètre passé sous silence ferait croire à
   une couverture complète.
8. Respecte les interdits du moule dans le contenu des entrées.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"artifactKey":"<recopiée de la fiche, à l'identique>","cases":[{"caseId":"T1","kind":"nominal|limite|adversarial","intent":"<ce que ce cas cherche à mettre en défaut>","slotValues":{"<nom d'emplacement>":"<valeur concrète>"},"expectedBehaviour":"…","criteriaChecked":["C1"],"modelTargets":["claude"]}],"outOfScope":["<ce que ce jeu de cas ne prouve pas>"]}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- `artifactKey` est recopiée de la fiche, caractère pour caractère.
- Pour chaque cas, reprends la liste des emplacements obligatoires de la fiche et vérifie
  qu'aucun ne manque dans `slotValues`.
- Aucune valeur d'emplacement n'est un vœu du genre « votre sujet » : ce sont des valeurs
  injectables.
- Les identifiants de cas sont distincts, et au moins un cas a un genre autre que `nominal`.
- Chaque `criteriaChecked` cite des identifiants qui existent réellement dans la fiche.
- Aucune entrée ne contient de nom réel, d'adresse ni de donnée personnelle.
- `outOfScope` n'est pas vide et dit une limite vraie.
