#!/usr/bin/env bash
# Veille ÉVÉNEMENTIELLE sur un run : une ligne seulement quand quelque chose CHANGE.
#
# Complète scripts/veille.sh, qui journalise une ligne toutes les deux minutes quoi qu'il
# arrive. Ici on n'émet que ce sur quoi on agirait : changement de statut du run, motif de
# pause, étape en échec, et l'avancée par paliers — pas chaque étape qui démarre.
#
# Lit la BASE, jamais l'UI. Compare avec `now()` de la base, jamais avec l'horloge locale :
# les deux sont décalées de deux heures sur cette machine.
set -u
RUN="${1:?usage: veille-evenements.sh <runId> [intervalle_s]}"
INTERVALLE="${2:-90}"

precedent=""
done_emis=-99
dernier_done=-99
tours_sans_rien=0
alerte_posee=0

while true; do
  # `|| true` : une base momentanement injoignable ne doit pas tuer la veille.
  ligne=$(docker exec bookforge-postgres psql -U bookforge -d bookforge -At -F'|' -c "
    SELECT (SELECT status FROM \"PipelineRun\" WHERE id='$RUN'),
           coalesce((SELECT left(\"pausedReason\",70) FROM \"PipelineRun\" WHERE id='$RUN'),'-'),
           (SELECT count(*) FROM \"StepState\" WHERE \"runId\"='$RUN' AND status='done'),
           (SELECT count(*) FROM \"StepState\" WHERE \"runId\"='$RUN'),
           coalesce((SELECT string_agg(\"stepKey\",',' ORDER BY \"stepKey\") FROM \"StepState\"
                       WHERE \"runId\"='$RUN' AND status='failed'),'-'),
           coalesce((SELECT string_agg(\"stepKey\",',' ORDER BY \"stepKey\") FROM \"StepState\"
                       WHERE \"runId\"='$RUN' AND status='running'),'-'),
           (SELECT to_char(now(),'HH24:MI'))
  " 2>/dev/null) || true

  if [ -n "$ligne" ]; then
    IFS='|' read -r statut motif nb_done nb_total echecs en_vol horloge <<<"$ligne"

    # La CLÉ de changement exclut volontairement `en_vol` : sinon chaque étape qui démarre
    # et se termine produirait deux notifications, soit deux cents pour ce run.
    cle="$statut|$motif|$echecs"

    if [ "$cle" != "$precedent" ]; then
      echo "[$horloge] run=$statut done=$nb_done/$nb_total echecs=$echecs pause=$motif en_vol=$en_vol"
      precedent="$cle"
      done_emis="$nb_done"
    elif [ "$nb_done" -ge $((done_emis + 3)) ]; then
      echo "[$horloge] avance : done=$nb_done/$nb_total en_vol=$en_vol"
      done_emis="$nb_done"
    fi

    # ENLISEMENT — le silence n'est pas une preuve de bonne santé.
    #
    # Cette veille ne parle que sur CHANGEMENT. Un worker mort produit donc exactement le
    # même silence qu'un worker qui travaille : run toujours `running` en base, aucune étape
    # en vol, plus personne pour enfiler la suivante. C'est arrivé le 2026-08-17 — une
    # commande Bash arrivée à son délai a emporté le worker, et rien ne l'a dit.
    #
    # La signature est nette et ne se confond avec rien : le run se dit ACTIF, RIEN n'est en
    # vol, et le compteur ne bouge pas. Une étape longue — deux heures de salve de juges —
    # ne déclenche pas l'alerte, puisqu'elle est, elle, en vol.
    if [ "$statut" = "running" ] && [ "$en_vol" = "-" ] && [ "$nb_done" = "$dernier_done" ]; then
      tours_sans_rien=$((tours_sans_rien + 1))
    else
      tours_sans_rien=0
      alerte_posee=0
    fi
    dernier_done="$nb_done"

    if [ "$tours_sans_rien" -ge 2 ] && [ "$alerte_posee" -eq 0 ]; then
      echo "[$horloge] ⚠ ENLISEMENT : run=running, AUCUNE étape en vol, done=$nb_done/$nb_total figé." \
        "Le worker est probablement mort — lire la fin de logs/worker.log, puis pnpm bookforge up."
      alerte_posee=1
    fi

    # Terminal : le run a conclu, la veille n'a plus d'objet.
    case "$statut" in
      completed | failed | cancelled)
        echo "[$horloge] TERMINAL : run=$statut done=$nb_done/$nb_total echecs=$echecs"
        exit 0
        ;;
    esac
  fi

  sleep "$INTERVALLE"
done
