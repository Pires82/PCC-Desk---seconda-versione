import { User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  deleteDoc,
  where,
  writeBatch,
  Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  Order,
  EmailTemplate,
  AutomationRule,
  EmailLog,
  PlaceholderDefinition,
  DriveSyncTarget,
  SecurityConfig,
} from '../types';

export function sanitizeDocId(rawId: string): string {
  const cleaned = (rawId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_\-]/g, '_')
    .slice(0, 120);
  return cleaned || `ID_${Date.now()}`;
}

function clampStr(val: unknown, maxLen: number, fallback = ''): string {
  if (val === undefined || val === null) return fallback;
  return String(val).slice(0, maxLen);
}

export function buildOrderPayload(order: Order, uid: string, isCreate: boolean) {
  const safeId = sanitizeDocId(order.id);
  const cleanReferenti = (order.referenti || []).slice(0, 20).map((r) => ({
    id: sanitizeDocId(r.id || `ref_${Math.random().toString(36).slice(2, 7)}`),
    nome: clampStr(r.nome, 150),
    ...(r.ruolo ? { ruolo: clampStr(r.ruolo, 120) } : {}),
  }));

  const cleanEmails = (order.emails || [])
    .slice(0, 30)
    .map((e) => clampStr(e, 200))
    .filter(Boolean);

  const cleanTelefoni = (order.telefoni || []).slice(0, 20).map((t) => ({
    id: sanitizeDocId(t.id || `tel_${Math.random().toString(36).slice(2, 7)}`),
    numero: clampStr(t.numero, 60),
    ...(t.intestatario ? { intestatario: clampStr(t.intestatario, 120) } : {}),
  }));

  const cleanCredenziali: Record<string, string> = {
    tipo: clampStr(order.credenziali?.tipo || 'MEF', 30),
    nomeUtente: clampStr(order.credenziali?.nomeUtente || '', 150),
    password: clampStr(order.credenziali?.password || '', 150),
  };
  if (order.credenziali?.spidProvider) {
    cleanCredenziali.spidProvider = clampStr(order.credenziali.spidProvider, 60);
  }
  if (order.credenziali?.spidTelefonoOtp) {
    cleanCredenziali.spidTelefonoOtp = clampStr(order.credenziali.spidTelefonoOtp, 60);
  }
  if (order.credenziali?.spidNote) {
    cleanCredenziali.spidNote = clampStr(order.credenziali.spidNote, 300);
  }

  const finitoSafe =
    order.finito === 'Sì' || order.finito === 'No' || order.finito === '-'
      ? order.finito
      : 'No';

  const trimestreSafe =
    order.trimestre === 'T1_APRILE' ||
    order.trimestre === 'T2_LUGLIO' ||
    order.trimestre === 'T3_OTTOBRE' ||
    order.trimestre === 'T4_GENNAIO'
      ? order.trimestre
      : 'T1_APRILE';

  const cleanAltriServizi = (order.altriServizi || []).slice(0, 20).map((s) => ({
    id: sanitizeDocId(s.id || `spot_${Math.random().toString(36).slice(2, 7)}`),
    nome: clampStr(s.nome || 'Servizio spot', 150, 'Servizio spot'),
    valore: clampStr(s.valore || '', 120),
    importo: Math.max(0, Math.round((Number(s.importo) || 0) * 100) / 100),
    completato: s.completato === 'Sì' ? 'Sì' : 'No',
  }));

  const cleanCostiServizi = {
    importoArretrati: Math.max(0, Math.round((Number(order.costiServizi?.importoArretrati) || 0) * 100) / 100),
    anniArretratiCosto: clampStr(order.costiServizi?.anniArretratiCosto || '', 100),
    importoAllineamento: Math.max(0, Math.round((Number(order.costiServizi?.importoAllineamento) || 0) * 100) / 100),
    importoScadenze: Math.max(0, Math.round((Number(order.costiServizi?.importoScadenze) || 0) * 100) / 100),
    altriServiziNome: clampStr(order.costiServizi?.altriServiziNome || '', 150),
    importoAltriServizi: Math.max(0, Math.round((Number(order.costiServizi?.importoAltriServizi) || 0) * 100) / 100),
  };

  const cleanStorico = (order.storicoModifiche || []).slice(0, 150).map((entry) => ({
    id: sanitizeDocId(entry.id || `log_${Math.random().toString(36).slice(2, 7)}`),
    dataOra: clampStr(entry.dataOra, 60),
    isoTs: clampStr(entry.isoTs || '', 60),
    tipo: clampStr(entry.tipo || 'modifica', 30),
    titolo: clampStr(entry.titolo || 'Modifica', 150),
    dettaglio: clampStr(entry.dettaglio || '', 500),
  }));

  const base: Record<string, unknown> = {
    nomeComune: clampStr(order.nomeComune || 'Ente', 200, 'Ente'),
    anniAllineare: clampStr(order.anniAllineare ?? '-', 100),
    anniScadenze: clampStr(order.anniScadenze ?? 'Non acquistato', 100),
    annoCompetenza: Math.min(2100, Math.max(2000, Math.trunc(Number(order.annoCompetenza) || 2026))),
    trimestre: trimestreSafe,
    servizioScadenze: {
      acquistato: order.servizioScadenze?.acquistato === 'Sì' ? 'Sì' : 'No',
      completato: order.servizioScadenze?.completato === 'Sì' ? 'Sì' : 'No',
    },
    altriServizi: cleanAltriServizi,
    costiServizi: cleanCostiServizi,
    credenziali: cleanCredenziali,
    referenti: cleanReferenti,
    emails: cleanEmails,
    telefoni: cleanTelefoni,
    materiale: {
      nonPagate: clampStr(order.materiale?.nonPagate || '-', 30),
      flusso003: clampStr(order.materiale?.flusso003 || '-', 30),
      passwordRicevuta: clampStr(order.materiale?.passwordRicevuta || '-', 30),
      exportRicevuto: clampStr(order.materiale?.exportRicevuto || '-', 30),
      ...(order.materiale?.exportData
        ? { exportData: clampStr(order.materiale.exportData, 40) }
        : {}),
    },
    dataOraInizioLavorazione: clampStr(order.dataOraInizioLavorazione || '', 60),
    dataOraAttivazione: clampStr(order.dataOraAttivazione || '', 60),
    fattoStepPrecedente: clampStr(order.fattoStepPrecedente || 'No', 20),
    dataOraReport: clampStr(order.dataOraReport || '', 60),
    dataFattura: clampStr(order.dataFattura || '', 60),
    haArretrati: Boolean(order.haArretrati),
    arretratiFatturati: Boolean(order.arretratiFatturati),
    anniArretrati: clampStr(order.anniArretrati || '', 60),
    finito: finitoSafe,
    gestionale: clampStr(order.gestionale || '', 120),
    note: clampStr(order.note || '', 4000),
    rigaStato: clampStr(order.rigaStato || 'InCorso', 40),
    rigaCompletata: Boolean(order.rigaCompletata),
    rigaAnnullata: Boolean(order.rigaAnnullata),
    rigaInAttesaOrdine: Boolean(order.rigaInAttesaOrdine),
    dataScadenzaMateriale: clampStr(order.dataScadenzaMateriale || '', 60),
    dataInserimento: clampStr(order.dataInserimento || new Date().toISOString().split('T')[0], 40),
    meseAcquisto: clampStr(order.meseAcquisto || '', 60),
    stato: clampStr(order.stato || 'In attesa materiale', 60),
    ultimoInvio: clampStr(order.ultimoInvio || '', 60),
    ultimoSollecitoAt: clampStr(order.ultimoSollecitoAt || '', 60),
    stepSequenzaCompletato: Math.min(10, Math.max(0, Math.trunc(Number(order.stepSequenzaCompletato) || 0))),
    storicoModifiche: cleanStorico,
    updatedAt: serverTimestamp(),
  };

  if (isCreate) {
    base.id = safeId;
    base.ownerId = uid;
    base.createdAt = serverTimestamp();
  }

  return { safeId, payload: base };
}

export function buildTemplatePayload(tpl: EmailTemplate, uid: string, isCreate: boolean) {
  const safeId = sanitizeDocId(tpl.id);
  const base: Record<string, unknown> = {
    nome: clampStr(tpl.nome || 'Modello', 200, 'Modello'),
    descrizione: clampStr(tpl.descrizione || '', 500),
    oggetto: clampStr(tpl.oggetto || 'Comunicazione', 300, 'Comunicazione'),
    corpo: clampStr(tpl.corpo || '', 20000),
    corpoHtml: clampStr(tpl.corpoHtml || '', 60000),
    categoria: clampStr(tpl.categoria || 'Altro', 80),
    dataModifica: clampStr(tpl.dataModifica || new Date().toISOString().split('T')[0], 60),
    updatedAt: serverTimestamp(),
  };
  if (isCreate) {
    base.id = safeId;
    base.ownerId = uid;
    base.createdAt = serverTimestamp();
  }
  return { safeId, payload: base };
}

export function buildRulePayload(rule: AutomationRule, uid: string, isCreate: boolean) {
  const safeId = sanitizeDocId(rule.id);
  const base: Record<string, unknown> = {
    nome: clampStr(rule.nome || 'Regola', 200, 'Regola'),
    descrizione: clampStr(rule.descrizione || '', 500),
    templateId: sanitizeDocId(rule.templateId || 'TPL_DEFAULT'),
    tipoTrigger: clampStr(rule.tipoTrigger || 'manuale_multiplo', 60),
    attiva: Boolean(rule.attiva),
    ...(rule.annoCompetenza
      ? { annoCompetenza: Math.min(2100, Math.max(2000, Math.trunc(Number(rule.annoCompetenza)))) }
      : {}),
    ...(rule.trimestre &&
    ['T1_APRILE', 'T2_LUGLIO', 'T3_OTTOBRE', 'T4_GENNAIO'].includes(rule.trimestre)
      ? { trimestre: clampStr(rule.trimestre, 30) }
      : {}),
    dataOraProgrammata: clampStr(rule.dataOraProgrammata || '', 60),
    giorniOffset: Math.trunc(Number(rule.giorniOffset) || 0),
    oraRicorrente: clampStr(rule.oraRicorrente || '', 20),
    giornoSettimana: Math.trunc(Number(rule.giornoSettimana) || 0),
    soloMaterialeNonInviato: Boolean(rule.soloMaterialeNonInviato),
    ...(rule.condizioneMateriale
      ? { condizioneMateriale: clampStr(rule.condizioneMateriale, 60) }
      : {}),
    soloPeriodoAttivo: Boolean(rule.soloPeriodoAttivo),
    filtroStato: clampStr(rule.filtroStato || 'Tutti', 60),
    comuniSpecifici: (rule.comuniSpecifici || []).slice(0, 100).map((c) => clampStr(c, 128)),
    ...(rule.sequenzaId ? { sequenzaId: sanitizeDocId(rule.sequenzaId) } : {}),
    ...(rule.sequenzaStep ? { sequenzaStep: Math.min(10, Math.max(1, Math.trunc(Number(rule.sequenzaStep)))) } : {}),
    ...(rule.modalitaInvioM365 ? { modalitaInvioM365: clampStr(rule.modalitaInvioM365, 30) } : {}),
    ultimoControllo: clampStr(rule.ultimoControllo || '', 60),
    totaleInvii: Math.trunc(Number(rule.totaleInvii) || 0),
    updatedAt: serverTimestamp(),
  };
  if (isCreate) {
    base.id = safeId;
    base.ownerId = uid;
    base.createdAt = serverTimestamp();
  }
  return { safeId, payload: base };
}

export function buildLogPayload(log: EmailLog, uid: string) {
  const safeId = sanitizeDocId(log.id);
  return {
    safeId,
    payload: {
      id: safeId,
      ownerId: uid,
      dataInvio: clampStr(log.dataInvio || new Date().toISOString(), 60),
      comune: clampStr(log.comune || '-', 200),
      email: clampStr(log.email || '-', 500),
      oggetto: clampStr(log.oggetto || '-', 300),
      templateNome: clampStr(log.templateNome || '', 200),
      regolaNome: clampStr(log.regolaNome || '', 200),
      canale: clampStr(log.canale || 'Mailto Client', 60),
      stato: clampStr(log.stato || 'Successo', 60),
      note: clampStr(log.note || '', 1000),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    },
  };
}

export async function ensureUserWorkspace(user: User): Promise<void> {
  const userPath = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      await setDoc(userRef, {
        uid: user.uid,
        email: clampStr(user.email || '', 200),
        displayName: clampStr(user.displayName || '', 150),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(userRef, {
        email: clampStr(user.email || '', 200),
        displayName: clampStr(user.displayName || '', 150),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, userPath);
  }
}

export async function migrateLocalDataToCloudIfNeeded(
  uid: string,
  localOrders: Order[],
  localTemplates: EmailTemplate[],
  localRules: AutomationRule[],
  localLogs: EmailLog[],
  localPlaceholders: PlaceholderDefinition[] = []
): Promise<{ migratedCount: number }> {
  let migratedCount = 0;

  const ordersPath = `users/${uid}/orders`;
  try {
    const existingOrders = await getDocs(
      query(collection(db, 'users', uid, 'orders'), where('ownerId', '==', uid))
    );
    if (existingOrders.empty && localOrders.length > 0) {
      const batch = writeBatch(db);
      for (const o of localOrders) {
        const { safeId, payload } = buildOrderPayload(o, uid, true);
        batch.set(doc(db, 'users', uid, 'orders', safeId), payload);
        migratedCount++;
      }
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, ordersPath);
  }

  const templatesPath = `users/${uid}/templates`;
  try {
    const existingTemplates = await getDocs(
      query(collection(db, 'users', uid, 'templates'), where('ownerId', '==', uid))
    );
    if (existingTemplates.empty && localTemplates.length > 0) {
      const batch = writeBatch(db);
      for (const t of localTemplates) {
        const { safeId, payload } = buildTemplatePayload(t, uid, true);
        batch.set(doc(db, 'users', uid, 'templates', safeId), payload);
      }
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, templatesPath);
  }

  const rulesPath = `users/${uid}/rules`;
  try {
    const existingRules = await getDocs(
      query(collection(db, 'users', uid, 'rules'), where('ownerId', '==', uid))
    );
    if (existingRules.empty && localRules.length > 0) {
      const batch = writeBatch(db);
      for (const r of localRules) {
        const { safeId, payload } = buildRulePayload(r, uid, true);
        batch.set(doc(db, 'users', uid, 'rules', safeId), payload);
      }
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, rulesPath);
  }

  const logsPath = `users/${uid}/logs`;
  try {
    const existingLogs = await getDocs(
      query(collection(db, 'users', uid, 'logs'), where('ownerId', '==', uid))
    );
    if (existingLogs.empty && localLogs.length > 0) {
      const batch = writeBatch(db);
      for (const l of localLogs.slice(0, 100)) {
        const { safeId, payload } = buildLogPayload(l, uid);
        batch.set(doc(db, 'users', uid, 'logs', safeId), payload);
      }
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, logsPath);
  }

  const phPath = `users/${uid}/placeholders`;
  try {
    const existingPh = await getDocs(
      query(collection(db, 'users', uid, 'placeholders'), where('ownerId', '==', uid))
    );
    if (existingPh.empty && localPlaceholders.length > 0) {
      const batch = writeBatch(db);
      for (const p of localPlaceholders) {
        const { safeId, payload } = buildPlaceholderPayload(p, uid, true);
        batch.set(doc(db, 'users', uid, 'placeholders', safeId), payload);
      }
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, phPath);
  }

  return { migratedCount };
}

export function subscribeUserOrders(
  uid: string,
  onData: (orders: Order[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}/orders`;
  const q = query(collection(db, 'users', uid, 'orders'), where('ownerId', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const items: Order[] = snap.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          ...(data as unknown as Order),
          id: d.id,
          dataOraInizioLavorazione: (data.dataOraInizioLavorazione as string) || undefined,
          dataOraAttivazione: (data.dataOraAttivazione as string) || undefined,
          dataOraReport: (data.dataOraReport as string) || undefined,
          dataFattura: (data.dataFattura as string) || undefined,
          gestionale: (data.gestionale as string) || undefined,
          note: (data.note as string) || undefined,
          anniArretrati: (data.anniArretrati as string) || undefined,
          meseAcquisto: (data.meseAcquisto as string) || undefined,
          altriServizi: Array.isArray(data.altriServizi) ? data.altriServizi : [],
          costiServizi: (data.costiServizi as Order['costiServizi']) || undefined,
          storicoModifiche: Array.isArray(data.storicoModifiche) ? data.storicoModifiche : [],
        };
      });
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (e) {
        if (onError && e instanceof Error) onError(e);
      }
    }
  );
}

export function subscribeUserTemplates(
  uid: string,
  onData: (templates: EmailTemplate[]) => void
): Unsubscribe {
  const path = `users/${uid}/templates`;
  const q = query(collection(db, 'users', uid, 'templates'), where('ownerId', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => ({ ...(d.data() as EmailTemplate), id: d.id }));
      onData(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeUserRules(
  uid: string,
  onData: (rules: AutomationRule[]) => void
): Unsubscribe {
  const path = `users/${uid}/rules`;
  const q = query(collection(db, 'users', uid, 'rules'), where('ownerId', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => ({ ...(d.data() as AutomationRule), id: d.id }));
      onData(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeUserLogs(
  uid: string,
  onData: (logs: EmailLog[]) => void
): Unsubscribe {
  const path = `users/${uid}/logs`;
  const q = query(collection(db, 'users', uid, 'logs'), where('ownerId', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => ({ ...(d.data() as EmailLog), id: d.id }))
        .sort((a, b) => (b.dataInvio || '').localeCompare(a.dataInvio || ''));
      onData(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function upsertOrderInCloud(uid: string, order: Order, existsInCloud: boolean): Promise<void> {
  const safeId = sanitizeDocId(order.id);
  const path = `users/${uid}/orders/${safeId}`;
  const docRef = doc(db, 'users', uid, 'orders', safeId);
  try {
    if (existsInCloud) {
      const { payload } = buildOrderPayload(order, uid, false);
      await updateDoc(docRef, payload);
    } else {
      const { payload } = buildOrderPayload(order, uid, true);
      await setDoc(docRef, payload);
    }
  } catch (err) {
    handleFirestoreError(err, existsInCloud ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function batchCreateOrdersInCloud(uid: string, orders: Order[]): Promise<void> {
  const path = `users/${uid}/orders`;
  try {
    const batch = writeBatch(db);
    for (const o of orders) {
      const { safeId, payload } = buildOrderPayload(o, uid, true);
      batch.set(doc(db, 'users', uid, 'orders', safeId), payload);
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function batchSyncImportedOrdersInCloud(
  uid: string,
  ordersToUpsert: Order[],
  existingCloudIds: Set<string>,
  orderIdsToDelete: string[] = []
): Promise<void> {
  const path = `users/${uid}/orders`;
  try {
    const ops: Array<() => void> = [];
    const CHUNK_SIZE = 400;

    type BatchOp =
      | { type: 'delete'; safeId: string }
      | { type: 'update'; safeId: string; payload: Record<string, unknown> }
      | { type: 'set'; safeId: string; payload: Record<string, unknown> };

    const queue: BatchOp[] = [];

    for (const delId of orderIdsToDelete) {
      queue.push({ type: 'delete', safeId: sanitizeDocId(delId) });
    }

    for (const o of ordersToUpsert) {
      const safeId = sanitizeDocId(o.id);
      const exists = existingCloudIds.has(safeId);
      const { payload } = buildOrderPayload(o, uid, !exists);
      if (exists) {
        queue.push({ type: 'update', safeId, payload });
      } else {
        queue.push({ type: 'set', safeId, payload });
      }
    }

    for (let i = 0; i < queue.length; i += CHUNK_SIZE) {
      const chunk = queue.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const op of chunk) {
        const ref = doc(db, 'users', uid, 'orders', op.safeId);
        if (op.type === 'delete') {
          batch.delete(ref);
        } else if (op.type === 'update') {
          batch.update(ref, op.payload);
        } else {
          batch.set(ref, op.payload);
        }
      }
      await batch.commit();
    }
    void ops;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteOrderInCloud(uid: string, orderId: string): Promise<void> {
  const safeId = sanitizeDocId(orderId);
  const path = `users/${uid}/orders/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'orders', safeId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function upsertTemplateInCloud(uid: string, tpl: EmailTemplate, existsInCloud: boolean): Promise<void> {
  const safeId = sanitizeDocId(tpl.id);
  const path = `users/${uid}/templates/${safeId}`;
  const docRef = doc(db, 'users', uid, 'templates', safeId);
  try {
    if (existsInCloud) {
      const { payload } = buildTemplatePayload(tpl, uid, false);
      await updateDoc(docRef, payload);
    } else {
      const { payload } = buildTemplatePayload(tpl, uid, true);
      await setDoc(docRef, payload);
    }
  } catch (err) {
    handleFirestoreError(err, existsInCloud ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteTemplateInCloud(uid: string, tplId: string): Promise<void> {
  const safeId = sanitizeDocId(tplId);
  const path = `users/${uid}/templates/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'templates', safeId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function upsertRuleInCloud(uid: string, rule: AutomationRule, existsInCloud: boolean): Promise<void> {
  const safeId = sanitizeDocId(rule.id);
  const path = `users/${uid}/rules/${safeId}`;
  const docRef = doc(db, 'users', uid, 'rules', safeId);
  try {
    if (existsInCloud) {
      const { payload } = buildRulePayload(rule, uid, false);
      await updateDoc(docRef, payload);
    } else {
      const { payload } = buildRulePayload(rule, uid, true);
      await setDoc(docRef, payload);
    }
  } catch (err) {
    handleFirestoreError(err, existsInCloud ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteRuleInCloud(uid: string, ruleId: string): Promise<void> {
  const safeId = sanitizeDocId(ruleId);
  const path = `users/${uid}/rules/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'rules', safeId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function batchUpsertRulesInCloud(
  uid: string,
  rules: AutomationRule[],
  existingCloudIds: Set<string>
): Promise<void> {
  const path = `users/${uid}/rules`;
  try {
    const batch = writeBatch(db);
    for (const rule of rules) {
      const safeId = sanitizeDocId(rule.id);
      const exists = existingCloudIds.has(safeId);
      const { payload } = buildRulePayload(rule, uid, !exists);
      const ref = doc(db, 'users', uid, 'rules', safeId);
      if (exists) {
        batch.update(ref, payload);
      } else {
        batch.set(ref, payload);
      }
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function addLogInCloud(uid: string, log: EmailLog): Promise<void> {
  const { safeId, payload } = buildLogPayload(log, uid);
  const path = `users/${uid}/logs/${safeId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'logs', safeId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function clearLogsInCloud(uid: string, logIds: string[]): Promise<void> {
  const path = `users/${uid}/logs`;
  try {
    const batch = writeBatch(db);
    for (const id of logIds) {
      batch.delete(doc(db, 'users', uid, 'logs', sanitizeDocId(id)));
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ==========================================
// PLACEHOLDERS SYNC
// ==========================================
export function buildPlaceholderPayload(
  ph: PlaceholderDefinition,
  uid: string,
  isCreate: boolean
) {
  const safeId = sanitizeDocId(ph.id);
  const base: Record<string, unknown> = {
    tag: clampStr(ph.tag || '{{custom}}', 120, '{{custom}}'),
    label: clampStr(ph.label || 'Segnaposto', 200, 'Segnaposto'),
    example: clampStr(ph.example || '', 300),
    group: clampStr(ph.group || 'Personalizzato', 60, 'Personalizzato'),
    sourceField: clampStr(ph.sourceField || 'custom', 80),
    customValue: clampStr(ph.customValue || '', 2000),
    updatedAt: serverTimestamp(),
  };
  if (isCreate) {
    base.id = safeId;
    base.ownerId = uid;
    base.createdAt = serverTimestamp();
  }
  return { safeId, payload: base };
}

export function subscribeUserPlaceholders(
  uid: string,
  onData: (placeholders: PlaceholderDefinition[]) => void
): Unsubscribe {
  const path = `users/${uid}/placeholders`;
  const q = query(collection(db, 'users', uid, 'placeholders'), where('ownerId', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => ({ ...(d.data() as PlaceholderDefinition), id: d.id }));
      onData(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function replaceAllPlaceholdersInCloud(
  uid: string,
  nextPlaceholders: PlaceholderDefinition[],
  existingCloudIds: Set<string>
): Promise<void> {
  const path = `users/${uid}/placeholders`;
  try {
    const batch = writeBatch(db);
    const nextSafeIds = new Set(nextPlaceholders.map((p) => sanitizeDocId(p.id)));
    for (const oldId of existingCloudIds) {
      if (!nextSafeIds.has(oldId)) {
        batch.delete(doc(db, 'users', uid, 'placeholders', oldId));
      }
    }
    for (const p of nextPlaceholders) {
      const safeId = sanitizeDocId(p.id);
      const exists = existingCloudIds.has(safeId);
      const { payload } = buildPlaceholderPayload(p, uid, !exists);
      const ref = doc(db, 'users', uid, 'placeholders', safeId);
      if (exists) {
        batch.update(ref, payload);
      } else {
        batch.set(ref, payload);
      }
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

// ==========================================
// GOOGLE DRIVE TARGETS SYNC (Metadata Only)
// ==========================================
export function buildDriveTargetPayload(
  target: DriveSyncTarget,
  uid: string,
  isCreate: boolean
) {
  const safeId = sanitizeDocId(target.id);
  const base: Record<string, unknown> = {
    email: clampStr(target.email, 200),
    displayName: clampStr(target.displayName || '', 150),
    fileId: clampStr(target.fileId || '', 200),
    fileName: clampStr(target.fileName || 'PCCDesk_Lavorazioni.xlsx', 200),
    autoSync: Boolean(target.autoSync),
    lastSyncedAt: clampStr(target.lastSyncedAt || '', 60),
    lastStatus: clampStr(target.lastStatus || 'pending_auth', 40),
    lastError: clampStr(target.lastError || '', 500),
    updatedAt: serverTimestamp(),
  };
  if (isCreate) {
    base.id = safeId;
    base.ownerId = uid;
    base.createdAt = serverTimestamp();
  }
  return { safeId, payload: base };
}

export function subscribeUserDriveTargets(
  uid: string,
  onData: (targets: DriveSyncTarget[]) => void
): Unsubscribe {
  const path = `users/${uid}/driveTargets`;
  const q = query(collection(db, 'users', uid, 'driveTargets'), where('ownerId', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => ({ ...(d.data() as DriveSyncTarget), id: d.id }));
      onData(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function upsertDriveTargetInCloud(
  uid: string,
  target: DriveSyncTarget,
  existsInCloud: boolean
): Promise<void> {
  const safeId = sanitizeDocId(target.id);
  const path = `users/${uid}/driveTargets/${safeId}`;
  const ref = doc(db, 'users', uid, 'driveTargets', safeId);
  try {
    if (existsInCloud) {
      const { payload } = buildDriveTargetPayload(target, uid, false);
      await updateDoc(ref, payload);
    } else {
      const { payload } = buildDriveTargetPayload(target, uid, true);
      await setDoc(ref, payload);
    }
  } catch (err) {
    handleFirestoreError(err, existsInCloud ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteDriveTargetInCloud(uid: string, targetId: string): Promise<void> {
  const safeId = sanitizeDocId(targetId);
  const path = `users/${uid}/driveTargets/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'driveTargets', safeId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ==========================================
// SECURITY CONFIG & GLOBAL LOCK SYNC
// ==========================================
export function subscribeUserSecurityConfig(
  uid: string,
  onData: (cfg: SecurityConfig | null) => void
): Unsubscribe {
  const path = `users/${uid}/security/main`;
  return onSnapshot(
    doc(db, 'users', uid, 'security', 'main'),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      const d = snap.data() as Record<string, unknown>;
      onData({
        adminEmail: (d.adminEmail as string) || 'pires82@libero.it',
        accessPasswordEnabled: Boolean(d.accessPasswordEnabled),
        accessPasswordHash: (d.accessPasswordHash as string) || undefined,
        passepartoutHash: (d.passepartoutHash as string) || undefined,
        isLocked: Boolean(d.isLocked),
        lockReason: (d.lockReason as string) || undefined,
        lockedAt: (d.lockedAt as string) || undefined,
        updatedBy: (d.updatedBy as string) || undefined,
      });
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

export async function saveSecurityConfigInCloud(
  uid: string,
  cfg: SecurityConfig,
  existsInCloud: boolean
): Promise<void> {
  const path = `users/${uid}/security/main`;
  const ref = doc(db, 'users', uid, 'security', 'main');
  const payload: Record<string, unknown> = {
    adminEmail: clampStr(cfg.adminEmail || 'pires82@libero.it', 200),
    accessPasswordEnabled: Boolean(cfg.accessPasswordEnabled),
    accessPasswordHash: clampStr(cfg.accessPasswordHash || '', 128),
    passepartoutHash: clampStr(cfg.passepartoutHash || '', 128),
    isLocked: Boolean(cfg.isLocked),
    lockReason: clampStr(cfg.lockReason || '', 300),
    lockedAt: clampStr(cfg.lockedAt || '', 60),
    updatedBy: clampStr(cfg.updatedBy || 'pires82@libero.it', 200),
    updatedAt: serverTimestamp(),
  };
  try {
    if (existsInCloud) {
      await updateDoc(ref, payload);
    } else {
      await setDoc(ref, {
        ...payload,
        id: 'main',
        ownerId: uid,
        createdAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, existsInCloud ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export function subscribeGlobalLock(
  onData: (lockState: { isLocked: boolean; lockReason?: string; lockedAt?: string } | null) => void
): Unsubscribe {
  const path = 'appConfig/global_lock';
  return onSnapshot(
    doc(db, 'appConfig', 'global_lock'),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      const d = snap.data() as Record<string, unknown>;
      onData({
        isLocked: Boolean(d.isLocked),
        lockReason: (d.lockReason as string) || undefined,
        lockedAt: (d.lockedAt as string) || undefined,
      });
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

export async function saveGlobalLockInCloud(
  isLocked: boolean,
  lockReason?: string,
  lockedAt?: string
): Promise<void> {
  const path = 'appConfig/global_lock';
  const ref = doc(db, 'appConfig', 'global_lock');
  try {
    const snap = await getDoc(ref);
    const payload = {
      id: 'global_lock',
      isLocked: Boolean(isLocked),
      lockReason: clampStr(lockReason || '', 300),
      lockedAt: clampStr(lockedAt || '', 60),
      updatedBy: 'pires82@libero.it',
      updatedAt: serverTimestamp(),
    };
    if (snap.exists()) {
      await updateDoc(ref, {
        isLocked: payload.isLocked,
        lockReason: payload.lockReason,
        lockedAt: payload.lockedAt,
        updatedBy: payload.updatedBy,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, payload);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}
