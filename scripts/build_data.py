#!/usr/bin/env python3
"""
Converte il file CSV delle partite casalinghe ISVF in data/matches.json.

REGOLA DI PRIVACY RIGOROSA:
Legge ESCLUSIVAMENTE le prime 5 colonne del CSV:
  0: Partita
  1: Campionato (FIPAV / AICS)
  2: Data (es. "sabato 19 dicembre 2026" oppure "2026-12-19" o "19/12/2026")
  3: Orario Gara (es. "16:30")
  4: Palestra (es. "ITC PAOLO BAFFI", "PARCO LEONARDO", "S.E. MADONNELLA")

Qualsiasi colonna successiva a "Palestra" (Segnapunti, Matricola, Note, tabelle laterali)
viene completamente ignorata e non viene mai scritta nei file pubblici del sito.
"""

import csv
from datetime import datetime
import json
from pathlib import Path
import re
import sys
from urllib.parse import quote_plus as urllib_quote

ROOT = Path(__file__).resolve().parent.parent
CLUB_JSON = ROOT / "data" / "club.json"
OUTPUT_JSON = ROOT / "data" / "matches.json"

ITALIAN_MONTHS = {
    "gennaio": 1,
    "febbraio": 2,
    "marzo": 3,
    "aprile": 4,
    "maggio": 5,
    "giugno": 6,
    "luglio": 7,
    "agosto": 8,
    "settembre": 9,
    "ottobre": 10,
    "novembre": 11,
    "dicembre": 12,
}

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


def clean_spaces(text: str) -> str:
    return re.sub(r"\s+", " ", text or "").strip()


def parse_italian_date(date_str: str) -> datetime.date:
    s = clean_spaces(date_str).lower()
    # Formato ISO YYYY-MM-DD
    if re.match(r"^\d{4}-\d{2}-\d{2}$", s):
        return datetime.strptime(s, "%Y-%m-%d").date()
    # Formato GG/MM/AAAA
    if re.match(r"^\d{1,2}/\d{1,2}/\d{4}$", s):
        return datetime.strptime(s, "%d/%m/%Y").date()

    # Formato testuale italiano es. "sabato 19 dicembre 2026" o "19 dicembre 2026"
    m = re.search(r"(\d{1,2})\s+([a-zàèéìòù]+)\s+(\d{4})", s)
    if not m:
        raise ValueError(f"Formato data non riconosciuto: '{date_str}'")

    day = int(m.group(1))
    month_name = m.group(2)
    year = int(m.group(3))
    if month_name not in ITALIAN_MONTHS:
        raise ValueError(f"Mese non riconosciuto in: '{date_str}'")
    return datetime(year, ITALIAN_MONTHS[month_name], day).date()


def parse_time(time_str: str) -> tuple[int, int]:
    s = clean_spaces(time_str).replace(".", ":")
    m = re.match(r"^(\d{1,2}):(\d{2})", s)
    if not m:
        raise ValueError(f"Formato orario non riconosciuto: '{time_str}'")
    return int(m.group(1)), int(m.group(2))


def parse_match_title(raw_title: str) -> tuple[str, str, str]:
    """
    Estrae (codice_categoria, squadra_casa, squadra_ospite) da stringhe come:
    'CF: ISVF FIUMICINO vs ARICCIA'
    """
    cleaned = clean_spaces(raw_title)
    cat_code = "ALTRO"
    teams_part = cleaned

    if ":" in cleaned:
        prefix, rest = cleaned.split(":", 1)
        cat_code = clean_spaces(prefix).upper()
        teams_part = clean_spaces(rest)

    vs_split = re.split(r"\s+vs\.?\s+", teams_part, maxsplit=1, flags=re.IGNORECASE)
    if len(vs_split) == 2:
        home_team = clean_spaces(vs_split[0])
        away_team = clean_spaces(vs_split[1])
    else:
        home_team = "ISVF"
        away_team = teams_part

    return cat_code, home_team, away_team


def infer_category_info(cat_code: str) -> dict:
    """
    Riconosce automaticamente nuove sigle di categoria aggiunte in futuro nel CSV
    (es. 14F, 16F, 18M, 2DF, 3DF, DM, U12, MISTO, OPENM, ecc.) senza dover toccare codice.
    """
    code = clean_spaces(cat_code).upper()
    gender_map = {"M": ("Maschile", "M"), "F": ("Femminile", "F")}

    # Serie nazionali/regionali: B, B1, B2, C, D + M/F (es. DM -> Serie D Maschile)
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
            "order": order_base,
        }

    # Divisioni territoriali: 1DF, 2DM, 2DF, 3DF, ecc.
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
            "order": 4 + int(div_num),
        }

    # Categorie Giovanili Under: 12F, 13F, 14F, 16M, 18F, U14F, 15FC, ecc.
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
            "order": max(10, 30 - age),
        }

    # Open / Misto / Minivolley S3 / Altro
    if "MIST" in code or "OPEN" in code:
        return {
            "code": code,
            "name": f"Campionato {code.title()}",
            "shortLabel": code.title(),
            "group": "Senior & Serie",
            "gender": "Misto",
            "tier": "Promozionale",
            "order": 8,
        }

    if "S3" in code or "MINI" in code:
        return {
            "code": code,
            "name": f"Minivolley {code}",
            "shortLabel": code,
            "group": "Settore Giovanile",
            "gender": "Misto",
            "tier": "Promozionale",
            "order": 40,
        }

    return {
        "code": code,
        "name": f"Squadra {code}",
        "shortLabel": code,
        "group": "Altre Squadre",
        "gender": "",
        "tier": "Campionato",
        "order": 50,
    }


def infer_season_from_matches(matches: list[dict], fallback: str = "") -> str:
    """
    Calcola automaticamente la stagione sportiva (es. '2026/2027' o '2027/2028')
    dalle date reali presenti nel CSV (mesi Ago-Dic -> anno/anno+1, Gen-Lug -> anno-1/anno).
    """
    if not matches:
        if fallback:
            return fallback
        now = datetime.now()
        sy = now.year if now.month >= 8 else now.year - 1
        return f"{sy}/{sy + 1}"

    start_years = [
        m["year"] if m["month"] >= 8 else m["year"] - 1
        for m in matches
    ]
    min_start = min(start_years)
    max_end = max(start_years) + 1
    return f"{min_start}/{max_end}"


def find_default_csv() -> Path:
    exact = ROOT / "ISVF_refertisti - ISVF_home.csv"
    if exact.exists():
        return exact
    candidates = sorted(ROOT.glob("*.csv"))
    if candidates:
        return candidates[0]
    raise FileNotFoundError(
        "Nessun file CSV trovato nella cartella principale. Copia il CSV delle partite in "
        f"{ROOT}"
    )


def build_matches(csv_path: Path) -> dict:
    club_data = json.loads(CLUB_JSON.read_text(encoding="utf-8"))
    categories_cfg: dict = club_data.get("categories", {})
    venues_cfg: dict = club_data.get("venues", {})

    matches = []
    skipped = 0

    with csv_path.open("r", encoding="utf-8-sig", newline="") as f:
        reader = csv.reader(f)
        header = next(reader, None)
        if not header or len(header) < 5:
            raise ValueError("Intestazione CSV non valida: servono almeno le prime 5 colonne.")

        for line_num, row in enumerate(reader, start=2):
            # PRIVACY: estraiamo rigorosamente SOLO le prime 5 colonne (0..4)
            cols = (row + ["", "", "", "", ""])[:5]
            raw_match, raw_fed, raw_date, raw_time, raw_venue = [clean_spaces(c) for c in cols]

            # Salta righe vuote
            if not raw_match and not raw_date:
                continue
            if not raw_match or not raw_date or not raw_time:
                skipped += 1
                continue

            d = parse_italian_date(raw_date)
            hour, minute = parse_time(raw_time)
            dt_iso = f"{d.isoformat()}T{hour:02d}:{minute:02d}:00"

            federation = raw_fed.upper() if raw_fed else "FIPAV"
            cat_code, home_team, away_team = parse_match_title(raw_match)

            cat_info = categories_cfg.get(cat_code) or infer_category_info(cat_code)

            venue_key = raw_venue.upper()
            venue_info = venues_cfg.get(
                venue_key,
                {
                    "id": re.sub(r"[^a-z0-9]+", "-", venue_key.lower()).strip("-"),
                    "shortName": raw_venue.title(),
                    "fullName": raw_venue.title(),
                    "address": f"{raw_venue.title()}, Fiumicino (RM)",
                    "area": "Fiumicino",
                    "description": f"Impianto di gara per gli incontri casalinghi ISVF ({raw_venue.title()}).",
                    "mapsUrl": f"https://www.google.com/maps/search/?api=1&query={urllib_quote(raw_venue + ' Fiumicino')}",
                },
            )

            match_id = (
                f"{d.isoformat()}-{hour:02d}{minute:02d}-"
                f"{cat_code.lower()}-{federation.lower()}-{line_num}"
            )

            matches.append(
                {
                    "id": match_id,
                    "datetime": dt_iso,
                    "date": d.isoformat(),
                    "day": d.day,
                    "month": d.month,
                    "monthShort": MONTHS_SHORT_IT[d.month],
                    "year": d.year,
                    "weekday": WEEKDAYS_IT[d.weekday()],
                    "time": f"{hour:02d}:{minute:02d}",
                    "federation": federation,
                    "categoryCode": cat_code,
                    "categoryName": cat_info["name"],
                    "categoryShort": cat_info["shortLabel"],
                    "categoryGroup": cat_info["group"],
                    "gender": cat_info.get("gender", ""),
                    "homeTeam": home_team,
                    "awayTeam": away_team,
                    "isHome": True,
                    "venueCode": venue_key,
                    "venueId": venue_info["id"],
                    "venueName": venue_info["shortName"],
                    "venueFullName": venue_info["fullName"],
                    "venueAddress": venue_info["address"],
                    "mapsUrl": venue_info["mapsUrl"],
                }
            )

    # Costruisce dizionari completi di categorie e palestre effettivamente presenti
    # (includendo automaticamente eventuali nuove categorie o palestre aggiunte nel CSV!)
    discovered_categories = {}
    discovered_venues = {}
    for m in matches:
        cc = m["categoryCode"]
        if cc not in discovered_categories:
            discovered_categories[cc] = categories_cfg.get(cc) or infer_category_info(cc)
        vk = m["venueCode"]
        if vk not in discovered_venues:
            discovered_venues[vk] = venues_cfg.get(vk) or {
                "id": m["venueId"],
                "shortName": m["venueName"],
                "fullName": m["venueFullName"],
                "address": m["venueAddress"],
                "area": "Fiumicino",
                "description": f"Impianto di gara per gli incontri casalinghi ISVF ({m['venueName']}).",
                "mapsUrl": m["mapsUrl"],
            }

    # Ordina cronologicamente per data/ora, poi per importanza categoria
    matches.sort(
        key=lambda m: (
            m["datetime"],
            discovered_categories.get(m["categoryCode"], {}).get("order", 99),
        )
    )

    fed_counts = {}
    for m in matches:
        fed_counts[m["federation"]] = fed_counts.get(m["federation"], 0) + 1

    season_label = infer_season_from_matches(matches, club_data.get("season", ""))

    payload = {
        "season": season_label,
        "totalMatches": len(matches),
        "countsByFederation": fed_counts,
        "categories": discovered_categories,
        "venues": discovered_venues,
        "matches": matches,
    }

    OUTPUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT_JSON.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )

    print(
        f"Importate {len(matches)} partite da '{csv_path.name}' "
        f"(scartate: {skipped}) -> {OUTPUT_JSON}"
    )
    print(f"Dettaglio circuiti: {fed_counts}")
    return payload


def main() -> None:
    csv_path = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else find_default_csv()
    build_matches(csv_path)


if __name__ == "__main__":
    main()
