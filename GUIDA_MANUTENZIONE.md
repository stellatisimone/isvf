# Guida di Manutenzione e Aggiornamento — Sito & Web App ISVF

Questa guida spiega passo-passo come aggiornare il calendario delle partite del sito **https://stellatisimone.github.io/isvf/** sia dal computer principale sia da **qualsiasi altro PC** (Linux, Mac o Windows).

> **IMPORTANTE — Nota sulla Privacy su GitHub**
> Per usare gratuitamente GitHub Pages il repository `stellatisimone/isvf` è **Pubblico** (*Public*):
> - Qualsiasi file `.csv` copiato in questa cartella è **bloccato automaticamente da `.gitignore` (`*.csv`)**, quindi i nomi dei refertisti, le matricole e le note interne **NON vengono mai caricati su GitHub** (online va soltanto `data/matches.json` con le sole prime 5 colonne pubbliche).
> - Questo file `.md` non compare sul sito web dei tifosi, ma essendo nel codice del repository pubblico **non scrivere mai qui dentro password, token o link riservati** (se vuoi salvare su GitHub appunti o link privati del club, crea un repository separato impostato su **Private** oppure un *Secret Gist* su https://gist.github.com).

---

## Caso A — Aggiornare le partite dal PC già configurato (quotidiano)

1. Esporta il foglio delle partite in formato **`.csv`** e copialo dentro la cartella del progetto (`/home/simonestellati/Documents/ISVF`), sovrascrivendo il vecchio CSV.
2. Apri il terminale nella cartella ed esegui **questo unico comando**:
   ```bash
   ./aggiorna.sh --pubblica
   ```
3. **Fatto!** Lo script:
   - legge **solo le prime 5 colonne** (`Partita`, `Campionato`, `Data`, `Orario Gara`, `Palestra`) scartando tutte le colonne successive;
   - riconosce automaticamente anche eventuali **nuove categorie extra** (es. `14F:`, `16M:`, `2DF:`, `MISTO:`, ecc.) o nuove palestre;
   - aggiorna `data/matches.json` e invia la modifica a GitHub.
4. Dopo circa **40–60 secondi**, il sito **https://stellatisimone.github.io/isvf/** e la **Web App ISVF** installata sui telefoni mostreranno le nuove partite.

*(Se vuoi prima controllare il risultato sul tuo computer senza pubblicare subito online, lancia solo `./aggiorna.sh` e apri `python3 -m http.server 8085` su `http://localhost:8085`).*

---

## Caso B — Aggiornare il sito da un ALTRO computer (Linux, Mac o Windows)

Puoi gestire il sito da qualsiasi altro computer su cui siano installati **Git** e **Python 3**.

### 1. Solo la prima volta sul nuovo PC (scaricare il progetto)
Apri il terminale (su Windows usa *Git Bash* o *PowerShell*) ed esegui:

- **Se hai collegato la chiave SSH del nuovo PC su GitHub** (https://github.com/settings/ssh/new):
  ```bash
  git clone git@github.com:stellatisimone/isvf.git
  cd isvf
  ```
- **Oppure tramite HTTPS standard** (il browser ti chiederà il login GitHub al primo invio):
  ```bash
  git clone https://github.com/stellatisimone/isvf.git
  cd isvf
  ```

### 2. Ogni volta che devi aggiornare le partite da quel PC
1. Apri il terminale nella cartella `isvf` e scarica eventuali modifiche fatte da altri PC:
   ```bash
   git pull
   ```
2. Copia nella cartella `isvf` il file `.csv` aggiornato delle partite.
3. Pubblica l'aggiornamento:
   - **Su Linux / Mac / Git Bash (Windows)**:
     ```bash
     ./aggiorna.sh --pubblica
     ```
   - **Su PowerShell / Prompt di Windows (se non usi Bash)**:
     ```powershell
     python scripts/build_data.py
     git add data/matches.json
     git commit -m "Aggiornamento calendario partite ISVF"
     git push
     ```

---

## Caso C — Modificare indirizzi palestre, email o link social

Tutti i dati generali della società (indirizzi e link Google Maps delle palestre, email di contatto, link Instagram, nomi estesi delle categorie) si trovano in un unico file semplice da modificare con qualsiasi editor di testo:
- `data/club.json`

Dopo aver modificato `data/club.json`, lancia:
```bash
./aggiorna.sh
git add data/club.json data/matches.json
git commit -m "Aggiornamento informazioni club"
git push
```
