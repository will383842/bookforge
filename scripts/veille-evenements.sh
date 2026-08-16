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
