#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

PUBLISH=false
CSV_ARGS=()

for arg in "$@"; do
  if [[ "$arg" == "--pubblica" || "$arg" == "--push" ]]; then
    PUBLISH=true
  else
    CSV_ARGS+=("$arg")
  fi
done

echo "==> Aggiornamento partite dal file CSV (solo prime 5 colonne pubbliche)..."
python3 scripts/build_data.py "${CSV_ARGS[@]}"
echo "==> Fatto! Il file data/matches.json è aggiornato."

if [[ "$PUBLISH" == true ]]; then
  if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
    echo "Nota: il repository Git non è ancora collegato. Quando pubblicheremo il sito su GitHub Pages, '--pubblica' invierà anche le modifiche online in automatico!"
    exit 0
  fi
  echo "==> Invio aggiornamento partite online..."
  git add data/matches.json
  if git diff --cached --quiet; then
    echo "==> Nessuna differenza rispetto all'ultimo aggiornamento pubblicato."
  else
    git commit -m "Aggiornamento calendario partite ISVF ($(date +%Y-%m-%d))"
    git push
    echo "==> Calendario pubblicato online con successo!"
  fi
fi
