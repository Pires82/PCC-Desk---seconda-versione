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
import socket
import mimetypes
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import tkinter as tk
from tkinter import ttk, messagebox, filedialog

try:
    import ctypes
    ctypes.windll.shcore.SetProcessDpiAwareness(1)
except Exception:
    pass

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


def get_webapp_dir():
    candidates = [
        os.path.join(APP_DIR, "webapp"),
        os.path.join(getattr(sys, "_MEIPASS", APP_DIR), "webapp"),
    ]
    for candidate in candidates:
        if os.path.isfile(os.path.join(candidate, "index.html")):
            return os.path.abspath(candidate)
    return None


def resolve_webapp_url(configured_url=""):
    local_dir = get_webapp_dir()
    url = str(configured_url or "").strip()
    if local_dir:
        if (
            not url
            or url.startswith("http://127.0.0.1")
            or url.startswith("http://localhost")
            or "://ais-dev-" in url
        ):
            return f"http://localhost:{BRIDGE_PORT}/"
    if url:
        return url
    if local_dir:
        return f"http://localhost:{BRIDGE_PORT}/"
    return ""


def open_desktop_webapp(url):
    target_url = resolve_webapp_url(url)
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
            subprocess.Popen([exe_path, f"--app={target_url}", "--start-maximized"], close_fds=True)
            return True, f"Finestra Desktop avviata tramite {os.path.basename(exe_path)}"
        except Exception:
            continue

    try:
        webbrowser.open(target_url)
        return True, "Aperta nel browser predefinito"
    except Exception as e:
        return False, str(e)


LEGACY_DEMO_CREDENTIALS_BY_COMUNE = {
    "sesto san giovanni": "sesto_tributi",
    "cernusco sul naviglio": "cernusco_spid_adm",
    "desio": "desio_entrate_admin",
    "legnano": "legnano_servizio",
    "rho": "rho_ragioneria",
}


def clean_comune_name(name):
    if not name:
        return ""
    return re.sub(r"^Comune\\s+di\\s+", "", str(name), flags=re.IGNORECASE).strip()


def is_legacy_demo_order(order):
    if not isinstance(order, dict):
        return False
    comune = clean_comune_name(order.get("nomeComune", "")).lower()
    username = str((order.get("credenziali") or {}).get("nomeUtente") or "").strip().lower()
    return bool(comune and username and LEGACY_DEMO_CREDENTIALS_BY_COMUNE.get(comune) == username)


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

    clean_defaults = [o for o in DEFAULT_ORDERS if not is_legacy_demo_order(o)]
    if not os.path.exists(DATA_FILE):
        with open(DATA_FILE, "w", encoding="utf-8") as f:
            json.dump({
                "orders": clean_defaults,
                "templates": DEFAULT_TEMPLATES,
                "rules": DEFAULT_RULES,
                "placeholders": DEFAULT_PLACEHOLDERS,
                "activeYear": ACTIVE_YEAR,
                "activeQuarter": ACTIVE_QUARTER,
                "webAppUrl": WEB_APP_URL,
                "outlookPaired": False,
                "outlookSenderEmail": TARGET_OUTLOOK_SENDER,
                "autoStartWindows": True,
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
                if "outlookPaired" not in data:
                    data["outlookPaired"] = False
                if "outlookSenderEmail" not in data:
                    data["outlookSenderEmail"] = TARGET_OUTLOOK_SENDER
                if "autoStartWindows" not in data:
                    data["autoStartWindows"] = True
                raw_orders = data.get("orders") or []
                if not isinstance(raw_orders, list):
                    raw_orders = []
                cleaned_orders = [o for o in raw_orders if not is_legacy_demo_order(o)]
                data["orders"] = cleaned_orders
                if len(cleaned_orders) != len(raw_orders):
                    try:
                        with open(DATA_FILE, "w", encoding="utf-8") as wf:
                            json.dump(data, wf, indent=2, ensure_ascii=False)
                    except Exception:
                        pass
                return data
        except Exception as e:
            print(f"Errore caricamento {DATA_FILE}: {e}")
            return {
                "orders": [o for o in DEFAULT_ORDERS if not is_legacy_demo_order(o)],
                "templates": DEFAULT_TEMPLATES,
                "rules": DEFAULT_RULES,
                "placeholders": DEFAULT_PLACEHOLDERS,
                "activeYear": ACTIVE_YEAR,
                "activeQuarter": ACTIVE_QUARTER,
                "webAppUrl": WEB_APP_URL,
                "outlookPaired": False,
                "outlookSenderEmail": TARGET_OUTLOOK_SENDER,
                "autoStartWindows": True,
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
    ref_names = ", ".join([str(r.get("nome", "")).strip() for r in refs]) or "Referente"
    ref_names_only = ", ".join([str(r.get("nome", "")).strip() for r in refs]) or "Gentili Referenti"
    ref_bullets = "\\n".join([f"- {str(r.get('nome', '')).strip()}" for r in refs]) or "- Referente"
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
        "annoCorrente": str(datetime.date.today().year),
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
    "{{anno_corrente}}": "annoCorrente",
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


def extract_email_address(raw):
    s = str(raw or "").strip()
    if not s:
        return ""
    m = re.search(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}", s)
    return m.group(0).strip() if m else s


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
            val = extract_email_address(smtp) or extract_email_address(disp) or smtp or disp
            if val and val not in res:
                res.append(val)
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
        chosen_raw = (sender_email or TARGET_OUTLOOK_SENDER or "").strip().lower()
        chosen_email = extract_email_address(chosen_raw).lower()
        used_acc = ""
        if chosen_raw:
            for acc in outlook.Session.Accounts:
                smtp = str(getattr(acc, "SmtpAddress", "") or "").strip().lower()
                disp = str(getattr(acc, "DisplayName", "") or "").strip().lower()
                if (
                    smtp == chosen_raw
                    or disp == chosen_raw
                    or (chosen_email and (smtp == chosen_email or chosen_email in disp or chosen_email in smtp))
                ):
                    mail._oleobj_.Invoke(*(64209, 0, 8, 0, acc))
                    used_acc = extract_email_address(smtp or disp) or smtp or disp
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


def is_service_value_purchased(val):
    clean = str(val or "").strip().lower()
    if not clean or clean in ("-", "no", "nessuno", "n/a") or clean.startswith("non acquistat"):
        return False
    return True


def is_allineamento_acquistato(order):
    return is_service_value_purchased(order.get("anniAllineare"))


def is_scadenze_acquistato(order):
    scad = order.get("servizioScadenze") or {}
    if scad.get("acquistato") == "No":
        return False
    clean = str(order.get("anniScadenze") or "").strip().lower()
    if clean.startswith("non acquistat") or clean in ("-", "no", "nessuno", "n/a"):
        return False
    if scad.get("acquistato") == "Sì":
        return True
    return bool(clean)


def is_altri_servizi_acquistato(order):
    for s in (order.get("altriServizi") or []):
        if isinstance(s, dict) and str(s.get("nome") or "").strip():
            return True
    costi = order.get("costiServizi") or {}
    if str(costi.get("altriServiziNome") or "").strip():
        return True
    try:
        if float(costi.get("importoAltriServizi") or 0) > 0:
            return True
    except Exception:
        pass
    return False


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
    if effective == "acquistato_scadenze":
        return is_scadenze_acquistato(order)
    if effective == "acquistato_allineamento":
        return is_allineamento_acquistato(order)
    if effective == "acquistato_altri_servizi":
        return is_altri_servizi_acquistato(order)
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
        if not missing and rule.get("condizioneMateriale") not in ("materiale_completo", "tutti", "acquistato_scadenze", "acquistato_allineamento", "acquistato_altri_servizi"):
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



CURRENT_OUTLOOK_SENDER = TARGET_OUTLOOK_SENDER
CONNECTOR_APP = None


AUTOSTART_REG_PATH = r"Software\\Microsoft\\Windows\\CurrentVersion\\Run"
AUTOSTART_VALUE_NAME = "PCCDeskOutlookBridge"


def get_autostart_command():
    if IS_FROZEN_EXE:
        return f'"{sys.executable}" --background'
    return f'"{sys.executable}" "{os.path.abspath(__file__)}" --background'


def is_windows_autostart_enabled():
    try:
        import winreg
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, AUTOSTART_REG_PATH, 0, winreg.KEY_READ) as k:
            val, _ = winreg.QueryValueEx(k, AUTOSTART_VALUE_NAME)
            return bool(str(val or "").strip())
    except Exception:
        return False


def set_windows_autostart(enabled):
    try:
        import winreg
        with winreg.CreateKeyEx(winreg.HKEY_CURRENT_USER, AUTOSTART_REG_PATH, 0, winreg.KEY_SET_VALUE) as k:
            if enabled:
                winreg.SetValueEx(k, AUTOSTART_VALUE_NAME, 0, winreg.REG_SZ, get_autostart_command())
            else:
                try:
                    winreg.DeleteValue(k, AUTOSTART_VALUE_NAME)
                except FileNotFoundError:
                    pass
        return True, "Avvio automatico aggiornato"
    except Exception as e:
        return False, str(e)


def probe_existing_bridge(timeout=0.6):
    try:
        import urllib.request
        with urllib.request.urlopen(f"http://{BRIDGE_HOST}:{BRIDGE_PORT}/health", timeout=timeout) as resp:
            if resp.status == 200:
                return json.loads(resp.read().decode("utf-8"))
    except Exception:
        pass
    return None


def notify_existing_bridge_show_pair():
    try:
        import urllib.request
        req = urllib.request.Request(
            f"http://{BRIDGE_HOST}:{BRIDGE_PORT}/show-pair",
            data=b"{}",
            headers={"Content-Type": "application/json"},
            method="POST"
        )
        with urllib.request.urlopen(req, timeout=1.5) as resp:
            return resp.status == 200
    except Exception:
        return False


try:
    import win32gui
    import win32con
    import win32api
    TRAY_AVAILABLE = True
except Exception:
    TRAY_AVAILABLE = False


class WindowsTrayIcon:
    """Icona nativa nella barra di sistema Windows (vicino all'orologio) via pywin32."""
    WM_TRAYICON = 1044
    CMD_OPEN_WEB = 1001
    CMD_PAIR_OUTLOOK = 1002
    CMD_TOGGLE_AUTOSTART = 1003
    CMD_EXIT = 1004

    def __init__(self, app):
        self.app = app
        self.hwnd = None
        self._thread = None
        self._stopped = False

    def start(self):
        if not TRAY_AVAILABLE:
            return
        self._thread = threading.Thread(target=self._run, daemon=True)
        self._thread.start()

    def _get_tooltip(self):
        sender = (self.app.sender_email or "").strip() if self.app else ""
        if sender:
            return f"PCC Desk Outlook ({sender})"[:120]
        return "PCC Desk - Connettore Outlook"

    def update_tooltip(self):
        if not TRAY_AVAILABLE or not self.hwnd:
            return
        try:
            nid = (
                self.hwnd,
                0,
                win32gui.NIF_TIP,
                self.WM_TRAYICON,
                0,
                self._get_tooltip(),
            )
            win32gui.Shell_NotifyIcon(win32gui.NIM_MODIFY, nid)
        except Exception:
            pass

    def _run(self):
        try:
            wc = win32gui.WNDCLASS()
            hinst = win32api.GetModuleHandle(None)
            wc.hInstance = hinst
            wc.lpszClassName = "PCCDeskOutlookTrayClass"
            wc.lpfnWndProc = self._wnd_proc
            try:
                class_atom = win32gui.RegisterClass(wc)
            except Exception:
                class_atom = wc.lpszClassName

            self.hwnd = win32gui.CreateWindow(
                class_atom,
                "PCCDeskOutlookTray",
                0,
                0, 0, 0, 0,
                0, 0, hinst, None
            )
            hicon = win32gui.LoadIcon(0, win32con.IDI_APPLICATION)
            flags = win32gui.NIF_ICON | win32gui.NIF_MESSAGE | win32gui.NIF_TIP
            nid = (self.hwnd, 0, flags, self.WM_TRAYICON, hicon, self._get_tooltip())
            win32gui.Shell_NotifyIcon(win32gui.NIM_ADD, nid)
            win32gui.PumpMessages()
        except Exception as e:
            log_event(f"Tray Windows non attiva ({e})")

    def _show_menu(self):
        try:
            menu = win32gui.CreatePopupMenu()
            win32gui.AppendMenu(menu, win32con.MF_STRING, self.CMD_OPEN_WEB, "Apri Gestionale PCC Desk")
            win32gui.AppendMenu(menu, win32con.MF_STRING, self.CMD_PAIR_OUTLOOK, "Cambia Account Outlook...")
            autostart_flags = win32con.MF_STRING | (
                win32con.MF_CHECKED if is_windows_autostart_enabled() else win32con.MF_UNCHECKED
            )
            win32gui.AppendMenu(menu, autostart_flags, self.CMD_TOGGLE_AUTOSTART, "Resta collegato all'avvio di Windows")
            win32gui.AppendMenu(menu, win32con.MF_SEPARATOR, 0, "")
            win32gui.AppendMenu(menu, win32con.MF_STRING, self.CMD_EXIT, "Esci dal Connettore Outlook")

            pos = win32gui.GetCursorPos()
            win32gui.SetForegroundWindow(self.hwnd)
            win32gui.TrackPopupMenu(
                menu,
                win32con.TPM_LEFTALIGN | win32con.TPM_BOTTOMALIGN | win32con.TPM_RIGHTBUTTON,
                pos[0],
                pos[1],
                0,
                self.hwnd,
                None
            )
            win32gui.PostMessage(self.hwnd, win32con.WM_NULL, 0, 0)
        except Exception:
            pass

    def _wnd_proc(self, hwnd, msg, wparam, lparam):
        if msg == self.WM_TRAYICON:
            if lparam == win32con.WM_LBUTTONDBLCLK:
                if self.app:
                    self.app.after(0, self.app.open_webapp)
            elif lparam == win32con.WM_RBUTTONUP:
                self._show_menu()
            return 0
        elif msg == win32con.WM_COMMAND:
            cmd = win32api.LOWORD(wparam)
            if self.app:
                if cmd == self.CMD_OPEN_WEB:
                    self.app.after(0, self.app.open_webapp)
                elif cmd == self.CMD_PAIR_OUTLOOK:
                    self.app.after(0, self.app.show_pairing_window)
                elif cmd == self.CMD_TOGGLE_AUTOSTART:
                    self.app.after(0, self.app.toggle_autostart_from_tray)
                elif cmd == self.CMD_EXIT:
                    self.app.after(0, self.app.quit_app)
            return 0
        elif msg == win32con.WM_DESTROY:
            try:
                win32gui.Shell_NotifyIcon(win32gui.NIM_DELETE, (hwnd, 0))
            except Exception:
                pass
            try:
                win32gui.PostQuitMessage(0)
            except Exception:
                pass
            return 0
        return win32gui.DefWindowProc(hwnd, msg, wparam, lparam)

    def stop(self):
        if self._stopped or not TRAY_AVAILABLE or not self.hwnd:
            return
        self._stopped = True
        try:
            win32gui.Shell_NotifyIcon(win32gui.NIM_DELETE, (self.hwnd, 0))
        except Exception:
            pass
        try:
            win32gui.PostMessage(self.hwnd, win32con.WM_CLOSE, 0, 0)
        except Exception:
            pass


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

    def _send_static_webapp(self, raw_path):
        webapp_dir = get_webapp_dir()
        if not webapp_dir:
            self._send_cors(404)
            self.wfile.write(b'{"error":"Not found"}')
            return

        clean_path = urllib.parse.unquote(str(raw_path or "/").split("?", 1)[0])
        rel = clean_path.lstrip("/") or "index.html"
        req_host = str(self.headers.get("Host") or "").lower()
        ext_check = os.path.splitext(rel)[1].lower()
        if req_host.startswith("127.0.0.1") and (rel == "index.html" or not ext_check):
            loc = f"http://localhost:{BRIDGE_PORT}{raw_path or '/'}"
            self.send_response(302)
            self.send_header("Location", loc)
            self.end_headers()
            return

        target_path = os.path.realpath(os.path.join(webapp_dir, rel))
        if not (target_path == webapp_dir or target_path.startswith(webapp_dir + os.sep)):
            self._send_cors(403)
            self.wfile.write(b'{"error":"Forbidden"}')
            return

        if not os.path.isfile(target_path):
            ext = os.path.splitext(rel)[1].lower()
            if ext and ext not in (".html",):
                self._send_cors(404)
                self.wfile.write(b'{"error":"Asset not found"}')
                return
            target_path = os.path.join(webapp_dir, "index.html")

        ext = os.path.splitext(target_path)[1].lower()
        mime_overrides = {
            ".html": "text/html; charset=utf-8",
            ".js": "application/javascript; charset=utf-8",
            ".mjs": "application/javascript; charset=utf-8",
            ".css": "text/css; charset=utf-8",
            ".json": "application/json; charset=utf-8",
            ".webmanifest": "application/manifest+json; charset=utf-8",
            ".svg": "image/svg+xml",
            ".png": "image/png",
            ".jpg": "image/jpeg",
            ".jpeg": "image/jpeg",
            ".ico": "image/x-icon",
            ".woff2": "font/woff2",
        }
        ctype = mime_overrides.get(ext) or mimetypes.guess_type(target_path)[0] or "application/octet-stream"
        try:
            with open(target_path, "rb") as f:
                body = f.read()
            self.send_response(200)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-cache")
            self.end_headers()
            self.wfile.write(body)
        except Exception as e:
            self._send_cors(500)
            self.wfile.write(json.dumps({"error": str(e)}).encode("utf-8"))

    def do_GET(self):
        if self.path.startswith("/health"):
            accounts = list_outlook_accounts() if OUTLOOK_AVAILABLE else []
            data = CONNECTOR_APP.data if CONNECTOR_APP else load_data()
            test_mode = bool(CONNECTOR_APP.test_mode) if CONNECTOR_APP else bool(data.get("testMode", DEFAULT_TEST_MODE))
            orders_cnt = len(CONNECTOR_APP.orders) if CONNECTOR_APP else len(data.get("orders") or [])
            rules_cnt = len(CONNECTOR_APP.rules) if CONNECTOR_APP else len(data.get("rules") or [])
            paired = bool(CONNECTOR_APP.paired) if CONNECTOR_APP else bool(data.get("outlookPaired", False))
            selected_sender = (
                (CONNECTOR_APP.sender_email if CONNECTOR_APP else "")
                or str(data.get("outlookSenderEmail") or CURRENT_OUTLOOK_SENDER or TARGET_OUTLOOK_SENDER or "").strip()
            )
            web_url = resolve_webapp_url(
                (CONNECTOR_APP.web_app_url if CONNECTOR_APP else "")
                or str(data.get("webAppUrl") or WEB_APP_URL or "").strip()
            )
            self._send_cors(200)
            self.wfile.write(json.dumps({
                "ok": True,
                "outlookAvailable": OUTLOOK_AVAILABLE,
                "accounts": accounts,
                "paired": paired,
                "selectedSender": selected_sender,
                "webAppUrl": web_url,
                "localWebAppAvailable": bool(get_webapp_dir()),
                "activeYear": data.get("activeYear") or ACTIVE_YEAR,
                "activeQuarter": data.get("activeQuarter") or ACTIVE_QUARTER,
                "isFrozenExe": IS_FROZEN_EXE,
                "testMode": test_mode,
                "ordersCount": orders_cnt,
                "rulesCount": rules_cnt,
                "version": "3.1"
            }).encode("utf-8"))
        else:
            self._send_static_webapp(self.path)

    def do_POST(self):
        global CURRENT_OUTLOOK_SENDER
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
                sender = str(
                    payload.get("senderEmail")
                    or (CONNECTOR_APP.sender_email if CONNECTOR_APP else "")
                    or CURRENT_OUTLOOK_SENDER
                    or TARGET_OUTLOOK_SENDER
                    or ""
                ).strip()
                if not to:
                    raise ValueError("Destinatario mancante")
                if dry_run:
                    log_event(f"[DRY-RUN BRIDGE] Simulazione verso {to} | Oggetto: {subject}")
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
        elif self.path.startswith("/pair"):
            length = int(self.headers.get("Content-Length", "0") or 0)
            raw = self.rfile.read(length) if length > 0 else b"{}"
            try:
                payload = json.loads(raw.decode("utf-8"))
                sender = str(payload.get("senderEmail") or "").strip()
                web_url = str(payload.get("webAppUrl") or "").strip()
                auto_start = payload.get("autoStartWindows")
                if not sender or "@" not in sender:
                    raise ValueError("Inserisci un indirizzo email Outlook valido.")

                CURRENT_OUTLOOK_SENDER = sender
                data = CONNECTOR_APP.data if CONNECTOR_APP else load_data()
                data["outlookPaired"] = True
                data["outlookSenderEmail"] = sender
                if web_url:
                    data["webAppUrl"] = web_url
                if isinstance(auto_start, bool):
                    data["autoStartWindows"] = auto_start
                    set_windows_autostart(auto_start)
                elif not data.get("autoStartWindows") and not is_windows_autostart_enabled():
                    data["autoStartWindows"] = True
                    set_windows_autostart(True)
                save_data(data)

                if CONNECTOR_APP:
                    CONNECTOR_APP.after(0, lambda s=sender, u=web_url: CONNECTOR_APP.apply_pairing_from_bridge(s, u))

                log_event(f"[BRIDGE] Account Outlook collegato: {sender}")
                self._send_cors(200)
                self.wfile.write(json.dumps({
                    "ok": True,
                    "paired": True,
                    "senderEmail": sender
                }).encode("utf-8"))
            except Exception as e:
                self._send_cors(400)
                self.wfile.write(json.dumps({"error": str(e)}).encode("utf-8"))
        elif self.path.startswith("/show-pair"):
            if CONNECTOR_APP:
                CONNECTOR_APP.after(0, CONNECTOR_APP.show_pairing_window)
            self._send_cors(200)
            self.wfile.write(json.dumps({"ok": True}).encode("utf-8"))
        elif self.path.startswith("/clear-local-data"):
            try:
                with DATA_LOCK:
                    current = {}
                    if os.path.exists(DATA_FILE):
                        try:
                            with open(DATA_FILE, "r", encoding="utf-8") as rf:
                                current = json.load(rf)
                        except Exception:
                            current = {}
                    current["orders"] = []
                    current["dispatchedKeys"] = []
                    with open(DATA_FILE, "w", encoding="utf-8") as wf:
                        json.dump(current, wf, indent=2, ensure_ascii=False)
                if CONNECTOR_APP:
                    CONNECTOR_APP.after(0, CONNECTOR_APP.clear_local_data_from_bridge)
                log_event("[BRIDGE] Cache locale dati_gestionale.json svuotata dal Gestionale Web.")
                self._send_cors(200)
                self.wfile.write(json.dumps({"ok": True, "ordersCount": 0}).encode("utf-8"))
            except Exception as e:
                self._send_cors(500)
                self.wfile.write(json.dumps({"error": str(e)}).encode("utf-8"))
        else:
            self._send_cors(404)
            self.wfile.write(b'{"error":"Not found"}')

    def log_message(self, format, *args):
        return


class ThreadingHTTPServerV6(ThreadingHTTPServer):
    address_family = socket.AF_INET6


def start_local_bridge():
    server = None
    try:
        server = ThreadingHTTPServer((BRIDGE_HOST, BRIDGE_PORT), OutlookBridgeHandler)
        t = threading.Thread(target=server.serve_forever, daemon=True)
        t.start()
        log_event(f"Connettore Outlook locale attivo su http://{BRIDGE_HOST}:{BRIDGE_PORT} e http://localhost:{BRIDGE_PORT}")
    except Exception as e:
        log_event(f"Connettore Outlook IPv4 non avviato ({e})")

    try:
        server_v6 = ThreadingHTTPServerV6(("::1", BRIDGE_PORT), OutlookBridgeHandler)
        t6 = threading.Thread(target=server_v6.serve_forever, daemon=True)
        t6.start()
    except Exception:
        pass
    return server


class OutlookConnectorApp(tk.Tk):
    """
    Connettore Microsoft Outlook leggero e silenzioso:
    - Chiede il collegamento ad Outlook solo al primo avvio (o con --setup)
    - Rimane collegato nella System Tray di Windows e all'avvio del PC
    - Apre direttamente il Gestionale Web completo senza finestre doppie
    """
    def __init__(self, force_pair=False, background_only=False):
        global CONNECTOR_APP, CURRENT_OUTLOOK_SENDER
        super().__init__()
        CONNECTOR_APP = self
        self.withdraw()
        self.title("PCC Desk - Connettore Outlook")

        self.data = load_data()
        self.orders = self.data.get("orders", [])
        self.templates = self.data.get("templates", [])
        self.rules = self.data.get("rules", [])
        self.placeholders = self.data.get("placeholders", DEFAULT_PLACEHOLDERS)
        self.active_year = self.data.get("activeYear", ACTIVE_YEAR)
        self.active_quarter = self.data.get("activeQuarter", ACTIVE_QUARTER)
        self.dispatched_keys = set(self.data.get("dispatchedKeys", []))
        self.test_mode = bool(self.data.get("testMode", DEFAULT_TEST_MODE))
        self.paired = bool(self.data.get("outlookPaired", False))
        self.sender_email = str(
            self.data.get("outlookSenderEmail") or TARGET_OUTLOOK_SENDER or ""
        ).strip()
        CURRENT_OUTLOOK_SENDER = self.sender_email
        self.web_app_url = resolve_webapp_url(self.data.get("webAppUrl") or WEB_APP_URL or "")
        self.background_only = background_only
        self.pair_win = None

        self.bridge_server = start_local_bridge()
        self.tray = WindowsTrayIcon(self)
        self.tray.start()

        threading.Thread(target=self.scheduler_loop, daemon=True).start()

        if force_pair or not self.paired:
            self.after(150, self.show_pairing_window)
        elif not self.background_only and self.web_app_url:
            self.after(250, self.open_webapp)

    def open_webapp(self):
        url = resolve_webapp_url(self.web_app_url or WEB_APP_URL or "")
        if not url:
            return
        ok, msg = open_desktop_webapp(url)
        log_event(f"Apertura Gestionale PCC Desk: {msg}")
        if not ok:
            messagebox.showwarning("URL Gestionale", msg)

    def apply_pairing_from_bridge(self, sender, web_url=""):
        global CURRENT_OUTLOOK_SENDER
        self.sender_email = sender
        CURRENT_OUTLOOK_SENDER = sender
        self.paired = True
        self.data["outlookPaired"] = True
        self.data["outlookSenderEmail"] = sender
        if web_url:
            self.web_app_url = web_url
            self.data["webAppUrl"] = web_url
        if self.pair_win and self.pair_win.winfo_exists():
            try:
                self.pair_win.destroy()
            except Exception:
                pass
            self.pair_win = None
        if self.tray:
            self.tray.update_tooltip()

    def show_pairing_window(self):
        if self.pair_win and self.pair_win.winfo_exists():
            try:
                self.pair_win.deiconify()
                self.pair_win.lift()
                self.pair_win.focus_force()
            except Exception:
                pass
            return

        dlg = tk.Toplevel(self)
        self.pair_win = dlg
        dlg.title("PCC Desk - Collega Microsoft Outlook")
        dlg.configure(bg="#f8fafc")
        dlg.resizable(True, True)
        dlg.minsize(540, 430)

        try:
            dlg.lift()
            dlg.focus_force()
            dlg.attributes("-topmost", True)
            dlg.after(220, lambda: dlg.attributes("-topmost", False))
        except Exception:
            pass

        header = tk.Frame(dlg, bg="#0f172a", padx=20, pady=16)
        header.pack(fill=tk.X)
        tk.Label(
            header,
            text="Collega Microsoft Outlook",
            font=("Segoe UI", 13, "bold"),
            fg="#ffffff",
            bg="#0f172a"
        ).pack(anchor=tk.W)
        tk.Label(
            header,
            text="Configurazione una tantum: poi Outlook resterà sempre collegato.",
            font=("Segoe UI", 9),
            fg="#93c5fd",
            bg="#0f172a"
        ).pack(anchor=tk.W, pady=(2, 0))

        body = tk.Frame(dlg, bg="#f8fafc", padx=20, pady=16)
        body.pack(fill=tk.BOTH, expand=True)

        accs = list_outlook_accounts()
        status_text = (
            f"Outlook rilevato ({len(accs)} account trovati)"
            if (OUTLOOK_AVAILABLE and accs)
            else ("Outlook COM pronto (apri Outlook o scrivi la tua email)" if OUTLOOK_AVAILABLE else "Libreria pywin32 non trovata")
        )
        status_fg = "#166534" if (OUTLOOK_AVAILABLE and accs) else ("#1d4ed8" if OUTLOOK_AVAILABLE else "#b91c1c")
        status_bg = "#dcfce7" if (OUTLOOK_AVAILABLE and accs) else ("#eff6ff" if OUTLOOK_AVAILABLE else "#fee2e2")

        status_lbl = tk.Label(
            body,
            text=status_text,
            font=("Segoe UI", 9, "bold"),
            fg=status_fg,
            bg=status_bg,
            padx=10,
            pady=6,
            anchor=tk.W
        )
        status_lbl.pack(fill=tk.X, pady=(0, 14))

        tk.Label(
            body,
            text="Seleziona o inserisci l'email aziendale Outlook da collegare:",
            font=("Segoe UI", 9, "bold"),
            fg="#0f172a",
            bg="#f8fafc"
        ).pack(anchor=tk.W, pady=(0, 6))

        initial_acc = self.sender_email or (accs[0] if accs else "")
        acc_var = tk.StringVar(value=initial_acc)

        acc_row = tk.Frame(body, bg="#f8fafc")
        acc_row.pack(fill=tk.X, pady=(0, 14))
        acc_combo = ttk.Combobox(acc_row, textvariable=acc_var, values=accs, font=("Consolas", 10))
        acc_combo.pack(side=tk.LEFT, fill=tk.X, expand=True, padx=(0, 8))

        def detect_now():
            found = list_outlook_accounts()
            acc_combo["values"] = found
            if found:
                if not acc_var.get().strip():
                    acc_var.set(found[0])
                status_lbl.configure(
                    text=f"Outlook rilevato ({len(found)} account trovati)",
                    fg="#166534",
                    bg="#dcfce7"
                )
            else:
                status_lbl.configure(
                    text="Nessun account rilevato: apri Microsoft Outlook sul PC e riprova.",
                    fg="#92400e",
                    bg="#fef3c7"
                )

        tk.Button(
            acc_row,
            text="Rileva da Outlook",
            command=detect_now,
            bg="#ffffff",
            fg="#1e293b",
            font=("Segoe UI", 9, "bold"),
            relief=tk.SOLID,
            bd=1,
            padx=10,
            pady=4,
            cursor="hand2"
        ).pack(side=tk.RIGHT)

        autostart_default = self.data.get("autoStartWindows", True)
        autostart_var = tk.BooleanVar(value=bool(autostart_default))
        tk.Checkbutton(
            body,
            text="Resta sempre collegato (avvia automaticamente con Windows)",
            variable=autostart_var,
            bg="#f8fafc",
            fg="#1e293b",
            activebackground="#f8fafc",
            font=("Segoe UI", 9, "bold"),
            cursor="hand2"
        ).pack(anchor=tk.W, pady=(0, 8))

        tk.Label(
            body,
            text="Dopo il collegamento il connettore resta invisibile nella barra di Windows\\nvicino all'orologio e puoi gestirlo con tasto destro in qualsiasi momento.",
            font=("Segoe UI", 8),
            fg="#64748b",
            bg="#f8fafc",
            justify=tk.LEFT
        ).pack(anchor=tk.W, pady=(2, 16))

        def connect_and_open():
            global CURRENT_OUTLOOK_SENDER
            chosen = extract_email_address(acc_var.get())
            if not chosen or "@" not in chosen:
                messagebox.showwarning(
                    "Email richiesta",
                    "Seleziona o inserisci l'indirizzo email del tuo account Microsoft Outlook."
                )
                return
            self.sender_email = chosen
            CURRENT_OUTLOOK_SENDER = chosen
            self.paired = True
            self.data["outlookPaired"] = True
            self.data["outlookSenderEmail"] = chosen
            self.data["autoStartWindows"] = bool(autostart_var.get())
            if self.web_app_url:
                self.data["webAppUrl"] = self.web_app_url
            save_data(self.data)
            set_windows_autostart(bool(autostart_var.get()))
            if self.tray:
                self.tray.update_tooltip()
            log_event(f"Outlook collegato permanentemente con account: {chosen}")
            try:
                dlg.destroy()
            except Exception:
                pass
            self.pair_win = None
            if not self.background_only and self.web_app_url:
                self.open_webapp()

        def on_close_dialog():
            try:
                dlg.destroy()
            except Exception:
                pass
            self.pair_win = None

        dlg.protocol("WM_DELETE_WINDOW", on_close_dialog)

        btn_row = tk.Frame(body, bg="#f8fafc")
        btn_row.pack(fill=tk.X, side=tk.BOTTOM)
        tk.Button(
            btn_row,
            text="Connetti Outlook e Apri PCC Desk",
            command=connect_and_open,
            bg="#2563eb",
            fg="#ffffff",
            activebackground="#1d4ed8",
            activeforeground="#ffffff",
            font=("Segoe UI", 10, "bold"),
            relief=tk.FLAT,
            padx=16,
            pady=9,
            cursor="hand2"
        ).pack(fill=tk.X)

        try:
            dlg.update_idletasks()
            w = max(560, dlg.winfo_reqwidth() + 24)
            h = max(440, dlg.winfo_reqheight() + 20)
            sw = dlg.winfo_screenwidth()
            sh = dlg.winfo_screenheight()
            x = max(0, (sw - w) // 2)
            y = max(0, (sh - h) // 2)
            dlg.geometry(f"{w}x{h}+{x}+{y}")
        except Exception:
            dlg.geometry("580x460")

    def toggle_autostart_from_tray(self):
        next_val = not is_windows_autostart_enabled()
        ok, msg = set_windows_autostart(next_val)
        if ok:
            self.data["autoStartWindows"] = next_val
            save_data(self.data)
            log_event(f"Avvio automatico Windows: {'ATTIVATO' if next_val else 'DISATTIVATO'}")
        else:
            messagebox.showerror("Avvio Automatico", msg)

    def scheduler_loop(self):
        while True:
            time.sleep(30)
            if not self.test_mode and OUTLOOK_AVAILABLE and self.rules and self.orders:
                self.execute_scheduled_rules()

    def execute_scheduled_rules(self):
        sender = self.sender_email or TARGET_OUTLOOK_SENDER
        count = 0
        for rule in self.rules:
            if not rule.get("attiva"):
                continue
            tpl = next((t for t in self.templates if t.get("id") == rule.get("templateId")), None)
            if not tpl:
                continue
            rule_mode = "send" if rule.get("modalitaInvioM365") == "send" else "draft"
            for o in self.orders:
                ok, reason = evaluate_rule_for_order(
                    rule,
                    o,
                    self.dispatched_keys,
                    ignore_schedule=False,
                    active_year=self.active_year,
                    active_quarter=self.active_quarter,
                )
                if not ok:
                    continue
                target_email = "; ".join(o.get("emails") or [])
                if not target_email:
                    continue
                subj = replace_placeholders(tpl.get("oggetto", ""), o, self.placeholders, as_html=False)
                body = replace_placeholders(tpl.get("corpo", ""), o, self.placeholders, as_html=False)
                raw_html = tpl.get("corpoHtml")
                body_html = replace_placeholders(raw_html, o, self.placeholders, as_html=True) if raw_html else None
                try:
                    status_msg, _ = send_via_outlook(target_email, subj, body, mode=rule_mode, sender_email=sender, body_html=body_html)
                    now_dt = datetime.datetime.now()
                    today_iso = now_dt.strftime("%Y-%m-%d")
                    key = f"{rule.get('id')}::{o.get('id')}::{today_iso}" if rule.get("tipoTrigger") == "ricorrente_settimanale" else f"{rule.get('id')}::{o.get('id')}"
                    self.dispatched_keys.add(key)
                    o["ultimoInvio"] = now_dt.isoformat()
                    log_event(f"[SCHEDULER] {clean_comune_name(o.get('nomeComune'))} -> {status_msg} ({reason})")
                    count += 1
                except Exception as e:
                    log_event(f"[SCHEDULER ERRORE] {clean_comune_name(o.get('nomeComune'))}: {e}")
        if count > 0:
            self.data["orders"] = self.orders
            self.data["dispatchedKeys"] = list(self.dispatched_keys)
            save_data(self.data)

    def clear_local_data_from_bridge(self):
        self.orders = []
        self.dispatched_keys = set()
        self.data["orders"] = []
        self.data["dispatchedKeys"] = []
        log_event("Cache offline locale svuotata su richiesta del Gestionale Web.")

    def quit_app(self):
        if self.tray:
            self.tray.stop()
        try:
            self.destroy()
        except Exception:
            pass
        os._exit(0)


if __name__ == "__main__":
    try:
        args_lower = [a.lower() for a in sys.argv[1:]]
        force_pair = ("--setup" in args_lower) or ("--pair" in args_lower)
        background_only = ("--background" in args_lower) or ("--autostart" in args_lower)

        existing_health = probe_existing_bridge(timeout=0.6)
        if existing_health and existing_health.get("ok"):
            if force_pair:
                notify_existing_bridge_show_pair()
            elif not background_only:
                local_cfg = load_data()
                target_url = resolve_webapp_url(
                    existing_health.get("webAppUrl")
                    or local_cfg.get("webAppUrl")
                    or WEB_APP_URL
                    or ""
                )
                if target_url:
                    open_desktop_webapp(target_url)
            sys.exit(0)

        init_environment()
        app = OutlookConnectorApp(force_pair=force_pair, background_only=background_only)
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
                f"Errore avvio Connettore Outlook PCC Desk:\\n{exc}\\n\\nDettagli salvati in errore_avvio.log",
                "Errore Connettore Outlook",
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
title PCC Desk - Compilatore Connettore Outlook (.EXE)

echo ==============================================================================
echo  PCC Desk: Creazione Connettore Silenzioso Outlook (PCCDesk_Outlook.exe)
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

echo [3/4] Compilazione connettore PCCDesk_Outlook.exe in corso (attendere)...
set "WEBAPP_DATA_ARG="
if exist "webapp\\index.html" (
    set "WEBAPP_DATA_ARG=--add-data webapp;webapp"
)
"%PY_EXE%" -m PyInstaller --noconfirm --clean --onefile --windowed --name "PCCDesk_Outlook" %WEBAPP_DATA_ARG% --hidden-import=win32com --hidden-import=win32com.client --hidden-import=pythoncom --hidden-import=pywintypes --hidden-import=win32timezone --hidden-import=win32gui --hidden-import=win32con --hidden-import=win32api --collect-all win32com outlook_gestionale_app.py
if errorlevel 1 (
    echo.
    echo [ERRORE] Compilazione PyInstaller fallita. Controlla i messaggi sopra.
    echo.
    pause
    popd
    exit /b 1
)
echo.

echo [4/4] Copia configurazione e app web locale nella cartella dist...
if exist "dati_gestionale.json" (
    copy /Y "dati_gestionale.json" "dist\\dati_gestionale.json" >nul
)
if exist "webapp\\index.html" (
    xcopy /E /I /Y "webapp" "dist\\webapp" >nul
)

echo ==============================================================================
echo  COMPLETATO CON SUCCESSO!
echo ==============================================================================
echo Il Connettore Outlook + App Locale pronto si trova in:
echo   %CD%\\dist\\PCCDesk_Outlook.exe
echo.
echo Al primo avvio ti chiedera di collegare il tuo account Outlook una sola volta.
echo Poi aprira direttamente PCC Desk in locale (http://127.0.0.1:5678).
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
title PCC Desk - Connettore Microsoft Outlook

echo ==============================================================================
echo  PCC Desk: Connettore Microsoft Outlook Desktop (Windows)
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

echo [2/2] Avvio Connettore Silenzioso Outlook (http://127.0.0.1:5678)...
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
  return toWindowsCrlf(`# Dipendenze per PCC Desk Windows Outlook Desktop Connector & Build EXE
pywin32>=306
pyinstaller>=6.0
`);
};

export const generateReadmeTxt = (): string => {
  return toWindowsCrlf(`================================================================================
PCC Desk - APP LOCALE & CONNETTORE SILENZIOSO MICROSOFT OUTLOOK (.EXE WINDOWS)
Developed by Andrea Piredda
================================================================================

1. ESTRAZIONE SU WINDOWS:
   - Fai clic destro su "PCCDesk_Locale_Windows.zip" (o "PCCDesk_Windows_Pack.zip")
     -> "Estrai tutto..." in una cartella del tuo PC (es. Documenti\\PCCDesk).

2. DUE MODI PER AVVIARE IN LOCALE SUL TUO PC:
   OPZIONE A - AVVIO IMMEDIATO (senza compilare .EXE):
   - Fai doppio clic su "avvia_app_windows.bat".

   OPZIONE B - CREAZIONE ESEGUIBILE UNICO (.EXE):
   - Fai doppio clic su "crea_eseguibile_exe.bat".
   - Lo script crea "dist\\PCCDesk_Outlook.exe" gia comprensivo dell'app locale.

3. COLLEGAMENTO UNA TANTUM A MICROSOFT OUTLOOK:
   - Apri Microsoft Outlook Desktop sul tuo PC.
   - Avvia "PCCDesk_Outlook.exe" (o "avvia_app_windows.bat").
   - SOLO la prima volta apparira una piccola finestra per confermare il tuo
     account Outlook aziendale e attivare "Resta sempre collegato all'avvio di
     Windows".
   - Dopo la conferma:
     * Il programma apre subito l'interfaccia completa PCC Desk in LOCALE su
       http://127.0.0.1:5678 senza dipendere da internet o sessioni cloud!
     * Il connettore Outlook resta attivo vicino all'orologio di Windows.
     * Con tasto destro sull'icona vicino all'orologio puoi riaprire PCC Desk,
       cambiare account Outlook o uscire in qualsiasi momento.
`);
};
