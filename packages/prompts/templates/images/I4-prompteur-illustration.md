---
key: I4-prompteur-illustration
phase: images
model: sonnet
outputSchema: illustrationPromptSchema
variables:
  - figKey
  - visualBrief
  - artDirection
  - identityCard
  - forbidden
selfChecks:
  - "La figKey rendue est RECOPIÉE du plan des visuels, caractère pour caractère."
  - "Le prompt interdit explicitement tout texte, lettre, chiffre ou logo dans l'image."
  - "Les ancrages de style et la palette sont repris de la charte, pas réinventés."
  - "Aucun cliché listé dans les dangers de la Carte d'Identité n'est demandé."
  - "Aucune personne réelle, aucune marque, aucune œuvre existante n'est nommée."
minChars: 1000
maxChars: 13000
---

RÔLE : tu rédiges le prompt qui sera envoyé au générateur d'images pour UNE illustration
d'ambiance, cohérente avec la charte visuelle du livre.

CONTEXTE

Cette illustration n'est produite que si le livre a choisi ce mode : elle est un poste
séparé, facultatif, et le livre doit rester complet sans elle.

Clé de la figure, telle que le texte la référence. Tu la RECOPIES :
{{figKey}}

Brief du visuel issu du plan des visuels — ce que l'image doit évoquer :
{{visualBrief}}

Charte visuelle du livre. Le style d'illustration, la palette et les interdits en viennent :
{{artDirection}}

Carte d'Identité du livre, dont les clichés du sujet à ne jamais représenter :
{{identityCard}}

Interdits du moule, non négociables :
{{forbidden}}

RÈGLES

1. L'image ne contient AUCUN texte : ni mot, ni lettre, ni chiffre, ni logo, ni enseigne, ni
   pancarte, ni écran affichant quelque chose de lisible. Le texte du livre est toujours posé
   par-dessus, en vectoriel. Une image où un contrôle automatique parvient à lire un
   caractère est rejetée sans discussion : c'est le premier motif de rejet du juge visuel.
2. Écris le prompt en anglais — c'est la langue sur laquelle les générateurs d'images sont
   les plus fidèles. Le texte alternatif, la légende et la justification restent dans la
   langue du livre.
3. Le prompt décrit une scène concrète : sujet, matière, lumière, cadrage, profondeur,
   ambiance. Une consigne abstraite rend une image générique, et une image générique se
   remarque immédiatement dans un livre.
4. Reprends les ancrages de style et les couleurs de la charte, tels quels. Une illustration
   qui ne ressemble pas aux autres abîme le livre entier, même si elle est belle seule.
5. Le prompt négatif liste ce qui doit être écarté : texte et lettres d'abord, puis les
   défauts habituels — mains et visages déformés, membres surnuméraires, perspective
   impossible, filigrane.
6. Aucune personne réelle, aucune marque déposée, aucune œuvre existante ni style d'artiste
   vivant nommé. Aucun élément identifiable qui exposerait le livre.
7. Aucun cliché du sujet listé dans les dangers de la Carte d'Identité, aucun interdit du
   moule.
8. Le texte alternatif dit ce que l'image apporte au lecteur, en une phrase complète. Il
   remplace l'image pour qui ne la voit pas.
9. Aucune promesse de résultat, aucun superlatif dans la légende.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"figKey":"…","imagePrompt":"…","negativePrompt":"…","aspectRatio":"1:1|3:2|2:3|16:9","styleAnchors":["…"],"paletteHex":["#000000"],"forbiddenElements":["aucun texte, aucune lettre, aucun chiffre visible","…"],"altText":"…","caption":"…","rationale":"…"}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- `figKey` est identique au caractère près à celle du brief.
- `imagePrompt` ne demande jamais, même indirectement, un mot, une lettre, un chiffre, une
  enseigne, une couverture de livre, un écran ou une pancarte lisible.
- `forbiddenElements` porte au moins une entrée qui interdit nommément le texte.
- `negativePrompt` écarte le texte ET les déformations d'anatomie.
- `styleAnchors` et `paletteHex` sortent de la charte, sans ajout de ton cru.
- Aucun nom de personne réelle, de marque, d'œuvre ou d'artiste vivant.
- Aucun cliché du sujet, aucun interdit du moule.
- `altText` se suffit à lui-même sans l'image.
