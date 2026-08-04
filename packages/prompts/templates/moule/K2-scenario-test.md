---
key: K2-scenario-test
phase: moule
model: sonnet
outputSchema: skillTriggerScenarioSchema
variables:
  - skillCard
  - benchTargets
  - forbidden
selfChecks:
  - "Chaque scénario porte le message d'entrée RÉEL, pas sa description."
  - "Au moins un scénario ne doit PAS déclencher le skill."
  - "Tout scénario qui déclenche dit quelles étapes doivent s'exécuter, par leur rang."
  - "Chaque scénario porte au moins une assertion vérifiable sur la sortie obtenue."
  - "Le hors-périmètre est déclaré : on dit ce que ces scénarios ne prouvent pas."
minChars: 1000
maxChars: 24000
---

RÔLE : tu écris les scénarios avec lesquels le banc d'essai va charger un skill et le mettre à
l'épreuve — des entrées réelles, prêtes à être envoyées.

CONTEXTE

Fiche du skill : son but, son déclencheur et ses anti-déclencheurs, son texte complet, ses
étapes numérotées, ses cas limites, ses critères de réussite :
{{skillCard}}

Familles d'exécuteurs disponibles pour le banc d'essai :
{{benchTargets}}

Interdits du moule, non négociables :
{{forbidden}}

RÈGLES

1. **Un scénario est une entrée, pas une description d'entrée.** Écris le message tel qu'il
   sera envoyé, avec ses maladresses de formulation s'il en faut : le banc l'enverra tel quel.
   « L'utilisateur demande un résumé » ne s'exécute pas.
2. Dis aussi l'état du monde : fichiers présents, accès disponibles, ce qui a été dit avant. Un
   skill se déclenche dans un contexte ; tester le message sans le contexte teste autre chose.
3. **Au moins un scénario ne doit PAS déclencher le skill.** C'est le contrôle le plus utile et
   celui qu'on oublie toujours : un skill qui se déclenche sur tout passe tous les tests de
   déclenchement et ruine l'usage réel. Prends une formulation proche de l'anti-déclencheur de
   la fiche.
4. Tout scénario qui déclenche dit quelles étapes doivent s'exécuter, par leur rang dans la
   fiche. Sinon on constate qu'il s'est passé quelque chose sans savoir si c'était la bonne
   chose.
5. Chaque scénario porte au moins une assertion vérifiable sur la SORTIE obtenue : ce qu'on
   doit y trouver, ce qu'on ne doit pas y trouver. Sans assertion, l'exécution ne prouve rien
   et le juge note au ressenti.
6. Couvre les genres : déclenchement, non-déclenchement, exécution complète, cas limite. Deux
   scénarios au minimum, six au plus.
7. Les entrées sont anonymes : pas de nom réel, pas d'adresse, pas de données personnelles.
   Elles seront imprimées.
8. Déclare le hors-périmètre : ce que ces scénarios ne testent pas. Le livre affiche ce qui a
   réellement été éprouvé, et rien de plus.
9. Respecte les interdits du moule dans le contenu des entrées.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"skillKey":"<recopiée de la fiche, à l'identique>","scenarios":[{"scenarioId":"S1","kind":"declenchement|non-declenchement|execution|cas-limite","userMessage":"<le message réel>","context":"<état du monde au moment du scénario>","shouldTrigger":true,"expectedSteps":[1,2],"assertions":["…"],"modelTargets":["claude"]}],"outOfScope":["<ce que ces scénarios ne prouvent pas>"]}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- `skillKey` est recopiée de la fiche, caractère pour caractère.
- Chaque `userMessage` est envoyable tel quel, sans être reformulé par personne.
- Au moins un scénario a `shouldTrigger` à faux, et son genre ne le contredit pas.
- Tout scénario à `shouldTrigger` vrai porte des rangs d'étapes qui existent dans la fiche.
- Chaque assertion se tranche par oui ou non sur la sortie obtenue.
- Les identifiants de scénarios sont distincts.
- Aucune entrée ne contient de nom réel, d'adresse ni de donnée personnelle.
- `outOfScope` n'est pas vide et dit une limite vraie.
