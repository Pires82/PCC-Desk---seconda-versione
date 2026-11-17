import React, { useState, useMemo } from 'react';
import {
  BookOpen,
  Search,
  ArrowRight,
  Calendar,
  Table2,
  Mail,
  Zap,
  Shield,
  CheckCircle2,
  AlertTriangle,
  FileSpreadsheet,
  FolderSync,
  Image as ImageIcon,
  CalendarClock,
  BarChart3,
  Laptop,
  SlidersHorizontal,
} from 'lucide-react';
import { Trimestre, TRIMESTRI, StatoSemplice } from '../types';
import {
  calculateOrderEmailDates,
  buildDynamicActivationRequest,
  buildDynamicMissingRequest,
} from '../utils/emailRenderer';

import imgOrdini from '../assets/images/guide_ordini_workflow_1794821231834.jpg';
import imgDate from '../assets/images/guide_date_dinamiche_1794821234546.jpg';
import imgModelli from '../assets/images/guide_modelli_outlook_1794821233286.jpg';
import imgCloud from '../assets/images/guide_cloud_sicurezza_1794821234047.jpg';

export type GuideNavigateTarget =
  | 'ordini'
  | 'modelli'
  | 'automazione'
  | 'statistiche'
  | 'registro'
  | 'python';

interface GuideTabProps {
  onNavigateTab: (tab: GuideNavigateTarget) => void;
  onOpenDriveSync?: () => void;
  onOpenSecurityModal?: () => void;
  onOpenSetupWizard?: () => void;
}

interface GuideStep {
  titolo: string;
  dettaglio: string;
}

interface GuideSection {
  id: 'tutti' | 'setup' | 'ordini' | 'date' | 'modelli' | 'automazione' | 'outlook' | 'cloud';
  indice: string;
  categoria: string;
  tempoLettura: string;
  titolo: string;
  sottotitolo: string;
  immagine: string;
  altImmagine: string;
  didascalia: string;
  passi: GuideStep[];
  suggerimentoPratico: string;
  azioneLabel: string;
  onAzione: () => void;
}

const GuideFigure: React.FC<{
  src: string;
  alt: string;
  caption: string;
  aspectClass?: string;
}> = ({ src, alt, caption, aspectClass = 'aspect-[4/3]' }) => {
  const [hasError, setHasError] = useState(false);

  return (
    <figure className="bg-slate-50 border border-slate-200 rounded-xl overflow-hidden">
      <div className={`${aspectClass} w-full bg-slate-100 relative overflow-hidden`}>
        {hasError ? (
          <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-gradient-to-br from-slate-100 to-slate-200 text-slate-600">
            <ImageIcon className="w-8 h-8 text-slate-400 mb-2" />
            <span className="text-xs font-semibold text-slate-700">{alt}</span>
          </div>
        ) : (
          <img
            src={src}
            alt={alt}
            referrerPolicy="no-referrer"
            onError={() => setHasError(true)}
            className="w-full h-full object-cover"
          />
        )}
      </div>
      <figcaption className="px-4 py-2.5 text-xs text-slate-600 border-t border-slate-200 bg-white">
        {caption}
      </figcaption>
    </figure>
  );
};

export const GuideTab: React.FC<GuideTabProps> = ({
  onNavigateTab,
  onOpenDriveSync,
  onOpenSecurityModal,
  onOpenSetupWizard,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<GuideSection['id']>('tutti');
  const [searchQuery, setSearchQuery] = useState('');

  // Interactive Date Calculator Simulator inside Guide
  const [simAnno, setSimAnno] = useState<number>(2027);
  const [simTrimestre, setSimTrimestre] = useState<Trimestre>('T3_OTTOBRE');
  const [simAnniAllineare, setSimAnniAllineare] = useState<string>('2015 - 2027');
  const [simStepPrec, setSimStepPrec] = useState<StatoSemplice>('No');
  const [simNpOk, setSimNpOk] = useState<boolean>(false);

  const simDates = useMemo(
    () =>
      calculateOrderEmailDates({
        annoCompetenza: simAnno,
        trimestre: simTrimestre,
        anniAllineare: simAnniAllineare,
        fattoStepPrecedente: simStepPrec,
      }),
    [simAnno, simTrimestre, simAnniAllineare, simStepPrec]
  );

  const simActivationText = useMemo(
    () =>
      buildDynamicActivationRequest({
        annoCompetenza: simAnno,
        trimestre: simTrimestre,
        anniAllineare: simAnniAllineare,
        fattoStepPrecedente: simStepPrec,
        materiale: {
          nonPagate: simNpOk ? 'Sì' : 'No',
          flusso003: 'No',
          passwordRicevuta: 'No',
          exportRicevuto: '-',
        },
      }),
    [simAnno, simTrimestre, simAnniAllineare, simStepPrec, simNpOk]
  );

  const simMissingText = useMemo(
    () =>
      buildDynamicMissingRequest({
        annoCompetenza: simAnno,
        trimestre: simTrimestre,
        anniAllineare: simAnniAllineare,
        fattoStepPrecedente: simStepPrec,
        materiale: {
          nonPagate: simNpOk ? 'Sì' : 'No',
          flusso003: 'No',
          passwordRicevuta: 'No',
          exportRicevuto: '-',
        },
      }),
    [simAnno, simTrimestre, simAnniAllineare, simStepPrec, simNpOk]
  );

  const sections: GuideSection[] = [
    {
      id: 'setup',
      indice: '01',
      categoria: 'Primo Avvio & Procedura Guidata',
      tempoLettura: '3 min',
      titolo: 'Procedura Guidata Iniziale ("Configura"), Firebase Cloud & Doppio Account Casa/Ufficio',
      sottotitolo:
        'Al primo avvio (o cliccando "Configura" in alto in qualsiasi momento) imposti in 4 passaggi semplici il trimestre, il cloud Firebase collegato a birredda@gmail.com, l’eventuale seconda email di lavoro e la sola casella di posta Outlook aziendale.',
      immagine: imgCloud,
      altImmagine: 'Procedura guidata iniziale a 4 step e configurazione Firebase Casa/Ufficio in PCC Desk',
      didascalia:
        'Configurazione Guidata 4 Step: trimestre attivo, importazione Excel, verifica Firebase, condivisione Casa/Ufficio e email Outlook di lavoro.',
      passi: [
        {
          titolo: 'Step 1 — Scelta Trimestre e Dati Iniziali',
          dettaglio:
            'Scegli l’anno e il trimestre su cui iniziare a lavorare e decidi se caricare subito il tuo prospetto .xlsx con "Importa Excel", partire con un foglio vuoto o mantenere i Comuni di esempio.',
        },
        {
          titolo: 'Step 2 — Database Cloud Firebase (birredda@gmail.com)',
          dettaglio:
            'Verifica che il progetto Firebase sia collegato in tempo reale. I tuoi ordini, modelli, regole, segnalibri, cronologia invii e impostazioni Drive vengono salvati sul profilo principale amministratore (birredda@gmail.com). Se serve, dallo stesso passaggio puoi anche controllare o inserire una configurazione Firebase personalizzata.',
        },
        {
          titolo: 'Step 3 — Doppio Account Google sugli stessi dati + Email Outlook di Lavoro',
          dettaglio:
            'Inserisci il tuo secondo account Google (quello dell’ufficio) tra le "Email autorizzate": accedendo da casa con birredda@gmail.com o dall’ufficio con l’account di lavoro vedrai e modificherai gli stessi identici dati in tempo reale. Nel campo dedicato indichi invece l’unica email aziendale da usare per l’invio tramite Microsoft Outlook.',
        },
        {
          titolo: 'Step 4 — Password Facoltativa e Avvio Rapido',
          dettaglio:
            'Decidi se attivare una password all’apertura dell’app (con sblocco di emergenza sempre garantito a birredda@gmail.com) e concludi il wizard. Puoi riaprire "Configura" dalla barra in alto in qualunque momento.',
        },
      ],
      suggerimentoPratico:
        'La prima volta collega subito il tuo account birredda@gmail.com da "Configura" o dal tasto Cloud in alto così il database condiviso diventa subito attivo.',
      azioneLabel: onOpenSetupWizard ? 'Apri Configurazione Guidata' : 'Vai a Ordini',
      onAzione: () => (onOpenSetupWizard ? onOpenSetupWizard() : onNavigateTab('ordini')),
    },
    {
      id: 'ordini',
      indice: '02',
      categoria: 'Ordini, Filtri & Accesso MEF',
      tempoLettura: '4 min',
      titolo: 'Tabella Ordini, Filtri Rapidi Centrati, Semaforo Materiale, Login MEF/SPID & Excel',
      sottotitolo:
        'Gestisci tutti gli enti nella scheda "Ordini": 7 contatori cliccabili (Enti Foglio, Lavorabili, Mat. Mancante, Completati, In Lavorazione, In Attesa Ordine, Annullati), filtri per colonna Excel, semaforo delle 4 voci, Diario cronologico e accesso assistito MEF/SPID.',
      immagine: imgOrdini,
      altImmagine: 'Flusso di lavoro della tabella Ordini PCC Desk con contatori centrati, stati materiale e Excel',
      didascalia:
        'Tabella Ordini: 7 contatori-filtro centrati in alto, semaforo materiale (Verde/Giallo), stato lavorazione (W, P, ✓, ✕) e export Excel a colori.',
      passi: [
        {
          titolo: 'Anno Corrente, Archivio Storico & Selezione Multipla con Cestino',
          dettaglio:
            'In alto trovi l’anno corrente di lavorazione e accanto il menu "Archivio" con tutti gli anni precedenti. Puoi selezionare una o più righe (o tutte insieme dalla casella in intestazione) per spostarle nel Cestino: dal pulsante "Cestino" nella barra superiore puoi ripristinare singole voci, quelle selezionate o tutto nell’anno/trimestre originale, oppure eliminarle definitivamente.',
        },
        {
          titolo: 'Recupero Anagrafiche + Password su Nuovo Ordine',
          dettaglio:
            'Quando inserisci un nuovo ordine per un Ente già seguito anche anni addietro, dentro la scheda "Nuova Scheda Ente" trovi il riquadro "Recupera Anagrafiche + Password" (e il suggerimento automatico digitando il nome del Comune): con un clic ricarichi credenziali MEF/SPID, password, referenti, email, telefoni e gestionale dall’ultimo anno elaborato.',
        },
        {
          titolo: 'I 7 Riquadri Contatore / Filtro Rapido sopra la Tabella',
          dettaglio:
            'In alto trovi i 7 riquadri centrati e cliccabili: Enti Foglio, Lavorabili (materiale tutto pronto), Mat. Mancante, Completati, In Lavorazione, In Attesa Ordine e Annullati. Un clic su un riquadro filtra istantaneamente l’elenco.',
        },
        {
          titolo: 'Importazione/Esportazione Excel, Semaforo Materiale & Accesso MEF/SPID',
          dettaglio:
            'Con "Importa Excel" ed "Esporta Excel (.xlsx)" mantieni tutti i colori originali. Le 3 voci obbligatorie (Non pagate, 003, Password) governano il semaforo Verde/Giallo; accanto alle credenziali copi Username/Password (ottimizzato per Ditto) o apri l’Assistente Login MEF/SPID.',
        },
      ],
      suggerimentoPratico:
        'Se elimini una o più righe per errore, premi "Annulla (Ctrl+Z)" oppure apri il pulsante "Cestino" per ripristinarle esattamente nel trimestre e anno in cui si trovavano.',
      azioneLabel: 'Vai a Ordini',
      onAzione: () => onNavigateTab('ordini'),
    },
    {
      id: 'date',
      indice: '03',
      categoria: 'Date Dinamiche & Ribaltamento',
      tempoLettura: '4 min',
      titolo: 'Ribaltamento Trimestri/Anni e Calcolo Automatico Date 003 / Non Pagate',
      sottotitolo:
        'Il gestionale calcola in autonomia le date esatte da chiedere ai Comuni tra primo trimestre, ordini inseriti a metà anno e arretrati pluriennali ante-2019.',
      immagine: imgDate,
      altImmagine: 'Diagramma del calcolo automatico delle date trimestrali e della soglia arretrati 2019',
      didascalia:
        'Motore Date Dinamiche: combina Trimestre, Fatto step precedente e Anni da allineare per generare la fotografia Non pagate e l’intervallo 003.',
      passi: [
        {
          titolo: '1° Trimestre standard (senza arretrati)',
          dettaglio:
            'In T1 2027 il programma calcola automaticamente Fatture non pagate al 31/03/2027 e Flusso 003 con pagamenti compresi tra il 01/01/2027 e il 31/03/2027.',
        },
        {
          titolo: 'Ordine inserito a metà anno (es. Maggio 2027 → T2)',
          dettaglio:
            'Nella Scheda Ente premi "Adatta trimestre a data" vicino alla Data Ordine. Se "Fatto step precedente" è "No", le Non pagate puntano al 30/06/2027 e lo 003 parte dal 01/01/2027 (recuperando il T1 mancante). Se invece "Fatto step precedente" è "Sì", lo 003 parte dal 01/04/2027.',
        },
        {
          titolo: 'Arretrati pluriennali e soglia automatica 2019',
          dettaglio:
            'Per ordini con arretrati (es. 2015 - 2027 inseriti a Settembre 2027 → T3), le Non pagate puntano al 30/09/2027 e lo 003 parte dal 01/01/2019: gli anni precedenti al 2019 vengono esentati automaticamente dai dati di pagamento.',
        },
        {
          titolo: 'Ribaltamento "+ Nuovo Foglio Trimestrale / Annuale"',
          dettaglio:
            'Con un clic generi il trimestre o l’anno successivo azzerando il materiale a "-", portando solo i Comuni il cui servizio copre il periodo e rimuovendo in automatico gli anni arretrati già fatturati dal campo di allineamento.',
        },
      ],
      suggerimentoPratico:
        'Usa il Simulatore Date Interattivo subito qui sotto per verificare dal vivo quali date e frasi vengono generate nei tuoi modelli.',
      azioneLabel: 'Apri Tabella Ordini',
      onAzione: () => onNavigateTab('ordini'),
    },
    {
      id: 'modelli',
      indice: '04',
      categoria: 'Modelli Email & Segnalibri',
      tempoLettura: '3 min',
      titolo: 'Editor HTML (Arial 10pt, Grassetto/Sottolineato) e Segnalibri Dinamici',
      sottotitolo:
        'Crea modelli email mantenendo font e stili originali, importa file .html/.txt e inserisci segnalibri intelligenti che si adattano ad ogni Comune.',
      immagine: imgModelli,
      altImmagine: 'Editor email formattato con segnalibri dinamici in PCC Desk',
      didascalia:
        'Editor Modelli: conserva font Arial 10pt, grassetto e sottolineature, con anteprima reale su qualsiasi Comune dell’elenco.',
      passi: [
        {
          titolo: 'Formattazione originale preservata al 100%',
          dettaglio:
            'L’editor salva e conserva il formato HTML reale: puoi incollare da Word o Outlook, impostare Arial 10pt con il tasto "Applica a tutto", evidenziare parole in grassetto, sottolineato o a colori.',
        },
        {
          titolo: 'Segnalibri intelligenti per Avvio e Solleciti',
          dettaglio:
            'Inserisci {{richiesta_materiale_avvio}} nelle email di Attivazione (chiede sempre Password + Non pagate + 003 con date calcolate) e {{richiesta_materiale_mancante}} nei Solleciti (chiede solo ciò che è ancora "No" o "-", saltando "Sì" e "Fare senza").',
        },
        {
          titolo: 'Gestione completa segnalibri personali',
          dettaglio:
            'Usa "Nuovo Segnaposto" e "Modifica / Elimina" per personalizzare tutti i tag. Il tasto "+ Aggiungi date dinamiche" integra i tag delle date sui vecchi profili senza toccare i tuoi segnalibri già salvati.',
        },
      ],
      suggerimentoPratico:
        'Nel riquadro "Anteprima Dinamica" sotto l’editor puoi selezionare un qualsiasi Comune reale per controllare sia le date calcolate sia il testo finale dell’email.',
      azioneLabel: 'Vai a Modelli',
      onAzione: () => onNavigateTab('modelli'),
    },
    {
      id: 'automazione',
      indice: '05',
      categoria: 'Automazione Massiva Programmata',
      tempoLettura: '4 min',
      titolo: 'Invio Massivo Programmato a Tutti i Comuni & Sequenze Automatiche a 3 Step',
      sottotitolo:
        'Imposta un modello base con segnalibri, fissa una data (es. 01/01/2027) e lascia che il sistema elabori l’intero elenco Comuni adattando date e materiale mancante per ognuno.',
      immagine: imgModelli,
      altImmagine: 'Regole automatiche programmate su tutti i Comuni e sequenze a 3 step',
      didascalia:
        'Automazione su Tutti i Comuni: valuta ogni ente in base alle date da allineare e al materiale mancante prima di generare bozze o invii in Outlook.',
      passi: [
        {
          titolo: 'Regole a Data e Orario Programmato su Tutti i Comuni',
          dettaglio:
            'Crea una regola con trigger "Data e Orario Programmato" (es. 01/01/2027 ore 09:00) abbinata alla Mail di Attivazione. Il motore scorre tutti i Comuni nell’elenco e personalizza automaticamente i segnalibri e le date per ciascun ente.',
        },
        {
          titolo: 'Solleciti automatici mirati solo sui dati mancanti',
          dettaglio:
            'Imposta regole specifiche su ciò che manca ("Manca SOLO Flusso 003", "Manca Non Pagate", "Manca Password", "Almeno un dato mancante") o con attesa in giorni dopo l’attivazione: grazie a {{richiesta_materiale_mancante}}, il Comune riceverà la richiesta dei soli documenti non ancora inviati.',
        },
        {
          titolo: 'Sequenza Standard a 3 Step con stop automatico al Verde',
          dettaglio:
            'Con "+ Sequenza Standard 3 Step" crei in un clic la catena: Step 1 Attivazione → Step 2 Sollecito dopo X giorni → Step 3 Sollecito mirato. Appena la cella materiale del Comune diventa Verde, gli step successivi si fermano automaticamente.',
        },
        {
          titolo: 'Simula Coda Tutti & Ribalta Regole Trimestre/Anno',
          dettaglio:
            'Usa "Simula Coda Tutti" per ispezionare ogni email e ogni data calcolata prima dell’esecuzione. Quando cambi trimestre o anno, premi "Ribalta Trimestre / Anno" per spostare in blocco tutte le regole alle nuove date.',
        },
      ],
      suggerimentoPratico:
        'Quando una regola invia una Mail di Attivazione dalla coda o da Outlook Desktop, la Data/Ora Attivazione viene salvata sull’ordine così quell’ente non riceverà duplicati.',
      azioneLabel: 'Vai ad Automazione',
      onAzione: () => onNavigateTab('automazione'),
    },
    {
      id: 'outlook',
      indice: '06',
      categoria: 'Programma Outlook PC (Solo Lavoro)',
      tempoLettura: '3 min',
      titolo: 'Collega Microsoft Outlook del PC Windows usando SOLO l’Email di Lavoro',
      sottotitolo:
        'Anche se il gestionale è sincronizzato con il tuo account Google personale (birredda@gmail.com), Microsoft Outlook invia e crea bozze esclusivamente con la tua casella di lavoro tramite Ponte Locale o file .EML.',
      immagine: imgModelli,
      altImmagine: 'Collegamento diretto con il software Microsoft Outlook Windows con indirizzo mittente aziendale',
      didascalia:
        'Motore Outlook Windows: usa SendUsingAccount per inviare o creare bozze sempre e solo dal tuo indirizzo Outlook di lavoro configurato.',
      passi: [
        {
          titolo: 'Modalità 1 — Ponte Locale in Tempo Reale (avvia_app_windows.bat)',
          dettaglio:
            'Scarica il pacchetto dalla scheda "App Python", apri Microsoft Outlook sul PC e lancia "avvia_app_windows.bat". Il gestionale web rileva automaticamente la connessione locale (http://127.0.0.1:5678) e può inviare o salvare bozze direttamente nel tuo Outlook con un clic.',
        },
        {
          titolo: 'Modalità 2 — Separazione netta: Posta solo Lavoro vs Cloud Personale',
          dettaglio:
            'L’email di lavoro configurata in "Configura" (o in Invio Singolo / App Python) viene usata unicamente per Outlook (proprietà COM SendUsingAccount), senza toccare l’account Google personale usato per Firebase. Così puoi gestire i dati da casa su birredda@gmail.com e spedire sempre dall’indirizzo aziendale.',
        },
        {
          titolo: 'Modalità 3 — Scheduler Windows offline + File .EML universali',
          dettaglio:
            'Tutto ciò che viene esportato nel pacchetto Python gira anche a browser chiuso: lo scheduler controlla ogni 30 secondi le date programmate (es. 01/01/2027) e spedisce tramite Outlook. In alternativa puoi sempre scaricare i file .EML pronti da aprire con doppio clic in Outlook.',
        },
      ],
      suggerimentoPratico:
        'Ogni volta che aggiorni ordini, modelli o regole sul web, ti basta scaricare il nuovo file "dati_gestionale.json" dalla scheda App Python e metterlo nella cartella dello script.',
      azioneLabel: 'Apri App Python (Outlook)',
      onAzione: () => onNavigateTab('python'),
    },
    {
      id: 'cloud',
      indice: '07',
      categoria: 'Casa/Ufficio, Drive Multi-Account, Statistiche & Sicurezza',
      tempoLettura: '4 min',
      titolo: '2 Account Google sugli Stessi Dati, Drive Personale/Lavoro, Statistiche PDF & Sicurezza',
      sottotitolo:
        'Lavora da Casa (birredda@gmail.com) e dall’Ufficio (email Google lavoro) sullo stesso identico database Firebase, sincronizza Excel su entrambi i Google Drive o OneDrive e analizza il fatturato in PDF.',
      immagine: imgCloud,
      altImmagine: 'Sincronizzazione Casa/Ufficio con due account Google sullo stesso Firebase, Drive multi-account e sicurezza',
      didascalia:
        'Cloud Condiviso Casa/Ufficio: due account Google sugli stessi dati Firebase, sync multi-account Google Drive / OneDrive e reportistica PDF.',
      passi: [
        {
          titolo: 'Due Account Google sugli STESSI identici dati Firebase',
          dettaglio:
            'Il proprietario principale dei dati è il tuo account personale birredda@gmail.com. Autorizzando l’email Google dell’ufficio (in "Configura" o "Sicurezza"), quando accedi dall’ufficio compare il badge "Condiviso" nella barra in alto: entrambi gli account lavorano in tempo reale sugli stessi ordini, modelli, regole, log e destinazioni Drive.',
        },
        {
          titolo: 'Google Drive Multi-Account (Personale + Lavoro) & OneDrive / Cartella PC',
          dettaglio:
            'Dal tasto "Drive" puoi collegare contemporaneamente sia il tuo Google Drive personale sia il Google Drive di lavoro (anche senza cambiare l’account Firebase attivo), oltre a una cartella locale o OneDrive sul PC, per mantenere il file Excel sempre allineato.',
        },
        {
          titolo: 'Statistiche Globali per Codici (850252, 850354, 850244, 850399) ed Export PDF',
          dettaglio:
            'Nella scheda "Statistiche Globali" filtri per anno e codice servizio (Arretrati 850252, Allineamento 850354, Scadenze 850244, Altri servizi 850399), controlli importi fatturati vs da fatturare ed esporti il report completo in PDF o Excel multi-foglio.',
        },
        {
          titolo: 'Sicurezza, Passpartout birredda@gmail.com & Scorciatoie Desktop',
          dettaglio:
            'Dal tasto "Sicurezza" gestisci password di accesso, lista email autorizzate al workspace condiviso, passpartout di emergenza riservato a birredda@gmail.com e blocco totale. Usa Ctrl+K per cercare subito qualsiasi Comune o comando, Ctrl+Z per annullare in Ordini, o "Installa App" per usare PCC Desk come app desktop.',
        },
      ],
      suggerimentoPratico:
        'Nella finestra "Drive", quando associ un file Google Drive già esistente, PCC Desk chiede conferma una prima volta prima di sovrascriverlo.',
      azioneLabel: 'Apri Statistiche Globali',
      onAzione: () => onNavigateTab('statistiche'),
    },
  ];

  const filteredSections = sections.filter((sec) => {
    const matchesCat = selectedCategory === 'tutti' || sec.id === selectedCategory;
    if (!matchesCat) return false;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      sec.titolo.toLowerCase().includes(q) ||
      sec.sottotitolo.toLowerCase().includes(q) ||
      sec.categoria.toLowerCase().includes(q) ||
      sec.suggerimentoPratico.toLowerCase().includes(q) ||
      sec.passi.some(
        (p) => p.titolo.toLowerCase().includes(q) || p.dettaglio.toLowerCase().includes(q)
      )
    );
  });

  const filterTabs: { id: GuideSection['id']; label: string; icon: React.ReactNode }[] = [
    { id: 'tutti', label: 'Tutte le guide', icon: <BookOpen className="w-3.5 h-3.5" /> },
    { id: 'setup', label: 'Configurazione Guidata', icon: <SlidersHorizontal className="w-3.5 h-3.5" /> },
    { id: 'ordini', label: 'Ordini, Filtri & Excel', icon: <Table2 className="w-3.5 h-3.5" /> },
    { id: 'date', label: 'Date Dinamiche', icon: <Calendar className="w-3.5 h-3.5" /> },
    { id: 'modelli', label: 'Modelli & Tag', icon: <Mail className="w-3.5 h-3.5" /> },
    { id: 'automazione', label: 'Automazione Massiva', icon: <Zap className="w-3.5 h-3.5" /> },
    { id: 'outlook', label: 'Outlook (Solo Lavoro)', icon: <Laptop className="w-3.5 h-3.5" /> },
    { id: 'cloud', label: '2 Account Cloud, Drive & Statistiche', icon: <BarChart3 className="w-3.5 h-3.5" /> },
  ];

  return (
    <div className="space-y-8">
      {/* Header & Search Bar */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 shadow-2xs">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-7 space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 font-medium">
              <span className="font-bold text-blue-700">Manuale Operativo PCC Desk</span>
              <span aria-hidden="true">·</span>
              <span>Developed by Andrea Piredda</span>
              <span aria-hidden="true">·</span>
              <span>7 Guide Aggiornate</span>
              <span aria-hidden="true">·</span>
              <span>Simulatore Date Interattivo</span>
            </div>

            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight text-balance">
              Guida completa a PCC Desk passo dopo passo
            </h1>

            <p className="text-sm text-slate-600 leading-relaxed max-w-2xl">
              Tutte le novità e istruzioni operative: Procedura Guidata iniziale ("Configura"), doppio account Google condiviso Casa/Ufficio sullo stesso Firebase (proprietario birredda@gmail.com + account di lavoro), invio Outlook esclusivamente con indirizzo aziendale, Google Drive multi-account, contatori/filtri rapidi in Ordini, calcolo date dinamiche e statistiche PDF.
            </p>

            {/* Search & Quick Jump */}
            <div className="flex flex-col sm:flex-row gap-2.5 pt-1 flex-wrap">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cerca (es. Configura, Firebase, Condiviso, Outlook, Drive, Lavorabili, 003)..."
                  className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-lg bg-slate-50 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>
              {onOpenSetupWizard && (
                <button
                  type="button"
                  onClick={onOpenSetupWizard}
                  className="px-4 py-2 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg transition whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 text-blue-600" />
                  <span>Configura (Wizard)</span>
                </button>
              )}
              {onOpenSecurityModal && (
                <button
                  type="button"
                  onClick={onOpenSecurityModal}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-lg transition whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5"
                >
                  <Shield className="w-3.5 h-3.5 text-slate-600" />
                  <span>Pannello Sicurezza</span>
                </button>
              )}
            </div>
          </div>

          <div className="lg:col-span-5">
            <GuideFigure
              src={imgOrdini}
              alt="Panoramica del gestionale PCC Desk"
              caption="PCC Desk (Developed by Andrea Piredda): Configurazione guidata, sync Casa/Ufficio su Firebase, Outlook solo lavoro e Drive multi-account."
              aspectClass="aspect-[16/9]"
            />
          </div>
        </div>

        {/* Category Filter Tabs */}
        <div className="mt-6 pt-5 border-t border-slate-100 flex items-center gap-1.5 overflow-x-auto pb-1">
          {filterTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSelectedCategory(tab.id)}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition whitespace-nowrap shrink-0 cursor-pointer ${
                selectedCategory === tab.id
                  ? 'bg-slate-900 text-white shadow-2xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          ))}
        </div>
      </section>

      {/* Interactive Date & Placeholder Simulator (Visible in Tutti or Date category) */}
      {(selectedCategory === 'tutti' || selectedCategory === 'date') && !searchQuery.trim() && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 shadow-2xs space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <div className="text-xs text-blue-700 font-semibold flex items-center gap-1.5">
                <CalendarClock className="w-3.5 h-3.5" />
                <span>Prova pratica dal vivo</span>
              </div>
              <h2 className="text-lg font-bold text-slate-900">
                Simulatore Date Dinamiche (Non pagate &amp; Flusso 003)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Cambia anno, trimestre, arretrati o stato step precedente per vedere esattamente quali date e testi inserisce PCC Desk nelle email.
              </p>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => {
                  setSimAnno(2027);
                  setSimTrimestre('T1_APRILE');
                  setSimAnniAllineare('2027');
                  setSimStepPrec('No');
                  setSimNpOk(false);
                }}
                className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition cursor-pointer whitespace-nowrap"
              >
                Esempio T1 2027
              </button>
              <button
                type="button"
                onClick={() => {
                  setSimAnno(2027);
                  setSimTrimestre('T2_LUGLIO');
                  setSimAnniAllineare('2027');
                  setSimStepPrec('No');
                  setSimNpOk(false);
                }}
                className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition cursor-pointer whitespace-nowrap"
              >
                Esempio Maggio 2027 (T2)
              </button>
              <button
                type="button"
                onClick={() => {
                  setSimAnno(2027);
                  setSimTrimestre('T3_OTTOBRE');
                  setSimAnniAllineare('2015 - 2027');
                  setSimStepPrec('No');
                  setSimNpOk(true);
                }}
                className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition cursor-pointer whitespace-nowrap"
              >
                Esempio Arretrati 2015-2027
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                Anno Competenza
              </label>
              <input
                type="number"
                min={2020}
                max={2040}
                value={simAnno}
                onChange={(e) => setSimAnno(parseInt(e.target.value, 10) || 2027)}
                className="w-full px-3 py-1.5 text-xs font-mono tabular-nums font-semibold border border-slate-300 rounded-lg bg-white"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                Trimestre Lavorazione
              </label>
              <select
                value={simTrimestre}
                onChange={(e) => setSimTrimestre(e.target.value as Trimestre)}
                className="w-full px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg bg-white"
              >
                {TRIMESTRI.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.nome}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                Anni da Allineare
              </label>
              <input
                type="text"
                value={simAnniAllineare}
                onChange={(e) => setSimAnniAllineare(e.target.value)}
                placeholder="es. 2015 - 2027"
                className="w-full px-3 py-1.5 text-xs font-mono tabular-nums border border-slate-300 rounded-lg bg-white"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                Fatto Step Precedente?
              </label>
              <select
                value={simStepPrec}
                onChange={(e) => setSimStepPrec(e.target.value as StatoSemplice)}
                className="w-full px-3 py-1.5 text-xs font-semibold border border-slate-300 rounded-lg bg-white"
              >
                <option value="No">No (Ordine nuovo / da recuperare)</option>
                <option value="Sì">Sì (Step precedente già fatto)</option>
              </select>
            </div>

            <div className="flex items-end">
              <label className="flex items-center gap-2 px-3 py-1.5 w-full border border-slate-300 rounded-lg bg-slate-50 cursor-pointer text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={simNpOk}
                  onChange={(e) => setSimNpOk(e.target.checked)}
                  className="rounded text-blue-600 focus:ring-blue-500"
                />
                <span>Simula Non pagate già ricevute</span>
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 pt-1">
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
              <div className="text-[11px] font-semibold text-slate-500">
                Date Calcolate
              </div>
              <div className="space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-600">Fatture non pagate al:</span>
                  <span className="font-mono tabular-nums font-bold text-slate-900">
                    {simDates.dataNonPagate}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-600">Flusso 003:</span>
                  <span className="font-mono tabular-nums font-bold text-blue-700">
                    {simDates.periodo003}
                  </span>
                </div>
                {simDates.hasPre2019Arrears && (
                  <div className="pt-1.5 border-t border-slate-200 text-[11px] text-amber-800 flex items-start gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                    <span>Soglia 2019 attiva: i pagamenti anteriori al 2019 non vengono richiesti.</span>
                  </div>
                )}
              </div>
            </div>

            <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-1.5">
              <div className="text-[11px] font-semibold text-slate-500">
                Testo inserito da <code className="text-slate-800">{'{{richiesta_materiale_avvio}}'}</code>
              </div>
              <pre className="text-xs font-sans text-slate-800 whitespace-pre-wrap leading-relaxed">
                {simActivationText}
              </pre>
            </div>

            <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-1.5">
              <div className="text-[11px] font-semibold text-slate-500">
                Testo inserito da <code className="text-slate-800">{'{{richiesta_materiale_mancante}}'}</code>
              </div>
              <pre className="text-xs font-sans text-slate-800 whitespace-pre-wrap leading-relaxed">
                {simMissingText}
              </pre>
            </div>
          </div>
        </section>
      )}

      {/* Detailed Visual Guide Chapters */}
      {filteredSections.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-3">
          <p className="text-sm font-semibold text-slate-800">
            Nessuna guida corrisponde alla ricerca "{searchQuery}"
          </p>
          <p className="text-xs text-slate-500">
            Prova a cercare un altro termine oppure azzera il filtro per visualizzare tutte le guide.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setSelectedCategory('tutti');
            }}
            className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition cursor-pointer"
          >
            Mostra tutte le guide
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          {filteredSections.map((sec, idx) => {
            const mediaFirstOnDesktop = idx % 2 === 1;
            return (
              <article
                key={sec.id}
                className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 shadow-2xs"
              >
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
                  {/* Text & Step-by-Step Instructions */}
                  <div
                    className={`lg:col-span-7 space-y-5 ${
                      mediaFirstOnDesktop ? 'lg:order-2' : 'lg:order-1'
                    }`}
                  >
                    <div className="space-y-2">
                      <div className="flex items-center gap-2 text-xs text-slate-500 font-medium">
                        <span className="font-mono tabular-nums font-bold text-blue-700">
                          Guida {sec.indice}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{sec.categoria}</span>
                        <span aria-hidden="true">·</span>
                        <span>Lettura {sec.tempoLettura}</span>
                      </div>

                      <h2 className="text-xl font-bold text-slate-900 tracking-tight text-balance">
                        {sec.titolo}
                      </h2>

                      <p className="text-sm text-slate-600 leading-relaxed">
                        {sec.sottotitolo}
                      </p>
                    </div>

                    <div className="divide-y divide-slate-100 border-t border-b border-slate-100">
                      {sec.passi.map((passo, pIdx) => (
                        <div key={pIdx} className="py-3.5 flex items-start gap-3">
                          <span className="w-6 h-6 rounded-md bg-slate-900 text-white text-xs font-mono tabular-nums font-bold flex items-center justify-center shrink-0 mt-0.5">
                            {pIdx + 1}
                          </span>
                          <div className="space-y-1">
                            <h3 className="text-sm font-semibold text-slate-900">
                              {passo.titolo}
                            </h3>
                            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                              {passo.dettaglio}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-1">
                      <p className="text-xs text-slate-600 flex items-start gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                        <span>{sec.suggerimentoPratico}</span>
                      </p>

                      <button
                        type="button"
                        onClick={sec.onAzione}
                        className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-center"
                      >
                        <span>{sec.azioneLabel}</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Illustration */}
                  <div
                    className={`lg:col-span-5 ${
                      mediaFirstOnDesktop ? 'lg:order-1' : 'lg:order-2'
                    }`}
                  >
                    <GuideFigure
                      src={sec.immagine}
                      alt={sec.altImmagine}
                      caption={sec.didascalia}
                      aspectClass={sec.id === 'ordini' ? 'aspect-[16/9]' : 'aspect-[4/3]'}
                    />
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Quick Reference Summary: Excel & Placeholders */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 shadow-2xs space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Tabella Rapida Segnalibri &amp; Scorciatoie PCC Desk
            </h2>
            <p className="text-xs text-slate-500">
              Promemoria veloce dei tag dinamici utilizzabili in Oggetto e Corpo dei modelli email.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigateTab('modelli')}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Apri Modelli</span>
            </button>
            {onOpenDriveSync && (
              <button
                type="button"
                onClick={onOpenDriveSync}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition cursor-pointer"
              >
                <FolderSync className="w-3.5 h-3.5" />
                <span>Sync Drive / OneDrive</span>
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2.5 pr-4 font-semibold">Segnaposto</th>
                <th className="py-2.5 pr-4 font-semibold">Cosa inserisce in automatico</th>
                <th className="py-2.5 font-semibold">Esempio pratico</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              <tr>
                <td className="py-2.5 pr-4 font-mono font-semibold text-blue-700 whitespace-nowrap">
                  {'{{richiesta_materiale_avvio}}'}
                </td>
                <td className="py-2.5 pr-4">
                  Elenco completo per Avvio: Password sempre richiesta + Non pagate e 003 con date calcolate.
                </td>
                <td className="py-2.5 font-mono text-[11px] text-slate-500">
                  Password + Non pagate al 30/06/2027 + 003 dal 01/01/2027 al 30/06/2027
                </td>
              </tr>
              <tr>
                <td className="py-2.5 pr-4 font-mono font-semibold text-blue-700 whitespace-nowrap">
                  {'{{richiesta_materiale_mancante}}'}
                </td>
                <td className="py-2.5 pr-4">
                  Elenco sollecito: solo le voci ancora su "No" o "-", saltando "Sì" e "Fare senza".
                </td>
                <td className="py-2.5 font-mono text-[11px] text-slate-500">
                  Flusso 003 dal 01/01/2019 al 30/09/2027
                </td>
              </tr>
              <tr>
                <td className="py-2.5 pr-4 font-mono font-semibold text-amber-800 whitespace-nowrap">
                  {'{{data_non_pagate}}'}
                </td>
                <td className="py-2.5 pr-4">
                  Data fotografia del trimestre per le fatture non pagate.
                </td>
                <td className="py-2.5 font-mono tabular-nums text-[11px] text-slate-500">
                  31/03/2027 · 30/06/2027 · 30/09/2027 · 31/12/2027
                </td>
              </tr>
              <tr>
                <td className="py-2.5 pr-4 font-mono font-semibold text-amber-800 whitespace-nowrap">
                  {'{{periodo_003}}'}
                </td>
                <td className="py-2.5 pr-4">
                  Intervallo pagamenti 003 (include trimestri mancanti o soglia minima 2019 per arretrati).
                </td>
                <td className="py-2.5 font-mono tabular-nums text-[11px] text-slate-500">
                  dal 01/01/2019 al 30/09/2027
                </td>
              </tr>
              <tr>
                <td className="py-2.5 pr-4 font-mono font-semibold text-slate-800 whitespace-nowrap">
                  {'{{nota_arretrati_pre_2019}}'}
                </td>
                <td className="py-2.5 pr-4">
                  Avviso automatico quando l’ordine copre anni precedenti al 2019.
                </td>
                <td className="py-2.5 text-[11px] text-slate-500">
                  Nota esenzione dati pagamento ante 2019 (vuota negli altri casi)
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
