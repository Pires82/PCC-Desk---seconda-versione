import { Order, EmailTemplate, AutomationRule, EmailLog } from '../types';

export const INITIAL_ORDERS: Order[] = [
  {
    id: 'ORD-002',
    nomeComune: 'Cernusco sul Naviglio',
    anniAllineare: '2026 - 2027',
    anniScadenze: '2026 - 2027',
    annoCompetenza: 2026,
    trimestre: 'T1_APRILE',
    servizioScadenze: {
      acquistato: 'Sì',
      completato: 'No',
    },
    credenziali: {
      tipo: 'SPID',
      nomeUtente: 'cernusco_spid_adm',
      password: 'Naviglio*2026#Spid',
      spidProvider: 'Poste Italiane',
      spidTelefonoOtp: '335 9876543',
      spidNote: 'Accesso SPID Livello 2 con App BancoPosta',
    },
    referenti: [
      { id: 'ref-1', nome: 'Rag. Marco Fontana', ruolo: 'Istruttore Direttivo' },
    ],
    emails: ['servizi.finanziari@comune.cernuscosulnaviglio.mi.it', 'marco.fontana@comune.cernusco.it'],
    telefoni: [
      { id: 'tel-1', numero: '02 9278234', intestatario: 'Ufficio Ragioneria' },
      { id: 'tel-2', numero: '335 9876543', intestatario: 'Rag. Marco Fontana (OTP)' },
    ],
    materiale: {
      nonPagate: 'Fare senza',
      flusso003: 'No',
      passwordRicevuta: 'No',
      exportRicevuto: 'No',
    },
    dataOraAttivazione: '',
    fattoStepPrecedente: 'No',
    dataOraReport: '',
    dataFattura: '',
    haArretrati: false,
    finito: 'No',
    gestionale: 'Halley',
    note: 'Per le non pagate il comune ha concordato di procedere con fare senza.',
    rigaStato: 'InCorso',
    rigaCompletata: false,
    rigaAnnullata: false,
    rigaInAttesaOrdine: false,
    dataInserimento: '2026-10-20',
    stato: 'In attesa materiale',
  },
  {
    id: 'ORD-003',
    nomeComune: 'Desio',
    anniAllineare: '2026 - 2028',
    anniScadenze: '2026 - 2028',
    annoCompetenza: 2026,
    trimestre: 'T1_APRILE',
    servizioScadenze: {
      acquistato: 'Sì',
      completato: 'Sì',
    },
    credenziali: {
      tipo: 'SPID',
      nomeUtente: 'desio_entrate_admin',
      password: 'DesioPass!2026#',
      spidProvider: 'InfoCert',
      spidTelefonoOtp: '348 1122334',
    },
    referenti: [
      { id: 'ref-1', nome: 'Dott. Roberto Mariani', ruolo: 'Dirigente Area Economica' },
      { id: 'ref-2', nome: 'Dott.ssa Silvia Sala', ruolo: 'Funzionario Tributi' },
    ],
    emails: ['ufficio.entrate@comune.desio.mb.it', 'silvia.sala@comune.desio.mb.it'],
    telefoni: [
      { id: 'tel-1', numero: '0362 3921', intestatario: 'Centralino Entrate' },
      { id: 'tel-2', numero: '0362 392215', intestatario: 'Dott.ssa Silvia Sala' },
    ],
    materiale: {
      nonPagate: 'Sì',
      flusso003: 'Sì',
      passwordRicevuta: 'Sì',
      exportRicevuto: 'Sì',
    },
    dataOraAttivazione: '24/10/2026 10:30',
    fattoStepPrecedente: 'Sì',
    dataOraReport: '28/10/2026 16:45',
    dataFattura: '',
    haArretrati: false,
    finito: 'Sì',
    gestionale: 'Maggioli',
    note: 'Tutto il materiale pervenuto regolarmente. Servizio allineato e concluso per T1.',
    rigaStato: 'Completato',
    rigaCompletata: true,
    rigaAnnullata: false,
    rigaInAttesaOrdine: false,
    dataInserimento: '2026-10-01',
    stato: 'Completato',
  },
  {
    id: 'ORD-004',
    nomeComune: 'Legnano',
    anniAllineare: '2026 - 2029',
    anniScadenze: '2026 - 2029',
    annoCompetenza: 2026,
    trimestre: 'T1_APRILE',
    servizioScadenze: {
      acquistato: 'Sì',
      completato: 'No',
    },
    credenziali: {
      tipo: 'SPID',
      nomeUtente: 'legnano_servizio',
      password: 'Legnano*Omnia#99',
      spidProvider: 'Aruba ID',
      spidTelefonoOtp: '340 5566778',
    },
    referenti: [
      { id: 'ref-1', nome: 'Ing. Elena Colombo', ruolo: 'Settore Tributi' },
      { id: 'ref-2', nome: 'Dott. Paolo Galli', ruolo: 'Ufficio Entrate' },
    ],
    emails: ['protocollo@comune.legnano.mi.it', 'tributi@comune.legnano.mi.it'],
    telefoni: [
      { id: 'tel-1', numero: '0331 471111', intestatario: 'Protocollo Generale' },
      { id: 'tel-2', numero: '0331 471203', intestatario: 'Ing. Colombo' },
    ],
    materiale: {
      nonPagate: 'No',
      flusso003: 'Fare senza',
      passwordRicevuta: 'Sì',
      exportRicevuto: 'No',
    },
    dataOraAttivazione: '',
    fattoStepPrecedente: 'No',
    dataOraReport: '',
    dataFattura: '12/10/2026',
    haArretrati: true,
    finito: 'No',
    gestionale: 'Civilia Open (Dedagroup)',
    note: 'Contratto pluriennale acquistato fino al 2029 compreso. Arretrati fattura anno 2025.',
    rigaStato: 'InCorso',
    rigaCompletata: false,
    rigaAnnullata: false,
    rigaInAttesaOrdine: false,
    dataInserimento: '2026-10-18',
    stato: 'In attesa materiale',
  },
  {
    id: 'ORD-005',
    nomeComune: 'Rho',
    anniAllineare: '2026 - 2027',
    anniScadenze: 'Non acquistato',
    annoCompetenza: 2026,
    trimestre: 'T1_APRILE',
    servizioScadenze: {
      acquistato: 'No',
      completato: 'No',
    },
    credenziali: {
      tipo: 'Standard',
      nomeUtente: 'rho_ragioneria',
      password: 'Rho#Service2026!',
    },
    referenti: [
      { id: 'ref-1', nome: 'Dott. Andrea Villa', ruolo: 'Capo Servizio Tributi' },
    ],
    emails: ['ragioneria@comune.rho.mi.it'],
    telefoni: [
      { id: 'tel-1', numero: '02 933321', intestatario: 'Dott. Andrea Villa' },
    ],
    materiale: {
      nonPagate: 'Sì',
      flusso003: 'Sì',
      passwordRicevuta: 'Sì',
      exportRicevuto: 'Sì',
    },
    dataOraAttivazione: '22/10/2026 14:15',
    fattoStepPrecedente: 'Sì',
    dataOraReport: '24/10/2026 11:20',
    dataFattura: '',
    haArretrati: false,
    finito: 'No',
    gestionale: 'Engineering',
    note: 'Database importato, avviata elaborazione allineamento tributi.',
    rigaStato: 'InAttesaOrdine',
    rigaCompletata: false,
    rigaAnnullata: false,
    rigaInAttesaOrdine: true,
    dataInserimento: '2026-09-28',
    stato: 'In attesa ordine',
  },
  {
    id: 'ORD-001',
    nomeComune: 'Sesto San Giovanni',
    anniAllineare: '2026 - 2028',
    anniScadenze: '2026 - 2028',
    annoCompetenza: 2026,
    trimestre: 'T1_APRILE',
    servizioScadenze: {
      acquistato: 'Sì',
      completato: 'No',
    },
    credenziali: {
      tipo: 'Standard',
      nomeUtente: 'sesto_tributi',
      password: 'Omnia#2026!Sesto',
    },
    referenti: [
      { id: 'ref-1', nome: 'Dott.ssa Laura Brambilla', ruolo: 'Responsabile Tributi' },
      { id: 'ref-2', nome: 'Rag. Giorgio Villa', ruolo: 'Referente IUC/IMU' },
    ],
    emails: ['tributi@comune.sestosg.net', 'ufficio.finanziario@comune.sestosg.net'],
    telefoni: [
      { id: 'tel-1', numero: '02 2496881', intestatario: 'Dott.ssa Brambilla' },
      { id: 'tel-2', numero: '02 2496885', intestatario: 'Rag. Giorgio Villa' },
    ],
    materiale: {
      nonPagate: 'No',
      flusso003: 'No',
      passwordRicevuta: 'Sì',
      exportRicevuto: 'No',
    },
    dataOraAttivazione: '',
    fattoStepPrecedente: 'No',
    dataOraReport: '',
    dataFattura: '',
    haArretrati: false,
    finito: 'No',
    gestionale: 'Kibernetes',
    note: 'In attesa dell\'estratto non pagate e del tracciato 003.',
    rigaStato: 'InCorso',
    rigaCompletata: false,
    rigaAnnullata: false,
    rigaInAttesaOrdine: false,
    dataInserimento: '2026-10-15',
    stato: 'In attesa materiale',
  },
];

export const INITIAL_TEMPLATES: EmailTemplate[] = [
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

export const INITIAL_RULES: AutomationRule[] = [
  {
    id: 'RUL-001',
    nome: 'Sollecito Dinamico Materiale Mancante',
    descrizione: 'Genera bozze dinamiche chiedendo SOLO i dati ancora mancanti (Non pagate al trimestre, 003 con date esatte, Password).',
    templateId: 'TPL-001',
    tipoTrigger: 'materiale_non_inviato',
    attiva: true,
    dataOraProgrammata: '2026-11-01T09:30',
    oraRicorrente: '09:30',
    soloMaterialeNonInviato: true,
    condizioneMateriale: 'qualsiasi_mancante',
    filtroStato: 'In attesa materiale',
    totaleInvii: 14
  },
  {
    id: 'RUL-002',
    nome: 'Sollecito Mirato Solo Flusso 003 Mancante',
    descrizione: 'Scatta solo per i comuni che hanno già inviato le Non Pagate ma a cui manca ancora il Flusso 003.',
    templateId: 'TPL-004',
    tipoTrigger: 'materiale_non_inviato',
    attiva: true,
    soloMaterialeNonInviato: true,
    condizioneMateriale: 'manca_solo_003',
    filtroStato: 'Tutti',
    totaleInvii: 5
  },
  {
    id: 'RUL-003',
    nome: 'Mail di Attivazione e Richiesta Dati Iniziale',
    descrizione: 'Prepara la mail di avvio per gli enti ancora da attivare inserendo Password + Non Pagate + 003 con date automatiche.',
    templateId: 'TPL-002',
    tipoTrigger: 'data_fissa',
    attiva: false,
    dataOraProgrammata: '2026-11-04T10:00',
    soloMaterialeNonInviato: false,
    condizioneMateriale: 'attivazione_da_inviare',
    filtroStato: 'Tutti',
    totaleInvii: 0
  }
];

export const INITIAL_LOGS: EmailLog[] = [
  {
    id: 'LOG-001',
    dataInvio: '2026-10-24T10:30:15',
    comune: 'Desio',
    email: 'ufficio.entrate@comune.desio.mb.it',
    oggetto: 'ATTIVAZIONE SERVIZIO: Avvio lavorazioni e credenziali - Desio',
    templateNome: 'Attivazione Servizio e Rilascio Credenziali',
    regolaNome: 'Attivazione Servizio',
    canale: 'Outlook Desktop (.eml)',
    stato: 'Successo',
    note: 'Inviata mail di attivazione per SPID InfoCert.'
  },
  {
    id: 'LOG-002',
    dataInvio: '2026-10-22T14:15:00',
    comune: 'Rho',
    email: 'ragioneria@comune.rho.mi.it',
    oggetto: 'ATTIVAZIONE SERVIZIO: Avvio lavorazioni e credenziali - Rho',
    templateNome: 'Attivazione Servizio e Rilascio Credenziali',
    regolaNome: 'Attivazione Servizio',
    canale: 'Outlook Desktop (.eml)',
    stato: 'Successo',
    note: 'Inviata mail di attivazione credenziali standard.'
  }
];
