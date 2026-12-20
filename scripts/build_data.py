#!/usr/bin/env python3
"""
Estrattore automatico calendari ufficiali ISVF (Casa + Trasferta, FIPAV + AICS).

Legge direttamente la cartella `calendari/`:
  - `calendari/FIPAV/*.pdf`  (stampe PDF ufficiali da public.fipavonline.it)
  - `calendari/AICS/*.xls*` o `*.csv` (calendari ufficiali AICS Roma)
  - `calendari/variazioni.csv` (opzionale, per eventuali modifiche o gare extra manuali)

Filtra in autonomia tutte e sole le partite delle squadre ISVF (sia in casa che in trasferta),
estrae Numero Gara, link diretto al Girone FIPAV (`https://public.fipavonline.it/gironi/...`),
palestra e indirizzo completo per Google Maps e genera:
  1. `data/matches.json` (usato dal sito e dalla Web App)
  2. `calendari/partite_estratte.csv` (CSV riepilogativo pulito consultabile in Excel)
"""

import csv
from datetime import date, datetime
import json
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
from urllib.parse import quote_plus as urllib_quote
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parent.parent
CALENDARI_DIR = ROOT / "calendari"
CLUB_JSON = ROOT / "data" / "club.json"
VARIAZIONI_JSON = ROOT / "data" / "variazioni.json"
OUTPUT_JSON = ROOT / "data" / "matches.json"
EXTRACTED_CSV = CALENDARI_DIR / "partite_estratte.csv"

WEEKDAYS_IT = [
    "Lunedì",
    "Martedì",
    "Mercoledì",
    "Giovedì",
    "Venerdì",
    "Sabato",
    "Domenica",
]

MONTHS_SHORT_IT = [
    "",
    "Gen",
    "Feb",
    "Mar",
    "Apr",
    "Mag",
    "Giu",
    "Lug",
    "Ago",
    "Set",
    "Ott",
    "Nov",
    "Dic",
]

EN_IT_MONTHS = {
    "jan": 1,
    "gen": 1,
    "gennaio": 1,
    "feb": 2,
    "febbraio": 2,
    "mar": 3,
    "marzo": 3,
    "apr": 4,
    "aprile": 4,
    "may": 5,
    "mag": 5,
    "maggio": 5,
    "jun": 6,
    "giu": 6,
    "giugno": 6,
    "jul": 7,
    "lug": 7,
    "luglio": 7,
    "aug": 8,
    "ago": 8,
    "agosto": 8,
    "sep": 9,
    "set": 9,
    "settembre": 9,
    "oct": 10,
    "ott": 10,
    "ottobre": 10,
    "nov": 11,
    "novembre": 11,
    "dec": 12,
    "dic": 12,
    "dicembre": 12,
}


def clean_spaces(text: str) -> str:
    return re.sub(r"\s+", " ", text or "").strip()


def is_isvf_team(team_name: str) -> bool:
    """Riconosce in modo univoco le formazioni della società ISVF."""
    t = clean_spaces(team_name).upper()
    if not t or "RIPOSA" in t:
        return False
    if "ISVF" in t:
        return True
    if "ISOLA SACRA" in t or "VOLLEY FIUMICINO" in t:
        return True
    return False


def normalize_cat_code(raw_code: str) -> str:
    code = clean_spaces(raw_code).upper()
    # Uniforma U15FA -> 15FA, U17FB -> 17FB così FIPAV e AICS condividono le stesse sigle pulite
    m = re.match(r"^U(\d{2}[MF][A-Z0-9]*)$", code)
    if m:
        return m.group(1)
    return code


def infer_category_info(cat_code: str) -> dict:
    code = normalize_cat_code(cat_code)
    gender_map = {"M": ("Maschile", "M"), "F": ("Femminile", "F")}

    m_serie = re.match(r"^([BCD][12]?)([MF])([A-Z0-9]*)$", code)
    if m_serie:
        serie, g, suffix = m_serie.groups()
        g_full, g_short = gender_map[g]
        suf = f" ({suffix})" if suffix else ""
        order_base = {"B": 1, "B1": 1, "B2": 1, "C": 2, "D": 3}.get(serie, 3)
        return {
            "code": code,
            "name": f"Serie {serie} {g_full}{suf}",
            "shortLabel": f"Serie {serie} {g_short}{suf}",
            "group": "Senior & Serie",
            "gender": g_full,
            "tier": "Regionale",
            "fipavCommittee": "12000",
            "order": order_base,
        }

    m_div = re.match(r"^([123])D([MF])([A-Z0-9]*)$", code)
    if m_div:
        div_num, g, suffix = m_div.groups()
        g_full, g_short = gender_map[g]
        suf = f" ({suffix})" if suffix else ""
        return {
            "code": code,
            "name": f"{div_num}ª Divisione {g_full}{suf}",
            "shortLabel": f"{div_num}ª Div. {g_short}{suf}",
            "group": "Senior & Serie",
            "gender": g_full,
            "tier": "Territoriale",
            "fipavCommittee": "12061" if code == "1DM" else "12060",
            "order": 4 + int(div_num),
        }

    m_under = re.match(r"^U?(\d{2})([MF])([A-Z0-9]*)$", code)
    if m_under:
        age_str, g, suffix = m_under.groups()
        age = int(age_str)
        g_full, g_short = gender_map[g]
        suf_name = f" (Gr. {suffix})" if suffix else ""
        suf_short = f" ({suffix})" if suffix else ""
        return {
            "code": code,
            "name": f"Under {age} {g_full}{suf_name}",
            "shortLabel": f"Under {age} {g_short}{suf_short}",
            "group": "Settore Giovanile",
            "gender": g_full,
            "tier": "Giovanile",
            "fipavCommittee": "12060",
            "order": max(10, 30 - age),
        }

    return {
        "code": code,
        "name": f"Squadra {code}",
        "shortLabel": code,
        "group": "Altre Squadre",
        "gender": "",
        "tier": "Campionato",
        "fipavCommittee": "12060",
        "order": 50,
    }


def balance_parens(s: str) -> str:
    if s.count("(") > s.count(")"):
        return s + ")" * (s.count("(") - s.count(")"))
    return s


def resolve_venue(
    raw_impianto: str, is_home: bool, club_venues: dict, federation: str = "FIPAV"
) -> dict:
    """
    Riconosce i 3 impianti casalinghi ISVF di Fiumicino (normalizzandoli alle schede di club.json)
    e formatta in modo pulito e preciso qualsiasi impianto ospite per le trasferte!
    """
    imp_clean = balance_parens(clean_spaces(raw_impianto))
    imp_up = imp_clean.upper()

    # Riconoscimento dei 3 impianti casalinghi ISVF a Fiumicino
    if "BAFFI" in imp_up or "MAFFETTONE" in imp_up or "BEZZI" in imp_up:
        v = club_venues["ITC PAOLO BAFFI"]
        return {
            "venueCode": "ITC PAOLO BAFFI",
            "venueId": v["id"],
            "venueName": v["shortName"],
            "venueFullName": v["fullName"],
            "venueAddress": v["address"],
            "mapsUrl": v["mapsUrl"],
        }

    if "MADONNELLA" in imp_up or "SCAFA" in imp_up:
        v = club_venues["S.E. MADONNELLA"]
        return {
            "venueCode": "S.E. MADONNELLA",
            "venueId": v["id"],
            "venueName": v["shortName"],
            "venueFullName": v["fullName"],
            "venueAddress": v["address"],
            "mapsUrl": v["mapsUrl"],
        }

    if ("VARSAVIA" in imp_up or ("PARCO LEONARDO" in imp_up and "COPENAGHEN" not in imp_up)) or (
        is_home and "GRASSI" in imp_up and "SCAFA" not in imp_up
    ):
        v = club_venues["PARCO LEONARDO"]
        return {
            "venueCode": "PARCO LEONARDO",
            "venueId": v["id"],
            "venueName": v["shortName"],
            "venueFullName": v["fullName"],
            "venueAddress": v["address"],
            "mapsUrl": v["mapsUrl"],
        }

    # Impianti esterni / Trasferte
    # Formato FIPAV tipico: "PALESTRA L.S. MAJORANA - VIA CARLO AVOLIO 111 - ROMA"
    # Formato AICS tipico:  "Ostia - Viale Vega, 99 - SMS Caio Duilio"
    parts = [clean_spaces(p) for p in imp_clean.split(" - ") if clean_spaces(p)]
    if len(parts) >= 3:
        if federation.upper() == "AICS":
            city = parts[0].title()
            street = ", ".join(parts[1:-1])
            gym_name = parts[-1]
        else:
            gym_name = parts[0].title()
            city = parts[-1].title()
            street = ", ".join(parts[1:-1])

        short_display = f"{gym_name} ({city})"
        if len(short_display) > 38:
            short_display = f"{balance_parens(gym_name[:25].rstrip())}… ({city})"
        full_address = balance_parens(f"{street}, {city}")
        full_name = balance_parens(gym_name)
    elif len(parts) == 2:
        full_name = parts[0].title()
        full_address = parts[1]
        short_display = f"{full_name[:28]} ({parts[1][:18]})"
    else:
        full_name = imp_clean.title() or "Impianto da definire"
        full_address = imp_clean or "Lazio"
        short_display = full_name[:36]

    maps_query = imp_clean if imp_clean else full_name
    venue_slug = re.sub(r"[^a-z0-9]+", "-", (full_name + "-" + full_address).lower()).strip("-")[:48]

    return {
        "venueCode": f"AWAY:{venue_slug}",
        "venueId": f"away-{venue_slug}",
        "venueName": short_display,
        "venueFullName": full_name,
        "venueAddress": full_address,
        "mapsUrl": f"https://www.google.com/maps/search/?api=1&query={urllib_quote(maps_query)}",
    }


# ==============================================================================
# 1. PARSER PDF FIPAV ONLINE (pdftotext -bbox con coordinate X/Y esatte)
# ==============================================================================
DATE_RE = re.compile(r"^\d{2}/\d{2}/\d{4}$")
TIME_RE = re.compile(r"^\d{1,2}[.:]\d{2}$")
SET_SCORE_RE = re.compile(r"^\d{1,2}/\d{1,2}$")
SCORE_DASH_RE = re.compile(r"^(\d\s*[–-]\s*\d|[–-])$")


def parse_fipav_pdf(pdf_path: Path, club_venues: dict) -> tuple[str, list[dict]]:
    cat_code = normalize_cat_code(pdf_path.stem)
    xml_str = subprocess.check_output(["pdftotext", "-bbox", str(pdf_path), "-"], text=True)
    root = ET.fromstring(xml_str)
    ns = {"x": "http://www.w3.org/1999/xhtml"}

    girone_url = ""
    all_rows = []  # lista di righe (global_y, words: list[dict])

    for page_idx, page in enumerate(root.findall(".//x:page", ns)):
        page_words = []
        committee_watermark_ys = []

        for w in page.findall(".//x:word", ns):
            txt = clean_spaces(w.text or "")
            if not txt:
                continue
            x0 = float(w.attrib["xMin"])
            y0 = float(w.attrib["yMin"])
            x1 = float(w.attrib["xMax"])
            y1 = float(w.attrib["yMax"])

            # Estrae l'URL del girone dal piè di pagina
            if txt.startswith("https://public.fipavonline.it/gironi/"):
                girone_url = txt
                continue

            # Salta intestazione (y~14.7) e piè di pagina (y~816.5) di stampa browser
            if y0 < 22.0 or y0 > 813.0:
                continue

            # Rileva l'eventuale box fisso "COMITATO ... Tel. ... Menu" stampato a xMin ~ 148.5
            if txt == "COMITATO" and abs(x0 - 148.5) < 1.5:
                committee_watermark_ys.append(y0)
                continue
            if txt == "Menu" and x0 > 505.0:
                continue

            page_words.append({"text": txt, "x0": x0, "y0": y0, "x1": x1, "y1": y1})

        # Rimuove le righe dell'intestazione fissa del Comitato (COMITATO + indirizzo + Tel/Fax/email)
        filtered_words = []
        for pw in page_words:
            in_watermark = False
            for cy in committee_watermark_ys:
                if (cy - 3.0) <= pw["y0"] <= (cy + 38.0) and pw["x0"] >= 146.5:
                    # Attenzione a non cancellare parole di IMPIANTO o SQUADRA:
                    # le righe del watermark comitato hanno y esatto cy, cy+16.4, cy+30.7
                    if (
                        abs(pw["y0"] - cy) < 3.5
                        or abs(pw["y0"] - (cy + 16.4)) < 4.0
                        or abs(pw["y0"] - (cy + 30.7)) < 4.0
                    ):
                        # Evita di toccare parole della riga IMPIANTO (altezza font ~8.4px vs ~11px)
                        font_h = pw["y1"] - pw["y0"]
                        if font_h >= 10.2:
                            in_watermark = True
                            break
            if not in_watermark:
                pw["gy"] = page_idx * 10000.0 + pw["y0"]
                filtered_words.append(pw)

        # Raggruppa parole per riga visiva (tolleranza Y ~ 4.5px)
        filtered_words.sort(key=lambda item: (item["gy"], item["x0"]))
        for pw in filtered_words:
            if not all_rows or abs(pw["gy"] - all_rows[-1]["gy"]) > 4.5:
                all_rows.append({"gy": pw["gy"], "y0": pw["y0"], "words": [pw]})
            else:
                all_rows[-1]["words"].append(pw)
                all_rows[-1]["words"].sort(key=lambda item: item["x0"])

    # Scansiona i blocchi partita continui (anche a cavallo di cambio pagina!)
    extracted = []
    i = 0
    n_rows = len(all_rows)

    while i < n_rows:
        row = all_rows[i]
        texts = [w["text"] for w in row["words"]]

        # Cerca riga intestazione gara: es. ["Gio", "05/11/2026", "·", "20.00", "•", "Gara", "1643"]
        date_tok = next((t for t in texts if DATE_RE.match(t)), None)
        time_tok = next((t for t in texts if TIME_RE.match(t)), None)
        has_gara = "Gara" in texts

        if date_tok and time_tok and has_gara and row["words"][0]["x0"] < 75.0:
            gara_num = ""
            gara_idx = texts.index("Gara")
            if gara_idx + 1 < len(texts):
                gara_num = re.sub(r"\D", "", texts[gara_idx + 1])

            d_obj = datetime.strptime(date_tok, "%d/%m/%Y").date()
            hh, mm = [int(p) for p in time_tok.replace(".", ":").split(":")]

            impianto_words = []
            home_words = []
            away_words = []
            in_arbitri = False
            impianto_y_anchor = None

            j = i + 1
            while j < n_rows:
                nrow = all_rows[j]
                ntexts = [w["text"] for w in nrow["words"]]

                # Fine blocco se inizia una nuova Giornata o una nuova Gara
                if ntexts and ntexts[0] == "Giornata" and nrow["words"][0]["x0"] < 60.0:
                    break
                if (
                    any(DATE_RE.match(t) for t in ntexts)
                    and any(TIME_RE.match(t) for t in ntexts)
                    and "Gara" in ntexts
                    and nrow["words"][0]["x0"] < 75.0
                ):
                    break

                if "ARBITRI" in ntexts:
                    in_arbitri = True
                if in_arbitri:
                    j += 1
                    continue

                # Riga parziali set (es. 25/14 · 27/25) -> ignora
                if any(SET_SCORE_RE.match(t) for t in ntexts):
                    j += 1
                    continue

                # Riga IMPIANTO o riga font piccolo (<= 10.3px) dell'indirizzo subito sopra/sotto l'etichetta IMPIANTO
                avg_h = sum(w["y1"] - w["y0"] for w in nrow["words"]) / len(nrow["words"])
                if "IMPIANTO" in ntexts or (avg_h <= 10.3 and not home_words and not away_words):
                    for w in nrow["words"]:
                        if w["text"] != "IMPIANTO":
                            impianto_words.append(w["text"])
                    j += 1
                    continue

                # Parole Squadra Casa (colonna sinistra x1 <= 268) e Squadra Ospite (colonna destra x0 >= 332)
                for w in nrow["words"]:
                    wt = w["text"]
                    x_center = 0.5 * (w["x0"] + w["x1"])
                    # Salta il punteggio centrale (es. "3–0" o "–" attorno a x=298)
                    if 265.0 <= x_center <= 333.0 and (
                        SCORE_DASH_RE.match(wt) or wt.isdigit()
                    ):
                        continue
                    if w["x1"] <= 268.0 and w["x0"] >= 75.0:
                        home_words.append(wt)
                    elif w["x0"] >= 332.0 and w["x1"] <= 515.0:
                        away_words.append(wt)

                j += 1

            home_team = clean_spaces(" ".join(home_words))
            away_team = clean_spaces(" ".join(away_words))
            impianto_str = clean_spaces(" ".join(impianto_words))

            home_is_isvf = is_isvf_team(home_team)
            away_is_isvf = is_isvf_team(away_team)

            if home_is_isvf or away_is_isvf:
                is_home = home_is_isvf
                v_info = resolve_venue(impianto_str, is_home, club_venues, federation="FIPAV")
                extracted.append(
                    {
                        "date_obj": d_obj,
                        "hour": hh,
                        "minute": mm,
                        "federation": "FIPAV",
                        "categoryCode": cat_code,
                        "matchNumber": gara_num,
                        "gironeUrl": girone_url,
                        "homeTeam": home_team,
                        "awayTeam": away_team,
                        "isHome": is_home,
                        "rawVenue": impianto_str,
                        **v_info,
                    }
                )

            i = j
        else:
            i += 1

    return girone_url, extracted


# ==============================================================================
# 2. PARSER FILE AICS (.xls / .xlsx convertiti via LibreOffice o .csv diretti)
# ==============================================================================
GG_TO_WEEKDAY = {
    "LUN": 0,
    "MAR": 1,
    "MER": 2,
    "GIO": 3,
    "VEN": 4,
    "SAB": 5,
    "DOM": 6,
}


def parse_aics_date(raw_date: str, gg_hint: str = "", us_order_default: bool = True) -> date:
    s = clean_spaces(raw_date).replace(",", " ")
    s = clean_spaces(s)
    if re.match(r"^\d{4}-\d{2}-\d{2}$", s):
        return datetime.strptime(s, "%Y-%m-%d").date()

    m_txt1 = re.match(r"^([A-Za-zÀ-ÿ]+)\s+(\d{1,2})\s+(\d{2,4})$", s)
    if m_txt1:
        mon_s, day_s, yr_s = m_txt1.groups()
        mon = EN_IT_MONTHS[mon_s.lower()[:3]]
        yr = int(yr_s) + (2000 if len(yr_s) == 2 else 0)
        return date(yr, mon, int(day_s))

    m_txt2 = re.match(r"^(\d{1,2})\s+([A-Za-zÀ-ÿ]+)\s+(\d{2,4})$", s)
    if m_txt2:
        day_s, mon_s, yr_s = m_txt2.groups()
        mon = EN_IT_MONTHS.get(mon_s.lower()) or EN_IT_MONTHS[mon_s.lower()[:3]]
        yr = int(yr_s) + (2000 if len(yr_s) == 2 else 0)
        return date(yr, mon, int(day_s))

    m_slash = re.match(r"^(\d{1,2})/(\d{1,2})/(\d{2,4})$", s)
    if m_slash:
        p1, p2, yr_s = m_slash.groups()
        yr = int(yr_s) + (2000 if len(yr_s) == 2 else 0)
        a, b = int(p1), int(p2)
        if a > 12:
            return date(yr, b, a)
        if b > 12:
            return date(yr, a, b)
        # Se entrambi <= 12, usa prima il giorno della settimana (LUN..DOM) se presente, altrimenti l'ordine LC_ALL=C (MM/DD/YY)
        cand_us = date(yr, a, b)
        cand_it = date(yr, b, a)
        exp_wd = GG_TO_WEEKDAY.get(clean_spaces(gg_hint).upper()[:3])
        if exp_wd is not None:
            if cand_us.weekday() == exp_wd and cand_it.weekday() != exp_wd:
                return cand_us
            if cand_it.weekday() == exp_wd and cand_us.weekday() != exp_wd:
                return cand_it
        return cand_us if us_order_default else cand_it

    raise ValueError(f"Data AICS non riconosciuta: '{raw_date}'")


def parse_aics_rows_from_csv(
    csv_file: Path, fallback_code: str, club_venues: dict, us_order_default: bool = True
) -> list[dict]:
    extracted = []
    with csv_file.open("r", encoding="utf-8-sig", errors="replace", newline="") as f:
        reader = list(csv.reader(f))

    # Trova la riga di intestazione ("Giornata", "N° Gara", "Cat.", ...)
    header_idx = None
    for idx, row in enumerate(reader):
        joined = " ".join(row).upper()
        if "SQUADRA A" in joined or ("DATA" in joined and "CAMPO" in joined):
            header_idx = idx
            break

    if header_idx is None:
        return extracted

    for row in reader[header_idx + 1 :]:
        cols = [clean_spaces(c) for c in (row + [""] * 10)[:9]]
        _giornata, num_gara, cat_raw, gg, data_s, ora_s, sq_a, sq_b, campo = cols

        if gg.upper() == "RIP" or "RIPOSA" in sq_a.upper() or "RIPOSA" in sq_b.upper():
            continue
        if not data_s or not ora_s or (not sq_a and not sq_b):
            continue

        a_isvf = is_isvf_team(sq_a)
        b_isvf = is_isvf_team(sq_b)
        if not (a_isvf or b_isvf):
            continue

        d_obj = parse_aics_date(data_s, gg_hint=gg, us_order_default=us_order_default)
        ora_clean = ora_s.replace(".", ":")
        m_time = re.match(r"^(\d{1,2}):(\d{2})", ora_clean)
        if not m_time:
            continue
        hh, mm = int(m_time.group(1)), int(m_time.group(2))

        cat_code = normalize_cat_code(cat_raw or fallback_code)
        is_home = a_isvf
        v_info = resolve_venue(campo, is_home, club_venues, federation="AICS")

        extracted.append(
            {
                "date_obj": d_obj,
                "hour": hh,
                "minute": mm,
                "federation": "AICS",
                "categoryCode": cat_code,
                "matchNumber": re.sub(r"\.0$", "", num_gara),
                "gironeUrl": "",
                "homeTeam": sq_a,
                "awayTeam": sq_b,
                "isHome": is_home,
                "rawVenue": campo,
                **v_info,
            }
        )

    return extracted


def parse_aics_directory(aics_dir: Path, club_venues: dict) -> list[dict]:
    results = []
    if not aics_dir.exists():
        return results

    xls_files = sorted(
        list(aics_dir.glob("*.xls")) + list(aics_dir.glob("*.xlsx"))
    )
    csv_files = sorted(aics_dir.glob("*.csv"))

    if xls_files:
        soffice = shutil.which("libreoffice") or shutil.which("soffice")
        if not soffice:
            raise RuntimeError(
                "LibreOffice non trovato per convertire i file .xls AICS. "
                "Salva i file AICS in .csv oppure installa libreoffice."
            )
        with tempfile.TemporaryDirectory() as tmpdir:
            # Forziamo LC_ALL=C così LibreOffice formatta le date testuali in modo uniforme ("Jan 11, 27")
            env = dict(**__import__("os").environ, LC_ALL="C")
            subprocess.check_call(
                [
                    soffice,
                    "--headless",
                    "--convert-to",
                    "csv",
                    "--outdir",
                    tmpdir,
                    *[str(p) for p in xls_files],
                ],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                env=env,
            )
            for orig in xls_files:
                conv_csv = Path(tmpdir) / (orig.stem + ".csv")
                m_code = re.search(r"(U?\d{2}[MF][A-Z0-9]*)", orig.stem.upper())
                fb_code = m_code.group(1) if m_code else orig.stem
                results.extend(
                    parse_aics_rows_from_csv(conv_csv, fb_code, club_venues, us_order_default=True)
                )

    for cf in csv_files:
        m_code = re.search(r"(U?\d{2}[MF][A-Z0-9]*)", cf.stem.upper())
        fb_code = m_code.group(1) if m_code else cf.stem
        results.extend(
            parse_aics_rows_from_csv(cf, fb_code, club_venues, us_order_default=False)
        )

    return results


def build_all() -> dict:
    club_data = json.loads(CLUB_JSON.read_text(encoding="utf-8"))
    categories_cfg: dict = club_data.get("categories", {})
    club_venues: dict = club_data.get("venues", {})

    fipav_dir = CALENDARI_DIR / "FIPAV"
    aics_dir = CALENDARI_DIR / "AICS"

    if not fipav_dir.exists() and not aics_dir.exists():
        raise FileNotFoundError(
            f"Cartella calendari non trovata in {CALENDARI_DIR}. "
            "Inserisci i PDF in calendari/FIPAV/ e i file Excel in calendari/AICS/."
        )

    raw_matches = []
    girone_urls_by_cat = {}

    if fipav_dir.exists():
        for pdf in sorted(fipav_dir.glob("*.pdf")):
            g_url, pdf_matches = parse_fipav_pdf(pdf, club_venues)
            cat_code = normalize_cat_code(pdf.stem)
            if g_url:
                girone_urls_by_cat[cat_code] = g_url
            raw_matches.extend(pdf_matches)
            print(
                f"  [FIPAV] {pdf.name:10s} -> {len(pdf_matches):2d} gare ISVF "
                f"(Casa: {sum(1 for x in pdf_matches if x['isHome']):2d}, "
                f"Trasferta: {sum(1 for x in pdf_matches if not x['isHome']):2d}) | {g_url}"
            )

    aics_matches = parse_aics_directory(aics_dir, club_venues)
    raw_matches.extend(aics_matches)
    if aics_matches:
        by_aics_cat = {}
        for am in aics_matches:
            by_aics_cat.setdefault(am["categoryCode"], []).append(am)
        for ac, items in sorted(by_aics_cat.items()):
            print(
                f"  [AICS]  {ac:10s} -> {len(items):2d} gare ISVF "
                f"(Casa: {sum(1 for x in items if x['isHome']):2d}, "
                f"Trasferta: {sum(1 for x in items if not x['isHome']):2d})"
            )

    # Applica eventuali spostamenti / ripetizioni / gare extra da data/variazioni.json
    if VARIAZIONI_JSON.exists():
        var_data = json.loads(VARIAZIONI_JSON.read_text(encoding="utf-8"))
        for ov in var_data.get("overrides", []):
            ov_fed = clean_spaces(ov.get("federation", "FIPAV")).upper()
            ov_cat = normalize_cat_code(ov.get("categoryCode", ""))
            ov_num = clean_spaces(str(ov.get("matchNumber", "")))
            applied = 0
            for rm in raw_matches:
                if (
                    rm["federation"] == ov_fed
                    and rm["categoryCode"] == ov_cat
                    and str(rm["matchNumber"]) == ov_num
                ):
                    if ov.get("date"):
                        rm["date_obj"] = datetime.strptime(ov["date"], "%Y-%m-%d").date()
                    if ov.get("time"):
                        hh_s, mm_s = ov["time"].replace(".", ":").split(":")[:2]
                        rm["hour"], rm["minute"] = int(hh_s), int(mm_s)
                    if "isHome" in ov:
                        rm["isHome"] = bool(ov["isHome"])
                    if ov.get("venue"):
                        v_info = resolve_venue(
                            ov["venue"], rm["isHome"], club_venues, federation=ov_fed
                        )
                        rm["rawVenue"] = ov["venue"]
                        rm.update(v_info)
                    applied += 1
            if applied:
                print(
                    f"  [VARIAZIONE] {ov_fed} {ov_cat} Gara #{ov_num} -> "
                    f"{ov.get('date')} ore {ov.get('time')} @ {ov.get('venue', '')}"
                )

        for add in var_data.get("additions", []):
            add_fed = clean_spaces(add.get("federation", "FIPAV")).upper()
            add_cat = normalize_cat_code(add["categoryCode"])
            d_obj = datetime.strptime(add["date"], "%Y-%m-%d").date()
            hh_s, mm_s = add["time"].replace(".", ":").split(":")[:2]
            is_home = bool(add.get("isHome", True))
            v_info = resolve_venue(add["venue"], is_home, club_venues, federation=add_fed)
            raw_matches.append(
                {
                    "date_obj": d_obj,
                    "hour": int(hh_s),
                    "minute": int(mm_s),
                    "federation": add_fed,
                    "categoryCode": add_cat,
                    "matchNumber": clean_spaces(str(add.get("matchNumber", ""))),
                    "gironeUrl": add.get("gironeUrl", girone_urls_by_cat.get(add_cat, "")),
                    "homeTeam": clean_spaces(add["homeTeam"]),
                    "awayTeam": clean_spaces(add["awayTeam"]),
                    "isHome": is_home,
                    "rawVenue": add["venue"],
                    **v_info,
                }
            )

    # Costruisce oggetti partita finali e categorie scoperte
    discovered_categories = {}
    matches = []

    for idx, rm in enumerate(raw_matches, start=1):
        d = rm["date_obj"]
        hh, mm = rm["hour"], rm["minute"]
        cat_code = rm["categoryCode"]
        fed = rm["federation"]

        cat_info = dict(categories_cfg.get(cat_code) or infer_category_info(cat_code))
        if cat_code in girone_urls_by_cat and not cat_info.get("gironeUrl"):
            cat_info["gironeUrl"] = girone_urls_by_cat[cat_code]
        discovered_categories[cat_code] = cat_info

        num_part = rm["matchNumber"] or str(idx)
        match_id = (
            f"{d.isoformat()}-{hh:02d}{mm:02d}-"
            f"{cat_code.lower()}-{fed.lower()}-{num_part}"
        )

        matches.append(
            {
                "id": match_id,
                "datetime": f"{d.isoformat()}T{hh:02d}:{mm:02d}:00",
                "date": d.isoformat(),
                "day": d.day,
                "month": d.month,
                "monthShort": MONTHS_SHORT_IT[d.month],
                "year": d.year,
                "weekday": WEEKDAYS_IT[d.weekday()],
                "time": f"{hh:02d}:{mm:02d}",
                "federation": fed,
                "categoryCode": cat_code,
                "categoryName": cat_info["name"],
                "categoryShort": cat_info["shortLabel"],
                "categoryGroup": cat_info["group"],
                "gender": cat_info.get("gender", ""),
                "matchNumber": rm["matchNumber"],
                "gironeUrl": rm["gironeUrl"],
                "homeTeam": rm["homeTeam"],
                "awayTeam": rm["awayTeam"],
                "isHome": rm["isHome"],
                "venueCode": rm["venueCode"],
                "venueId": rm["venueId"],
                "venueName": rm["venueName"],
                "venueFullName": rm["venueFullName"],
                "venueAddress": rm["venueAddress"],
                "mapsUrl": rm["mapsUrl"],
            }
        )

    matches.sort(
        key=lambda m: (
            m["datetime"],
            0 if m["isHome"] else 1,
            discovered_categories.get(m["categoryCode"], {}).get("order", 99),
        )
    )

    # Salva CSV riepilogativo pulito per consultazione/controllo in Excel
    CALENDARI_DIR.mkdir(parents=True, exist_ok=True)
    with EXTRACTED_CSV.open("w", encoding="utf-8", newline="") as cf:
        writer = csv.writer(cf)
        writer.writerow(
            [
                "Data",
                "Ora",
                "Circuito",
                "Categoria",
                "Sede",
                "Numero_Gara",
                "Squadra_Casa",
                "Squadra_Ospite",
                "Palestra",
                "Indirizzo_Completo",
                "Link_Girone_FIPAV",
            ]
        )
        for m in matches:
            writer.writerow(
                [
                    m["date"],
                    m["time"],
                    m["federation"],
                    m["categoryCode"],
                    "CASA" if m["isHome"] else "TRASFERTA",
                    m["matchNumber"],
                    m["homeTeam"],
                    m["awayTeam"],
                    m["venueFullName"],
                    m["venueAddress"],
                    m["gironeUrl"],
                ]
            )

    fed_counts = {}
    home_count = sum(1 for m in matches if m["isHome"])
    away_count = len(matches) - home_count
    for m in matches:
        fed_counts[m["federation"]] = fed_counts.get(m["federation"], 0) + 1

    payload = {
        "season": club_data.get("season", "2026/2027"),
        "totalMatches": len(matches),
        "homeMatches": home_count,
        "awayMatches": away_count,
        "countsByFederation": fed_counts,
        "categories": discovered_categories,
        "venues": club_venues,
        "matches": matches,
    }

    OUTPUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT_JSON.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )

    print(
        f"\nTotale estratto: {len(matches)} partite ISVF "
        f"(Casa: {home_count}, Trasferta: {away_count} | {fed_counts})"
    )
    print(f"CSV riepilogativo generato in: {EXTRACTED_CSV}")
    print(f"JSON sito aggiornato in:       {OUTPUT_JSON}")
    return payload


if __name__ == "__main__":
    build_all()
