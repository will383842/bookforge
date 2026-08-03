# 09 — Structure du livre : le gabarit complet imposé

Structure contractuelle de tout livre non-fiction produit (le moule fiction a sa variante §4). Elle est encodée dans `MoldConfig.structure` et le plan de run la déroule — c'est la réponse exacte à l'exigence : « image, sommaire, résumé, préambule, introduction, corps et chapitres, conclusion, à retenir par chapitre, lexique, essentiels du livre ».

## 1. Ordre canonique (ebook FR ; miroir EN identique)

La colonne **Page print** donne la place imposée dans le brochage. Convention d'imprimerie appliquée sans exception : **recto = page impaire = belle page** (main droite), verso = page paire. Toute pièce marquée « recto » qui tomberait en page paire est précédée d'une page blanche insérée automatiquement — c'est le seul cas où la fabrication ajoute une page vide.

| # | Élément | Page print | Produit par | Notes |
|---|---|---|---|---|
| 1 | Couverture | — | Studio couverture (doc 11) | image + typo composée. En print, la couverture est un **full-wrap** : panneau arrière (4e), dos, face avant — doc 11 §4 |
| 2 | **Faux-titre** | 1 (recto) | fabrication | titre seul, composé grand, rien d'autre. C'est lui qui cale toute la pagination qui suit |
| — | page blanche | 2 (verso) | fabrication | insérée d'office |
| 3 | **Page de titre** | 3 (recto) | fabrication | titre, sous-titre, persona ; **logo éditeur** (Axion-IA) et nom du site si le toggle marque (doc 10 §1) ≠ « aucune » — au niveau « aucune », le scan mécanique interdit toute référence |
| 4 | **Copyright / mentions légales** | 4 (verso) | fabrication | éditeur et raison sociale, auteur, année, « tous droits réservés », ISBN, mention IA choisie, dépôt légal (print), contact. Verso de la page de titre — jamais ailleurs |
| 5 | **Message aux lecteurs** | 5 (recto) | gabarit fixe (§6) | mot court signé de l'auteur ; invitation à la lettre d'information + **QR traçable** (print) ou lien (ebook) **selon le toggle marque** — §6 |
| 6 | **Sommaire** | 7 (recto) | fabrication (généré, jamais écrit) | ancré, s'adapte au nombre réel de chapitres. Commence en belle page, d'où le saut de la page 6 |
| 7 | **Avertissement** | recto suivant le sommaire | gabarit fixe par catégorie de sujet (N.14) | portée du livre, limites, non-substitution à un conseil professionnel qualifié. **Obligatoire** dès que le sujet touche santé, argent ou droit ; recommandé partout ailleurs |
| 8 | **Résumé du livre** | recto | Z3 dérivé | 150-250 mots, donne envie SANS déflorer. C'est une **page intérieure** — à ne pas confondre avec la 4e de couverture physique (doc 11 §4), qui est un dérivé Z3 **plus court** (≤ 150 mots) et différemment composé |
| 9 | **Préambule** | recto | prompt dédié **E0** (catalogue → **57 prompts** avec E9) | 1-2 pages : pourquoi ce livre existe, à qui il s'adresse, comment le lire — voix de l'auteur |
| 10 | **Introduction** | recto | E5 (écrite en DERNIER) | la page la plus lue sur Amazon : traitée comme page de vente |
| 11..n | **Chapitres** | chacun ouvre en **recto** | E2/E3 + visuels | **page d'ouverture dédiée** (§5) ; chaque chapitre se termine par un encadré **« À retenir »** (3-5 points, balise `{{aretenir}}`, style visuel dédié) + le pas d'action concret |
| n+1 | **Conclusion** | recto | E6 | récapitulation émotionnelle + premier pas + ouverture |
| n+2 | **L'essentiel du livre** | recto | prompt dédié **E9** (généré depuis les « À retenir » + bible) | 2-4 pages : LA synthèse relisible en 10 min — argument de vente et de relecture |
| n+3 | **Lexique** | recto | généré depuis `GlossaryEntry` | chaque terme avec sa définition simple validée J1/J2 ; ebook : entrées liées depuis le texte |
| n+4 | Ressources / pour aller plus loin | recto | issu de la FactBase (sources publiques citées) | optionnel par moule |
| n+5 | Bio de l'auteur | recto | Z7 | règles N.14 (rien d'inventé vérifiable) |
| n+6 | Page marque (si brand) | recto | corpus R6 | Axion-IA + lien |
| n+7 | Demande d'avis | recto | gabarit fixe | formulation conforme aux règles Amazon. **Dernière page de texte** — c'est le dernier mot que le lecteur lit |

Adaptation à la longueur (doc 06 §3) : sous 8 000 mots, préambule et « Essentiel » se compactent (fusion possible préambule/introduction signalée par l'architecte) ; le lexique n'apparaît qu'à partir de 6 termes.

**Ebook.** L'ordre est identique, mais **la pagination n'existe pas** : l'EPUB est reflowable, la « page » dépend de la liseuse et du corps choisi par le lecteur. Les colonnes « Page print », les pages blanches d'imposition et les folios (§7) ne concernent donc **que le PDF print**. Côté ebook, l'équivalent est la navigation : chaque élément de ce tableau est une entrée de la `nav` EPUB, et le faux-titre est fusionné à la page de titre (une page de titre seule, sans blanche). Le QR de la page 5 devient un **lien cliquable** — un QR dans un ebook demanderait au lecteur de scanner l'écran qu'il tient en main.

## 2. Balises du Markdown pivot (ADR-6) — liste fermée

`{{fig:<figKey>}}` visuel · `{{encadre:<type>}}…{{/encadre}}` (types : exemple, attention, action, citation) · `{{aretenir}}…{{/aretenir}}` · `{{lexique:terme}}` marque un terme du glossaire · `{{action}}…{{/action}}` pas concret de fin de chapitre. Le parseur (`packages/shared/pivot.ts`) est STRICT : balise inconnue = erreur de validation, jamais de passage silencieux. Chaque balise a son rendu défini en EPUB (CSS) et en PDF print (doc 13).

## 3. Invariants vérifiés mécaniquement (avant Tribunal — validateur de structure)

- Chaque chapitre a exactement un `{{aretenir}}` (3-5 puces) et ≥ 1 `{{action}}` (moules pratiques).
- Tout terme `{{lexique:…}}` existe dans `GlossaryEntry` (et réciproquement : terme du glossaire jamais marqué → avertissement).
- Tout `{{fig:…}}` correspond à un `Asset` approuvé avant fabrication.
- Sommaire, numérotation, ordre : générés, donc toujours justes par construction.
- **Liminaires complets** : faux-titre, page de titre, copyright, message aux lecteurs, sommaire et avertissement sont présents, dans cet ordre, et aucun ne manque. Un livre sans page de copyright ne part pas en fabrication.
- **Discipline recto** (print) : chaque pièce marquée « recto » au §1 tombe en page impaire ; sinon une page blanche est insérée et le contrôle est refait. Vérifié sur le PDF produit, pas sur l'intention.
- **Avertissement obligatoire** si la catégorie du livre touche santé, argent ou droit (N.14) — absence = échec, jamais un avertissement.
- **Ouverture de chapitre** : chaque chapitre a sa page d'ouverture (§5), en recto, avec numéro et titre.

## 4. Variante fiction

Remplace 8-10, les chapitres 11..n et n+1/n+2 par : accroche/4e de couverture (spécifique genre — composition doc 11 §4.3), prologue optionnel, scènes/chapitres SANS « À retenir » ni lexique (sauf glossaire d'univers si SF — option du moule), note d'auteur finale, teaser du tome suivant si série. Le reste (couverture, faux-titre, page de titre, copyright, message aux lecteurs, sommaire, avertissement, bio, avis) est identique.

## 5. Page d'ouverture de chapitre

Chaque chapitre s'ouvre sur une **belle page dédiée** (recto), qui ne contient que : le numéro du chapitre composé en grand, le titre (réécrit par E7 pour donner envie), et — optionnel par moule — la promesse du chapitre en une ligne, tirée du contrat de lecture S5. Rien d'autre : ni texte courant, ni visuel, ni folio, ni en-tête.

Le texte du chapitre commence **au verso suivant** ou en page suivante selon l'option `chapterOpeningSpread` du moule. Ni folio ni en-tête sur la page d'ouverture — convention d'édition constante, et l'un des signaux les plus immédiats qui séparent un livre composé d'un document imprimé.

Ebook : la page d'ouverture devient un `<section>` avec saut de page CSS (`break-before: page`), même hiérarchie visuelle, sans le vide vertical du print — l'espace blanc coûte cher sur une liseuse.

## 6. Message aux lecteurs et QR traçable

**Contenu** (gabarit fixe, pas un prompt — le référentiel reste à 57, docs/07 §1) : 100-150 mots à la voix du persona, qui remercie, dit en une phrase ce que le lecteur va gagner, et invite à rejoindre la lettre d'information Axion-IA. Ton du gabarit : chaleureux, jamais commercial. Un encart d'inscription qui sonne comme une publicité en page 5 fait refermer le livre.

**La page obéit au toggle marque (doc 10 §1).** Niveau « aucune » = zéro référence à axion-ia.com, vérifié par scan mécanique du manuscrit : la page 5 garde le mot de l'auteur mais **sans invitation ni QR** — sinon le scan rougirait, et il aurait raison. Niveaux « mention discrète » et « livre de marque » : invitation + QR présents ; la page 5 est une **surface autorisée** du niveau discret, hors décompte des 2 références contextuelles du corps (doc 10 §1).

**Le QR** est composé par la fabrication, jamais dessiné à la main :

- **Vectoriel** (SVG intégré au PDF), jamais une image bitmap : un QR pixellisé à 300 DPI perd ses angles et cesse d'être scannable.
- **Niveau de correction d'erreur M** minimum, **Q** si le QR est posé sur un fond non uni.
- **Taille imprimée ≥ 2 cm de côté**, zone de silence (marge blanche) d'au moins 4 modules conservée — les trois contraintes vont ensemble, en violer une suffit.
- **Test de scannabilité automatique** à la fabrication : le PDF est rastérisé à la taille réelle et le QR est **relu par un décodeur**. Il doit rendre l'URL attendue, sinon échec de fabrication. Un QR qu'on n'a pas relu est un QR dont on ignore s'il marche.

**L'URL** est une adresse courte `/r/<code>` portant le **`campaignCode`** de l'édition — **un par `Edition`**, qui porte déjà le livre, la langue et le numéro de version (doc 04). Le **format** n'entre pas dans le code : c'est un suffixe d'URL ajouté à la fabrication (`?f=p` print, `?f=e` ebook). Le QR imprimé et le lien de l'ebook partagent donc le code, jamais le suffixe — le suivi distingue livre, édition, langue ET format sans casser l'unicité du champ. Le code figure dans le kit KDP.

**Limite de périmètre — la moitié qui n'appartient pas à BookForge.** BookForge est local et mono-utilisateur (ADR-1) : il **génère** le code et le QR, il ne peut ni servir la redirection ni compter les scans. La route `/r/<code>`, le comptage et le tableau de bord de pilotage vivent sur **axion-ia.com** et dans sa console d'administration — autre dépôt, autre chantier, avec ses propres obligations (consentement de la lettre d'information et finalité du suivi de source côté RGPD). Ce dossier s'arrête au contrat : forme du code, forme de l'URL, et le fait que la destination doit exister avant qu'un livre parte à l'impression — un QR imprimé est irrévocable.

## 7. Folios et en-têtes courants (print)

- **Folios** (numéros de page) : centrés en pied, absents des pages d'ouverture de chapitre et des liminaires jusqu'à la page de titre incluse. La numérotation démarre au faux-titre (page 1) même quand le chiffre n'est pas imprimé — c'est ce qui garantit que les rectos restent impairs.
- **En-têtes courants** : **verso = titre du livre**, **recto = titre du chapitre en cours**. Jamais l'inverse — le lecteur qui feuillette cherche où il est (recto) avant de chercher ce qu'il lit (verso). Absents des pages d'ouverture, des liminaires et de toute page portant un visuel pleine page.
- Un titre de chapitre trop long pour l'en-tête est **abrégé par une forme courte** produite par E7 en même temps que le titre, jamais tronqué à l'aveugle.
