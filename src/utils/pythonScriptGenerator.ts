import { Order, EmailTemplate, AutomationRule, PlaceholderDefinition } from '../types';

export const generatePythonAppCode = (
  orders: Order[],
  templates: EmailTemplate[],
  rules: AutomationRule[],
  outlookSenderEmail: string = '',
  placeholders: PlaceholderDefinition[] = []
): string => {
  const jsonOrders = JSON.stringify(orders, null, 2);
  const jsonTemplates = JSON.stringify(templates, null, 2);
  const jsonRules = JSON.stringify(rules, null, 2);
  const jsonPlaceholders = JSON.stringify(placeholders, null, 2);
  const targetSenderLiteral = JSON.stringify(outlookSenderEmail.trim());

  return `"""
================================================================================
PCC Desk - Engine Windows di Automazione & Ponte Locale per Microsoft Outlook
Developed by Andrea Piredda
================================================================================
Questo programma Python dialoga nativamente con il software Microsoft Outlook
installato sul tuo PC Windows tramite COM (pywin32).
Funzionalità principali:
- Scelta esatta tra 2 o più account configurati in Outlook (SendUsingAccount)
- Motore dinamico date identico al gestionale web:
  * Non pagate al 31/03, 30/06, 30/09, 31/12
  * Flusso 003 dal 01/01 oppure trimestre successivo se Fatto Step Prec. = Sì
  * Arretrati pre-2019: 003 parte dal 01/01/2019 con esenzione anni precedenti
  * Segnalibri {{richiesta_materiale_avvio}} e {{richiesta_materiale_mancante}}
- Preserva formattazione HTML originale (Arial 10pt, grassetto, sottolineato)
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

DATA_FILE = "dati_gestionale.json"
TEMPLATES_DIR = "templates"
LOG_FILE = "registro_invii.log"
BRIDGE_HOST = "127.0.0.1"
BRIDGE_PORT = 5678
TARGET_OUTLOOK_SENDER = ${targetSenderLiteral}

DEFAULT_ORDERS = ${jsonOrders}

DEFAULT_TEMPLATES = ${jsonTemplates}

DEFAULT_RULES = ${jsonRules}

DEFAULT_PLACEHOLDERS = ${jsonPlaceholders}

DATA_LOCK = threading.Lock()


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
                return data
        except Exception as e:
            print(f"Errore caricamento {DATA_FILE}: {e}")
            return {
                "orders": DEFAULT_ORDERS,
                "templates": DEFAULT_TEMPLATES,
                "rules": DEFAULT_RULES,
                "placeholders": DEFAULT_PLACEHOLDERS,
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

    refs = order.get("referenti") or []
    ref_names = ", ".join([r.get("nome", "") + (f" ({r.get('ruolo')})" if r.get("ruolo") else "") for r in refs if r.get("nome")]) or "Referente"
    primary_ref = refs[0].get("nome") if refs else "Gentile Referente"

    emails = order.get("emails") or []
    email_str = ", ".join(emails) if emails else ""
    primary_email = emails[0] if emails else ""

    tels = order.get("telefoni") or []
    tel_items = []
    for t in tels:
        if isinstance(t, dict):
            num = t.get("numero", "")
            inte = t.get("intestatario", "")
            tel_items.append(f"{num} ({inte})" if inte else num)
        else:
            tel_items.append(str(t))
    tel_str = ", ".join(tel_items) if tel_items else ""
    primary_tel = tel_items[0] if tel_items else ""

    trimestre_labels = {
        "T1_APRILE": f"1° Trimestre (al 31/03/{anno})",
        "T2_LUGLIO": f"2° Trimestre (al 30/06/{anno})",
        "T3_OTTOBRE": f"3° Trimestre (al 30/09/{anno})",
        "T4_GENNAIO": f"4° Trimestre (al 31/12/{anno})",
    }
    trimestre_label = trimestre_labels.get(trim, trim)

    return {
        "nomeComune": clean_comune_name(order.get("nomeComune", "")),
        "anniAllineare": str(order.get("anniAllineare", "")),
        "anniScadenze": str(order.get("anniScadenze") or "Non acquistato"),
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
        "referente": primary_ref,
        "referenti": ref_names,
        "email": primary_email,
        "emails": email_str,
        "telefono": primary_tel,
        "telefoni": tel_str,
        "materialeInviato": mat_summary,
        "materialeMancanteElenco": mancanti_str,
        "dataOraAttivazione": format_date_it(order.get("dataOraAttivazione")) if order.get("dataOraAttivazione") else "Non ancora inviata",
        "dataOraReport": str(order.get("dataOraReport") or ""),
        "dataFattura": str(order.get("dataFattura") or ""),
        "dataScadenza": scadenza,
        "dataOdierna": today_str,
        "stato": str(order.get("stato", "")),
        "note": str(order.get("note") or ""),
    }


def replace_placeholders(text, order, placeholders=None, as_html=False):
    if not text:
        return ""
    fv = build_field_values_map(order)

    def fmt_val(v):
        if not as_html:
            return str(v)
        return html_lib.escape(str(v)).replace("\\r\\n", "<br>").replace("\\n", "<br>")

    res = str(text)

    if placeholders:
        for ph in placeholders:
            tag = ph.get("tag")
            if not tag:
                continue
            src = ph.get("sourceField")
            if src and src != "custom":
                val = fv.get(src, ph.get("customValue") or "")
            else:
                val = ph.get("customValue") or ""
            res = re.sub(re.escape(tag), fmt_val(val), res, flags=re.IGNORECASE)

    builtin = {
        "{{nome_comune}}": fv["nomeComune"],
        "{{anni_allineare}}": fv["anniAllineare"],
        "{{anni_scadenze}}": fv["anniScadenze"],
        "{{data_situazione}}": fv["dataSituazione"],
        "{{data_fotografia}}": fv["dataSituazione"],
        "{{data_non_pagate}}": fv["dataNonPagate"],
        "{{data_003_da}}": fv["data003Da"],
        "{{data_003_a}}": fv["data003A"],
        "{{periodo_003}}": fv["periodo003"],
        "{{anni_arretrati}}": fv["anniArretrati"],
        "{{nota_arretrati_pre_2019}}": fv["notaArretratiPre2019"],
        "{{richiesta_materiale_avvio}}": fv["richiestaMaterialeAvvio"],
        "{{richiesta_materiale_mancante}}": fv["richiestaMaterialeMancante"],
        "{{gestionale}}": fv["gestionale"],
        "{{anno_competenza}}": fv["annoCompetenza"],
        "{{trimestre}}": fv["trimestre"],
        "{{nome_utente}}": fv["nomeUtente"],
        "{{password}}": fv["password"],
        "{{tipo_credenziali}}": fv["tipoCredenziali"],
        "{{referente}}": fv["referente"],
        "{{referenti}}": fv["referenti"],
        "{{email}}": fv["email"],
        "{{emails}}": fv["emails"],
        "{{telefono}}": fv["telefono"],
        "{{telefoni}}": fv["telefoni"],
        "{{materiale_inviato}}": fv["materialeInviato"],
        "{{materiale_mancante_elenco}}": fv["materialeMancanteElenco"],
        "{{data_ora_attivazione}}": fv["dataOraAttivazione"],
        "{{data_ora_report}}": fv["dataOraReport"],
        "{{data_fattura}}": fv["dataFattura"],
        "{{data_scadenza}}": fv["dataScadenza"],
        "{{data_odierna}}": fv["dataOdierna"],
        "{{stato}}": fv["stato"],
        "{{note}}": fv["note"],
    }
    for k, v in builtin.items():
        res = re.sub(re.escape(k), fmt_val(v), res, flags=re.IGNORECASE)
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


def evaluate_rule_for_order(rule, order, dispatched_keys=None, ignore_schedule=False):
    if not rule.get("attiva"):
        return False, "Regola in pausa"
    if (
        order.get("rigaStato") in ("Completato", "Annullato")
        or order.get("rigaCompletata")
        or order.get("rigaAnnullata")
        or order.get("finito") == "Sì"
    ):
        return False, "Ordine chiuso"

    emails = order.get("emails") or []
    if not emails:
        return False, "Nessun indirizzo email"

    if rule.get("annoCompetenza") and order.get("annoCompetenza") != rule.get("annoCompetenza"):
        return False, "Anno diverso"
    if rule.get("trimestre") and order.get("trimestre") != rule.get("trimestre"):
        return False, "Trimestre diverso"
    if rule.get("filtroStato") and rule.get("filtroStato") != "Tutti" and order.get("stato") != rule.get("filtroStato"):
        return False, "Stato diverso"

    key = f"{rule.get('id')}::{order.get('id')}"
    if dispatched_keys and key in dispatched_keys:
        return False, "Già eseguita"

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
            w = days_since(order.get("dataOraAttivazione"))
            if w is None or int(order.get("stepSequenzaCompletato") or 1) >= 2 or w < offset:
                return False, "Attesa Step 2"
            return True, f"Step 2 Sollecito ({w}gg dopo attivazione)"
        if seq_step >= 3:
            wf = order.get("ultimoSollecitoAt") or order.get("dataOraAttivazione")
            d_el = days_since(wf)
            if int(order.get("stepSequenzaCompletato") or 0) != 2 or d_el is None or d_el < offset:
                return False, "Attesa Step 3"
            return True, f"Step 3 Sollecito mirato ({d_el}gg)"

    if not matches_material_condition(order, rule.get("condizioneMateriale"), rule.get("soloMaterialeNonInviato", True)):
        return False, "Condizione materiale non soddisfatta"

    t_type = rule.get("tipoTrigger")
    if t_type == "giorni_dopo_attivazione":
        thr = max(0, int(rule.get("giorniOffset") or 7))
        w = days_since(order.get("dataOraAttivazione"))
        if w is None or w < thr:
            return False, "Soglia giorni post-attivazione non raggiunta"
        return True, f"Attivazione da {w}gg con dati mancanti"

    if t_type == "export_in_elaborazione_fermo":
        thr = max(1, int(rule.get("giorniOffset") or 5))
        mat = order.get("materiale") or {}
        if mat.get("exportRicevuto") != "In elaborazione":
            return False, "Export non in elaborazione"
        sd = days_since(mat.get("exportData")) or 0
        if sd < thr:
            return False, "Export sotto soglia"
        return True, f"Export fermo da {sd}gg"

    if t_type == "data_fissa" and rule.get("dataOraProgrammata") and not ignore_schedule:
        target_dt = parse_italian_date(rule.get("dataOraProgrammata"))
        if target_dt and datetime.datetime.now() < target_dt:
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
            self._send_cors(200)
            self.wfile.write(json.dumps({
                "ok": True,
                "outlookAvailable": OUTLOOK_AVAILABLE,
                "accounts": accounts,
                "version": "2.0"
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
                sender = str(payload.get("senderEmail") or TARGET_OUTLOOK_SENDER or "").strip()
                if not to:
                    raise ValueError("Destinatario mancante")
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
        super().__init__()
        self.title("PCC Desk - Automazione Programma Outlook & Scheduler")
        self.geometry("1200x740")
        self.minsize(960, 620)

        self.data = load_data()
        self.orders = self.data.get("orders", [])
        self.templates = self.data.get("templates", [])
        self.rules = self.data.get("rules", [])
        self.placeholders = self.data.get("placeholders", DEFAULT_PLACEHOLDERS)
        self.dispatched_keys = set(self.data.get("dispatchedKeys", []))
        self.scheduler_enabled = tk.BooleanVar(value=True)
        self.sender_var = tk.StringVar(value=TARGET_OUTLOOK_SENDER)

        self.bridge_server = start_local_bridge()
        self.setup_ui()
        self.refresh_table()
        self.refresh_accounts_dropdown()
        threading.Thread(target=self.scheduler_loop, daemon=True).start()

    def setup_ui(self):
        header = tk.Frame(self, bg="#0f172a", height=64)
        header.pack(fill=tk.X, side=tk.TOP)

        tk.Label(
            header,
            text="PCC Desk // Motore Programma Outlook Windows",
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

        sender_bar = tk.Frame(self, bg="#eff6ff", pady=8, padx=14)
        sender_bar.pack(fill=tk.X)
        tk.Label(sender_bar, text="Account Mittente in Outlook:", font=("Segoe UI", 9, "bold"), bg="#eff6ff", fg="#1e3a8a").pack(side=tk.LEFT)
        self.sender_combo = ttk.Combobox(sender_bar, textvariable=self.sender_var, width=38)
        self.sender_combo.pack(side=tk.LEFT, padx=8)
        tk.Button(sender_bar, text="Rileva Account da Outlook", command=self.refresh_accounts_dropdown, bg="#ffffff").pack(side=tk.LEFT, padx=4)
        tk.Checkbutton(sender_bar, text="Scheduler Automatico Attivo (controllo ogni 30s per date come 01/01/2027)", variable=self.scheduler_enabled, bg="#eff6ff", font=("Segoe UI", 9)).pack(side=tk.RIGHT)

        self.notebook = ttk.Notebook(self)
        self.notebook.pack(fill=tk.BOTH, expand=True, padx=10, pady=8)

        self.tab_orders = tk.Frame(self.notebook, bg="#f8fafc")
        self.tab_templates = tk.Frame(self.notebook, bg="#f8fafc")
        self.tab_automation = tk.Frame(self.notebook, bg="#f8fafc")

        self.notebook.add(self.tab_orders, text=" Ordini ")
        self.notebook.add(self.tab_templates, text=" Modelli & Segnalibri ")
        self.notebook.add(self.tab_automation, text=" Automazione & Scheduler ")

        self.build_orders_tab()
        self.build_templates_tab()
        self.build_automation_tab()

    def refresh_accounts_dropdown(self):
        accs = list_outlook_accounts()
        if accs:
            self.sender_combo["values"] = accs
            if not self.sender_var.get().strip():
                self.sender_var.set(accs[0])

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
        tk.Label(panel, text="Regole Massivo & Scheduler Date Programmate (tutti i Comuni)", font=("Segoe UI", 11, "bold"), bg="#f8fafc").pack(anchor=tk.W)

        btns = tk.Frame(panel, bg="#f8fafc", pady=8)
        btns.pack(fill=tk.X)
        tk.Button(btns, text="Esegui Regole Adesso (Crea Bozze in Outlook)", bg="#2563eb", fg="white", font=("Segoe UI", 9, "bold"), padx=10, pady=5, command=lambda: self.execute_all_rules(mode="draft", ignore_schedule=True)).pack(side=tk.LEFT, padx=4)
        tk.Button(btns, text="Esegui Regole Adesso (Invia con Outlook)", bg="#059669", fg="white", font=("Segoe UI", 9, "bold"), padx=10, pady=5, command=lambda: self.execute_all_rules(mode="send", ignore_schedule=True)).pack(side=tk.LEFT, padx=4)

        self.log_text = tk.Text(panel, font=("Consolas", 9), bg="#0f172a", fg="#38bdf8", height=18)
        self.log_text.pack(fill=tk.BOTH, expand=True, pady=8)
        self.log_gui(f"Caricati {len(self.orders)} Comuni e {len(self.rules)} regole di automazione.")

    def log_gui(self, message):
        ts = datetime.datetime.now().strftime("%H:%M:%S")
        try:
            self.log_text.insert(tk.END, f"[{ts}] {message}\\n")
            self.log_text.see(tk.END)
        except Exception:
            pass
        log_event(message)

    def execute_all_rules(self, mode=None, ignore_schedule=False, silent=False):
        if not OUTLOOK_AVAILABLE:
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
                ok, reason = evaluate_rule_for_order(rule, o, self.dispatched_keys, ignore_schedule=ignore_schedule)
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
                    key = f"{rule.get('id')}::{o.get('id')}"
                    self.dispatched_keys.add(key)
                    now_it = datetime.datetime.now().strftime("%d/%m/%Y %H:%M")
                    if rule.get("condizioneMateriale") == "attivazione_da_inviare" or rule.get("sequenzaStep") == 1:
                        if not o.get("dataOraAttivazione"):
                            o["dataOraAttivazione"] = now_it
                    self.log_gui(f"[{rule.get('nome')}] {clean_comune_name(o.get('nomeComune'))} -> {status_msg} ({reason})")
                    count += 1
                except Exception as e:
                    self.log_gui(f"ERRORE {clean_comune_name(o.get('nomeComune'))}: {e}")

        if count > 0:
            self.data["orders"] = self.orders
            self.data["dispatchedKeys"] = list(self.dispatched_keys)
            save_data(self.data)
            self.after(0, self.refresh_table)

        if not silent:
            messagebox.showinfo("Automazione Completata", f"Elaborate {count} email tramite Microsoft Outlook Desktop.")
        return count

    def scheduler_loop(self):
        while True:
            time.sleep(30)
            if self.scheduler_enabled.get() and OUTLOOK_AVAILABLE:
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
        dlg.geometry("520x340")
        email_str = "; ".join(order.get("emails") or [])
        tk.Label(dlg, text=f"Destinatario: {email_str}", font=("Segoe UI", 9, "bold")).pack(anchor=tk.W, padx=15, pady=10)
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
            subj = replace_placeholders(chosen.get("oggetto", ""), order, self.placeholders, as_html=False)
            body = replace_placeholders(chosen.get("corpo", ""), order, self.placeholders, as_html=False)
            raw_html = chosen.get("corpoHtml")
            bhtml = replace_placeholders(raw_html, order, self.placeholders, as_html=True) if raw_html else None
            res, _ = send_via_outlook(email_str, subj, body, mode=mode_var.get(), sender_email=self.sender_var.get(), body_html=bhtml)
            messagebox.showinfo("Fatto", res)
            dlg.destroy()

        tk.Button(dlg, text="Esegui su Outlook", bg="#2563eb", fg="white", font=("Segoe UI", 10, "bold"), command=go).pack(pady=16)

    def reload_from_disk(self):
        self.data = load_data()
        self.orders = self.data.get("orders", [])
        self.templates = self.data.get("templates", [])
        self.rules = self.data.get("rules", [])
        self.placeholders = self.data.get("placeholders", DEFAULT_PLACEHOLDERS)
        self.dispatched_keys = set(self.data.get("dispatchedKeys", []))
        self.refresh_table()
        messagebox.showinfo("Ricaricato", "File dati_gestionale.json sincronizzato!")


if __name__ == "__main__":
    init_environment()
    app = PCCDeskGUI()
    app.mainloop()
`;
};

export const generateBatRunner = (): string => {
  return `@echo off
chcp 65001 > nul
title PCC Desk - Automazione Programma Outlook Windows

echo ==============================================================================
echo  PCC Desk: Avvio Scheduler & Ponte Outlook Desktop (Windows)
echo  Developed by Andrea Piredda
echo ==============================================================================
echo.

python --version >nul 2>&1
if %errorlevel% neq 0 (
    echo [ERRORE] Python non risulta installato o nel PATH.
    echo Scarica Python da https://www.python.org/downloads/ con "Add Python to PATH".
    pause
    exit /b
)

echo [1/2] Verifica dipendenze (pywin32)...
pip install -r requirements.txt --quiet

echo [2/2] Avvio finestra PCC Desk + Ponte locale Outlook (http://127.0.0.1:5678)...
python outlook_gestionale_app.py

if %errorlevel% neq 0 (
    echo.
    echo [ATTENZIONE] Chiusura con errore.
    pause
)
`;
};

export const generateRequirementsTxt = (): string => {
  return `# Dipendenze per PCC Desk Windows Outlook Desktop Automation
pywin32>=306
`;
};

export const generateReadmeTxt = (): string => {
  return `================================================================================
PCC Desk - AUTOMAZIONE CON IL PROGRAMMA MICROSOFT OUTLOOK (PC WINDOWS)
Developed by Andrea Piredda
================================================================================

1. COME COLLEGARE IL PROGRAMMA OUTLOOK AL TUO GESTIONALE:
   - Metti nella stessa cartella: outlook_gestionale_app.py, avvia_app_windows.bat,
     requirements.txt e dati_gestionale.json.
   - Apri Microsoft Outlook sul PC e fai doppio clic su "avvia_app_windows.bat".
   - Appena l'app Windows è aperta, si attiva anche il Ponte Locale su
     http://127.0.0.1:5678: potrai inviare o salvare bozze direttamente nel tuo
     programma Outlook cliccando dai pulsanti nel browser!

2. SE USI 2 INDIRIZZI DIVERSI IN OUTLOOK:
   - Seleziona l'indirizzo mittente esatto dal menu a tendina in cima all'app Python
     oppure nel campo "Account Mittente Outlook" della sezione Automazione.
   - Verrà usato SendUsingAccount per spedire esclusivamente da quella casella.

3. AUTOMAZIONE A DATA PROGRAMMATA (es. 01/01/2027 per tutti i Comuni):
   - Quando lo scheduler è attivo, controlla ogni 30 secondi le regole configurate
     (es. Data Fissa 01/01/2027 09:00) e prepara/invia automaticamente la mail
     personalizzata a TUTTI i Comuni calcolando Non pagate, 003 e arrotondamenti
     pre-2019 in totale autonomia.
`;
};
