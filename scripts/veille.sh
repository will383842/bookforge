#!/usr/bin/env bash
# Veille sur l'avancée d'un run : une ligne toutes les 2 minutes dans logs/veille.log.
# Lit la BASE, jamais l'UI ni le statut affiché — c'est la règle qui a fait gagner
# toutes les reprises de ce dépôt.
set -u
RUN="${1:?usage: veille.sh <runId>}"
OUT="$(dirname "$0")/../logs/veille.log"

while true; do
  docker exec bookforge-postgres psql -U bookforge -d bookforge -At -F'|' -c "
    SELECT to_char(now(),'HH24:MI:SS'),
           (SELECT status FROM \"PipelineRun\" WHERE id='$RUN'),
           coalesce((SELECT left(\"pausedReason\",70) FROM \"PipelineRun\" WHERE id='$RUN'),'-'),
           (SELECT count(*) FROM \"StepState\" WHERE \"runId\"='$RUN' AND status='done'),
           (SELECT count(*) FROM \"StepState\" WHERE \"runId\"='$RUN'),
           coalesce((SELECT string_agg(\"stepKey\",',') FROM \"StepState\" WHERE \"runId\"='$RUN' AND status='running'),'-'),
           (SELECT count(*) FROM \"Chapter\" c JOIN \"PipelineRun\" r ON r.\"bookId\"=c.\"bookId\"
              WHERE r.id='$RUN' AND c.language='fr' AND c.\"currentVersionId\" IS NOT NULL),
           coalesce((SELECT sum(cv.\"wordCount\") FROM \"Chapter\" c
              JOIN \"ChapterVersion\" cv ON cv.id=c.\"currentVersionId\"
              JOIN \"PipelineRun\" r ON r.\"bookId\"=c.\"bookId\"
              WHERE r.id='$RUN' AND c.language='fr'),0)
  " 2>/dev/null >>"$OUT"
  sleep 120
done
