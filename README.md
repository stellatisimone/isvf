# Sito Web Ufficiale ISVF — Isola Sacra Volley Fiumicino

Sito web ufficiale in italiano della società di pallavolo **ISVF (Isola Sacra Volley Fiumicino)**, progettato **mobile-first** con il **Match Center FIPAV & AICS** in primo piano nella schermata iniziale.

---

## 1. Come vedere il sito in anteprima sul computer

Apri il terminale in questa cartella ed esegui:

```bash
python3 -m http.server 8085
```

Poi apri nel browser: `http://localhost:8085`

---

## 2. Come aggiornare o aggiungere nuove partite in futuro

1. Esporta il foglio Google / Excel in formato `.csv` e salvalo in questa cartella (es. `ISVF_refertisti - ISVF_home.csv`).
2. Esegui nel terminale:
   ```bash
   ./aggiorna.sh
   ```
   *(Quando il sito sarà pubblicato su GitHub Pages, potrai usare `./aggiorna.sh --pubblica` per rigenerare le partite **e** inviarle online in un solo comando!).*
3. Fatto! Lo script legge **esclusivamente le prime 5 colonne** (`Partita`, `Campionato`, `Data`, `Orario Gara`, `Palestra`) e aggiorna `data/matches.json`, scartando automaticamente tutte le colonne interne successive (`Segnapunti`, `Matricola`, `Note`).

> **Nota Privacy**: il file `.gitignore` è già configurato per **non caricare mai online** i file `*refertisti*.csv`, così i dati interni non vengono mai esposti pubblicamente.

### Prefissi squadra riconosciuti automaticamente nella colonna `Partita`
Formato riga: `<CODICE>: <SQUADRA CASA> vs <AVVERSARIO>` (es. `CF: ISVF FIUMICINO vs ARICCIA`).
- `CM` → Serie C Maschile
- `CF` → Serie C Femminile
- `DF` → Serie D Femminile
- `1DM` → 1ª Divisione Maschile
- `19F` → Under 19 Femminile
- `17M` → Under 17 Maschile
- `17F` → Under 17 Femminile
- `17FB` → Under 17 Femminile (Gr. B)
- `15M` → Under 15 Maschile
- `15FA` → Under 15 Femminile (Isola)
- `15FB` → Under 15 Femminile (Fiumicino)
- `13M` → Under 13 Maschile

*(Se aggiungi nel CSV una **nuova categoria extra** — ad es. `14F:`, `16M:`, `2DF:`, `3DM:`, `DM:`, `MISTO:`, `S3:` — oppure una **nuova palestra**, `./aggiorna.sh` la riconosce in automatico e aggiorna da solo filtri, contatori, menu a tendina del calendario e sezione "Le Nostre Squadre" senza dover modificare il codice!).*

---

## 3. Come pubblicare il sito gratuitamente online

Il sito è statico, leggerissimo e pronto per essere pubblicato gratis con HTTPS automatico:

### Opzione A — GitHub Pages (consigliata, già configurata)
1. Crea un repository su GitHub (es. `isvf-sito`).
2. Esegui in questa cartella:
   ```bash
   git init
   git add .
   git commit -m "Prima pubblicazione sito ISVF"
   git branch -M main
   git remote add origin https://github.com/<TUO-UTENTE>/isvf-sito.git
   git push -u origin main
   ```
3. Su GitHub vai in **Settings → Pages → Build and deployment → Source: GitHub Actions**.
4. Il workflow già incluso in `.github/workflows/deploy.yml` pubblicherà automaticamente solo i file pubblici del sito! Ogni volta che aggiornerai le partite (`./aggiorna.sh`) e farai `git commit` + `git push`, il sito online si aggiornerà in meno di un minuto.

### Opzione B — Netlify Drop / Cloudflare Pages (senza Git)
- Crea una copia dei soli file pubblici (`index.html`, `calendario.html`, `assets/`, `css/`, `js/`, `data/`, `logo_ISVF.png`) e trascinala su [app.netlify.com/drop](https://app.netlify.com/drop) o su Cloudflare Pages.
