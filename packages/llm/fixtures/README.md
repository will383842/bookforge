# Fixtures de la passerelle mock (docs/05 §5)

Réponses **versionnées** et **déterministes**, indexées par `promptKey`. Un fichier par clé,
nommé exactement `<promptKey>.json`, contenant la réponse **validée par le schéma de sortie
du prompt correspondant**.

## Pourquoi elles sont versionnées

`MockGateway` est ce qui permet à toute la chaîne de tourner sans Claude (ADR-8) et au
Livre d'Or de s'exécuter à chaque gate (docs/16). Le déterminisme n'est pas un confort :
c'est la condition des **golden files** — deux exécutions doivent produire le même livre,
sinon la comparaison ne prouve rien.

## Ce qui est ici aujourd'hui

Les fixtures de **démonstration** du lot 2, qui éprouvent la mécanique. Le **jeu complet du
Livre d'Or** (mini-livre de 3 chapitres, ~4 500 mots) arrive au **lot 3** avec les 57 schémas
de sortie, comme le prévoit docs/17 §4 : « MockGateway (mécanique générique + fixtures de
démonstration ; les fixtures complètes du Livre d'Or arrivent au lot 3 avec les schémas) ».

## Les remplir depuis de vraies réponses

Le mode RECORD (`RecordingTransport`, docs/05 §5) enveloppe une passerelle réelle et écrit
ici ce qui revient, **anonymisé**. Le prompt n'est jamais enregistré : il contient le
manuscrit en cours.

## Règle

Une fixture qui ne passe pas le schéma de son prompt est un piège : elle ferait verdir un
test qui ne prouve rien. Le lot 3 branchera la vérification des 57 schémas sur ce dossier.
