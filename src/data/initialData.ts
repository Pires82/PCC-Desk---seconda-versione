import { Order, EmailTemplate, AutomationRule, EmailLog } from '../types';

export const INITIAL_ORDERS: Order[] = [];

export const INITIAL_TEMPLATES: EmailTemplate[] = [];

export const INITIAL_RULES: AutomationRule[] = [];

export const INITIAL_LOGS: EmailLog[] = [];

export const SUGGESTED_DEFAULT_TEMPLATES: EmailTemplate[] = [
  {
    id: 'TPL-001',
    nome: 'Sollecito Invio Materiale Mancante (Dinamico)',
    descrizione: 'Richiede automaticamente SOLO i dati ancora mancanti (Password, Non pagate al trimestre, 003 con date esatte), escludendo ciò che è già arrivato o "Fare senza".',
    categoria: 'Sollecito materiale (mancante)',
    dataModifica: '2026-11-16',
    oggetto: 'SOLLECITO MATERIALE: Servizio allineamento {{anni_allineare}} - Situazione al {{data_situazione}} - {{nome_comune}}',
    corpo: `Alla cortese attenzione di: {{referenti}}
Ente: {{nome_comune}}

Gentili Referenti,
con riferimento al servizio di allineamento delle banche dati per il {{nome_comune}} relativo alle annualità {{anni_allineare}} (Lavorazione: {{trimestre}} - situazione al {{data_non_pagate}}), vi segnaliamo che risultano ancora da trasmettere i seguenti dati:

DOCUMENTAZIONE RICHIESTA:
{{richiesta_materiale_mancante}}

Riepilogo attuale stato materiali:
{{materiale_inviato}}

Gestionale di riferimento: {{gestionale}}
Servizio correzione scadenze: {{anni_scadenze}}

Vi preghiamo cortesemente di provvedere all'invio dei file mancanti rispondendo a questa mail.

Cordiali saluti,
Ufficio Tecnico & Servizi
Data comunicazione: {{data_odierna}}`
  },
  {
    id: 'TPL-002',
    nome: 'Attivazione e Avvio del Servizio (Date Dinamiche)',
    descrizione: 'Comunicazione di avvio che richiede sempre la Password, le Non pagate alla data fotografia e il Flusso 003 con intervallo calcolato su trimestre/step precedente/arretrati (>=2019).',
    categoria: 'Avvio',
    dataModifica: '2026-11-16',
    oggetto: 'AVVIO SERVIZIO: Attivazione allineamento {{anni_allineare}} al {{data_non_pagate}} - {{nome_comune}}',
    corpo: `Alla cortese attenzione di: {{referenti}}
Ente: {{nome_comune}}

Gentili Referenti,
siamo lieti di comunicarvi l'avvio del servizio per {{nome_comune}} relativo all'allineamento delle annualità {{anni_allineare}} e scadenze ({{anni_scadenze}}) con fotografia della situazione al {{data_non_pagate}} ({{trimestre}}).

Per procedere con l'elaborazione vi chiediamo gentilmente di trasmetterci:
{{richiesta_materiale_avvio}}

Riepilogo Credenziali / Accesso portale:
- Tipologia: {{tipo_credenziali}}
- Username / Login: {{nome_utente}}
- Recapiti associati: {{telefoni}} | {{emails}}

Restiamo a vostra completa disposizione per supportarvi in tutte le fasi del servizio.

Cordiali saluti,
Supporto Clienti & Attivazioni PCC Desk`
  },
  {
    id: 'TPL-003',
    nome: 'Sollecito Materiale Iniziale (Avvio)',
    descrizione: 'Primo sollecito contestuale alla fase di avvio con richiesta dinamica di Password, Non pagate al trimestre e Flusso 003.',
    categoria: 'Sollecito materiale (avvio)',
    dataModifica: '2026-11-16',
    oggetto: 'AVVIO LAVORAZIONI // Richiesta materiale per {{nome_comune}} - Situazione al {{data_non_pagate}}',
    corpo: `Gentili {{referenti}} di {{nome_comune}},
in vista dell'avvio delle attività di allineamento banche dati per le annualità {{anni_allineare}} (situazione contabile al {{data_non_pagate}}), vi chiediamo cortesemente di trasmetterci la seguente documentazione:

MATERIALE RICHIESTO:
{{richiesta_materiale_avvio}}

Gestionale ente: {{gestionale}}
Contatti registrati: {{emails}} / {{telefoni}}

In attesa di un vostro gentile riscontro, restiamo a disposizione.
Cordiali saluti.`
  },
  {
    id: 'TPL-004',
    nome: 'Sollecito Materiale (Solo Flusso 003 / Senza Mandati)',
    descrizione: 'Sollecito mirato per il tracciato 003 con intervallo date pagamenti calcolato automaticamente.',
    categoria: 'Sollecito materiale (senza mandati)',
    dataModifica: '2026-11-16',
    oggetto: 'INTEGRAZIONE DATI: Flusso 003 ({{periodo_003}}) per {{nome_comune}}',
    corpo: `Alla c.a. di {{referenti}} - {{nome_comune}},
in merito alle verifiche contabili per l'allineamento {{anni_allineare}} al {{data_non_pagate}}, vi chiediamo l'invio del Flusso 003 con i pagamenti effettuati {{periodo_003}}.
{{nota_arretrati_pre_2019}}

Dettaglio materiale attuale:
{{materiale_inviato}}

Qualora l'ente desideri procedere senza mandati ("Fare senza"), vi preghiamo di darcene formale conferma via email.

Distinti saluti,
Ufficio Supporto Enti`
  },
  {
    id: 'TPL-005',
    nome: 'Comunicazione Debito / Allineamento',
    descrizione: 'Comunicazione riepilogativa sulle posizioni debitorie emerse dall\'allineamento.',
    categoria: 'Comunicazione debito',
    dataModifica: '2026-10-28',
    oggetto: 'COMUNICAZIONE DEBITO / ALLINEAMENTO MEF: Situazione al {{data_situazione}} - {{nome_comune}}',
    corpo: `Gentili {{referenti}} di {{nome_comune}},
vi trasmettiamo l'aggiornamento relativo alla riconciliazione del debito commerciale MEF / PCC per il periodo {{anni_allineare}} alla data di fotografia del {{data_situazione}}.

Note e dettagli operativi:
{{note}}

Restiamo a disposizione per concordare le rettifiche necessarie sul gestionale {{gestionale}}.
Cordiali saluti.`
  },
  {
    id: 'TPL-006',
    nome: 'Avviso Scadenza Lavorazione Trimestrale',
    descrizione: 'Avviso di imminente scadenza del termine di lavorazione per la fotografia al trimestre.',
    categoria: 'Scadenza',
    dataModifica: '2026-10-29',
    oggetto: 'PROSSIMA SCADENZA: Chiusura lavorazione {{trimestre}} al {{data_situazione}} - {{nome_comune}}',
    corpo: `Alla cortese attenzione di {{referenti}} - {{nome_comune}},
vi ricordiamo la chiusura imminente della sessione di lavorazione per la situazione al {{data_situazione}} (anni {{anni_allineare}}).

Stato avanzamento:
- Servizio Scadenze: {{anni_scadenze}}
- Materiale residuo mancante:
{{richiesta_materiale_mancante}}

Distinti saluti,
Coordinamento Servizi`
  }
];

export const SUGGESTED_DEFAULT_RULES: AutomationRule[] = [
  {
    id: 'RUL-001',
    nome: 'Sollecito Dinamico Materiale Mancante',
    descrizione: 'Genera bozze dinamiche chiedendo SOLO i dati ancora mancanti (Non pagate al trimestre, 003 con date esatte, Password).',
    templateId: 'TPL-001',
    tipoTrigger: 'materiale_non_inviato',
    attiva: false,
    oraRicorrente: '09:30',
    soloMaterialeNonInviato: true,
    condizioneMateriale: 'qualsiasi_mancante',
    filtroStato: 'In attesa materiale',
    totaleInvii: 0
  },
  {
    id: 'RUL-002',
    nome: 'Sollecito Mirato Solo Flusso 003 Mancante',
    descrizione: 'Scatta solo per i comuni che hanno già inviato le Non Pagate ma a cui manca ancora il Flusso 003.',
    templateId: 'TPL-004',
    tipoTrigger: 'materiale_non_inviato',
    attiva: false,
    soloMaterialeNonInviato: true,
    condizioneMateriale: 'manca_solo_003',
    filtroStato: 'Tutti',
    totaleInvii: 0
  },
  {
    id: 'RUL-003',
    nome: 'Mail di Attivazione e Richiesta Dati Iniziale',
    descrizione: 'Prepara la mail di avvio per gli enti ancora da attivare inserendo Password + Non Pagate + 003 con date automatiche.',
    templateId: 'TPL-002',
    tipoTrigger: 'data_fissa',
    attiva: false,
    soloMaterialeNonInviato: false,
    condizioneMateriale: 'attivazione_da_inviare',
    filtroStato: 'Tutti',
    totaleInvii: 0
  }
];
