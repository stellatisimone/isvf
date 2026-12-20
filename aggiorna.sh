#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

PUBLISH=false

for arg in "$@"; do
  if [[ "$arg" == "--pubblica" || "$arg" == "--push" ]]; then
    PUBLISH=true
  fi
done

echo "==> Estrazione automatica partite ISVF (Casa + Trasferta) dalla cartella calendari/..."
python3 scripts/build_data.py
echo "==> Fatto! Aggiornati data/matches.json e calendari/partite_estratte.csv."

if [[ "$PUBLISH" == true ]]; then
  if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
    echo "Nota: repository Git non rilevato."
    exit 0
  fi
  echo "==> Invio aggiornamento calendario online su GitHub Pages..."
  git add data/matches.json data/variazioni.json
  if git diff --cached --quiet; then
    echo "==> Nessuna differenza rispetto all'ultimo calendario pubblicato."
  else
    git commit -m "Aggiornamento calendario partite ISVF Casa+Trasferta ($(date +%Y-%m-%d))"
    git push
    echo "==> Calendario pubblicato online con successo!"
  fi
fi
