# Guida di Manutenzione e Aggiornamento — Sito & Web App ISVF

Questa guida spiega passo-passo come aggiornare il calendario completo delle partite (**Casa + Trasferta**, **FIPAV + AICS**) del sito **https://stellatisimone.github.io/isvf/** sia dal computer principale sia da **qualsiasi altro PC**.

---

## Caso A — Aggiornare i calendari dal PC già configurato

Il sito non usa più il vecchio file CSV dei refertisti: estrae tutto in autonomia dalla cartella **`calendari/`**!

1. Scarica o aggiorna i file ufficiali nelle rispettive sottocartelle:
   - **`calendari/FIPAV/`** → i PDF dei gironi stampati/salvati da *FIPAV Online* (il nome del file indica la sigla della squadra, es. `CM.pdf`, `CF.pdf`, `DF.pdf`, `1DM.pdf`, `19F.pdf`, `17MA.pdf`, `17FA.pdf`, `17FB.pdf`, `15M.pdf`, `13M.pdf`, o eventuali nuove categorie come `14F.pdf`);
   - **`calendari/AICS/`** → i file Excel `.xls` / `.xlsx` (o `.csv`) inviati da AICS Roma.
2. Apri il terminale nella cartella del progetto ed esegui:
   ```bash
   ./aggiorna.sh --pubblica
   ```
3. **Fatto!** Lo script:
   - estrae automaticamente tutte le partite delle squadre **ISVF** (**Casa + Trasferta**), il **Numero Gara**, l'indirizzo di tutte le palestre (anche in trasferta per **Google Maps** e **+ Calendario `.ics`**) e il link diretto alla pagina ufficiale del **Girone FIPAV**;
   - genera un file riepilogativo locale **`calendari/partite_estratte.csv`** che puoi aprire in Excel per controllo;
   - aggiorna `data/matches.json` e pubblica online su **https://stellatisimone.github.io/isvf/** (i PDF/XLS pesanti restano solo sul tuo PC grazie a `.gitignore`, così l'invio impiega 2 secondi).

---

## Caso B — Aggiornare il sito da un ALTRO computer

Requisiti sul nuovo computer: **Git**, **Python 3**, `pdftotext` (*poppler-utils*) per i PDF FIPAV e *LibreOffice* (oppure salvare gli Excel AICS in `.csv`).

1. **Solo la prima volta sul nuovo PC**:
   ```bash
   git clone https://github.com/stellatisimone/isvf.git
   cd isvf
   mkdir -p calendari/FIPAV calendari/AICS
   ```
2. **Ogni volta che devi aggiornare i calendari**:
   ```bash
   git pull
   # Copia i PDF in calendari/FIPAV/ e i file AICS in calendari/AICS/
   ./aggiorna.sh --pubblica
   ```

---

## Caso C — Spostamenti / Ripetizioni Gara o Modifiche Dati Club

- **Spostamenti o ripetizioni gara non ancora presenti nei PDF FIPAV**: modifica `data/variazioni.json` indicando `federation`, `categoryCode`, `matchNumber`, nuova `date` (`YYYY-MM-DD`), `time` e `venue`, poi esegui `./aggiorna.sh --pubblica`.
- **Indirizzi palestre casalinghe, email o link social**: si trovano in `data/club.json`. Dopo averlo modificato:
```bash
./aggiorna.sh
git add data/club.json data/variazioni.json data/matches.json
git commit -m "Aggiornamento informazioni club"
git push
```
