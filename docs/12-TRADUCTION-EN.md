# 12 — Traduction anglaise de niveau natif

Exigence : un livre EN qui ne « sent » jamais la traduction — réécrit comme par un auteur natif, adapté culturellement au livre et à son public.

## 1. Pipeline (après validation du FR)

1. **T1 Bible de traduction** : glossaire FR→EN figé (chaque concept = UN terme EN, réutilisé partout — écrit dans `GlossaryEntry` langue `en`), transposition du style guide du persona en anglais (les tics d'une voix ne se traduisent pas, ils se réinventent), **adaptation culturelle des références** : chaque analogie/exemple franco-centré est remplacé par un équivalent anglophone de même force (liste des remplacements visible dans l'UI — vous pouvez en refuser).
2. **T2 par chapitre** (séquentiel, avec résumés de continuité EN) : consigne contractuelle « réécris en auteur natif, ne traduis pas » ; unités, monnaies, exemples adaptés ; les `{{...}}` balises et `figKey` préservés à l'identique (vérification mécanique post-T2).
3. Visuels EN : légendes/labels des schémas retraduits, re-rendu automatique des SVG (le texte des schémas vit dans le code Mermaid, pas dans les pixels).
4. **T3 harmonisation globale** puis **Tribunal EN COMPLET** (17 juges version EN — doc 08), avec T4/J-natif durci : tout calque du français (« ce qui fait sens », faux amis, rythme trop régulier) est cité et réécrit.
5. Fabrication EN (doc 13) : EPUB/PDF propres avec métadonnées `language: en`, typographie anglaise (guillemets “ ”, pas d'espaces insécables avant ponctuation), kit KDP EN distinct (description, mots-clés et catégories PENSÉS pour le marché anglophone par le Bureau du Buzz EN, pas traduits).

## 2. Points d'implémentation

- La version EN = édition à part entière (`Edition` language en) avec ses chapitres, verdicts, exports et son propre checkpoint humain (allégé : rapport qualité EN + 10 extraits à lire).
- Mise à jour asymétrique gérée : si le FR est modifié (doc 15), l'outil calcule les chapitres FR modifiés et ne retraduit QUE ceux-là (diff → T2 ciblés → T3 allégée → juges EN sur diff).
- Étalonnage EN : `bookforge calibrate --lang en` avec extraits de non-fiction anglophone de référence (domaine public + vos exemples EN si fournis).
