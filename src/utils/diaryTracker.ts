import { Order, DiaryEntry } from '../types';

export function formatNowIT(): { dataOra: string; isoTs: string } {
  const now = new Date();
  const d = now.toLocaleDateString('it-IT');
  const t = now.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
  return {
    dataOra: `${d} ore ${t}`,
    isoTs: now.toISOString(),
  };
}

function makeEntry(
  tipo: DiaryEntry['tipo'],
  titolo: string,
  dettaglio: string,
  stamp = formatNowIT()
): DiaryEntry {
  return {
    id: `DRY-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    dataOra: stamp.dataOra,
    isoTs: stamp.isoTs,
    tipo,
    titolo,
    dettaglio,
  };
}

function isMaterialUntouched(mat?: Order['materiale']): boolean {
  if (!mat) return true;
  return (
    (!mat.nonPagate || mat.nonPagate === '-') &&
    (!mat.flusso003 || mat.flusso003 === '-') &&
    (!mat.passwordRicevuta || mat.passwordRicevuta === '-') &&
    (!mat.exportRicevuto || mat.exportRicevuto === '-')
  );
}

function fmtVal(v: string | number | boolean | undefined | null, emptyLabel = '-'): string {
  if (v === undefined || v === null || v === '') return emptyLabel;
  return String(v);
}

function fmtEuro(n?: number): string {
  const num = Number(n) || 0;
  return `€ ${num.toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/**
 * Computes granular before -> after diff entries between prevOrder and nextOrder
 * so every inline or modal edit records exact field, timestamp ("gg/mm/aaaa ore hh:mm"),
 * old value and new value ("da X a Y"), and sets `dataOraInizioLavorazione` automatically.
 */
export function trackOrderChanges(prevOrder: Order | undefined, nextOrder: Order): Order {
  const stamp = formatNowIT();
  const existingDiary: DiaryEntry[] = [...(nextOrder.storicoModifiche || prevOrder?.storicoModifiche || [])];
  let inizioLavorazione = nextOrder.dataOraInizioLavorazione || prevOrder?.dataOraInizioLavorazione;

  if (!prevOrder) {
    const initEntry = makeEntry(
      'creazione',
      'Ordine / Scheda Ente Creata',
      `Inserito ${nextOrder.nomeComune} (${nextOrder.annoCompetenza} - ${nextOrder.trimestre}) il ${stamp.dataOra}. Allineamento: ${nextOrder.anniAllineare || '-'}; Scadenze: ${nextOrder.anniScadenze || '-'}`,
      stamp
    );
    const hasCreation = existingDiary.some((e) => e.tipo === 'creazione');
    return {
      ...nextOrder,
      dataOraInizioLavorazione: inizioLavorazione,
      storicoModifiche: hasCreation ? existingDiary : [initEntry, ...existingDiary].slice(0, 150),
    };
  }

  // If the caller explicitly added a manual diary note (storicoModifiche grew), preserve it directly
  const callerAddedManualEntry =
    (nextOrder.storicoModifiche?.length || 0) > (prevOrder.storicoModifiche?.length || 0);

  const newEntries: DiaryEntry[] = [];

  // 1. Nome Comune & Anni Servizi
  if ((prevOrder.nomeComune || '') !== (nextOrder.nomeComune || '')) {
    newEntries.push(
      makeEntry(
        'modifica',
        'Modifica nome ente',
        `Modifica nome ente ${stamp.dataOra} da "${fmtVal(prevOrder.nomeComune)}" a "${fmtVal(nextOrder.nomeComune)}"`,
        stamp
      )
    );
  }

  if ((prevOrder.anniAllineare || '-') !== (nextOrder.anniAllineare || '-')) {
    newEntries.push(
      makeEntry(
        'modifica',
        'Modifica anni Allineamento',
        `Modifica anni Allineamento ${stamp.dataOra} da "${fmtVal(prevOrder.anniAllineare)}" a "${fmtVal(nextOrder.anniAllineare)}"`,
        stamp
      )
    );
  }

  if ((prevOrder.anniScadenze || 'Non acquistato') !== (nextOrder.anniScadenze || 'Non acquistato')) {
    newEntries.push(
      makeEntry(
        'modifica',
        'Modifica anni Scadenze',
        `Modifica anni Scadenze ${stamp.dataOra} da "${fmtVal(prevOrder.anniScadenze, 'Non acquistato')}" a "${fmtVal(nextOrder.anniScadenze, 'Non acquistato')}"`,
        stamp
      )
    );
  }

  // 2. Servizio Scadenze (Acquistato & Completato separati)
  if ((prevOrder.servizioScadenze?.acquistato || 'No') !== (nextOrder.servizioScadenze?.acquistato || 'No')) {
    newEntries.push(
      makeEntry(
        'modifica',
        'Modifica Scadenze Acquistato',
        `Modifica Servizio Scadenze Acquistato ${stamp.dataOra} da "${fmtVal(prevOrder.servizioScadenze?.acquistato, 'No')}" a "${fmtVal(nextOrder.servizioScadenze?.acquistato, 'No')}"`,
        stamp
      )
    );
  }

  if ((prevOrder.servizioScadenze?.completato || 'No') !== (nextOrder.servizioScadenze?.completato || 'No')) {
    newEntries.push(
      makeEntry(
        'lavorazione',
        'Modifica Scadenze Completato',
        `Modifica Servizio Scadenze Completato ${stamp.dataOra} da "${fmtVal(prevOrder.servizioScadenze?.completato, 'No')}" a "${fmtVal(nextOrder.servizioScadenze?.completato, 'No')}"`,
        stamp
      )
    );
  }

  // 3. Servizi Spot (850399)
  if (JSON.stringify(prevOrder.altriServizi || []) !== JSON.stringify(nextOrder.altriServizi || [])) {
    const fmtSpots = (arr?: Order['altriServizi']) =>
      (arr || [])
        .map((s) => `${s.nome}${s.valore ? ` (${s.valore})` : ''}${s.importo ? ` ${fmtEuro(s.importo)}` : ''}`)
        .join(', ') || 'Nessuno';
    newEntries.push(
      makeEntry(
        'modifica',
        'Modifica servizi spot (850399)',
        `Modifica servizi spot ${stamp.dataOra} da "${fmtSpots(prevOrder.altriServizi)}" a "${fmtSpots(nextOrder.altriServizi)}"`,
        stamp
      )
    );
  }

  // 4. Costi & Codici Servizio (singoli campi)
  const pc = prevOrder.costiServizi || {};
  const nc = nextOrder.costiServizi || {};
  if ((Number(pc.importoArretrati) || 0) !== (Number(nc.importoArretrati) || 0) || (pc.anniArretratiCosto || '') !== (nc.anniArretratiCosto || '')) {
    newEntries.push(
      makeEntry(
        'fatturazione',
        'Modifica costo 850252 - Arretrati',
        `Modifica 850252 - Arretrati ${stamp.dataOra} da "${fmtEuro(pc.importoArretrati)}${pc.anniArretratiCosto ? ` (${pc.anniArretratiCosto})` : ''}" a "${fmtEuro(nc.importoArretrati)}${nc.anniArretratiCosto ? ` (${nc.anniArretratiCosto})` : ''}"`,
        stamp
      )
    );
  }
  if ((Number(pc.importoAllineamento) || 0) !== (Number(nc.importoAllineamento) || 0)) {
    newEntries.push(
      makeEntry(
        'fatturazione',
        'Modifica costo 850354 - Allineamento',
        `Modifica 850354 - Allineamento ${stamp.dataOra} da "${fmtEuro(pc.importoAllineamento)}" a "${fmtEuro(nc.importoAllineamento)}"`,
        stamp
      )
    );
  }
  if ((Number(pc.importoScadenze) || 0) !== (Number(nc.importoScadenze) || 0)) {
    newEntries.push(
      makeEntry(
        'fatturazione',
        'Modifica costo 850244 - Scadenze',
        `Modifica 850244 - Scadenze ${stamp.dataOra} da "${fmtEuro(pc.importoScadenze)}" a "${fmtEuro(nc.importoScadenze)}"`,
        stamp
      )
    );
  }
  if ((Number(pc.importoAltriServizi) || 0) !== (Number(nc.importoAltriServizi) || 0) || (pc.altriServiziNome || '') !== (nc.altriServiziNome || '')) {
    newEntries.push(
      makeEntry(
        'fatturazione',
        'Modifica 850399 - Altri servizi',
        `Modifica 850399 - Altri servizi ${stamp.dataOra} da "${pc.altriServiziNome || '-'} (${fmtEuro(pc.importoAltriServizi)})" a "${nc.altriServiziNome || '-'} (${fmtEuro(nc.importoAltriServizi)})"`,
        stamp
      )
    );
  }

  // 5. Stato riga / Inizio lavorazione
  const prevRow = prevOrder.rigaStato || 'InCorso';
  const nextRow = nextOrder.rigaStato || 'InCorso';
  if (prevRow !== nextRow) {
    if (nextRow === 'InLavorazione' && !inizioLavorazione) {
      inizioLavorazione = stamp.dataOra;
    }
    newEntries.push(
      makeEntry(
        nextRow === 'InLavorazione' || nextRow === 'Completato' ? 'lavorazione' : 'modifica',
        'Modifica stato lavorazione riga',
        `Modifica stato riga ${stamp.dataOra} da "${prevRow}" a "${nextRow}"`,
        stamp
      )
    );
  }

  // 6. Credenziali (ciascun parametro tracciato singolarmente con prima -> dopo!)
  const prevTipo = prevOrder.credenziali?.tipo || 'MEF';
  const nextTipo = nextOrder.credenziali?.tipo || 'MEF';
  if (prevTipo !== nextTipo) {
    newEntries.push(
      makeEntry(
        'credenziali',
        'Modifica tipo credenziali',
        `Modifica tipo credenziali ${stamp.dataOra} da "${prevTipo}" a "${nextTipo}"`,
        stamp
      )
    );
  }

  const prevProv = prevOrder.credenziali?.spidProvider || '-';
  const nextProv = nextOrder.credenziali?.spidProvider || '-';
  if (prevProv !== nextProv) {
    newEntries.push(
      makeEntry(
        'credenziali',
        'Modifica fornitore SPID',
        `Modifica fornitore SPID ${stamp.dataOra} da "${prevProv}" a "${nextProv}"`,
        stamp
      )
    );
  }

  const prevUser = prevOrder.credenziali?.nomeUtente || '';
  const nextUser = nextOrder.credenziali?.nomeUtente || '';
  if (prevUser !== nextUser) {
    newEntries.push(
      makeEntry(
        'credenziali',
        'Modifica nome utente',
        `Modifica nome utente ${stamp.dataOra} da "${fmtVal(prevUser)}" a "${fmtVal(nextUser)}"`,
        stamp
      )
    );
  }

  const prevPass = prevOrder.credenziali?.password || '';
  const nextPass = nextOrder.credenziali?.password || '';
  if (prevPass !== nextPass) {
    newEntries.push(
      makeEntry(
        'credenziali',
        'Modifica password',
        `Modifica password ${stamp.dataOra} da "${fmtVal(prevPass)}" a "${fmtVal(nextPass)}"`,
        stamp
      )
    );
  }

  const prevSpidNote = prevOrder.credenziali?.spidNote || '';
  const nextSpidNote = nextOrder.credenziali?.spidNote || '';
  if (prevSpidNote !== nextSpidNote) {
    newEntries.push(
      makeEntry(
        'credenziali',
        'Modifica nota SPID',
        `Modifica nota SPID ${stamp.dataOra} da "${fmtVal(prevSpidNote)}" a "${fmtVal(nextSpidNote)}"`,
        stamp
      )
    );
  }

  // 7. Materiale (ogni voce tracciata singolarmente prima -> dopo!)
  const matFields: Array<{ key: keyof Order['materiale']; label: string }> = [
    { key: 'nonPagate', label: 'Non pagate' },
    { key: 'flusso003', label: '003' },
    { key: 'passwordRicevuta', label: 'Password materiale' },
    { key: 'exportRicevuto', label: 'Export' },
  ];
  let anyMatChanged = false;
  for (const f of matFields) {
    const rawOld = prevOrder.materiale?.[f.key] || '-';
    const rawNew = nextOrder.materiale?.[f.key] || '-';
    const oldVal =
      f.key === 'exportRicevuto' && rawOld === 'In elaborazione' && prevOrder.materiale?.exportData
        ? `In elaborazione ${prevOrder.materiale.exportData}`
        : String(rawOld);
    const newVal =
      f.key === 'exportRicevuto' && rawNew === 'In elaborazione' && nextOrder.materiale?.exportData
        ? `In elaborazione ${nextOrder.materiale.exportData}`
        : String(rawNew);
    if (oldVal !== newVal) {
      anyMatChanged = true;
      newEntries.push(
        makeEntry(
          'materiale',
          `Modifica ${f.label}`,
          `Modifica ${f.label} ${stamp.dataOra} da "${oldVal}" a "${newVal}"`,
          stamp
        )
      );
    }
  }
  if (anyMatChanged && !inizioLavorazione && isMaterialUntouched(prevOrder.materiale) && !isMaterialUntouched(nextOrder.materiale)) {
    inizioLavorazione = stamp.dataOra;
  }

  // 8. Referenti, Email & Telefoni (con prima -> dopo)
  if (JSON.stringify(prevOrder.referenti || []) !== JSON.stringify(nextOrder.referenti || [])) {
    const fmtRefs = (arr?: Order['referenti']) =>
      (arr || []).map((r) => `${r.nome}${r.ruolo ? ` (${r.ruolo})` : ''}`).join(', ') || 'Nessuno';
    newEntries.push(
      makeEntry(
        'modifica',
        'Modifica referenti',
        `Modifica referenti ${stamp.dataOra} da "${fmtRefs(prevOrder.referenti)}" a "${fmtRefs(nextOrder.referenti)}"`,
        stamp
      )
    );
  }

  if (JSON.stringify(prevOrder.emails || []) !== JSON.stringify(nextOrder.emails || [])) {
    const fmtEmails = (arr?: string[]) => (arr || []).join(', ') || 'Nessuna';
    newEntries.push(
      makeEntry(
        'modifica',
        'Modifica email contatto',
        `Modifica email ${stamp.dataOra} da "${fmtEmails(prevOrder.emails)}" a "${fmtEmails(nextOrder.emails)}"`,
        stamp
      )
    );
  }

  if (JSON.stringify(prevOrder.telefoni || []) !== JSON.stringify(nextOrder.telefoni || [])) {
    const fmtTels = (arr?: Order['telefoni']) =>
      (arr || []).map((t) => `${t.numero}${t.intestatario ? ` (${t.intestatario})` : ''}`).join(', ') || 'Nessuno';
    newEntries.push(
      makeEntry(
        'modifica',
        'Modifica telefoni',
        `Modifica telefoni ${stamp.dataOra} da "${fmtTels(prevOrder.telefoni)}" a "${fmtTels(nextOrder.telefoni)}"`,
        stamp
      )
    );
  }

  // 9. Date, Step Prec, Fatturazione, Finito, Gestionale, Note
  if ((prevOrder.dataOraAttivazione || '') !== (nextOrder.dataOraAttivazione || '')) {
    if (!inizioLavorazione && nextOrder.dataOraAttivazione) {
      inizioLavorazione = nextOrder.dataOraAttivazione;
    }
    newEntries.push(
      makeEntry(
        'lavorazione',
        'Modifica Data/Ora Attivazione',
        `Modifica Data/Ora Attivazione ${stamp.dataOra} da "${fmtVal(prevOrder.dataOraAttivazione)}" a "${fmtVal(nextOrder.dataOraAttivazione)}"`,
        stamp
      )
    );
  }

  const prevAttServ = prevOrder.attivazioniServizi || {};
  const nextAttServ = nextOrder.attivazioniServizi || {};
  (['allineamento', 'scadenze', 'altro'] as const).forEach((svcKey) => {
    if ((prevAttServ[svcKey] || '') !== (nextAttServ[svcKey] || '')) {
      const svcLabel = svcKey === 'allineamento' ? 'Allineamento' : svcKey === 'scadenze' ? 'Scadenze' : 'Altri Servizi';
      newEntries.push(
        makeEntry(
          'lavorazione',
          `Attivazione ${svcLabel}`,
          `Avvio ${svcLabel} ${stamp.dataOra} da "${fmtVal(prevAttServ[svcKey])}" a "${fmtVal(nextAttServ[svcKey])}"`,
          stamp
        )
      );
    }
  });

  if ((prevOrder.fattoStepPrecedente || 'No') !== (nextOrder.fattoStepPrecedente || 'No')) {
    newEntries.push(
      makeEntry(
        'lavorazione',
        'Modifica Fatto Step Precedente',
        `Modifica Fatto Step Precedente ${stamp.dataOra} da "${fmtVal(prevOrder.fattoStepPrecedente, 'No')}" a "${fmtVal(nextOrder.fattoStepPrecedente, 'No')}"`,
        stamp
      )
    );
  }

  if ((prevOrder.dataOraReport || '') !== (nextOrder.dataOraReport || '')) {
    newEntries.push(
      makeEntry(
        'lavorazione',
        'Modifica Data/Ora Report',
        `Modifica Data/Ora Report ${stamp.dataOra} da "${fmtVal(prevOrder.dataOraReport)}" a "${fmtVal(nextOrder.dataOraReport)}"`,
        stamp
      )
    );
  }

  const prevRepServ = prevOrder.reportServizi || {};
  const nextRepServ = nextOrder.reportServizi || {};
  (['allineamento', 'scadenze'] as const).forEach((svcKey) => {
    if ((prevRepServ[svcKey] || '') !== (nextRepServ[svcKey] || '')) {
      const svcLabel = svcKey === 'allineamento' ? 'Report Allineamento' : 'Report Scadenze';
      newEntries.push(
        makeEntry(
          'lavorazione',
          svcLabel,
          `${svcLabel} ${stamp.dataOra} da "${fmtVal(prevRepServ[svcKey])}" a "${fmtVal(nextRepServ[svcKey])}"`,
          stamp
        )
      );
    }
  });

  if ((prevOrder.dataFattura || '') !== (nextOrder.dataFattura || '') || Boolean(prevOrder.arretratiFatturati) !== Boolean(nextOrder.arretratiFatturati)) {
    const prevFat = `${fmtVal(prevOrder.dataFattura)}${prevOrder.arretratiFatturati ? ' (Arretrati Fatturati)' : ''}`;
    const nextFat = `${fmtVal(nextOrder.dataFattura)}${nextOrder.arretratiFatturati ? ' (Arretrati Fatturati)' : ''}`;
    newEntries.push(
      makeEntry(
        'fatturazione',
        'Modifica Fatturazione',
        `Modifica Fatturazione ${stamp.dataOra} da "${prevFat}" a "${nextFat}"`,
        stamp
      )
    );
  }

  if ((prevOrder.finito || 'No') !== (nextOrder.finito || 'No')) {
    newEntries.push(
      makeEntry(
        'lavorazione',
        'Modifica stato Finito',
        `Modifica stato Finito ${stamp.dataOra} da "${fmtVal(prevOrder.finito, 'No')}" a "${fmtVal(nextOrder.finito, 'No')}"`,
        stamp
      )
    );
  }

  if ((prevOrder.gestionale || '') !== (nextOrder.gestionale || '')) {
    newEntries.push(
      makeEntry(
        'modifica',
        'Modifica Gestionale',
        `Modifica Gestionale ${stamp.dataOra} da "${fmtVal(prevOrder.gestionale, 'Non impostato')}" a "${fmtVal(nextOrder.gestionale, 'Non impostato')}"`,
        stamp
      )
    );
  }

  if ((prevOrder.note || '') !== (nextOrder.note || '')) {
    newEntries.push(
      makeEntry(
        'nota',
        'Modifica Note',
        `Modifica Note ${stamp.dataOra} da "${fmtVal(prevOrder.note, '(vuota)').slice(0, 120)}" a "${fmtVal(nextOrder.note, '(vuota)').slice(0, 120)}"`,
        stamp
      )
    );
  }

  const merged = callerAddedManualEntry
    ? existingDiary.slice(0, 150)
    : [...newEntries, ...existingDiary].slice(0, 150);

  return {
    ...nextOrder,
    dataOraInizioLavorazione: inizioLavorazione,
    storicoModifiche: merged,
  };
}
