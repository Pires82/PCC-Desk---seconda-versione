import { Order, EmailTemplate, AutomationRule, PlaceholderDefinition } from '../types';

export interface PythonGeneratorOptions {
  currentYear?: number;
  currentQuarter?: string;
  testMode?: boolean;
  testRecipientEmail?: string;
  appUrl?: string;
}

export const generatePythonAppCode = (
  orders: Order[],
  templates: EmailTemplate[],
  rules: AutomationRule[],
  outlookSenderEmail: string = '',
  placeholders: PlaceholderDefinition[] = [],
  options: PythonGeneratorOptions = {}
): string => {
  const jsonOrders = JSON.stringify(JSON.stringify(orders ?? []));
  const jsonTemplates = JSON.stringify(JSON.stringify(templates ?? []));
  const jsonRules = JSON.stringify(JSON.stringify(rules ?? []));
  const jsonPlaceholders = JSON.stringify(JSON.stringify(placeholders ?? []));
  const targetSenderLiteral = JSON.stringify(outlookSenderEmail.trim());
  const defaultTestModeLiteral = options.testMode === true ? 'True' : 'False';
  const defaultTestRecipientLiteral = JSON.stringify((options.testRecipientEmail || outlookSenderEmail || '').trim());
  const activeYearLiteral = typeof options.currentYear === 'number' ? String(options.currentYear) : 'None';
  const activeQuarterLiteral = options.currentQuarter ? JSON.stringify(options.currentQuarter) : 'None';
  const webAppUrlLiteral = JSON.stringify((options.appUrl || '').trim());

  return `"""
================================================================================
PCC Desk - Engine Windows di Automazione & Ponte Locale per Microsoft Outlook
Developed by Andrea Piredda
================================================================================
Questo programma Python (compilabile in PCCDesk_Outlook.exe) dialoga nativamente
con Microsoft Outlook Desktop installato su Windows tramite COM (pywin32).
Funzionalità principali:
- Scelta esatta tra 2 o più account configurati in Outlook (SendUsingAccount)
- Motore dinamico date identico al gestionale web:
  * Non pagate al 31/03, 30/06, 30/09, 31/12
  * Flusso 003 dal 01/01 oppure trimestre successivo se Fatto Step Prec. = Sì
  * Arretrati pre-2019: 003 parte dal 01/01/2019 con esenzione anni precedenti
  * Segnalibri {{richiesta_materiale_avvio}} e {{richiesta_materiale_mancante}}
- Preserva formattazione HTML originale (Arial 10pt, grassetto, sottolineato)
- Modalità Test Sicuro (Dry-Run + invio controllato su email di test + Diagnostica)
- Scheduler automatico per invii programmati (es. 01/01/2027) a TUTTI i Comuni
- Ponte locale HTTP (127.0.0.1:5678) per inviare direttamente dal gestionale web
  al tuo programma Outlook Desktop Windows!
================================================================================
"""

import sys
import os
import re
import json
import html as html_lib
import time
import datetime
import threading
import subprocess
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import tkinter as tk
from tkinter import ttk, messagebox, filedialog

try:
    import win32com.client as win32
    import pythoncom
    OUTLOOK_AVAILABLE = True
except ImportError:
    OUTLOOK_AVAILABLE = False
    print("AVVISO: 'pywin32' non trovato. Esegui: pip install pywin32")

IS_FROZEN_EXE = bool(getattr(sys, "frozen", False))
APP_DIR = os.path.dirname(sys.executable) if IS_FROZEN_EXE else os.path.dirname(os.path.abspath(__file__))
DATA_FILE = os.path.join(APP_DIR, "dati_gestionale.json")
TEMPLATES_DIR = os.path.join(APP_DIR, "templates")
LOG_FILE = os.path.join(APP_DIR, "registro_invii.log")
BRIDGE_HOST = "127.0.0.1"
BRIDGE_PORT = 5678
TARGET_OUTLOOK_SENDER = ${targetSenderLiteral}
DEFAULT_TEST_MODE = ${defaultTestModeLiteral}
DEFAULT_TEST_RECIPIENT = ${defaultTestRecipientLiteral}
ACTIVE_YEAR = ${activeYearLiteral}
ACTIVE_QUARTER = ${activeQuarterLiteral}
WEB_APP_URL = ${webAppUrlLiteral}

DEFAULT_ORDERS = json.loads(${jsonOrders})

DEFAULT_TEMPLATES = json.loads(${jsonTemplates})

DEFAULT_RULES = json.loads(${jsonRules})

DEFAULT_PLACEHOLDERS = json.loads(${jsonPlaceholders})

DATA_LOCK = threading.Lock()
GUI_INSTANCE = None


def open_desktop_webapp(url):
    target_url = str(url or "").strip()
    if not target_url or not target_url.startswith(("http://", "https://")):
        return False, "URL web gestionale non valido o non impostato."

    def _find_browser_paths():
        pf = os.environ.get("ProgramFiles", r"C:\\Program Files")
        pf86 = os.environ.get("ProgramFiles(x86)", r"C:\\Program Files (x86)")
        la = os.environ.get("LocalAppData", "")
        chrome_paths = [
            os.path.join(pf, "Google", "Chrome", "Application", "chrome.exe"),
            os.path.join(pf86, "Google", "Chrome", "Application", "chrome.exe"),
            os.path.join(la, "Google", "Chrome", "Application", "chrome.exe"),
        ]
        edge_paths = [
            os.path.join(pf86, "Microsoft", "Edge", "Application", "msedge.exe"),
            os.path.join(pf, "Microsoft", "Edge", "Application", "msedge.exe"),
            os.path.join(la, "Microsoft", "Edge", "Application", "msedge.exe"),
        ]
        prefer_chrome = False
        try:
            import winreg
            with winreg.OpenKey(
                winreg.HKEY_CURRENT_USER,
                r"Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\https\\UserChoice"
            ) as k:
                prog_id, _ = winreg.QueryValueEx(k, "ProgId")
                if "chrome" in str(prog_id).lower():
                    prefer_chrome = True
        except Exception:
            pass
        ordered = (chrome_paths + edge_paths) if prefer_chrome else (edge_paths + chrome_paths)
        return [p for p in ordered if p and os.path.exists(p)]

    for exe_path in _find_browser_paths():
        try:
            subprocess.Popen([exe_path, f"--app={target_url}"], close_fds=True)
            return True, f"Finestra Desktop avviata tramite {os.path.basename(exe_path)}"
        except Exception:
            continue

    try:
        webbrowser.open(target_url)
        return True, "Aperta nel browser predefinito"
    except Exception as e:
        return False, str(e)


def init_environment():
    if not os.path.exists(TEMPLATES_DIR):
        os.makedirs(TEMPLATES_DIR, exist_ok=True)

    for tpl in DEFAULT_TEMPLATES:
        safe_name = re.sub(r"[^a-zA-Z0-9_-]", "_", tpl.get("nome", "modello"))
        filename = f"{tpl.get('id', 'TPL')}_{safe_name}.txt"
        filepath = os.path.join(TEMPLATES_DIR, filename)
        if not os.path.exists(filepath):
            with open(filepath, "w", encoding="utf-8") as f:
                f.write(f"OGGETTO: {tpl.get('oggetto', '')}\\n")
                f.write("---CORPO---\\n")
                f.write(tpl.get("corpo", ""))

    if not os.path.exists(DATA_FILE):
        with open(DATA_FILE, "w", encoding="utf-8") as f:
            json.dump({
                "orders": DEFAULT_ORDERS,
                "templates": DEFAULT_TEMPLATES,
                "rules": DEFAULT_RULES,
                "placeholders": DEFAULT_PLACEHOLDERS,
                "activeYear": ACTIVE_YEAR,
                "activeQuarter": ACTIVE_QUARTER,
                "webAppUrl": WEB_APP_URL,
                "testMode": DEFAULT_TEST_MODE,
                "testRecipientEmail": DEFAULT_TEST_RECIPIENT,
                "dispatchedKeys": []
            }, f, indent=2, ensure_ascii=False)


def load_data():
    init_environment()
    with DATA_LOCK:
        try:
            with open(DATA_FILE, "r", encoding="utf-8") as f:
                data = json.load(f)
                if "placeholders" not in data:
                    data["placeholders"] = DEFAULT_PLACEHOLDERS
                if "dispatchedKeys" not in data:
                    data["dispatchedKeys"] = []
                if "activeYear" not in data:
                    data["activeYear"] = ACTIVE_YEAR
                if "activeQuarter" not in data:
                    data["activeQuarter"] = ACTIVE_QUARTER
                if "testMode" not in data:
                    data["testMode"] = DEFAULT_TEST_MODE
                if "testRecipientEmail" not in data:
                    data["testRecipientEmail"] = DEFAULT_TEST_RECIPIENT
                if "webAppUrl" not in data:
                    data["webAppUrl"] = WEB_APP_URL
                return data
        except Exception as e:
            print(f"Errore caricamento {DATA_FILE}: {e}")
            return {
                "orders": DEFAULT_ORDERS,
                "templates": DEFAULT_TEMPLATES,
                "rules": DEFAULT_RULES,
                "placeholders": DEFAULT_PLACEHOLDERS,
                "activeYear": ACTIVE_YEAR,
                "activeQuarter": ACTIVE_QUARTER,
                "webAppUrl": WEB_APP_URL,
                "testMode": DEFAULT_TEST_MODE,
                "testRecipientEmail": DEFAULT_TEST_RECIPIENT,
                "dispatchedKeys": []
            }


def save_data(data):
    with DATA_LOCK:
        with open(DATA_FILE, "w", encoding="utf-8") as f:
            json.dump(data, f, indent=2, ensure_ascii=False)


def log_event(message):
    timestamp = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    entry = f"[{timestamp}] {message}\\n"
    print(entry.strip())
    try:
        with open(LOG_FILE, "a", encoding="utf-8") as f:
            f.write(entry)
    except Exception:
        pass


def clean_comune_name(name):
    if not name:
        return ""
    return re.sub(r"^Comune\\s+di\\s+", "", str(name), flags=re.IGNORECASE).strip()


def is_materiale_mancante(order):
    mat = order.get("materiale") or {}
    if mat.get("nonPagate") in ("No", "-", None, ""):
        return True
    if mat.get("flusso003") in ("No", "-", None, ""):
        return True
    if mat.get("passwordRicevuta") in ("No", "-", None, ""):
        return True
    return False


def get_data_situazione_trimestre(trimestre, anno):
    y = anno or datetime.date.today().year
    mapping = {
        "T1_APRILE": f"31/03/{y}",
        "T2_LUGLIO": f"30/06/{y}",
        "T3_OTTOBRE": f"30/09/{y}",
        "T4_GENNAIO": f"31/12/{y}",
    }
    return mapping.get(trimestre, f"31/03/{y}")


def get_quarter_start_dm(trimestre):
    mapping = {
        "T1_APRILE": "01/01",
        "T2_LUGLIO": "01/04",
        "T3_OTTOBRE": "01/07",
        "T4_GENNAIO": "01/10",
    }
    return mapping.get(trimestre, "01/01")


def extract_min_year(values):
    min_y = None
    for raw in values:
        if not raw:
            continue
        for m in re.findall(r"\\b(19\\d\\d|20\\d\\d)\\b", str(raw)):
            y = int(m)
            if 1990 <= y <= 2100:
                if min_y is None or y < min_y:
                    min_y = y
    return min_y


def calculate_order_email_dates(order):
    anno = int(order.get("annoCompetenza") or datetime.date.today().year)
    trim = order.get("trimestre") or "T1_APRILE"
    data_foto = get_data_situazione_trimestre(trim, anno)
    is_first_q = (trim == "T1_APRILE")
    step_prec = (order.get("fattoStepPrecedente") == "Sì")

    anni_str = str(order.get("anniAllineare") or "")
    anni_arretrati_manual = str(order.get("anniArretrati") or "")
    costi_arr = str((order.get("costiServizi") or {}).get("anniArretratiCosto") or "")
    min_year = extract_min_year([anni_str, anni_arretrati_manual, costi_arr])

    has_pending_arrears = (not order.get("arretratiFatturati")) and (
        (min_year is not None and min_year < anno) or bool(order.get("haArretrati"))
    )

    data_003_da = f"01/01/{anno}"
    has_pre_2019 = False

    if (not is_first_q) and step_prec:
        data_003_da = f"{get_quarter_start_dm(trim)}/{anno}"
    elif has_pending_arrears and min_year is not None and min_year < anno:
        eff_start = max(min_year, 2019)
        has_pre_2019 = (min_year < 2019)
        data_003_da = f"01/01/{eff_start}"
    else:
        data_003_da = f"01/01/{anno}"

    nota_pre_2019 = (
        "Per le fatture degli anni precedenti al 2019 non sono richiesti i dati di pagamento sullo 003 (verranno considerate già pagate)."
        if has_pre_2019
        else ""
    )

    anni_arr_label = anni_arretrati_manual or costi_arr or ("Presenti" if order.get("haArretrati") else "Nessuno")
    m = re.search(r"(\\d{4})\\s*-\\s*(\\d{4})", anni_str)
    if m:
        s_y, e_y = int(m.group(1)), int(m.group(2))
        if s_y < anno:
            fin_arr = min(e_y, anno - 1)
            anni_arr_label = f"{s_y}" if s_y == fin_arr else f"{s_y} - {fin_arr}"

    return {
        "dataNonPagate": data_foto,
        "data003Da": data_003_da,
        "data003A": data_foto,
        "periodo003": f"dal {data_003_da} al {data_foto}",
        "haArretrati": bool(has_pending_arrears),
        "anniArretrati": anni_arr_label,
        "hasPre2019Arrears": has_pre_2019,
        "notaArretratiPre2019": nota_pre_2019,
    }


def build_dynamic_activation_request(order):
    dates = calculate_order_email_dates(order)
    mat = order.get("materiale") or {}
    lines = ["- Password / credenziali di accesso al portale (SPID o MEF)"]
    if mat.get("nonPagate") != "Fare senza":
        lines.append(f"- Elenco fatture non pagate alla data del {dates['dataNonPagate']}")
    if mat.get("flusso003") != "Fare senza":
        line003 = f"- Flusso 003 con i dati di pagamento compresi {dates['periodo003']}"
        if dates["hasPre2019Arrears"]:
            line003 += " (per le fatture precedenti al 2019 non occorrono i dati di pagamento)"
        lines.append(line003)
    return "\\n".join(lines)


def build_dynamic_missing_request(order):
    dates = calculate_order_email_dates(order)
    mat = order.get("materiale") or {}
    lines = []
    if mat.get("passwordRicevuta") in ("No", "-", None, ""):
        lines.append("- Password / credenziali di accesso al portale")
    if mat.get("nonPagate") in ("No", "-", None, ""):
        lines.append(f"- Elenco fatture non pagate alla data del {dates['dataNonPagate']}")
    if mat.get("flusso003") in ("No", "-", None, ""):
        line003 = f"- Flusso 003 con i dati di pagamento compresi {dates['periodo003']}"
        if dates["hasPre2019Arrears"]:
            line003 += " (per le fatture precedenti al 2019 non occorrono i dati di pagamento)"
        lines.append(line003)
    if not lines:
        if mat.get("exportRicevuto") == "No":
            return "- Export dati dal gestionale"
        return "Tutta la documentazione fondamentale risulta già ricevuta."
    return "\\n".join(lines)


def get_mancanti_list(order):
    dates = calculate_order_email_dates(order)
    mat = order.get("materiale") or {}
    m = []
    if mat.get("nonPagate") in ("No", "-", None, ""):
        m.append(f"Non pagate al {dates['dataNonPagate']}")
    if mat.get("flusso003") in ("No", "-", None, ""):
        m.append(f"Flusso 003 (pagamenti {dates['periodo003']})")
    if mat.get("passwordRicevuta") in ("No", "-", None, ""):
        m.append("Password di accesso")
    if mat.get("exportRicevuto") == "In elaborazione":
        m.append("Export (In elaborazione)")
    return m


def format_date_it(date_str):
    if not date_str:
        return "N.D."
    s = str(date_str).strip()
    if "T" in s:
        d_part, t_part = s.split("T", 1)
        parts = d_part.split("-")
        if len(parts) == 3:
            return f"{parts[2]}/{parts[1]}/{parts[0]} {t_part[:5]}"
    parts = s.split("-")
    if len(parts) == 3 and len(parts[0]) == 4:
        return f"{parts[2]}/{parts[1]}/{parts[0]}"
    return s


def parse_italian_date(date_str):
    if not date_str:
        return None
    s = str(date_str).strip()
    m = re.match(r"^(\\d{1,2})/(\\d{1,2})/(\\d{4})(?:[,\\sT]+(\\d{1,2}):(\\d{2}))?", s)
    if m:
        try:
            return datetime.datetime(
                int(m.group(3)), int(m.group(2)), int(m.group(1)),
                int(m.group(4) or 0), int(m.group(5) or 0)
            )
        except Exception:
            return None
    for fmt in ("%Y-%m-%dT%H:%M:%S", "%Y-%m-%dT%H:%M", "%Y-%m-%d"):
        try:
            return datetime.datetime.strptime(s[:19], fmt)
        except Exception:
            pass
    try:
        return datetime.datetime.fromisoformat(s.replace("Z", "+00:00")).replace(tzinfo=None)
    except Exception:
        return None


def days_since(date_str):
    d = parse_italian_date(date_str)
    if not d:
        return None
    today = datetime.date.today()
    return (today - d.date()).days


def build_field_values_map(order):
    today_str = datetime.date.today().strftime("%d/%m/%Y")
    scadenza = format_date_it(order.get("dataScadenzaMateriale")) if order.get("dataScadenzaMateriale") else "Non specificata"
    anno = int(order.get("annoCompetenza") or datetime.date.today().year)
    trim = order.get("trimestre") or "T1_APRILE"
    dates = calculate_order_email_dates(order)
    data_situazione = get_data_situazione_trimestre(trim, anno)

    mat = order.get("materiale") or {}
    exp_val = mat.get("exportRicevuto", "-")
    if exp_val == "In elaborazione" and mat.get("exportData"):
        exp_val = f"In elaborazione {mat.get('exportData')}"
    mat_summary = f"Non pagate: {mat.get('nonPagate','-')} | 003: {mat.get('flusso003','-')} | Password: {mat.get('passwordRicevuta','-')} | Export: {exp_val}"
    mancanti = get_mancanti_list(order)
    mancanti_str = ", ".join(mancanti) if mancanti else "Nessun materiale mancante (Tutto ricevuto)"

    creds = order.get("credenziali") or {}
    is_spid = creds.get("tipo") == "SPID"
    tipo_cred_str = f"SPID ({creds.get('spidProvider', 'Provider non spec.')})" if is_spid else "MEF"

    refs = [r for r in (order.get("referenti") or []) if isinstance(r, dict) and str(r.get("nome", "")).strip()]
    ref_names = ", ".join([str(r.get("nome", "")).strip() + (f" ({str(r.get('ruolo')).strip()})" if str(r.get("ruolo") or "").strip() else "") for r in refs]) or "Referente"
    ref_names_only = ", ".join([str(r.get("nome", "")).strip() for r in refs]) or "Gentili Referenti"
    ref_bullets = "\\n".join([f"- {str(r.get('nome', '')).strip()}" + (f" ({str(r.get('ruolo')).strip()})" if str(r.get("ruolo") or "").strip() else "") for r in refs]) or "- Referente"
    primary_ref = str(refs[0].get("nome", "")).strip() if refs else "Gentile Referente"
    primary_ref_role = str(refs[0].get("ruolo") or "").strip() if refs else ""

    emails = order.get("emails") or []
    email_str = ", ".join(emails) if emails else ""
    primary_email = emails[0] if emails else ""

    tels = order.get("telefoni") or []
    tel_items = []
    tel_nums = []
    for t in tels:
        if isinstance(t, dict):
            num = str(t.get("numero", "")).strip()
            inte = str(t.get("intestatario", "")).strip()
            if num:
                tel_items.append(f"{num} ({inte})" if inte else num)
                tel_nums.append(num)
        else:
            s_t = str(t).strip()
            if s_t:
                tel_items.append(s_t)
                tel_nums.append(s_t)
    tel_str = ", ".join(tel_items) if tel_items else ""
    primary_tel = tel_items[0] if tel_items else ""
    tels_num_str = ", ".join(tel_nums) if tel_nums else ""

    scad_serv = order.get("servizioScadenze") or {}
    altri_list = [s for s in (order.get("altriServizi") or []) if isinstance(s, dict) and str(s.get("nome", "")).strip()]
    altri_str = ", ".join([str(s.get("nome", "")).strip() + (f" ({str(s.get('valore')).strip()})" if str(s.get("valore") or "").strip() else "") for s in altri_list]) or "Nessuno"

    costi = order.get("costiServizi") or {}
    total_cost = 0.0
    for k_cost in ("importoArretrati", "importoAllineamento", "importoScadenze", "importoAltriServizi"):
        try:
            total_cost += float(costi.get(k_cost) or 0)
        except Exception:
            pass
    for s in altri_list:
        try:
            total_cost += float(s.get("importo") or 0)
        except Exception:
            pass
    importo_totale_str = f"€ {total_cost:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".") if total_cost > 0 else ""

    trimestre_labels = {
        "T1_APRILE": f"1° Trimestre (al 31/03/{anno})",
        "T2_LUGLIO": f"2° Trimestre (al 30/06/{anno})",
        "T3_OTTOBRE": f"3° Trimestre (al 30/09/{anno})",
        "T4_GENNAIO": f"4° Trimestre (al 31/12/{anno})",
    }
    trimestre_label = trimestre_labels.get(trim, trim)
    clean_name = clean_comune_name(order.get("nomeComune", ""))

    return {
        "nomeComune": clean_name,
        "comuneDi": f"Comune di {clean_name}" if clean_name else "",
        "anniAllineare": str(order.get("anniAllineare", "")),
        "anniScadenze": str(order.get("anniScadenze") or "Non acquistato"),
        "servizioScadenzeAcquistato": str(scad_serv.get("acquistato") or "No"),
        "servizioScadenzeCompletato": str(scad_serv.get("completato") or "No"),
        "altriServizi": altri_str,
        "meseAcquisto": str(order.get("meseAcquisto") or ""),
        "dataSituazione": data_situazione,
        "dataNonPagate": dates["dataNonPagate"],
        "data003Da": dates["data003Da"],
        "data003A": dates["data003A"],
        "periodo003": dates["periodo003"],
        "anniArretrati": dates["anniArretrati"],
        "notaArretratiPre2019": dates["notaArretratiPre2019"],
        "richiestaMaterialeAvvio": build_dynamic_activation_request(order),
        "richiestaMaterialeMancante": build_dynamic_missing_request(order),
        "gestionale": str(order.get("gestionale") or "Non specificato"),
        "annoCompetenza": str(anno),
        "trimestre": str(trimestre_label),
        "nomeUtente": str(creds.get("nomeUtente", "")),
        "password": str(creds.get("password", "")),
        "tipoCredenziali": tipo_cred_str,
        "spidProvider": str(creds.get("spidProvider") or ""),
        "spidTelefonoOtp": str(creds.get("spidTelefonoOtp") or ""),
        "spidNote": str(creds.get("spidNote") or ""),
        "referente": primary_ref,
        "referenteRuolo": primary_ref_role,
        "referentiNomi": ref_names_only,
        "referenti": ref_names,
        "referentiElenco": ref_bullets,
        "email": primary_email,
        "emails": email_str,
        "telefono": primary_tel,
        "telefoni": tel_str,
        "telefoniNumeri": tels_num_str,
        "materialeInviato": mat_summary,
        "materialeMancanteElenco": mancanti_str,
        "statoNonPagate": str(mat.get("nonPagate") or "-"),
        "stato003": str(mat.get("flusso003") or "-"),
        "statoPassword": str(mat.get("passwordRicevuta") or "-"),
        "statoExport": str(exp_val or "-"),
        "dataScadenzaMateriale": scadenza if order.get("dataScadenzaMateriale") else "",
        "dataOraInizioLavorazione": format_date_it(order.get("dataOraInizioLavorazione")) if order.get("dataOraInizioLavorazione") else "",
        "dataOraAttivazione": format_date_it(order.get("dataOraAttivazione")) if order.get("dataOraAttivazione") else "Non ancora inviata",
        "fattoStepPrecedente": str(order.get("fattoStepPrecedente") or "No"),
        "dataOraReport": str(order.get("dataOraReport") or ""),
        "dataFattura": str(order.get("dataFattura") or ""),
        "finito": str(order.get("finito") or "No"),
        "dataInserimento": format_date_it(order.get("dataInserimento")) if order.get("dataInserimento") else "",
        "dataScadenza": scadenza,
        "dataOdierna": today_str,
        "stato": str(order.get("stato", "")),
        "importoTotale": importo_totale_str,
        "note": str(order.get("note") or ""),
    }


BUILTIN_TAG_TO_FIELD = {
    "{{nome_comune}}": "nomeComune",
    "{{comune_di}}": "comuneDi",
    "{{anni_allineare}}": "anniAllineare",
    "{{anni_scadenze}}": "anniScadenze",
    "{{servizio_scadenze_acquistato}}": "servizioScadenzeAcquistato",
    "{{servizio_scadenze_completato}}": "servizioScadenzeCompletato",
    "{{altri_servizi}}": "altriServizi",
    "{{mese_acquisto}}": "meseAcquisto",
    "{{data_situazione}}": "dataSituazione",
    "{{data_fotografia}}": "dataSituazione",
    "{{data_non_pagate}}": "dataNonPagate",
    "{{data_003_da}}": "data003Da",
    "{{data_003_a}}": "data003A",
    "{{periodo_003}}": "periodo003",
    "{{anni_arretrati}}": "anniArretrati",
    "{{nota_arretrati_pre_2019}}": "notaArretratiPre2019",
    "{{richiesta_materiale_avvio}}": "richiestaMaterialeAvvio",
    "{{richiesta_materiale_mancante}}": "richiestaMaterialeMancante",
    "{{gestionale}}": "gestionale",
    "{{anno_competenza}}": "annoCompetenza",
    "{{trimestre}}": "trimestre",
    "{{nome_utente}}": "nomeUtente",
    "{{password}}": "password",
    "{{tipo_credenziali}}": "tipoCredenziali",
    "{{spid_provider}}": "spidProvider",
    "{{spid_telefono_otp}}": "spidTelefonoOtp",
    "{{spid_note}}": "spidNote",
    "{{referente}}": "referente",
    "{{referente_ruolo}}": "referenteRuolo",
    "{{referenti_nomi}}": "referentiNomi",
    "{{referenti}}": "referenti",
    "{{referenti_elenco}}": "referentiElenco",
    "{{email}}": "email",
    "{{emails}}": "emails",
    "{{telefono}}": "telefono",
    "{{telefoni}}": "telefoni",
    "{{telefoni_numeri}}": "telefoniNumeri",
    "{{materiale_inviato}}": "materialeInviato",
    "{{materiale_mancante_elenco}}": "materialeMancanteElenco",
    "{{stato_non_pagate}}": "statoNonPagate",
    "{{stato_003}}": "stato003",
    "{{stato_password}}": "statoPassword",
    "{{stato_export}}": "statoExport",
    "{{data_scadenza_materiale}}": "dataScadenzaMateriale",
    "{{data_ora_inizio_lavorazione}}": "dataOraInizioLavorazione",
    "{{data_ora_attivazione}}": "dataOraAttivazione",
    "{{fatto_step_precedente}}": "fattoStepPrecedente",
    "{{data_ora_report}}": "dataOraReport",
    "{{data_fattura}}": "dataFattura",
    "{{finito}}": "finito",
    "{{data_inserimento}}": "dataInserimento",
    "{{data_scadenza}}": "dataScadenza",
    "{{data_odierna}}": "dataOdierna",
    "{{stato}}": "stato",
    "{{importo_totale}}": "importoTotale",
    "{{note}}": "note",
}


def resolve_embedded_tags(raw_text, fv, placeholders=None, visited=None, depth=0):
    if not raw_text or depth >= 4 or "{{" not in str(raw_text):
        return str(raw_text or "")
    if visited is None:
        visited = set()

    res = str(raw_text)
    if placeholders:
        sorted_phs = sorted([p for p in placeholders if p.get("tag")], key=lambda p: len(p.get("tag", "")), reverse=True)
        for ph in sorted_phs:
            tag = ph.get("tag")
            tag_key = tag.lower()
            if tag_key in visited:
                continue
            if not re.search(re.escape(tag), res, flags=re.IGNORECASE):
                continue
            src = ph.get("sourceField")
            if src and src != "custom":
                val = fv.get(src, ph.get("customValue") or "")
            else:
                val = ph.get("customValue") or ""
                if "{{" in str(val):
                    nxt = set(visited)
                    nxt.add(tag_key)
                    val = resolve_embedded_tags(val, fv, placeholders, nxt, depth + 1)
            res = re.sub(re.escape(tag), lambda _m, v=str(val): v, res, flags=re.IGNORECASE)

    def _sub_builtin(m):
        fk = BUILTIN_TAG_TO_FIELD.get(m.group(0).lower())
        return str(fv.get(fk, "")) if fk else m.group(0)

    res = re.sub(r"\\{\\{[a-z0-9_]+\\}\\}", _sub_builtin, res, flags=re.IGNORECASE)
    return res


def replace_placeholders(text, order, placeholders=None, as_html=False):
    if not text:
        return ""
    fv = build_field_values_map(order)

    def fmt_val(v):
        if not as_html:
            return str(v)
        return html_lib.escape(str(v)).replace("\\r\\n", "<br>").replace("\\n", "<br>")

    if not as_html:
        return resolve_embedded_tags(str(text), fv, placeholders, set(), 0)

    res = str(text)
    if placeholders:
        sorted_phs = sorted([p for p in placeholders if p.get("tag")], key=lambda p: len(p.get("tag", "")), reverse=True)
        for ph in sorted_phs:
            tag = ph.get("tag")
            if not tag:
                continue
            src = ph.get("sourceField")
            if src and src != "custom":
                val = fv.get(src, ph.get("customValue") or "")
            else:
                val = resolve_embedded_tags(ph.get("customValue") or "", fv, placeholders, {tag.lower()}, 0)
            res = re.sub(re.escape(tag), lambda _m, v=fmt_val(val): v, res, flags=re.IGNORECASE)

    def _sub_builtin_html(m):
        fk = BUILTIN_TAG_TO_FIELD.get(m.group(0).lower())
        return fmt_val(fv.get(fk, "")) if fk else m.group(0)

    res = re.sub(r"\\{\\{[a-z0-9_]+\\}\\}", _sub_builtin_html, res, flags=re.IGNORECASE)
    return res


def wrap_outlook_html(fragment):
    return (
        '<html><body style="font-family: Arial, sans-serif; font-size: 10pt; '
        'color: #1e293b; line-height: 1.5; margin: 0;">'
        f'<div style="font-family: Arial, sans-serif; font-size: 10pt;">{fragment}</div>'
        '</body></html>'
    )


def list_outlook_accounts():
    if not OUTLOOK_AVAILABLE:
        return []
    pythoncom.CoInitialize()
    try:
        outlook = win32.Dispatch("Outlook.Application")
        res = []
        for acc in outlook.Session.Accounts:
            smtp = str(getattr(acc, "SmtpAddress", "") or "").strip()
            disp = str(getattr(acc, "DisplayName", "") or "").strip()
            if smtp:
                res.append(smtp)
            elif disp:
                res.append(disp)
        return res
    except Exception:
        return []
    finally:
        pythoncom.CoUninitialize()


def send_via_outlook(recipient, subject, body, mode="display", sender_email=None, body_html=None):
    if not OUTLOOK_AVAILABLE:
        raise RuntimeError("Modulo pywin32 non installato su Windows. Esegui 'pip install pywin32'.")

    pythoncom.CoInitialize()
    try:
        outlook = win32.Dispatch("Outlook.Application")
        mail = outlook.CreateItem(0)
        chosen_sender = (sender_email or TARGET_OUTLOOK_SENDER or "").strip().lower()
        used_acc = ""
        if chosen_sender:
            for acc in outlook.Session.Accounts:
                smtp = str(getattr(acc, "SmtpAddress", "") or "").strip().lower()
                disp = str(getattr(acc, "DisplayName", "") or "").strip().lower()
                if smtp == chosen_sender or disp == chosen_sender:
                    mail._oleobj_.Invoke(*(64209, 0, 8, 0, acc))
                    used_acc = smtp or disp
                    break
        mail.To = recipient
        mail.Subject = subject
        if body_html:
            mail.HTMLBody = wrap_outlook_html(body_html)
        else:
            mail.Body = body

        if mode == "display":
            mail.Display(False)
            log_event(f"Outlook aperto a video per {recipient} (da {used_acc or 'predefinito'})")
            return ("Visualizzato in Outlook", used_acc)
        elif mode == "draft":
            mail.Save()
            log_event(f"Bozza salvata in Outlook per {recipient} (da {used_acc or 'predefinito'})")
            return ("Salvato in Bozze Outlook", used_acc)
        elif mode == "send":
            mail.Send()
            log_event(f"Mail INVIATA con programma Outlook a {recipient} (da {used_acc or 'predefinito'})")
            return ("Inviata con Outlook", used_acc)
        else:
            mail.Display(False)
            return ("Visualizzato in Outlook", used_acc)
    finally:
        pythoncom.CoUninitialize()


def matches_material_condition(order, cond, solo_non_inviato=True):
    effective = cond or ("tutti" if solo_non_inviato is False else "qualsiasi_mancante")
    mat = order.get("materiale") or {}
    np_miss = mat.get("nonPagate") in ("No", "-", None, "")
    f003_miss = mat.get("flusso003") in ("No", "-", None, "")
    pwd_miss = mat.get("passwordRicevuta") in ("No", "-", None, "")

    if effective == "tutti":
        return True
    if effective == "qualsiasi_mancante":
        return is_materiale_mancante(order)
    if effective == "manca_non_pagate":
        return np_miss
    if effective == "manca_003":
        return f003_miss
    if effective == "manca_password":
        return pwd_miss
    if effective == "manca_solo_003":
        return (not np_miss) and f003_miss
    if effective == "manca_solo_non_pagate":
        return np_miss and (not f003_miss)
    if effective == "materiale_completo":
        return not is_materiale_mancante(order)
    if effective == "attivazione_da_inviare":
        return not bool(str(order.get("dataOraAttivazione") or "").strip())
    return is_materiale_mancante(order)


def evaluate_rule_for_order(
    rule,
    order,
    dispatched_keys=None,
    ignore_schedule=False,
    now=None,
    active_year=ACTIVE_YEAR,
    active_quarter=ACTIVE_QUARTER,
):
    if not rule.get("attiva"):
        return False, "Regola in pausa"
    if (
        order.get("cestinato")
        or order.get("rigaStato") in ("Completato", "Annullato")
        or order.get("rigaCompletata")
        or order.get("rigaAnnullata")
        or order.get("finito") == "Sì"
    ):
        return False, "Ordine chiuso"

    emails = order.get("emails") or []
    if not emails:
        return False, "Nessun indirizzo email"

    if rule.get("soloPeriodoAttivo"):
        eff_y = rule.get("annoCompetenza") or active_year
        eff_q = rule.get("trimestre") or active_quarter
        if eff_y and order.get("annoCompetenza") != eff_y:
            return False, "Fuori anno attivo"
        if eff_q and order.get("trimestre") != eff_q:
            return False, "Fuori trimestre attivo"
    else:
        if rule.get("annoCompetenza") and order.get("annoCompetenza") != rule.get("annoCompetenza"):
            return False, "Anno diverso"
        if rule.get("trimestre") and order.get("trimestre") != rule.get("trimestre"):
            return False, "Trimestre diverso"
    if rule.get("filtroStato") and rule.get("filtroStato") != "Tutti" and order.get("stato") != rule.get("filtroStato"):
        return False, "Stato diverso"
    specific_comuni = rule.get("comuniSpecifici") or []
    if specific_comuni and order.get("id") not in specific_comuni:
        return False, "Comune non selezionato"

    now_dt = now or datetime.datetime.now()
    t_type = rule.get("tipoTrigger")
    today_iso = now_dt.strftime("%Y-%m-%d")
    key = f"{rule.get('id')}::{order.get('id')}::{today_iso}" if t_type == "ricorrente_settimanale" else f"{rule.get('id')}::{order.get('id')}"
    if dispatched_keys and key in dispatched_keys:
        return False, "Già eseguita"

    if t_type != "data_fissa" and rule.get("dataOraProgrammata") and not ignore_schedule:
        start_dt = parse_italian_date(rule.get("dataOraProgrammata"))
        if start_dt and now_dt < start_dt:
            return False, f"Inizio programmato per {start_dt.strftime('%d/%m/%Y %H:%M')}"

    dates = calculate_order_email_dates(order)

    seq_step = rule.get("sequenzaStep")
    if seq_step:
        missing = is_materiale_mancante(order)
        if not missing and rule.get("condizioneMateriale") not in ("materiale_completo", "tutti"):
            return False, "Materiale verde (sequenza fermata)"
        offset = max(0, int(rule.get("giorniOffset") or 7))
        if seq_step == 1:
            if str(order.get("dataOraAttivazione") or "").strip():
                return False, "Step 1 già attivato"
            return True, f"Step 1 Attivazione (Non pagate {dates['dataNonPagate']}, 003 {dates['periodo003']})"
        if seq_step == 2:
            att_dt = parse_italian_date(order.get("dataOraAttivazione"))
            w = (now_dt.date() - att_dt.date()).days if att_dt else None
            if w is None or int(order.get("stepSequenzaCompletato") or 1) >= 2 or w < offset:
                return False, "Attesa Step 2"
            return True, f"Step 2 Sollecito ({w}gg dopo attivazione)"
        if seq_step >= 3:
            wf_dt = parse_italian_date(order.get("ultimoSollecitoAt") or order.get("dataOraAttivazione"))
            d_el = (now_dt.date() - wf_dt.date()).days if wf_dt else None
            if int(order.get("stepSequenzaCompletato") or 0) < 2 or int(order.get("stepSequenzaCompletato") or 0) >= 3 or d_el is None or d_el < offset:
                return False, "Attesa Step 3"
            return True, f"Step 3 Sollecito mirato ({d_el}gg)"

    if not matches_material_condition(order, rule.get("condizioneMateriale"), rule.get("soloMaterialeNonInviato", True)):
        return False, "Condizione materiale non soddisfatta"

    if t_type == "giorni_dopo_attivazione":
        thr = max(0, int(rule.get("giorniOffset") or 7))
        att_dt = parse_italian_date(order.get("dataOraAttivazione"))
        w = (now_dt.date() - att_dt.date()).days if att_dt else None
        if w is None or w < thr:
            return False, "Soglia giorni post-attivazione non raggiunta"
        return True, f"Attivazione da {w}gg con dati mancanti"

    if t_type == "export_in_elaborazione_fermo":
        thr = max(1, int(rule.get("giorniOffset") or 5))
        mat = order.get("materiale") or {}
        if mat.get("exportRicevuto") != "In elaborazione":
            return False, "Export non in elaborazione"
        exp_dt = parse_italian_date(mat.get("exportData"))
        sd = (now_dt.date() - exp_dt.date()).days if exp_dt else 0
        if sd < thr:
            return False, "Export sotto soglia"
        return True, f"Export fermo da {sd}gg"

    if t_type == "giorni_prima_scadenza":
        days_before = max(0, int(rule.get("giorniOffset") or 5))
        scad_dt = parse_italian_date(order.get("dataScadenzaMateriale"))
        if not scad_dt:
            return False, "Nessuna scadenza materiale"
        remaining = (scad_dt.date() - now_dt.date()).days
        if remaining > days_before:
            return False, "Scadenza materiale non imminente"
        return True, (
            f"Scadenza materiale superata da {abs(remaining)}gg"
            if remaining < 0
            else f"Scadenza materiale tra {remaining}gg (<= {days_before}gg)"
        )

    if t_type == "giorni_dopo_creazione":
        thr = max(0, int(rule.get("giorniOffset") or 3))
        ins_dt = parse_italian_date(order.get("dataInserimento"))
        age = (now_dt.date() - ins_dt.date()).days if ins_dt else None
        if age is None or age < thr:
            return False, "Soglia giorni da inserimento non raggiunta"
        return True, f"Ordine inserito da {age}gg"

    if t_type == "ricorrente_settimanale":
        target_js_day = int(rule.get("giornoSettimana") if rule.get("giornoSettimana") is not None else 1)
        target_time_str = str(rule.get("oraRicorrente") or "09:00").strip()
        if not ignore_schedule:
            current_js_day = (now_dt.weekday() + 1) % 7
            if current_js_day != target_js_day:
                return False, f"Ricorrente giorno {target_js_day} alle {target_time_str}"
            try:
                parts = target_time_str.split(":")
                th = int(parts[0] or 9)
                tm = int(parts[1] or 0)
                if (now_dt.hour * 60 + now_dt.minute) < (th * 60 + tm):
                    return False, f"Ricorrente alle {target_time_str}"
            except Exception:
                pass
        return True, f"Ricorrente settimanale ({target_time_str}) · Non pagate {dates['dataNonPagate']} | 003 {dates['periodo003']}"

    if t_type == "data_fissa" and rule.get("dataOraProgrammata") and not ignore_schedule:
        target_dt = parse_italian_date(rule.get("dataOraProgrammata"))
        if target_dt and now_dt < target_dt:
            return False, f"Programmata per {target_dt.strftime('%d/%m/%Y %H:%M')}"
        return True, f"Pianificata per {rule.get('dataOraProgrammata')} · 003 {dates['periodo003']}"

    return True, f"{rule.get('nome', 'Regola')} · Non pagate {dates['dataNonPagate']} | 003 {dates['periodo003']}"



class OutlookBridgeHandler(BaseHTTPRequestHandler):
    def _send_cors(self, code=200):
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.end_headers()

    def do_OPTIONS(self):
        self._send_cors(204)

    def do_GET(self):
        if self.path.startswith("/health"):
            accounts = list_outlook_accounts() if OUTLOOK_AVAILABLE else []
            test_mode = bool(GUI_INSTANCE.test_mode_enabled.get()) if GUI_INSTANCE else DEFAULT_TEST_MODE
            orders_cnt = len(GUI_INSTANCE.orders) if GUI_INSTANCE else len(DEFAULT_ORDERS)
            rules_cnt = len(GUI_INSTANCE.rules) if GUI_INSTANCE else len(DEFAULT_RULES)
            self._send_cors(200)
            self.wfile.write(json.dumps({
                "ok": True,
                "outlookAvailable": OUTLOOK_AVAILABLE,
                "accounts": accounts,
                "isFrozenExe": IS_FROZEN_EXE,
                "testMode": test_mode,
                "ordersCount": orders_cnt,
                "rulesCount": rules_cnt,
                "version": "2.1"
            }).encode("utf-8"))
        else:
            self._send_cors(404)
            self.wfile.write(b'{"error":"Not found"}')

    def do_POST(self):
        if self.path.startswith("/dispatch"):
            length = int(self.headers.get("Content-Length", "0") or 0)
            raw = self.rfile.read(length) if length > 0 else b"{}"
            try:
                payload = json.loads(raw.decode("utf-8"))
                to = str(payload.get("to", "")).strip()
                subject = str(payload.get("subject", ""))
                body = str(payload.get("body", ""))
                body_html = payload.get("bodyHtml")
                mode = str(payload.get("mode", "draft"))
                dry_run = bool(payload.get("dryRun", False))
                sender = str(payload.get("senderEmail") or TARGET_OUTLOOK_SENDER or "").strip()
                if not to:
                    raise ValueError("Destinatario mancante")
                if dry_run:
                    log_event(f"[DRY-RUN BRIDGE] Simulazione verso {to} | Oggetto: {subject}")
                    if GUI_INSTANCE:
                        GUI_INSTANCE.after(0, lambda: GUI_INSTANCE.log_gui(f"[DRY-RUN BRIDGE] Ricevuto test da browser -> {to} ({subject})"))
                    self._send_cors(200)
                    self.wfile.write(json.dumps({
                        "ok": True,
                        "status": "Simulazione Dry-Run completata (nessuna email inviata)",
                        "usedAccount": sender or "simulato"
                    }).encode("utf-8"))
                    return
                status_msg, used_acc = send_via_outlook(
                    to, subject, body, mode=mode, sender_email=sender, body_html=body_html
                )
                self._send_cors(200)
                self.wfile.write(json.dumps({
                    "ok": True,
                    "status": status_msg,
                    "usedAccount": used_acc or sender or "predefinito"
                }).encode("utf-8"))
            except Exception as e:
                self._send_cors(500)
                self.wfile.write(json.dumps({"error": str(e)}).encode("utf-8"))
        else:
            self._send_cors(404)
            self.wfile.write(b'{"error":"Not found"}')

    def log_message(self, format, *args):
        return


def start_local_bridge():
    try:
        server = ThreadingHTTPServer((BRIDGE_HOST, BRIDGE_PORT), OutlookBridgeHandler)
        t = threading.Thread(target=server.serve_forever, daemon=True)
        t.start()
        log_event(f"Ponte Outlook locale attivo su http://{BRIDGE_HOST}:{BRIDGE_PORT}")
        return server
    except Exception as e:
        log_event(f"Ponte locale non avviato ({e})")
        return None


class PCCDeskGUI(tk.Tk):
    def __init__(self):
        global GUI_INSTANCE
        super().__init__()
        GUI_INSTANCE = self
        self.title("PCC Desk - Gestionale & Motore Microsoft Outlook")
        self.geometry("1180x760")
        self.minsize(960, 620)
        self.configure(bg="#f8fafc")

        try:
            style = ttk.Style(self)
            style.theme_use("clam")
            style.configure("TNotebook", background="#f8fafc", borderwidth=0)
            style.configure("TNotebook.Tab", padding=[14, 7], font=("Segoe UI", 9, "bold"), background="#e2e8f0", foreground="#334155")
            style.map("TNotebook.Tab", background=[("selected", "#ffffff")], foreground=[("selected", "#1d4ed8")])
            style.configure("Treeview", rowheight=26, font=("Segoe UI", 9), background="#ffffff", fieldbackground="#ffffff")
            style.configure("Treeview.Heading", font=("Segoe UI", 9, "bold"), background="#f1f5f9", foreground="#0f172a")
        except Exception:
            pass

        self.data = load_data()
        self.orders = self.data.get("orders", [])
        self.templates = self.data.get("templates", [])
        self.rules = self.data.get("rules", [])
        self.placeholders = self.data.get("placeholders", DEFAULT_PLACEHOLDERS)
        self.active_year = self.data.get("activeYear", ACTIVE_YEAR)
        self.active_quarter = self.data.get("activeQuarter", ACTIVE_QUARTER)
        self.dispatched_keys = set(self.data.get("dispatchedKeys", []))
        self.scheduler_enabled = tk.BooleanVar(value=not bool(self.data.get("testMode", DEFAULT_TEST_MODE)))
        self.test_mode_enabled = tk.BooleanVar(value=bool(self.data.get("testMode", DEFAULT_TEST_MODE)))
        self.sender_var = tk.StringVar(value=TARGET_OUTLOOK_SENDER)
        self.test_recipient_var = tk.StringVar(value=self.data.get("testRecipientEmail", DEFAULT_TEST_RECIPIENT))
        self.web_app_url_var = tk.StringVar(value=self.data.get("webAppUrl", WEB_APP_URL))

        self.bridge_server = start_local_bridge()
        self.setup_ui()
        self.refresh_table()
        self.refresh_accounts_dropdown()
        self.update_mode_banner()
        threading.Thread(target=self.scheduler_loop, daemon=True).start()
        if self.web_app_url_var.get().strip():
            self.after(350, self.launch_identical_webapp)

    def launch_identical_webapp(self):
        url = self.web_app_url_var.get().strip()
        if url:
            self.data["webAppUrl"] = url
            save_data(self.data)
        ok, msg = open_desktop_webapp(url)
        self.log_gui(f"Finestra Gestionale Completo: {msg}")
        if not ok:
            messagebox.showwarning("URL Web App", msg)

    def setup_ui(self):
        header = tk.Frame(self, bg="#0f172a", height=64)
        header.pack(fill=tk.X, side=tk.TOP)

        mode_tag = ".EXE Windows" if IS_FROZEN_EXE else "Script Python"
        tk.Label(
            header,
            text=f"PCC Desk // Motore Programma Outlook ({mode_tag})",
            font=("Segoe UI", 13, "bold"),
            fg="#ffffff",
            bg="#0f172a"
        ).pack(side=tk.LEFT, padx=18, pady=15)

        outlook_ok = "Outlook Desktop Pronto" if OUTLOOK_AVAILABLE else "pywin32 mancante"
        self.status_lbl = tk.Label(
            header,
            text=f"• {outlook_ok} | Ponte PC http://{BRIDGE_HOST}:{BRIDGE_PORT}",
            font=("Segoe UI", 9, "bold"),
            fg="#4ade80" if OUTLOOK_AVAILABLE else "#f87171",
            bg="#0f172a"
        )
        self.status_lbl.pack(side=tk.RIGHT, padx=18)

        webapp_bar = tk.Frame(self, bg="#1e293b", pady=8, padx=14)
        webapp_bar.pack(fill=tk.X)
        tk.Button(
            webapp_bar,
            text="Apri Finestra Gestionale PCC Desk (Grafica e Impostazioni Complete)",
            command=self.launch_identical_webapp,
            bg="#2563eb",
            fg="#ffffff",
            activebackground="#1d4ed8",
            activeforeground="#ffffff",
            relief=tk.FLAT,
            padx=12,
            pady=5,
            font=("Segoe UI", 9, "bold"),
            cursor="hand2"
        ).pack(side=tk.LEFT)
        tk.Label(webapp_bar, text="URL Gestionale:", font=("Segoe UI", 8, "bold"), bg="#1e293b", fg="#94a3b8").pack(side=tk.LEFT, padx=(14, 6))
        tk.Entry(webapp_bar, textvariable=self.web_app_url_var, width=54, font=("Consolas", 8), bg="#0f172a", fg="#e2e8f0", insertbackground="#ffffff", relief=tk.FLAT).pack(side=tk.LEFT, fill=tk.X, expand=True)

        self.mode_banner = tk.Frame(self, bg="#fef3c7", pady=6, padx=14)
        self.mode_banner.pack(fill=tk.X)
        self.mode_banner_lbl = tk.Label(
            self.mode_banner,
            text="",
            font=("Segoe UI", 9, "bold"),
            bg="#fef3c7",
            fg="#92400e"
        )
        self.mode_banner_lbl.pack(side=tk.LEFT)
        self.mode_check = tk.Checkbutton(
            self.mode_banner,
            text="Simulazione Dry-Run (blocca invii reali)",
            variable=self.test_mode_enabled,
            command=self.on_toggle_test_mode,
            bg="#dcfce7",
            fg="#166534",
            font=("Segoe UI", 9, "bold")
        )
        self.mode_check.pack(side=tk.RIGHT)

        sender_bar = tk.Frame(self, bg="#eff6ff", pady=8, padx=14)
        sender_bar.pack(fill=tk.X)
        tk.Label(sender_bar, text="Account Mittente Outlook:", font=("Segoe UI", 9, "bold"), bg="#eff6ff", fg="#1e3a8a").pack(side=tk.LEFT)
        self.sender_combo = ttk.Combobox(sender_bar, textvariable=self.sender_var, width=30)
        self.sender_combo.pack(side=tk.LEFT, padx=6)
        tk.Button(sender_bar, text="Rileva Account", command=self.refresh_accounts_dropdown, bg="#ffffff", relief=tk.SOLID, bd=1).pack(side=tk.LEFT, padx=4)
        tk.Label(sender_bar, text="Email Test:", font=("Segoe UI", 9, "bold"), bg="#eff6ff", fg="#1e3a8a").pack(side=tk.LEFT, padx=(12, 4))
        tk.Entry(sender_bar, textvariable=self.test_recipient_var, width=28, font=("Consolas", 9)).pack(side=tk.LEFT, padx=4)
        tk.Checkbutton(sender_bar, text="Scheduler 30s Attivo", variable=self.scheduler_enabled, bg="#eff6ff", font=("Segoe UI", 9)).pack(side=tk.RIGHT)

        self.notebook = ttk.Notebook(self)
        self.notebook.pack(fill=tk.BOTH, expand=True, padx=10, pady=8)

        self.tab_orders = tk.Frame(self.notebook, bg="#f8fafc")
        self.tab_templates = tk.Frame(self.notebook, bg="#f8fafc")
        self.tab_automation = tk.Frame(self.notebook, bg="#f8fafc")

        self.notebook.add(self.tab_orders, text=" Ordini (Locale) ")
        self.notebook.add(self.tab_templates, text=" Modelli & Segnalibri ")
        self.notebook.add(self.tab_automation, text=" Motore Outlook, Scheduler & Diagnostica ")

        self.build_orders_tab()
        self.build_templates_tab()
        self.build_automation_tab()

    def update_mode_banner(self):
        if self.test_mode_enabled.get():
            self.mode_banner.configure(bg="#fef3c7")
            self.mode_banner_lbl.configure(
                bg="#fef3c7",
                fg="#92400e",
                text="MODALITÀ SIMULAZIONE (DRY-RUN): Nessuna email reale inviata e nessuno stato modificato."
            )
            self.mode_check.configure(bg="#fef3c7", fg="#92400e", activebackground="#fef3c7")
        else:
            self.mode_banner.configure(bg="#dcfce7")
            self.mode_banner_lbl.configure(
                bg="#dcfce7",
                fg="#166534",
                text="MODALITÀ OPERATIVA NORMALE: Outlook Desktop e Ponte PC pronti per bozze e invii reali."
            )
            self.mode_check.configure(bg="#dcfce7", fg="#166534", activebackground="#dcfce7")

    def on_toggle_test_mode(self):
        self.update_mode_banner()
        self.data["testMode"] = bool(self.test_mode_enabled.get())
        self.data["testRecipientEmail"] = self.test_recipient_var.get().strip()
        save_data(self.data)
        self.log_gui(f"Cambio modalità -> {'TEST SICURO (Dry-Run)' if self.test_mode_enabled.get() else 'PRODUZIONE'}")

    def refresh_accounts_dropdown(self):
        accs = list_outlook_accounts()
        if accs:
            self.sender_combo["values"] = accs
            if not self.sender_var.get().strip():
                self.sender_var.set(accs[0])
            self.log_gui(f"Account Outlook rilevati ({len(accs)}): {', '.join(accs)}")
        else:
            self.log_gui("Nessun account Outlook rilevato (Outlook non aperto o pywin32 non presente).")

    def build_orders_tab(self):
        toolbar = tk.Frame(self.tab_orders, bg="#f8fafc", pady=8)
        toolbar.pack(fill=tk.X, padx=10)

        tk.Button(toolbar, text="Invia Mail Singola (Outlook)", bg="#16a34a", fg="white", font=("Segoe UI", 9, "bold"), command=self.send_quick_dialog).pack(side=tk.LEFT, padx=4)
        tk.Button(toolbar, text="Segna Attivazione Adesso", command=self.mark_activation_selected).pack(side=tk.LEFT, padx=4)
        tk.Button(toolbar, text="Ricarica dati_gestionale.json", command=self.reload_from_disk).pack(side=tk.RIGHT, padx=4)

        columns = ("id", "comune", "anni", "scadenze", "materiale", "step_prec", "attivazione", "stato")
        self.tree = ttk.Treeview(self.tab_orders, columns=columns, show="headings")
        for col, txt, w in [
            ("id", "ID", 90),
            ("comune", "Ente / Comune", 190),
            ("anni", "Anni Allineare", 110),
            ("scadenze", "Scadenze", 110),
            ("materiale", "Materiale (4 Voci)", 260),
            ("step_prec", "Step Prec.", 80),
            ("attivazione", "Attivazione", 130),
            ("stato", "Stato", 130),
        ]:
            self.tree.heading(col, text=txt)
            self.tree.column(col, width=w)
        self.tree.pack(fill=tk.BOTH, expand=True, padx=10, pady=6)

    def refresh_table(self):
        for item in self.tree.get_children():
            self.tree.delete(item)
        for o in sorted(self.orders, key=lambda x: clean_comune_name(x.get("nomeComune", "")).lower()):
            mat = o.get("materiale") or {}
            mat_text = f"NP:{mat.get('nonPagate','-')} | 003:{mat.get('flusso003','-')} | Pwd:{mat.get('passwordRicevuta','-')} | Exp:{mat.get('exportRicevuto','-')}"
            self.tree.insert("", tk.END, values=(
                o.get("id"),
                clean_comune_name(o.get("nomeComune", "")),
                o.get("anniAllineare", "-"),
                o.get("anniScadenze", "-"),
                mat_text,
                o.get("fattoStepPrecedente", "No"),
                o.get("dataOraAttivazione") or "-",
                o.get("stato", "-")
            ))

    def mark_activation_selected(self):
        sel = self.tree.selection()
        if not sel:
            return
        now_str = datetime.datetime.now().strftime("%d/%m/%Y %H:%M")
        for item in sel:
            oid = self.tree.item(item, "values")[0]
            for o in self.orders:
                if o.get("id") == oid:
                    o["dataOraAttivazione"] = now_str
        self.data["orders"] = self.orders
        save_data(self.data)
        self.refresh_table()

    def build_templates_tab(self):
        panel = tk.Frame(self.tab_templates, bg="#f8fafc", padx=12, pady=12)
        panel.pack(fill=tk.BOTH, expand=True)
        top_bar = tk.Frame(panel, bg="#f8fafc")
        top_bar.pack(fill=tk.X, pady=4)
        tk.Label(top_bar, text="Modello:", font=("Segoe UI", 10, "bold"), bg="#f8fafc").pack(side=tk.LEFT)
        self.tpl_var = tk.StringVar()
        names = [t.get("nome", "") for t in self.templates]
        if names:
            self.tpl_var.set(names[0])
        cb = ttk.Combobox(top_bar, textvariable=self.tpl_var, values=names, width=48)
        cb.pack(side=tk.LEFT, padx=8)
        cb.bind("<<ComboboxSelected>>", self.on_tpl_selected)
        tk.Button(top_bar, text="Salva Modello", bg="#2563eb", fg="white", command=self.save_current_template).pack(side=tk.LEFT, padx=4)

        tk.Label(panel, text="Oggetto:", font=("Segoe UI", 9, "bold"), bg="#f8fafc").pack(anchor=tk.W, pady=(8, 2))
        self.subject_entry = tk.Entry(panel, font=("Segoe UI", 10))
        self.subject_entry.pack(fill=tk.X, pady=(0, 8))
        tk.Label(panel, text="Corpo (supporta {{richiesta_materiale_avvio}}, {{richiesta_materiale_mancante}}, {{data_non_pagate}}, {{periodo_003}}):", font=("Segoe UI", 9, "bold"), bg="#f8fafc").pack(anchor=tk.W)
        self.body_text = tk.Text(panel, font=("Arial", 10), wrap=tk.WORD)
        self.body_text.pack(fill=tk.BOTH, expand=True)
        self.on_tpl_selected(None)

    def on_tpl_selected(self, _):
        name = self.tpl_var.get()
        for t in self.templates:
            if t.get("nome") == name:
                self.subject_entry.delete(0, tk.END)
                self.subject_entry.insert(0, t.get("oggetto", ""))
                self.body_text.delete("1.0", tk.END)
                self.body_text.insert(tk.END, t.get("corpo", ""))
                break

    def save_current_template(self):
        name = self.tpl_var.get()
        for t in self.templates:
            if t.get("nome") == name:
                t["oggetto"] = self.subject_entry.get()
                t["corpo"] = self.body_text.get("1.0", tk.END).strip()
                t["dataModifica"] = datetime.date.today().isoformat()
                save_data(self.data)
                messagebox.showinfo("Salvato", "Modello aggiornato!")
                return

    def build_automation_tab(self):
        panel = tk.Frame(self.tab_automation, bg="#f8fafc", padx=14, pady=14)
        panel.pack(fill=tk.BOTH, expand=True)
        tk.Label(panel, text="Regole Massivo, Simulazione Test & Diagnostica Outlook (tutti i Comuni)", font=("Segoe UI", 11, "bold"), bg="#f8fafc").pack(anchor=tk.W)

        test_btns = tk.Frame(panel, bg="#f8fafc", pady=6)
        test_btns.pack(fill=tk.X)
        tk.Button(test_btns, text="1. Diagnostica Sistema & Outlook", bg="#0f172a", fg="white", font=("Segoe UI", 9, "bold"), padx=10, pady=5, command=self.run_diagnostics).pack(side=tk.LEFT, padx=4)
        tk.Button(test_btns, text="2. Simula Regole (Dry-Run senza inviare)", bg="#d97706", fg="white", font=("Segoe UI", 9, "bold"), padx=10, pady=5, command=lambda: self.execute_all_rules(mode="draft", ignore_schedule=True, dry_run=True)).pack(side=tk.LEFT, padx=4)
        tk.Button(test_btns, text="3. Invia 1 Mail di Prova (solo Email Test)", bg="#7c3aed", fg="white", font=("Segoe UI", 9, "bold"), padx=10, pady=5, command=self.send_single_test_email).pack(side=tk.LEFT, padx=4)

        btns = tk.Frame(panel, bg="#f8fafc", pady=4)
        btns.pack(fill=tk.X)
        tk.Button(btns, text="Esegui Regole Adesso (Crea Bozze in Outlook)", bg="#2563eb", fg="white", font=("Segoe UI", 9, "bold"), padx=10, pady=5, command=lambda: self.execute_all_rules(mode="draft", ignore_schedule=True)).pack(side=tk.LEFT, padx=4)
        tk.Button(btns, text="Esegui Regole Adesso (Invia con Outlook)", bg="#059669", fg="white", font=("Segoe UI", 9, "bold"), padx=10, pady=5, command=lambda: self.execute_all_rules(mode="send", ignore_schedule=True)).pack(side=tk.LEFT, padx=4)

        self.log_text = tk.Text(panel, font=("Consolas", 9), bg="#0f172a", fg="#38bdf8", height=18)
        self.log_text.pack(fill=tk.BOTH, expand=True, pady=8)
        self.log_gui(f"Avvio in cartella: {APP_DIR}")
        self.log_gui(f"Caricati {len(self.orders)} Comuni, {len(self.templates)} modelli e {len(self.rules)} regole di automazione.")
        if self.test_mode_enabled.get():
            self.log_gui("Modalità Simulazione (Dry-Run) attiva: nessun invio reale verso Outlook.")
        else:
            self.log_gui("Modalità Operativa Normale attiva: pronto a inviare/creare bozze con Outlook Desktop.")

    def log_gui(self, message):
        ts = datetime.datetime.now().strftime("%H:%M:%S")
        try:
            self.log_text.insert(tk.END, f"[{ts}] {message}\\n")
            self.log_text.see(tk.END)
        except Exception:
            pass
        log_event(message)

    def run_diagnostics(self):
        self.log_gui("=== AVVIO DIAGNOSTICA PCC DESK ===")
        self.log_gui(f"Modalità eseguibile: {'COMPILATO .EXE' if IS_FROZEN_EXE else 'Script Python'} | Cartella: {APP_DIR}")
        self.log_gui(f"Database locale: {DATA_FILE} ({'Presente' if os.path.exists(DATA_FILE) else 'Mancante'})")
        self.log_gui(f"Periodo attivo: {self.active_year or 'Tutti'} / {self.active_quarter or 'Tutti'}")
        self.log_gui(f"Ponte HTTP locale: {'ATTIVO su http://' + BRIDGE_HOST + ':' + str(BRIDGE_PORT) if self.bridge_server else 'NON ATTIVO'}")
        accs = list_outlook_accounts() if OUTLOOK_AVAILABLE else []
        self.log_gui(f"pywin32 / Outlook COM: {'Disponibile' if OUTLOOK_AVAILABLE else 'NON INSTALLATO'}")
        if accs:
            self.log_gui(f"Account configurati in Outlook: {', '.join(accs)}")
            chosen = self.sender_var.get().strip().lower()
            if chosen:
                matched = any(a.lower() == chosen for a in accs)
                self.log_gui(f"Verifica mittente '{chosen}': {'OK - Trovato in Outlook' if matched else 'ATTENZIONE - Non trovato tra gli account Outlook'}")
        elif OUTLOOK_AVAILABLE:
            self.log_gui("ATTENZIONE: Nessun account rilevato. Assicurati che Microsoft Outlook Desktop sia aperto.")
        sim_count = self.execute_all_rules(mode="draft", ignore_schedule=True, silent=True, dry_run=True)
        self.log_gui(f"=== FINE DIAGNOSTICA ({sim_count} corrispondenze simulate) ===")
        messagebox.showinfo(
            "Diagnostica Completata",
            f"Controllo completato.\\nAccount Outlook trovati: {len(accs)}\\nCorrispondenze simulate: {sim_count}\\nDettagli completi nel log in basso."
        )

    def send_single_test_email(self):
        test_to = self.test_recipient_var.get().strip()
        if not test_to or "@" not in test_to:
            messagebox.showwarning("Email Test mancante", "Inserisci prima un indirizzo valido nel campo 'Email Test' in alto.")
            return
        if not OUTLOOK_AVAILABLE:
            messagebox.showerror("Outlook non disponibile", "Microsoft Outlook / pywin32 non è disponibile su questo PC.")
            return
        sel = self.tree.selection()
        order = None
        if sel:
            oid = self.tree.item(sel[0], "values")[0]
            order = next((o for o in self.orders if o.get("id") == oid), None)
        if not order and self.orders:
            order = self.orders[0]
        if not order:
            messagebox.showwarning("Nessun ordine", "Nessun Comune disponibile per generare la mail di test.")
            return
        tpl = self.templates[0] if self.templates else None
        if not tpl:
            messagebox.showwarning("Nessun modello", "Nessun modello email disponibile.")
            return
        subj = "[TEST PCC DESK] " + replace_placeholders(tpl.get("oggetto", ""), order, self.placeholders, as_html=False)
        body = replace_placeholders(tpl.get("corpo", ""), order, self.placeholders, as_html=False)
        raw_html = tpl.get("corpoHtml")
        bhtml = replace_placeholders(raw_html, order, self.placeholders, as_html=True) if raw_html else None
        sender = self.sender_var.get().strip() or TARGET_OUTLOOK_SENDER
        try:
            status_msg, used_acc = send_via_outlook(test_to, subj, body, mode="display", sender_email=sender, body_html=bhtml)
            self.log_gui(f"[TEST SINGOLO] Aperta in Outlook per {test_to} (ente esempio: {clean_comune_name(order.get('nomeComune'))}) -> {status_msg} ({used_acc or 'predefinito'})")
            messagebox.showinfo("Test Pronto in Outlook", f"Mail di prova aperta in Outlook verso:\\n{test_to}\\n\\nControlla formattazione, date e account mittente prima di inviare.")
        except Exception as e:
            self.log_gui(f"ERRORE TEST SINGOLO: {e}")
            messagebox.showerror("Errore Outlook", str(e))

    def execute_all_rules(self, mode=None, ignore_schedule=False, silent=False, dry_run=False):
        effective_dry_run = dry_run or bool(self.test_mode_enabled.get())
        if not effective_dry_run and not OUTLOOK_AVAILABLE:
            if not silent:
                messagebox.showerror("Outlook non disponibile", "Installa pywin32 su Windows: pip install pywin32")
            return 0

        sender = self.sender_var.get().strip() or TARGET_OUTLOOK_SENDER
        count = 0
        for rule in self.rules:
            if not rule.get("attiva"):
                continue
            tpl = next((t for t in self.templates if t.get("id") == rule.get("templateId")), None)
            if not tpl:
                continue

            rule_mode = mode or ("send" if rule.get("modalitaInvioM365") == "send" else "draft")
            for o in self.orders:
                ok, reason = evaluate_rule_for_order(
                    rule,
                    o,
                    self.dispatched_keys,
                    ignore_schedule=ignore_schedule,
                    active_year=self.active_year,
                    active_quarter=self.active_quarter,
                )
                if not ok:
                    continue
                target_email = "; ".join(o.get("emails") or [])
                if not target_email:
                    continue
                subj = replace_placeholders(tpl.get("oggetto", ""), o, self.placeholders, as_html=False)
                if effective_dry_run:
                    self.log_gui(f"[SIMULAZIONE TEST] Regola '{rule.get('nome')}' -> {clean_comune_name(o.get('nomeComune'))} ({target_email}) | Oggetto: {subj} | Motivo: {reason}")
                    count += 1
                    continue

                body = replace_placeholders(tpl.get("corpo", ""), o, self.placeholders, as_html=False)
                raw_html = tpl.get("corpoHtml")
                body_html = replace_placeholders(raw_html, o, self.placeholders, as_html=True) if raw_html else None
                try:
                    status_msg, _ = send_via_outlook(target_email, subj, body, mode=rule_mode, sender_email=sender, body_html=body_html)
                    now_dt = datetime.datetime.now()
                    today_iso = now_dt.strftime("%Y-%m-%d")
                    key = f"{rule.get('id')}::{o.get('id')}::{today_iso}" if rule.get("tipoTrigger") == "ricorrente_settimanale" else f"{rule.get('id')}::{o.get('id')}"
                    self.dispatched_keys.add(key)
                    now_it = now_dt.strftime("%d/%m/%Y %H:%M")
                    now_iso = now_dt.isoformat()
                    o["ultimoInvio"] = now_iso
                    is_avvio = (
                        rule.get("sequenzaStep") == 1
                        or rule.get("condizioneMateriale") == "attivazione_da_inviare"
                        or tpl.get("categoria") == "Avvio"
                    )
                    if is_avvio:
                        if not str(o.get("dataOraAttivazione") or "").strip():
                            o["dataOraAttivazione"] = now_it
                        o["stepSequenzaCompletato"] = max(int(o.get("stepSequenzaCompletato") or 0), 1)
                        if o.get("stato") == "In attesa materiale":
                            o["stato"] = "Servizio attivo"
                    else:
                        o["ultimoSollecitoAt"] = now_iso
                        if rule.get("sequenzaStep"):
                            o["stepSequenzaCompletato"] = max(int(o.get("stepSequenzaCompletato") or 0), int(rule.get("sequenzaStep")))
                    self.log_gui(f"[{rule.get('nome')}] {clean_comune_name(o.get('nomeComune'))} -> {status_msg} ({reason})")
                    count += 1
                except Exception as e:
                    self.log_gui(f"ERRORE {clean_comune_name(o.get('nomeComune'))}: {e}")

        if not effective_dry_run and count > 0:
            self.data["orders"] = self.orders
            self.data["dispatchedKeys"] = list(self.dispatched_keys)
            save_data(self.data)
            self.after(0, self.refresh_table)

        if not silent:
            if effective_dry_run:
                messagebox.showinfo("Simulazione Test Completata", f"Simulate {count} email (Modalità Test attiva: nessun invio reale eseguito).")
            else:
                messagebox.showinfo("Automazione Completata", f"Elaborate {count} email tramite Microsoft Outlook Desktop.")
        return count

    def scheduler_loop(self):
        while True:
            time.sleep(30)
            if self.scheduler_enabled.get() and not self.test_mode_enabled.get() and OUTLOOK_AVAILABLE:
                self.execute_all_rules(mode=None, ignore_schedule=False, silent=True)

    def send_quick_dialog(self):
        sel = self.tree.selection()
        if not sel:
            messagebox.showinfo("Seleziona", "Seleziona un Comune dalla tabella.")
            return
        oid = self.tree.item(sel[0], "values")[0]
        order = next((o for o in self.orders if o.get("id") == oid), None)
        if not order:
            return
        dlg = tk.Toplevel(self)
        dlg.title(f"Invia via Programma Outlook - {clean_comune_name(order.get('nomeComune'))}")
        dlg.geometry("540x360")
        dlg.transient(self)
        dlg.lift()
        dlg.focus_force()
        try:
            dlg.attributes("-topmost", True)
            dlg.after(150, lambda: dlg.attributes("-topmost", False))
        except Exception:
            pass
        email_str = "; ".join(order.get("emails") or [])
        tk.Label(dlg, text=f"Destinatario reale: {email_str}", font=("Segoe UI", 9, "bold")).pack(anchor=tk.W, padx=15, pady=(10, 2))
        if self.test_mode_enabled.get():
            tk.Label(dlg, text=f"MODALITÀ TEST ATTIVA: verrà usato '{self.test_recipient_var.get().strip() or 'NESSUNA EMAIL TEST'}'", font=("Segoe UI", 8, "bold"), fg="#b45309").pack(anchor=tk.W, padx=15, pady=(0, 6))
        tpl_choice = ttk.Combobox(dlg, values=[t.get("nome", "") for t in self.templates], width=50)
        if self.templates:
            tpl_choice.set(self.templates[0].get("nome", ""))
        tpl_choice.pack(padx=15, pady=6, fill=tk.X)
        mode_var = tk.StringVar(value="display")
        for val, lbl in [("display", "Apri finestra composizione in Outlook"), ("draft", "Salva in Bozze di Outlook"), ("send", "Invia subito con Outlook")]:
            tk.Radiobutton(dlg, text=lbl, variable=mode_var, value=val).pack(anchor=tk.W, padx=20, pady=2)

        def go():
            chosen = next((t for t in self.templates if t.get("nome") == tpl_choice.get()), None)
            if not chosen:
                return
            dest = self.test_recipient_var.get().strip() if self.test_mode_enabled.get() else email_str
            if self.test_mode_enabled.get() and (not dest or "@" not in dest):
                messagebox.showwarning("Email Test mancante", "Con Modalità Test attiva, imposta prima un indirizzo valido in 'Email Test'.")
                return
            subj = replace_placeholders(chosen.get("oggetto", ""), order, self.placeholders, as_html=False)
            if self.test_mode_enabled.get():
                subj = "[TEST] " + subj
            body = replace_placeholders(chosen.get("corpo", ""), order, self.placeholders, as_html=False)
            raw_html = chosen.get("corpoHtml")
            bhtml = replace_placeholders(raw_html, order, self.placeholders, as_html=True) if raw_html else None
            res, _ = send_via_outlook(dest, subj, body, mode=mode_var.get(), sender_email=self.sender_var.get(), body_html=bhtml)
            messagebox.showinfo("Fatto", f"{res} -> {dest}")
            dlg.destroy()

        tk.Button(dlg, text="Esegui su Outlook", bg="#2563eb", fg="white", font=("Segoe UI", 10, "bold"), command=go).pack(pady=16)

    def reload_from_disk(self):
        self.data = load_data()
        self.orders = self.data.get("orders", [])
        self.templates = self.data.get("templates", [])
        self.rules = self.data.get("rules", [])
        self.placeholders = self.data.get("placeholders", DEFAULT_PLACEHOLDERS)
        self.active_year = self.data.get("activeYear", ACTIVE_YEAR)
        self.active_quarter = self.data.get("activeQuarter", ACTIVE_QUARTER)
        self.dispatched_keys = set(self.data.get("dispatchedKeys", []))
        self.web_app_url_var.set(self.data.get("webAppUrl", WEB_APP_URL))
        self.test_mode_enabled.set(bool(self.data.get("testMode", DEFAULT_TEST_MODE)))
        self.test_recipient_var.set(self.data.get("testRecipientEmail", DEFAULT_TEST_RECIPIENT))
        self.update_mode_banner()
        self.refresh_table()
        messagebox.showinfo("Ricaricato", "File dati_gestionale.json sincronizzato!")


if __name__ == "__main__":
    try:
        init_environment()
        app = PCCDeskGUI()
        app.mainloop()
    except Exception as exc:
        import traceback
        err_text = traceback.format_exc()
        try:
            with open(os.path.join(APP_DIR, "errore_avvio.log"), "w", encoding="utf-8") as ef:
                ef.write(err_text)
        except Exception:
            pass
        try:
            import ctypes
            ctypes.windll.user32.MessageBoxW(
                0,
                f"Errore avvio PCC Desk:\\n{exc}\\n\\nDettagli salvati in errore_avvio.log",
                "Errore PCC Desk",
                0x10
            )
        except Exception:
            print(err_text)
`;
};

const toWindowsCrlf = (text: string): string => text.replace(/\r?\n/g, '\r\n');

const WINDOWS_PYTHON_FINDER_BAT = `set "PY_EXE="
set "PY_ARGS="

where py >nul 2>&1
if not errorlevel 1 (
    py -3 -c "import sys; sys.exit(0)" >nul 2>&1
    if not errorlevel 1 (
        for /f "delims=" %%I in ('py -3 -c "import sys; print(sys.executable)" 2^>nul') do set "PY_EXE=%%I"
    )
)

if not defined PY_EXE (
    for /f "delims=" %%P in ('where python 2^>nul') do (
        echo %%P | find /i "WindowsApps" >nul
        if errorlevel 1 (
            "%%P" -c "import sys; sys.exit(0)" >nul 2>&1
            if not errorlevel 1 if not defined PY_EXE set "PY_EXE=%%P"
        )
    )
)

if not defined PY_EXE (
    for /d %%D in ("%LocalAppData%\\Programs\\Python\\Python3*" "%ProgramFiles%\\Python3*" "C:\\Python3*") do (
        if exist "%%D\\python.exe" (
            "%%D\\python.exe" -c "import sys; sys.exit(0)" >nul 2>&1
            if not errorlevel 1 if not defined PY_EXE set "PY_EXE=%%D\\python.exe"
        )
    )
)`;

export const generateExeBuilderBat = (): string => {
  return toWindowsCrlf(`@echo off
setlocal EnableDelayedExpansion
pushd "%~dp0"
title PCC Desk - Compilatore Eseguibile Windows (.EXE)

echo ==============================================================================
echo  PCC Desk: Creazione Eseguibile Standalone Windows (PCCDesk_Outlook.exe)
echo  Developed by Andrea Piredda
echo ==============================================================================
echo Cartella corrente: %CD%
echo.

if not exist "outlook_gestionale_app.py" (
    echo [ERRORE] File "outlook_gestionale_app.py" non trovato in questa cartella!
    echo Assicurati di aver estratto TUTTI i file dello ZIP nella stessa cartella.
    echo.
    pause
    popd
    exit /b 1
)

echo [1/4] Ricerca di Python 3 su questo PC...
${WINDOWS_PYTHON_FINDER_BAT}

if not defined PY_EXE (
    echo.
    echo [ATTENZIONE] Python 3 non risulta installato su questo PC.
    echo.
    where winget >nul 2>&1
    if not errorlevel 1 (
        set /p DO_WINGET="Vuoi installare Python 3.12 automaticamente tramite winget? (S/N): "
        if /i "!DO_WINGET!"=="S" (
            echo Installazione Python 3.12 in corso...
            winget install -e --id Python.Python.3.12 --accept-package-agreements --accept-source-agreements
            ${WINDOWS_PYTHON_FINDER_BAT}
        )
    )
)

if not defined PY_EXE (
    echo.
    echo [ERRORE] Impossibile trovare Python 3 attivo.
    echo Scarica e installa Python 3 da: https://www.python.org/downloads/
    echo IMPORTANTE: Durante il setup spunta "Add Python to PATH".
    echo Dopo l'installazione, riavvia questo file Crea .EXE.
    echo.
    pause
    popd
    exit /b 1
)

echo Trovato Python: "%PY_EXE%"
echo.

echo [2/4] Installazione / aggiornamento librerie (pywin32 e pyinstaller)...
"%PY_EXE%" -m pip install --upgrade pywin32 pyinstaller
if errorlevel 1 (
    echo.
    echo [ERRORE] Installazione dipendenze pip fallita. Verifica connessione internet.
    echo.
    pause
    popd
    exit /b 1
)
echo.

echo [3/4] Compilazione eseguibile PCCDesk_Outlook.exe in corso (attendere)...
"%PY_EXE%" -m PyInstaller --noconfirm --clean --onefile --windowed --name "PCCDesk_Outlook" --hidden-import=win32com --hidden-import=win32com.client --hidden-import=pythoncom --hidden-import=pywintypes --hidden-import=win32timezone --collect-all win32com outlook_gestionale_app.py
if errorlevel 1 (
    echo.
    echo [ERRORE] Compilazione PyInstaller fallita. Controlla i messaggi sopra.
    echo.
    pause
    popd
    exit /b 1
)
echo.

echo [4/4] Copia configurazione dati_gestionale.json nella cartella dist...
if exist "dati_gestionale.json" (
    copy /Y "dati_gestionale.json" "dist\\dati_gestionale.json" >nul
)

echo ==============================================================================
echo  COMPLETATO CON SUCCESSO!
echo ==============================================================================
echo L'eseguibile pronto si trova in:
echo   %CD%\\dist\\PCCDesk_Outlook.exe
echo.
echo Assicurati che Microsoft Outlook Desktop sia aperto, poi avvia:
echo   dist\\PCCDesk_Outlook.exe
echo.
if exist "dist" start "" explorer "dist"
pause
popd
exit /b 0
`);
};

export const generateBatRunner = (): string => {
  return toWindowsCrlf(`@echo off
setlocal EnableDelayedExpansion
pushd "%~dp0"
title PCC Desk - Automazione Programma Outlook Windows

echo ==============================================================================
echo  PCC Desk: Avvio Scheduler & Ponte Outlook Desktop (Windows)
echo  Developed by Andrea Piredda
echo ==============================================================================
echo Cartella corrente: %CD%
echo.

if not exist "outlook_gestionale_app.py" (
    echo [ERRORE] File "outlook_gestionale_app.py" non trovato in questa cartella!
    echo Assicurati di aver estratto TUTTI i file dello ZIP nella stessa cartella.
    echo.
    pause
    popd
    exit /b 1
)

${WINDOWS_PYTHON_FINDER_BAT}

if not defined PY_EXE (
    echo [ERRORE] Python 3 non risulta installato su questo PC.
    echo Scarica Python da: https://www.python.org/downloads/ (spunta "Add Python to PATH").
    echo.
    pause
    popd
    exit /b 1
)

echo [1/2] Verifica dipendenze (pywin32)...
"%PY_EXE%" -m pip install pywin32 --quiet
if errorlevel 1 (
    echo [AVVISO] Impossibile verificare/installare pywin32 tramite pip.
)

echo [2/2] Avvio finestra PCC Desk + Ponte locale Outlook (http://127.0.0.1:5678)...
"%PY_EXE%" outlook_gestionale_app.py
if errorlevel 1 (
    echo.
    echo [ATTENZIONE] L'applicazione si e' chiusa con un errore. Controlla anche errore_avvio.log.
    echo.
    pause
)
popd
exit /b 0
`);
};

export const generateRequirementsTxt = (): string => {
  return toWindowsCrlf(`# Dipendenze per PCC Desk Windows Outlook Desktop Automation & Build EXE
pywin32>=306
pyinstaller>=6.0
`);
};

export const generateReadmeTxt = (): string => {
  return toWindowsCrlf(`================================================================================
PCC Desk - ESEGUIBILE WINDOWS (.EXE) PER MICROSOFT OUTLOOK DESKTOP
Developed by Andrea Piredda
================================================================================

1. ESTRAZIONE & CREAZIONE DELL'ESEGUIBILE (.EXE) SU WINDOWS:
   - Se hai scaricato "PCCDesk_Windows_Pack.zip", fai clic destro -> "Estrai tutto..."
     in una cartella del tuo PC (es. Desktop\\PCCDesk).
   - NON avviare i file .bat dall'interno del file ZIP senza prima averlo estratto!
   - Nella cartella estratta fai doppio clic su "crea_eseguibile_exe.bat".
   - Lo script rileva automaticamente Python (o ti propone di installarlo con winget),
     installa pywin32 + pyinstaller e crea dentro "dist":
       dist\\PCCDesk_Outlook.exe  (insieme a dist\\dati_gestionale.json)

2. AVVIO E UTILIZZO NORMALE CON MICROSOFT OUTLOOK:
   - Apri Microsoft Outlook Desktop sul tuo PC Windows.
   - Avvia "dist\\PCCDesk_Outlook.exe".
   - All'avvio il programma:
     * Apre automaticamente la finestra desktop di PCC Desk con la STESSA GRAFICA
       e tutte le impostazioni (Ordini, Regole, Modelli, Drive, Cloud) collegata
       al tuo PC tramite il Ponte Locale http://127.0.0.1:5678.
     * Avvia in parallelo il Motore Outlook + Scheduler 30s in MODALITA OPERATIVA
       NORMALE, pronto per bozze e invii tramite il tuo account Outlook Desktop.
   - Nella finestra motore Outlook hai anche:
     * Pulsante "Apri Finestra Gestionale PCC Desk" per riaprire l'interfaccia web.
     * Scheda "Motore Outlook, Scheduler & Diagnostica" con Diagnostica Sistema,
       Simulazione Dry-Run ed Esegui Regole Adesso.
`);
};
