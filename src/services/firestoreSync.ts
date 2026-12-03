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
  MASTER_ADMIN_EMAIL,
  DETACHED_WORK_EMAIL_MARKER,
  cleanSharedWorkEmailValue,
  getPairedWorkEmail,
  sha256Hex,
} from '../utils/security';
import {
  Order,
  EmailTemplate,
  AutomationRule,
  EmailLog,
  PlaceholderDefinition,
  DriveSyncTarget,
  SecurityConfig,
  WorkspaceContext,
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

export function normalizeAuthorizedEmails(emails?: (string | null | undefined)[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of emails || []) {
    const clean = (raw || '').trim().toLowerCase().slice(0, 200);
    if (clean && clean.includes('@') && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
      if (out.length >= 5) break;
    }
  }
  return out;
}

export async function emailToAccessDocId(email: string): Promise<string> {
  const digest = await sha256Hex(email.trim().toLowerCase());
  return `ACC_${digest.slice(0, 40)}`;
}

function buildScopedCollectionQuery(
  workspaceUid: string,
  colName: string,
  viewerEmail?: string | null,
  isCollaborator?: boolean
) {
  if (isCollaborator && viewerEmail) {
    return query(
      collection(db, 'users', workspaceUid, colName),
      where('authorizedEmails', 'array-contains', viewerEmail.trim().toLowerCase())
    );
  }
  return query(
    collection(db, 'users', workspaceUid, colName),
    where('ownerId', '==', workspaceUid)
  );
}

export function buildOrderPayload(
  order: Order,
  workspaceUid: string,
  isCreate: boolean,
  authorizedEmails?: string[]
) {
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

  const cleanAuth = normalizeAuthorizedEmails(authorizedEmails);

  const hasAttivazioniServizi = Boolean(
    order.attivazioniServizi?.allineamento ||
      order.attivazioniServizi?.scadenze ||
      order.attivazioniServizi?.altro
  );
  const hasReportServizi = Boolean(
    order.reportServizi?.allineamento || order.reportServizi?.scadenze
  );

  const base: Record<string, unknown> = {
    ...(cleanAuth.length > 0 ? { authorizedEmails: cleanAuth } : {}),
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
    ...(hasAttivazioniServizi
      ? {
          attivazioniServizi: {
            allineamento: clampStr(order.attivazioniServizi?.allineamento || '', 60),
            scadenze: clampStr(order.attivazioniServizi?.scadenze || '', 60),
            altro: clampStr(order.attivazioniServizi?.altro || '', 60),
          },
        }
      : {}),
    fattoStepPrecedente: clampStr(order.fattoStepPrecedente || 'No', 20),
    dataOraReport: clampStr(order.dataOraReport || '', 60),
    ...(hasReportServizi
      ? {
          reportServizi: {
            allineamento: clampStr(order.reportServizi?.allineamento || '', 60),
            scadenze: clampStr(order.reportServizi?.scadenze || '', 60),
          },
        }
      : {}),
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
    cestinato: Boolean(order.cestinato),
    cestinatoAt: clampStr(order.cestinatoAt || '', 60),
    updatedAt: serverTimestamp(),
  };

  if (isCreate) {
    base.id = safeId;
    base.ownerId = workspaceUid;
    base.createdAt = serverTimestamp();
  }

  return { safeId, payload: base };
}

export function buildTemplatePayload(
  tpl: EmailTemplate,
  workspaceUid: string,
  isCreate: boolean,
  authorizedEmails?: string[]
) {
  const safeId = sanitizeDocId(tpl.id);
  const cleanAuth = normalizeAuthorizedEmails(authorizedEmails);
  const base: Record<string, unknown> = {
    ...(cleanAuth.length > 0 ? { authorizedEmails: cleanAuth } : {}),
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
    base.ownerId = workspaceUid;
    base.createdAt = serverTimestamp();
  }
  return { safeId, payload: base };
}

export function buildRulePayload(
  rule: AutomationRule,
  workspaceUid: string,
  isCreate: boolean,
  authorizedEmails?: string[]
) {
  const safeId = sanitizeDocId(rule.id);
  const cleanAuth = normalizeAuthorizedEmails(authorizedEmails);
  const base: Record<string, unknown> = {
    ...(cleanAuth.length > 0 ? { authorizedEmails: cleanAuth } : {}),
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
    base.ownerId = workspaceUid;
    base.createdAt = serverTimestamp();
  }
  return { safeId, payload: base };
}

export function buildLogPayload(
  log: EmailLog,
  workspaceUid: string,
  authorizedEmails?: string[]
) {
  const safeId = sanitizeDocId(log.id);
  const cleanAuth = normalizeAuthorizedEmails(authorizedEmails);
  return {
    safeId,
    payload: {
      id: safeId,
      ownerId: workspaceUid,
      ...(cleanAuth.length > 0 ? { authorizedEmails: cleanAuth } : {}),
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

export async function ensureUserWorkspace(
  user: User,
  preferredSharedWorkEmail = ''
): Promise<{ sharedWorkEmail: string; authorizedEmails: string[]; isExplicitlyDetached: boolean }> {
  const userPath = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);
  const ownerEmail = clampStr((user.email || '').trim().toLowerCase(), 200);
  try {
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      const isDetachedReq = preferredSharedWorkEmail.trim() === DETACHED_WORK_EMAIL_MARKER;
      const cleanWork = isDetachedReq ? '' : cleanSharedWorkEmailValue(preferredSharedWorkEmail);
      const effectiveWork =
        cleanWork && cleanWork !== ownerEmail && cleanWork.includes('@') ? cleanWork : '';
      const authorizedEmails = normalizeAuthorizedEmails([ownerEmail, effectiveWork]);
      await setDoc(userRef, {
        uid: user.uid,
        email: ownerEmail,
        displayName: clampStr(user.displayName || '', 150),
        sharedWorkEmail: isDetachedReq ? DETACHED_WORK_EMAIL_MARKER : effectiveWork,
        authorizedEmails,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return {
        sharedWorkEmail: effectiveWork,
        authorizedEmails,
        isExplicitlyDetached: isDetachedReq,
      };
    } else {
      const data = snap.data() as Record<string, unknown>;
      const rawCloudWork = clampStr(data.sharedWorkEmail || '', 200).trim();
      const isExplicitlyDetached =
        rawCloudWork === DETACHED_WORK_EMAIL_MARKER ||
        preferredSharedWorkEmail.trim() === DETACHED_WORK_EMAIL_MARKER;
      if (isExplicitlyDetached) {
        const authorizedEmails = normalizeAuthorizedEmails([ownerEmail]);
        await updateDoc(userRef, {
          email: ownerEmail,
          displayName: clampStr(user.displayName || '', 150),
          sharedWorkEmail: DETACHED_WORK_EMAIL_MARKER,
          authorizedEmails,
          updatedAt: serverTimestamp(),
        });
        return { sharedWorkEmail: '', authorizedEmails, isExplicitlyDetached: true };
      }

      const cloudWork = cleanSharedWorkEmailValue(rawCloudWork);
      const prefClean = cleanSharedWorkEmailValue(preferredSharedWorkEmail);
      const candidateWork = cloudWork || (prefClean !== ownerEmail ? prefClean : '');
      const effectiveWork =
        candidateWork && candidateWork !== ownerEmail && candidateWork.includes('@')
          ? candidateWork
          : '';
      const authorizedEmails = normalizeAuthorizedEmails([
        ownerEmail,
        effectiveWork,
        ...(Array.isArray(data.authorizedEmails) ? (data.authorizedEmails as string[]) : []),
      ]);
      await updateDoc(userRef, {
        email: ownerEmail,
        displayName: clampStr(user.displayName || '', 150),
        sharedWorkEmail: effectiveWork,
        authorizedEmails,
        updatedAt: serverTimestamp(),
      });
      return { sharedWorkEmail: effectiveWork, authorizedEmails, isExplicitlyDetached: false };
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, userPath);
  }
}

export async function resolveWorkspaceContext(
  user: User,
  preferredLocalWorkEmail = ''
): Promise<WorkspaceContext & { isExplicitlyDetached?: boolean }> {
  const myEmail = (user.email || '').trim().toLowerCase();
  const isMasterOwner = myEmail === MASTER_ADMIN_EMAIL.toLowerCase();

  // Primary owner (birredda@gmail.com) NEVER resolves as a collaborator on another user's workspace;
  // only secondary/work accounts check workspaceAccess to join birredda@gmail.com's master workspace.
  if (myEmail && !isMasterOwner) {
    try {
      const accessId = await emailToAccessDocId(myEmail);
      const accessSnap = await getDoc(doc(db, 'workspaceAccess', accessId));
      if (accessSnap.exists()) {
        const accessData = accessSnap.data() as Record<string, unknown>;
        const targetWorkspaceId = clampStr(accessData.workspaceId || '', 128);
        const targetOwnerEmail = clampStr(accessData.ownerEmail || '', 200).toLowerCase();
        if (targetWorkspaceId && targetWorkspaceId !== user.uid) {
          const ownerDocSnap = await getDoc(doc(db, 'users', targetWorkspaceId));
          if (ownerDocSnap.exists()) {
            const ownerData = ownerDocSnap.data() as Record<string, unknown>;
            const ownerAuthEmails = normalizeAuthorizedEmails(
              Array.isArray(ownerData.authorizedEmails)
                ? (ownerData.authorizedEmails as string[])
                : [targetOwnerEmail, myEmail]
            );
            if (ownerAuthEmails.includes(myEmail)) {
              return {
                workspaceUid: targetWorkspaceId,
                isCollaborator: true,
                ownerEmail: targetOwnerEmail || clampStr(ownerData.email || '', 200).toLowerCase(),
                sharedWorkEmail: myEmail,
                authorizedEmails: ownerAuthEmails,
              };
            }
          }
        }
      }
    } catch {
      // No shared invite found or access denied — fall back cleanly to user's own workspace
    }
  }

  const isDetachedLocal = preferredLocalWorkEmail.trim() === DETACHED_WORK_EMAIL_MARKER;
  const effectivePreferred = isDetachedLocal
    ? DETACHED_WORK_EMAIL_MARKER
    : cleanSharedWorkEmailValue(preferredLocalWorkEmail) || getPairedWorkEmail(myEmail);
  const ws = await ensureUserWorkspace(user, effectivePreferred);
  return {
    workspaceUid: user.uid,
    isCollaborator: false,
    ownerEmail: myEmail,
    sharedWorkEmail: ws.sharedWorkEmail,
    authorizedEmails: ws.authorizedEmails,
    isExplicitlyDetached: ws.isExplicitlyDetached,
  };
}

export async function syncSharedWorkEmailInCloud(
  ownerUser: User,
  nextWorkEmail: string,
  previousWorkEmail = ''
): Promise<{ sharedWorkEmail: string; authorizedEmails: string[]; isExplicitlyDetached: boolean }> {
  const uid = ownerUser.uid;
  const ownerEmail = (ownerUser.email || '').trim().toLowerCase();
  const rawNext = nextWorkEmail.trim();
  const isDetaching = rawNext === '' || rawNext === DETACHED_WORK_EMAIL_MARKER;
  const cleanNext = isDetaching ? '' : cleanSharedWorkEmailValue(rawNext);
  const effectiveNext =
    cleanNext && cleanNext !== ownerEmail && cleanNext.includes('@') ? cleanNext : '';
  const dbStoredWorkEmail = isDetaching ? DETACHED_WORK_EMAIL_MARKER : effectiveNext;
  const authorizedEmails = normalizeAuthorizedEmails([ownerEmail, effectiveNext]);

  const userRef = doc(db, 'users', uid);
  const userSnap = await getDoc(userRef);
  const prevCloudWork = userSnap.exists()
    ? cleanSharedWorkEmailValue(
        clampStr((userSnap.data() as Record<string, unknown>).sharedWorkEmail || '', 200)
      )
    : '';
  const effectivePrev = (
    cleanSharedWorkEmailValue(previousWorkEmail) ||
    prevCloudWork ||
    getPairedWorkEmail(ownerEmail)
  )
    .trim()
    .toLowerCase();

  try {
    if (userSnap.exists()) {
      await updateDoc(userRef, {
        sharedWorkEmail: dbStoredWorkEmail,
        authorizedEmails,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(userRef, {
        uid,
        email: ownerEmail,
        displayName: clampStr(ownerUser.displayName || '', 150),
        sharedWorkEmail: dbStoredWorkEmail,
        authorizedEmails,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    // Remove previous collaborator mapping FIRST if changed/detached
    if (effectivePrev && effectivePrev !== effectiveNext) {
      const oldAccessId = await emailToAccessDocId(effectivePrev);
      await deleteDoc(doc(db, 'workspaceAccess', oldAccessId)).catch(() => {});
    }

    // Create/update deterministic collaborator mapping when sharing is active
    if (effectiveNext) {
      const newAccessId = await emailToAccessDocId(effectiveNext);
      const accessRef = doc(db, 'workspaceAccess', newAccessId);
      const existingAccess = await getDoc(accessRef).catch(() => null);
      if (existingAccess && existingAccess.exists()) {
        await updateDoc(accessRef, {
          collaboratorEmail: effectiveNext,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(accessRef, {
          id: newAccessId,
          ownerId: uid,
          workspaceId: uid,
          ownerEmail,
          collaboratorEmail: effectiveNext,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }

    // Propagate authorizedEmails across all existing subcollection docs (resilient per collection)
    const subcollections = [
      'orders',
      'templates',
      'rules',
      'logs',
      'placeholders',
      'driveTargets',
      'security',
    ] as const;

    for (const colName of subcollections) {
      try {
        const snap = await getDocs(
          query(collection(db, 'users', uid, colName), where('ownerId', '==', uid))
        );
        if (snap.empty) continue;
        const docs = snap.docs;
        for (let i = 0; i < docs.length; i += 400) {
          const chunk = docs.slice(i, i + 400);
          const batch = writeBatch(db);
          for (const d of chunk) {
            batch.update(d.ref, {
              authorizedEmails,
              updatedAt: serverTimestamp(),
            });
          }
          await batch.commit();
        }
      } catch (colErr) {
        console.warn(`Sync authorizedEmails warning on ${colName}:`, colErr);
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
  }

  return {
    sharedWorkEmail: effectiveNext,
    authorizedEmails,
    isExplicitlyDetached: isDetaching,
  };
}

export async function migrateLocalDataToCloudIfNeeded(
  workspaceUid: string,
  localOrders: Order[],
  localTemplates: EmailTemplate[],
  localRules: AutomationRule[],
  localLogs: EmailLog[],
  localPlaceholders: PlaceholderDefinition[] = [],
  authorizedEmails?: string[]
): Promise<{ migratedCount: number }> {
  let migratedCount = 0;
  const CHUNK_SIZE = 400;

  try {
    const existingOrders = await getDocs(
      query(collection(db, 'users', workspaceUid, 'orders'), where('ownerId', '==', workspaceUid))
    );
    if (existingOrders.empty && localOrders.length > 0) {
      for (let i = 0; i < localOrders.length; i += CHUNK_SIZE) {
        const chunk = localOrders.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        for (const o of chunk) {
          const { safeId, payload } = buildOrderPayload(o, workspaceUid, true, authorizedEmails);
          batch.set(doc(db, 'users', workspaceUid, 'orders', safeId), payload);
          migratedCount++;
        }
        await batch.commit();
      }
    }
  } catch (err) {
    console.warn('Migration orders warning:', err);
  }

  try {
    const existingTemplates = await getDocs(
      query(collection(db, 'users', workspaceUid, 'templates'), where('ownerId', '==', workspaceUid))
    );
    if (existingTemplates.empty && localTemplates.length > 0) {
      for (let i = 0; i < localTemplates.length; i += CHUNK_SIZE) {
        const chunk = localTemplates.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        for (const t of chunk) {
          const { safeId, payload } = buildTemplatePayload(t, workspaceUid, true, authorizedEmails);
          batch.set(doc(db, 'users', workspaceUid, 'templates', safeId), payload);
        }
        await batch.commit();
      }
    }
  } catch (err) {
    console.warn('Migration templates warning:', err);
  }

  try {
    const existingRules = await getDocs(
      query(collection(db, 'users', workspaceUid, 'rules'), where('ownerId', '==', workspaceUid))
    );
    if (existingRules.empty && localRules.length > 0) {
      for (let i = 0; i < localRules.length; i += CHUNK_SIZE) {
        const chunk = localRules.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        for (const r of chunk) {
          const { safeId, payload } = buildRulePayload(r, workspaceUid, true, authorizedEmails);
          batch.set(doc(db, 'users', workspaceUid, 'rules', safeId), payload);
        }
        await batch.commit();
      }
    }
  } catch (err) {
    console.warn('Migration rules warning:', err);
  }

  try {
    const existingLogs = await getDocs(
      query(collection(db, 'users', workspaceUid, 'logs'), where('ownerId', '==', workspaceUid))
    );
    if (existingLogs.empty && localLogs.length > 0) {
      const slicedLogs = localLogs.slice(0, 100);
      const batch = writeBatch(db);
      for (const l of slicedLogs) {
        const { safeId, payload } = buildLogPayload(l, workspaceUid, authorizedEmails);
        batch.set(doc(db, 'users', workspaceUid, 'logs', safeId), payload);
      }
      await batch.commit();
    }
  } catch (err) {
    console.warn('Migration logs warning:', err);
  }

  try {
    const existingPh = await getDocs(
      query(collection(db, 'users', workspaceUid, 'placeholders'), where('ownerId', '==', workspaceUid))
    );
    if (existingPh.empty && localPlaceholders.length > 0) {
      for (let i = 0; i < localPlaceholders.length; i += CHUNK_SIZE) {
        const chunk = localPlaceholders.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        for (const p of chunk) {
          const { safeId, payload } = buildPlaceholderPayload(p, workspaceUid, true, authorizedEmails);
          batch.set(doc(db, 'users', workspaceUid, 'placeholders', safeId), payload);
        }
        await batch.commit();
      }
    }
  } catch (err) {
    console.warn('Migration placeholders warning:', err);
  }

  return { migratedCount };
}

export async function mergePersonalCloudDataIntoSharedWorkspace(
  user: User,
  wsCtx: WorkspaceContext
): Promise<number> {
  if (!wsCtx.isCollaborator || !wsCtx.workspaceUid || wsCtx.workspaceUid === user.uid) {
    return 0;
  }
  const myEmail = (user.email || '').trim().toLowerCase();
  if (!myEmail) return 0;

  const sourceUid = user.uid;
  const targetUid = wsCtx.workspaceUid;
  const authEmails = wsCtx.authorizedEmails;
  const CHUNK_SIZE = 400;
  let mergedCount = 0;

  const collectionsToMerge = [
    'orders',
    'templates',
    'rules',
    'placeholders',
    'driveTargets',
    'logs',
  ] as const;

  for (const colName of collectionsToMerge) {
    try {
      const sourceSnap = await getDocs(
        query(collection(db, 'users', sourceUid, colName), where('ownerId', '==', sourceUid))
      );
      if (sourceSnap.empty) continue;

      const targetSnap = await getDocs(
        buildScopedCollectionQuery(targetUid, colName, myEmail, true)
      );
      const existingTargetIds = new Set(targetSnap.docs.map((d) => sanitizeDocId(d.id)));

      const docsToCopy = sourceSnap.docs.filter(
        (d) => !existingTargetIds.has(sanitizeDocId(d.id))
      );

      for (let i = 0; i < docsToCopy.length; i += CHUNK_SIZE) {
        const chunk = docsToCopy.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        for (const d of chunk) {
          const raw = { ...(d.data() as Record<string, unknown>), id: d.id };
          let safeId = sanitizeDocId(d.id);
          let payload: Record<string, unknown>;

          if (colName === 'orders') {
            ({ safeId, payload } = buildOrderPayload(raw as unknown as Order, targetUid, true, authEmails));
          } else if (colName === 'templates') {
            ({ safeId, payload } = buildTemplatePayload(raw as unknown as EmailTemplate, targetUid, true, authEmails));
          } else if (colName === 'rules') {
            ({ safeId, payload } = buildRulePayload(raw as unknown as AutomationRule, targetUid, true, authEmails));
          } else if (colName === 'placeholders') {
            ({ safeId, payload } = buildPlaceholderPayload(raw as unknown as PlaceholderDefinition, targetUid, true, authEmails));
          } else if (colName === 'driveTargets') {
            ({ safeId, payload } = buildDriveTargetPayload(raw as unknown as DriveSyncTarget, targetUid, true, authEmails));
          } else {
            ({ safeId, payload } = buildLogPayload(raw as unknown as EmailLog, targetUid, authEmails));
          }

          batch.set(doc(db, 'users', targetUid, colName, safeId), payload);
          mergedCount++;
        }
        await batch.commit();
      }

      // Clean up migrated source copies so subsequent deletions in shared workspace don't resurrect
      const allSourceDocs = sourceSnap.docs;
      for (let i = 0; i < allSourceDocs.length; i += CHUNK_SIZE) {
        const chunk = allSourceDocs.slice(i, i + CHUNK_SIZE);
        const delBatch = writeBatch(db);
        for (const d of chunk) {
          delBatch.delete(d.ref);
        }
        await delBatch.commit();
      }
    } catch (err) {
      console.warn(`Merge collection ${colName} warning:`, err);
    }
  }

  return mergedCount;
}

/**
 * Ensures birredda@gmail.com (MASTER_ADMIN_EMAIL) adopts any data previously created under
 * a secondary/work account workspace into birredda@gmail.com's own primary workspace (ownerId = masterUser.uid).
 */
export async function adoptLegacyCollaboratorWorkspaceIfNeeded(
  masterUser: User,
  wsCtx: WorkspaceContext
): Promise<number> {
  const myEmail = (masterUser.email || '').trim().toLowerCase();
  if (!myEmail || myEmail !== MASTER_ADMIN_EMAIL.toLowerCase() || wsCtx.isCollaborator) {
    return 0;
  }

  try {
    const accessId = await emailToAccessDocId(myEmail);
    const accessSnap = await getDoc(doc(db, 'workspaceAccess', accessId));
    if (!accessSnap.exists()) return 0;

    const accessData = accessSnap.data() as Record<string, unknown>;
    const legacyWorkspaceId = clampStr(accessData.workspaceId || '', 128);
    if (!legacyWorkspaceId || legacyWorkspaceId === masterUser.uid) return 0;

    const targetUid = masterUser.uid;
    const authEmails = wsCtx.authorizedEmails;
    const CHUNK_SIZE = 400;
    let adoptedCount = 0;

    const collectionsToAdopt = [
      'orders',
      'templates',
      'rules',
      'placeholders',
      'driveTargets',
      'logs',
    ] as const;

    for (const colName of collectionsToAdopt) {
      try {
        const sourceSnap = await getDocs(
          buildScopedCollectionQuery(legacyWorkspaceId, colName, myEmail, true)
        );
        if (sourceSnap.empty) continue;

        const targetSnap = await getDocs(
          query(collection(db, 'users', targetUid, colName), where('ownerId', '==', targetUid))
        );
        const existingTargetIds = new Set(targetSnap.docs.map((d) => sanitizeDocId(d.id)));
        const docsToCopy = sourceSnap.docs.filter(
          (d) => !existingTargetIds.has(sanitizeDocId(d.id))
        );

        for (let i = 0; i < docsToCopy.length; i += CHUNK_SIZE) {
          const chunk = docsToCopy.slice(i, i + CHUNK_SIZE);
          const batch = writeBatch(db);
          for (const d of chunk) {
            const raw = { ...(d.data() as Record<string, unknown>), id: d.id };
            let safeId = sanitizeDocId(d.id);
            let payload: Record<string, unknown>;

            if (colName === 'orders') {
              ({ safeId, payload } = buildOrderPayload(raw as unknown as Order, targetUid, true, authEmails));
            } else if (colName === 'templates') {
              ({ safeId, payload } = buildTemplatePayload(raw as unknown as EmailTemplate, targetUid, true, authEmails));
            } else if (colName === 'rules') {
              ({ safeId, payload } = buildRulePayload(raw as unknown as AutomationRule, targetUid, true, authEmails));
            } else if (colName === 'placeholders') {
              ({ safeId, payload } = buildPlaceholderPayload(raw as unknown as PlaceholderDefinition, targetUid, true, authEmails));
            } else if (colName === 'driveTargets') {
              ({ safeId, payload } = buildDriveTargetPayload(raw as unknown as DriveSyncTarget, targetUid, true, authEmails));
            } else {
              ({ safeId, payload } = buildLogPayload(raw as unknown as EmailLog, targetUid, authEmails));
            }

            batch.set(doc(db, 'users', targetUid, colName, safeId), payload);
            adoptedCount++;
          }
          await batch.commit();
        }
      } catch (err) {
        console.warn(`Adopt legacy ${colName} warning:`, err);
      }
    }

    return adoptedCount;
  } catch (err) {
    console.warn('Adopt legacy collaborator workspace warning:', err);
    return 0;
  }
}

export function subscribeUserOrders(
  workspaceUid: string,
  onData: (orders: Order[]) => void,
  onError?: (err: Error) => void,
  viewerEmail?: string | null,
  isCollaborator = false
): Unsubscribe {
  const path = `users/${workspaceUid}/orders`;
  const q = buildScopedCollectionQuery(workspaceUid, 'orders', viewerEmail, isCollaborator);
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
          attivazioniServizi: (data.attivazioniServizi as Order['attivazioniServizi']) || undefined,
          dataOraReport: (data.dataOraReport as string) || undefined,
          reportServizi: (data.reportServizi as Order['reportServizi']) || undefined,
          dataFattura: (data.dataFattura as string) || undefined,
          gestionale: (data.gestionale as string) || undefined,
          note: (data.note as string) || undefined,
          anniArretrati: (data.anniArretrati as string) || undefined,
          meseAcquisto: (data.meseAcquisto as string) || undefined,
          altriServizi: Array.isArray(data.altriServizi) ? data.altriServizi : [],
          costiServizi: (data.costiServizi as Order['costiServizi']) || undefined,
          storicoModifiche: Array.isArray(data.storicoModifiche) ? data.storicoModifiche : [],
          cestinato: Boolean(data.cestinato),
          cestinatoAt: (data.cestinatoAt as string) || undefined,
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
  workspaceUid: string,
  onData: (templates: EmailTemplate[]) => void,
  viewerEmail?: string | null,
  isCollaborator = false
): Unsubscribe {
  const path = `users/${workspaceUid}/templates`;
  const q = buildScopedCollectionQuery(workspaceUid, 'templates', viewerEmail, isCollaborator);
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => ({ ...(d.data() as EmailTemplate), id: d.id }));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (e) {
        console.warn('Templates listener warning:', e);
      }
    }
  );
}

export function subscribeUserRules(
  workspaceUid: string,
  onData: (rules: AutomationRule[]) => void,
  viewerEmail?: string | null,
  isCollaborator = false
): Unsubscribe {
  const path = `users/${workspaceUid}/rules`;
  const q = buildScopedCollectionQuery(workspaceUid, 'rules', viewerEmail, isCollaborator);
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => ({ ...(d.data() as AutomationRule), id: d.id }));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (e) {
        console.warn('Rules listener warning:', e);
      }
    }
  );
}

export function subscribeUserLogs(
  workspaceUid: string,
  onData: (logs: EmailLog[]) => void,
  viewerEmail?: string | null,
  isCollaborator = false
): Unsubscribe {
  const path = `users/${workspaceUid}/logs`;
  const q = buildScopedCollectionQuery(workspaceUid, 'logs', viewerEmail, isCollaborator);
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => ({ ...(d.data() as EmailLog), id: d.id }))
        .sort((a, b) => (b.dataInvio || '').localeCompare(a.dataInvio || ''));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (e) {
        console.warn('Logs listener warning:', e);
      }
    }
  );
}

export async function upsertOrderInCloud(
  workspaceUid: string,
  order: Order,
  existsInCloud: boolean,
  authorizedEmails?: string[]
): Promise<void> {
  const safeId = sanitizeDocId(order.id);
  const path = `users/${workspaceUid}/orders/${safeId}`;
  const docRef = doc(db, 'users', workspaceUid, 'orders', safeId);
  try {
    if (existsInCloud) {
      const { payload } = buildOrderPayload(order, workspaceUid, false, authorizedEmails);
      await updateDoc(docRef, payload);
    } else {
      const { payload } = buildOrderPayload(order, workspaceUid, true, authorizedEmails);
      await setDoc(docRef, payload);
    }
  } catch (err) {
    handleFirestoreError(err, existsInCloud ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function batchCreateOrdersInCloud(
  workspaceUid: string,
  orders: Order[],
  authorizedEmails?: string[]
): Promise<void> {
  const path = `users/${workspaceUid}/orders`;
  try {
    const batch = writeBatch(db);
    for (const o of orders) {
      const { safeId, payload } = buildOrderPayload(o, workspaceUid, true, authorizedEmails);
      batch.set(doc(db, 'users', workspaceUid, 'orders', safeId), payload);
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function batchSyncImportedOrdersInCloud(
  workspaceUid: string,
  ordersToUpsert: Order[],
  existingCloudIds: Set<string>,
  orderIdsToDelete: string[] = [],
  authorizedEmails?: string[]
): Promise<void> {
  const path = `users/${workspaceUid}/orders`;
  try {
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
      const { payload } = buildOrderPayload(o, workspaceUid, !exists, authorizedEmails);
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
        const ref = doc(db, 'users', workspaceUid, 'orders', op.safeId);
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
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteOrderInCloud(workspaceUid: string, orderId: string): Promise<void> {
  const safeId = sanitizeDocId(orderId);
  const path = `users/${workspaceUid}/orders/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', workspaceUid, 'orders', safeId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function batchDeleteOrdersInCloud(
  workspaceUid: string,
  orderIds: string[]
): Promise<void> {
  if (!orderIds || orderIds.length === 0) return;
  const path = `users/${workspaceUid}/orders`;
  try {
    const CHUNK_SIZE = 400;
    const uniqueSafeIds = Array.from(new Set(orderIds.map((id) => sanitizeDocId(id))));
    for (let i = 0; i < uniqueSafeIds.length; i += CHUNK_SIZE) {
      const chunk = uniqueSafeIds.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const safeId of chunk) {
        batch.delete(doc(db, 'users', workspaceUid, 'orders', safeId));
      }
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function batchSetTrashStateInCloud(
  workspaceUid: string,
  targetOrders: Order[],
  existingCloudIds: Set<string>,
  cestinato: boolean,
  cestinatoAt?: string,
  authorizedEmails?: string[]
): Promise<void> {
  if (!targetOrders || targetOrders.length === 0) return;
  const path = `users/${workspaceUid}/orders`;
  const cleanStamp = cestinato ? clampStr(cestinatoAt || new Date().toISOString(), 60) : '';
  try {
    const CHUNK_SIZE = 400;
    for (let i = 0; i < targetOrders.length; i += CHUNK_SIZE) {
      const chunk = targetOrders.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const order of chunk) {
        const safeId = sanitizeDocId(order.id);
        const ref = doc(db, 'users', workspaceUid, 'orders', safeId);
        if (existingCloudIds.has(safeId)) {
          batch.update(ref, {
            cestinato,
            cestinatoAt: cleanStamp,
            updatedAt: serverTimestamp(),
          });
        } else {
          const updatedOrder: Order = {
            ...order,
            cestinato,
            cestinatoAt: cleanStamp || undefined,
          };
          const { payload } = buildOrderPayload(updatedOrder, workspaceUid, true, authorizedEmails);
          batch.set(ref, payload);
        }
      }
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function upsertTemplateInCloud(
  workspaceUid: string,
  tpl: EmailTemplate,
  existsInCloud: boolean,
  authorizedEmails?: string[]
): Promise<void> {
  const safeId = sanitizeDocId(tpl.id);
  const path = `users/${workspaceUid}/templates/${safeId}`;
  const docRef = doc(db, 'users', workspaceUid, 'templates', safeId);
  try {
    if (existsInCloud) {
      const { payload } = buildTemplatePayload(tpl, workspaceUid, false, authorizedEmails);
      await updateDoc(docRef, payload);
    } else {
      const { payload } = buildTemplatePayload(tpl, workspaceUid, true, authorizedEmails);
      await setDoc(docRef, payload);
    }
  } catch (err) {
    handleFirestoreError(err, existsInCloud ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteTemplateInCloud(workspaceUid: string, tplId: string): Promise<void> {
  const safeId = sanitizeDocId(tplId);
  const path = `users/${workspaceUid}/templates/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', workspaceUid, 'templates', safeId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function batchDeleteTemplatesInCloud(
  workspaceUid: string,
  tplIds: string[]
): Promise<void> {
  if (!tplIds || tplIds.length === 0) return;
  const path = `users/${workspaceUid}/templates`;
  try {
    const CHUNK_SIZE = 400;
    const uniqueSafeIds = Array.from(new Set(tplIds.map((id) => sanitizeDocId(id))));
    for (let i = 0; i < uniqueSafeIds.length; i += CHUNK_SIZE) {
      const chunk = uniqueSafeIds.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const safeId of chunk) {
        batch.delete(doc(db, 'users', workspaceUid, 'templates', safeId));
      }
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function upsertRuleInCloud(
  workspaceUid: string,
  rule: AutomationRule,
  existsInCloud: boolean,
  authorizedEmails?: string[]
): Promise<void> {
  const safeId = sanitizeDocId(rule.id);
  const path = `users/${workspaceUid}/rules/${safeId}`;
  const docRef = doc(db, 'users', workspaceUid, 'rules', safeId);
  try {
    if (existsInCloud) {
      const { payload } = buildRulePayload(rule, workspaceUid, false, authorizedEmails);
      await updateDoc(docRef, payload);
    } else {
      const { payload } = buildRulePayload(rule, workspaceUid, true, authorizedEmails);
      await setDoc(docRef, payload);
    }
  } catch (err) {
    handleFirestoreError(err, existsInCloud ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteRuleInCloud(workspaceUid: string, ruleId: string): Promise<void> {
  const safeId = sanitizeDocId(ruleId);
  const path = `users/${workspaceUid}/rules/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', workspaceUid, 'rules', safeId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function batchDeleteRulesInCloud(
  workspaceUid: string,
  ruleIds: string[]
): Promise<void> {
  if (!ruleIds || ruleIds.length === 0) return;
  const path = `users/${workspaceUid}/rules`;
  try {
    const CHUNK_SIZE = 400;
    const uniqueSafeIds = Array.from(new Set(ruleIds.map((id) => sanitizeDocId(id))));
    for (let i = 0; i < uniqueSafeIds.length; i += CHUNK_SIZE) {
      const chunk = uniqueSafeIds.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const safeId of chunk) {
        batch.delete(doc(db, 'users', workspaceUid, 'rules', safeId));
      }
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function batchUpsertRulesInCloud(
  workspaceUid: string,
  rules: AutomationRule[],
  existingCloudIds: Set<string>,
  authorizedEmails?: string[]
): Promise<void> {
  const path = `users/${workspaceUid}/rules`;
  try {
    const batch = writeBatch(db);
    for (const rule of rules) {
      const safeId = sanitizeDocId(rule.id);
      const exists = existingCloudIds.has(safeId);
      const { payload } = buildRulePayload(rule, workspaceUid, !exists, authorizedEmails);
      const ref = doc(db, 'users', workspaceUid, 'rules', safeId);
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

export async function addLogInCloud(
  workspaceUid: string,
  log: EmailLog,
  authorizedEmails?: string[]
): Promise<void> {
  const { safeId, payload } = buildLogPayload(log, workspaceUid, authorizedEmails);
  const path = `users/${workspaceUid}/logs/${safeId}`;
  try {
    await setDoc(doc(db, 'users', workspaceUid, 'logs', safeId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function clearLogsInCloud(workspaceUid: string, logIds: string[]): Promise<void> {
  if (!logIds || logIds.length === 0) return;
  const path = `users/${workspaceUid}/logs`;
  try {
    const CHUNK_SIZE = 400;
    const uniqueSafeIds = Array.from(new Set(logIds.map((id) => sanitizeDocId(id))));
    for (let i = 0; i < uniqueSafeIds.length; i += CHUNK_SIZE) {
      const chunk = uniqueSafeIds.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const safeId of chunk) {
        batch.delete(doc(db, 'users', workspaceUid, 'logs', safeId));
      }
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ==========================================
// PLACEHOLDERS SYNC
// ==========================================
export function buildPlaceholderPayload(
  ph: PlaceholderDefinition,
  workspaceUid: string,
  isCreate: boolean,
  authorizedEmails?: string[]
) {
  const safeId = sanitizeDocId(ph.id);
  const cleanAuth = normalizeAuthorizedEmails(authorizedEmails);
  const base: Record<string, unknown> = {
    ...(cleanAuth.length > 0 ? { authorizedEmails: cleanAuth } : {}),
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
    base.ownerId = workspaceUid;
    base.createdAt = serverTimestamp();
  }
  return { safeId, payload: base };
}

export function subscribeUserPlaceholders(
  workspaceUid: string,
  onData: (placeholders: PlaceholderDefinition[]) => void,
  viewerEmail?: string | null,
  isCollaborator = false
): Unsubscribe {
  const path = `users/${workspaceUid}/placeholders`;
  const q = buildScopedCollectionQuery(workspaceUid, 'placeholders', viewerEmail, isCollaborator);
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => ({ ...(d.data() as PlaceholderDefinition), id: d.id }));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (e) {
        console.warn('Placeholders listener warning:', e);
      }
    }
  );
}

export async function replaceAllPlaceholdersInCloud(
  workspaceUid: string,
  nextPlaceholders: PlaceholderDefinition[],
  existingCloudIds: Set<string>,
  authorizedEmails?: string[]
): Promise<void> {
  const path = `users/${workspaceUid}/placeholders`;
  try {
    const batch = writeBatch(db);
    const nextSafeIds = new Set(nextPlaceholders.map((p) => sanitizeDocId(p.id)));
    for (const oldId of existingCloudIds) {
      if (!nextSafeIds.has(oldId)) {
        batch.delete(doc(db, 'users', workspaceUid, 'placeholders', oldId));
      }
    }
    for (const p of nextPlaceholders) {
      const safeId = sanitizeDocId(p.id);
      const exists = existingCloudIds.has(safeId);
      const { payload } = buildPlaceholderPayload(p, workspaceUid, !exists, authorizedEmails);
      const ref = doc(db, 'users', workspaceUid, 'placeholders', safeId);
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
  workspaceUid: string,
  isCreate: boolean,
  authorizedEmails?: string[]
) {
  const safeId = sanitizeDocId(target.id);
  const cleanAuth = normalizeAuthorizedEmails(authorizedEmails);
  const base: Record<string, unknown> = {
    ...(cleanAuth.length > 0 ? { authorizedEmails: cleanAuth } : {}),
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
    base.ownerId = workspaceUid;
    base.createdAt = serverTimestamp();
  }
  return { safeId, payload: base };
}

export function subscribeUserDriveTargets(
  workspaceUid: string,
  onData: (targets: DriveSyncTarget[]) => void,
  viewerEmail?: string | null,
  isCollaborator = false
): Unsubscribe {
  const path = `users/${workspaceUid}/driveTargets`;
  const q = buildScopedCollectionQuery(workspaceUid, 'driveTargets', viewerEmail, isCollaborator);
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => ({ ...(d.data() as DriveSyncTarget), id: d.id }));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (e) {
        console.warn('DriveTargets listener warning:', e);
      }
    }
  );
}

export async function upsertDriveTargetInCloud(
  workspaceUid: string,
  target: DriveSyncTarget,
  existsInCloud: boolean,
  authorizedEmails?: string[]
): Promise<void> {
  const safeId = sanitizeDocId(target.id);
  const path = `users/${workspaceUid}/driveTargets/${safeId}`;
  const ref = doc(db, 'users', workspaceUid, 'driveTargets', safeId);
  try {
    if (existsInCloud) {
      const { payload } = buildDriveTargetPayload(target, workspaceUid, false, authorizedEmails);
      await updateDoc(ref, payload);
    } else {
      const { payload } = buildDriveTargetPayload(target, workspaceUid, true, authorizedEmails);
      await setDoc(ref, payload);
    }
  } catch (err) {
    handleFirestoreError(err, existsInCloud ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteDriveTargetInCloud(workspaceUid: string, targetId: string): Promise<void> {
  const safeId = sanitizeDocId(targetId);
  const path = `users/${workspaceUid}/driveTargets/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', workspaceUid, 'driveTargets', safeId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ==========================================
// SECURITY CONFIG & GLOBAL LOCK SYNC
// ==========================================
export function subscribeUserSecurityConfig(
  workspaceUid: string,
  onData: (cfg: SecurityConfig | null) => void
): Unsubscribe {
  const path = `users/${workspaceUid}/security/main`;
  return onSnapshot(
    doc(db, 'users', workspaceUid, 'security', 'main'),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      const d = snap.data() as Record<string, unknown>;
      const rawAdmin = ((d.adminEmail as string) || '').trim();
      const adminEmail =
        !rawAdmin || rawAdmin.toLowerCase() === 'pires82@libero.it'
          ? MASTER_ADMIN_EMAIL
          : rawAdmin;
      onData({
        adminEmail,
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
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (e) {
        console.warn('SecurityConfig listener warning:', e);
      }
    }
  );
}

export async function saveSecurityConfigInCloud(
  workspaceUid: string,
  cfg: SecurityConfig,
  existsInCloud: boolean,
  authorizedEmails?: string[]
): Promise<void> {
  const path = `users/${workspaceUid}/security/main`;
  const ref = doc(db, 'users', workspaceUid, 'security', 'main');
  const cleanAuth = normalizeAuthorizedEmails(authorizedEmails);
  const payload: Record<string, unknown> = {
    ...(cleanAuth.length > 0 ? { authorizedEmails: cleanAuth } : {}),
    adminEmail: clampStr(cfg.adminEmail || MASTER_ADMIN_EMAIL, 200),
    accessPasswordEnabled: Boolean(cfg.accessPasswordEnabled),
    accessPasswordHash: clampStr(cfg.accessPasswordHash || '', 128),
    passepartoutHash: clampStr(cfg.passepartoutHash || '', 128),
    isLocked: Boolean(cfg.isLocked),
    lockReason: clampStr(cfg.lockReason || '', 300),
    lockedAt: clampStr(cfg.lockedAt || '', 60),
    updatedBy: clampStr(cfg.updatedBy || MASTER_ADMIN_EMAIL, 200),
    updatedAt: serverTimestamp(),
  };
  try {
    if (existsInCloud) {
      await updateDoc(ref, payload);
    } else {
      await setDoc(ref, {
        ...payload,
        id: 'main',
        ownerId: workspaceUid,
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
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (e) {
        console.warn('GlobalLock listener warning:', e);
      }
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
      updatedBy: MASTER_ADMIN_EMAIL,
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
