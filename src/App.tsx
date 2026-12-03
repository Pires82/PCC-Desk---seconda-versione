import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import {
  auth,
  googleProvider,
  clearAllDriveAccessTokensFromMemory,
  connectGoogleDriveAccountPopup,
  getDriveAccessTokenFromMemory,
  ACTIVE_FIREBASE_INFO,
  loadCustomFirebaseConfig,
  saveCustomFirebaseConfig,
} from './firebase';
import {
  resolveWorkspaceContext,
  syncSharedWorkEmailInCloud,
  migrateLocalDataToCloudIfNeeded,
  mergePersonalCloudDataIntoSharedWorkspace,
  adoptLegacyCollaboratorWorkspaceIfNeeded,
  subscribeUserOrders,
  subscribeUserTemplates,
  subscribeUserRules,
  subscribeUserLogs,
  subscribeUserPlaceholders,
  subscribeUserDriveTargets,
  subscribeUserSecurityConfig,
  subscribeGlobalLock,
  upsertOrderInCloud,
  batchSyncImportedOrdersInCloud,
  batchDeleteOrdersInCloud,
  batchSetTrashStateInCloud,
  deleteOrderInCloud,
  upsertTemplateInCloud,
  deleteTemplateInCloud,
  batchDeleteTemplatesInCloud,
  upsertRuleInCloud,
  deleteRuleInCloud,
  batchUpsertRulesInCloud,
  batchDeleteRulesInCloud,
  addLogInCloud,
  clearLogsInCloud,
  replaceAllPlaceholdersInCloud,
  upsertDriveTargetInCloud,
  deleteDriveTargetInCloud,
  saveSecurityConfigInCloud,
  saveGlobalLockInCloud,
  sanitizeDocId,
} from './services/firestoreSync';
import {
  syncWorkbookToGoogleDriveAccount,
  isTargetOverwriteConfirmed,
  markTargetOverwriteConfirmed,
  pickLocalPlatformExcelFile,
  writeWorkbookToLocalHandle,
  LocalFileSyncHandle,
} from './services/driveSync';
import { ImportMergeMode } from './components/ImportExcelModal';
import {
  clearLocalOutlookBridgeData,
  checkOutlookBridgeHealth,
  dispatchViaOutlookBridge,
  fetchLocalBootstrapData,
} from './services/outlookBridge';
import {
  loadOrders,
  saveOrders,
  loadTemplates,
  saveTemplates,
  loadRules,
  saveRules,
  loadLogs,
  saveLogs,
  loadPlaceholders,
  savePlaceholders,
  loadDriveTargets,
  saveDriveTargets,
  loadSecurityConfig,
  saveSecurityConfig,
  DEFAULT_SECURITY_CONFIG,
  loadOutlookSenderEmail,
  saveOutlookSenderEmail,
  loadSetupCompleted,
  saveSetupCompleted,
  loadSharedWorkEmail,
  saveSharedWorkEmail,
  loadQueuedEmails,
  saveQueuedEmails,
  isLegacyDemoOrder,
  isLegacyDemoLog,
  isLegacyPreseededTemplate,
  isLegacyPreseededRule,
  sanitizeLegacyRuleStats,
} from './utils/storage';
import {
  Order,
  EmailTemplate,
  AutomationRule,
  EmailLog,
  QueuedEmail,
  Trimestre,
  TRIMESTRI,
  PlaceholderDefinition,
  DriveSyncTarget,
  SecurityConfig,
  WorkspaceContext,
  TemplateCategoria,
} from './types';
import {
  cleanComuneName,
  advanceYearRange,
  buildQueueItemsForRules,
  isAvvioCategory,
  isReportCategory,
  DEFAULT_PLACEHOLDERS,
} from './utils/emailRenderer';
import {
  isVerifiedGoogleAdmin,
  MASTER_ADMIN_EMAIL,
  DEFAULT_ACCESS_PASSWORD_HASH,
  DEFAULT_PASSEPARTOUT_HASH,
  hasSecurityPresetV2,
  withSecurityPresetMarker,
  getPairedWorkEmail,
  getPreferredCloudAppUrl,
  DETACHED_WORK_EMAIL_MARKER,
  cleanSharedWorkEmailValue,
} from './utils/security';
import { Navbar, ActiveTab } from './components/Navbar';
import { OrdersTab } from './components/OrdersTab';
import { TemplatesTab } from './components/TemplatesTab';
import { AutomationTab } from './components/AutomationTab';
import { PythonAppTab } from './components/PythonAppTab';
import { LogsTab } from './components/LogsTab';
import { OrderModal } from './components/OrderModal';
import { SendEmailModal } from './components/SendEmailModal';
import { RuleModal } from './components/RuleModal';
import { NewPeriodModal } from './components/NewPeriodModal';
import { StatsTab } from './components/StatsTab';
import { ComuneDetailModal } from './components/ComuneDetailModal';
import { LockScreen } from './components/LockScreen';
import { AdminSecurityModal } from './components/AdminSecurityModal';
import { DriveSyncModal } from './components/DriveSyncModal';
import { GuideTab } from './components/GuideTab';
import { CommandPaletteModal } from './components/CommandPaletteModal';
import { SetupWizardModal, InitialDataChoice } from './components/SetupWizardModal';
import { OfflineIndicator } from './components/OfflineIndicator';
import { trackOrderChanges, formatNowIT } from './utils/diaryTracker';

import {
  checkServiceCoversYear,
  determineTargetQuarterFromAcquisition,
  inferPeriodFromOrderDate,
  extractMaxOrderedYear,
  createCleanMaterial,
  createPeriodOrderSequenceState,
  allocateNextPeriodOrderId,
  prepareNonDestructiveRolloverOrders,
} from './utils/rolloverEngine';

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('ordini');

  // Application Data States
  const [orders, setOrders] = useState<Order[]>(() => loadOrders());
  const [templates, setTemplates] = useState<EmailTemplate[]>(() => loadTemplates());
  const [rules, setRules] = useState<AutomationRule[]>(() => loadRules());
  const [logs, setLogs] = useState<EmailLog[]>(() => loadLogs());
  const [placeholders, setPlaceholders] = useState<PlaceholderDefinition[]>(() => loadPlaceholders());
  const [driveTargets, setDriveTargets] = useState<DriveSyncTarget[]>(() => loadDriveTargets());
  const [localHandles, setLocalHandles] = useState<LocalFileSyncHandle[]>([]);
  const [isSyncingDrive, setIsSyncingDrive] = useState(false);

  const [securityConfig, setSecurityConfig] = useState<SecurityConfig>(() => loadSecurityConfig());
  const [globalLock, setGlobalLock] = useState<{
    isLocked: boolean;
    lockReason?: string;
    lockedAt?: string;
  } | null>(null);
  const [isSessionUnlocked, setIsSessionUnlocked] = useState<boolean>(() => {
    const initial = loadSecurityConfig();
    return !(initial.accessPasswordEnabled || initial.isLocked);
  });
  const hasUnlockedSessionRef = useRef<boolean>(false);

  const [queuedEmails, setQueuedEmails] = useState<QueuedEmail[]>(() => loadQueuedEmails());
  const [autoSchedulerEnabled, setAutoSchedulerEnabled] = useState<boolean>(true);
  const [outlookSenderEmail, setOutlookSenderEmail] = useState<string>(() => loadOutlookSenderEmail());

  // Undo History Stack (for Ctrl+Z & Undo button)
  const [undoStack, setUndoStack] = useState<Order[][]>([]);

  // Period management states (Current Year and Current Quarter)
  const [currentYear, setCurrentYear] = useState<number>(() => new Date().getFullYear());
  const [currentQuarter, setCurrentQuarter] = useState<Trimestre>('T1_APRILE');
  const [periodNotification, setPeriodNotification] = useState<{
    message: string;
    sub?: string;
    actionUrl?: string;
    actionLabel?: string;
    onAction?: () => void;
    secondaryUrl?: string;
    secondaryLabel?: string;
  } | null>(null);

  // Firebase Cloud Real-Time Sync states
  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [workspaceContext, setWorkspaceContext] = useState<WorkspaceContext | null>(null);
  const [sharedWorkEmail, setSharedWorkEmail] = useState<string>(() =>
    cleanSharedWorkEmailValue(loadSharedWorkEmail())
  );
  const [cloudStatus, setCloudStatus] = useState<'local' | 'connecting' | 'synced' | 'error'>('local');
  const activeWorkspaceUid = workspaceContext?.workspaceUid || cloudUser?.uid || '';
  const activeAuthorizedEmails = useMemo(
    () => workspaceContext?.authorizedEmails || [],
    [workspaceContext]
  );
  const cloudOrderIdsRef = useRef<Set<string>>(new Set());
  const pendingCloudUpsertsRef = useRef<Map<string, Order>>(new Map());
  const cloudTemplateIdsRef = useRef<Set<string>>(new Set());
  const cloudRuleIdsRef = useRef<Set<string>>(new Set());
  const cloudLogIdsRef = useRef<Set<string>>(new Set());
  const cloudPlaceholderIdsRef = useRef<Set<string>>(new Set());
  const hadCloudPlaceholdersRef = useRef<boolean>(false);
  const cloudDriveTargetIdsRef = useRef<Set<string>>(new Set());
  const cloudSecurityExistsRef = useRef<boolean>(false);
  const purgedLegacyCloudWorkspacesRef = useRef<{
    orders: Set<string>;
    logs: Set<string>;
    templates: Set<string>;
    rules: Set<string>;
  }>({
    orders: new Set(),
    logs: new Set(),
    templates: new Set(),
    rules: new Set(),
  });
  const logsRef = useRef<EmailLog[]>(logs);
  const ordersRef = useRef<Order[]>(orders);
  useEffect(() => {
    ordersRef.current = orders;
  }, [orders]);

  // Modals States
  const [isOrderModalOpen, setIsOrderModalOpen] = useState(false);
  const [editingOrder, setEditingOrder] = useState<Order | null>(null);

  const [isSendEmailModalOpen, setIsSendEmailModalOpen] = useState(false);
  const [sendEmailTargetOrder, setSendEmailTargetOrder] = useState<Order | null>(null);
  const [sendEmailPreferredCategory, setSendEmailPreferredCategory] = useState<
    TemplateCategoria | undefined
  >(undefined);

  const [isRuleModalOpen, setIsRuleModalOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<AutomationRule | null>(null);

  const [isNewPeriodModalOpen, setIsNewPeriodModalOpen] = useState(false);
  const [isAdminSecurityModalOpen, setIsAdminSecurityModalOpen] = useState(false);
  const [isDriveSyncModalOpen, setIsDriveSyncModalOpen] = useState(false);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);
  const [isSetupWizardOpen, setIsSetupWizardOpen] = useState<boolean>(
    () => !loadSetupCompleted() || !loadOutlookSenderEmail().trim()
  );
  const [wizardExpandFirebase, setWizardExpandFirebase] = useState<boolean>(false);
  const [openImportTrigger, setOpenImportTrigger] = useState(0);
  const [newOrderResetTrigger, setNewOrderResetTrigger] = useState(0);

  const activeOrders = useMemo(() => orders.filter((o) => !o.cestinato), [orders]);
  const trashedOrders = useMemo(
    () =>
      orders
        .filter((o) => Boolean(o.cestinato))
        .sort((a, b) => (b.cestinatoAt || '').localeCompare(a.cestinatoAt || '')),
    [orders]
  );

  const [detailOrderId, setDetailOrderId] = useState<string | null>(null);
  const detailOrder = activeOrders.find((o) => o.id === detailOrderId) || null;

  // Sync to local storage (offline/local backup)
  useEffect(() => {
    saveOrders(orders);
  }, [orders]);

  useEffect(() => {
    saveTemplates(templates);
  }, [templates]);

  useEffect(() => {
    saveRules(rules);
  }, [rules]);

  useEffect(() => {
    logsRef.current = logs;
    saveLogs(logs);
  }, [logs]);

  useEffect(() => {
    savePlaceholders(placeholders);
  }, [placeholders]);

  useEffect(() => {
    saveDriveTargets(driveTargets);
  }, [driveTargets]);

  useEffect(() => {
    saveSecurityConfig(securityConfig);
  }, [securityConfig]);

  useEffect(() => {
    saveOutlookSenderEmail(outlookSenderEmail);
  }, [outlookSenderEmail]);

  useEffect(() => {
    saveQueuedEmails(queuedEmails);
  }, [queuedEmails]);

  // When running locally via PCCDesk_Outlook.exe / avvia_app_windows.bat (http://127.0.0.1:5678 or localhost:5678),
  // hydrate pre-configured sender email, period, custom Firebase config, and local snapshot from dati_gestionale.json.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const host = window.location?.hostname || '';
    const isLocalHost = host === '127.0.0.1' || host === 'localhost';
    if (!isLocalHost) return;

    let cancelled = false;
    checkOutlookBridgeHealth()
      .then((health) => {
        if (cancelled || !health?.ok) return;
        const sender = (health.selectedSender || '').trim();
        if (sender && !loadOutlookSenderEmail().trim()) {
          setOutlookSenderEmail(sender);
          saveOutlookSenderEmail(sender);
        }
        if (typeof health.activeYear === 'number' && health.activeYear >= 2020) {
          setCurrentYear(health.activeYear);
        }
        if (
          health.activeQuarter &&
          ['T1_APRILE', 'T2_LUGLIO', 'T3_OTTOBRE', 'T4_GENNAIO'].includes(health.activeQuarter)
        ) {
          setCurrentQuarter(health.activeQuarter as Trimestre);
        }
      })
      .catch(() => {});

    fetchLocalBootstrapData()
      .then((boot) => {
        if (cancelled || !boot?.ok) return;

        if (
          boot.customFirebaseConfig?.projectId &&
          boot.customFirebaseConfig?.apiKey &&
          boot.customFirebaseConfig?.authDomain &&
          boot.customFirebaseConfig?.appId &&
          !loadCustomFirebaseConfig() &&
          boot.customFirebaseConfig.projectId !== ACTIVE_FIREBASE_INFO.projectId
        ) {
          const alreadyReloaded = sessionStorage.getItem('omniadesk_fb_bootstrapped');
          if (!alreadyReloaded) {
            sessionStorage.setItem('omniadesk_fb_bootstrapped', '1');
            saveCustomFirebaseConfig(boot.customFirebaseConfig);
            window.location.reload();
            return;
          }
        }

        const bootSender = (boot.outlookSenderEmail || '').trim();
        if (bootSender && !loadOutlookSenderEmail().trim()) {
          setOutlookSenderEmail(bootSender);
          saveOutlookSenderEmail(bootSender);
        }

        if (!auth.currentUser) {
          if (loadOrders().length === 0 && Array.isArray(boot.orders) && boot.orders.length > 0) {
            const cleanBootOrders = (boot.orders as Order[]).filter((o) => !isLegacyDemoOrder(o));
            if (cleanBootOrders.length > 0) {
              setOrders(cleanBootOrders);
              saveOrders(cleanBootOrders);
            }
          }
          if (
            loadTemplates().length === 0 &&
            Array.isArray(boot.templates) &&
            boot.templates.length > 0
          ) {
            const cleanBootTpls = (boot.templates as EmailTemplate[]).filter(
              (t) => !isLegacyPreseededTemplate(t)
            );
            if (cleanBootTpls.length > 0) {
              setTemplates(cleanBootTpls);
              saveTemplates(cleanBootTpls);
            }
          }
          if (loadRules().length === 0 && Array.isArray(boot.rules) && boot.rules.length > 0) {
            const cleanBootRules = (boot.rules as AutomationRule[]).filter(
              (r) => !isLegacyPreseededRule(r)
            );
            if (cleanBootRules.length > 0) {
              setRules(cleanBootRules);
              saveRules(cleanBootRules);
            }
          }
          if (
            Array.isArray(boot.placeholders) &&
            boot.placeholders.length > 0 &&
            loadPlaceholders().length <= DEFAULT_PLACEHOLDERS.length
          ) {
            setPlaceholders(boot.placeholders as PlaceholderDefinition[]);
            savePlaceholders(boot.placeholders as PlaceholderDefinition[]);
          }
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, []);

  const driveSyncOrders = useMemo(
    () => activeOrders.filter((o) => (o.annoCompetenza || currentYear) === currentYear),
    [activeOrders, currentYear]
  );

  const scanRulesIntoQueueGlobal = useCallback(
    (options?: { ignoreScheduleDate?: boolean }): QueuedEmail[] => {
      const added = buildQueueItemsForRules({
        rules,
        templates,
        orders: activeOrders,
        existingQueue: queuedEmails,
        placeholders,
        currentYear,
        currentQuarter,
        ignoreScheduleDate: Boolean(options?.ignoreScheduleDate),
      });
      if (added.length > 0) {
        setQueuedEmails((prev) => [...prev, ...added]);
      }
      return added;
    },
    [rules, templates, activeOrders, queuedEmails, placeholders, currentYear, currentQuarter]
  );

  // Always-on background automation scanner across tabs
  const schedulerStateRef = useRef({
    rules,
    templates,
    activeOrders,
    placeholders,
    currentYear,
    currentQuarter,
  });
  useEffect(() => {
    schedulerStateRef.current = {
      rules,
      templates,
      activeOrders,
      placeholders,
      currentYear,
      currentQuarter,
    };
  }, [rules, templates, activeOrders, placeholders, currentYear, currentQuarter]);

  useEffect(() => {
    if (!autoSchedulerEnabled) return;
    const runScan = () => {
      const s = schedulerStateRef.current;
      setQueuedEmails((prev) => {
        const added = buildQueueItemsForRules({
          rules: s.rules,
          templates: s.templates,
          orders: s.activeOrders,
          existingQueue: prev,
          placeholders: s.placeholders,
          currentYear: s.currentYear,
          currentQuarter: s.currentQuarter,
          ignoreScheduleDate: false,
        });
        return added.length > 0 ? [...prev, ...added] : prev;
      });
    };
    const initTimer = setTimeout(runScan, 1200);
    const interval = setInterval(runScan, 60 * 1000);
    return () => {
      clearTimeout(initTimer);
      clearInterval(interval);
    };
  }, [autoSchedulerEnabled]);

  // Automatic Outlook PC dispatch for non-simulated queued items with modalitaInvioM365 = 'send' | 'draft'
  const isMountedRef = useRef<boolean>(true);
  const autoSchedulerEnabledRef = useRef<boolean>(autoSchedulerEnabled);
  useEffect(() => {
    autoSchedulerEnabledRef.current = autoSchedulerEnabled;
  }, [autoSchedulerEnabled]);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const inFlightQueueIdsRef = useRef<Set<string>>(new Set());
  const isAutoDispatchingRef = useRef<boolean>(false);
  const autoDispatchDepsRef = useRef({
    rules,
    templates,
    outlookSenderEmail,
  });
  useEffect(() => {
    autoDispatchDepsRef.current = { rules, templates, outlookSenderEmail };
  }, [rules, templates, outlookSenderEmail]);

  // Undo History Helpers
  const pushUndoSnapshot = useCallback((snapshot: Order[]) => {
    setUndoStack((prev) => [snapshot.map((o) => ({ ...o })), ...prev].slice(0, 15));
  }, []);

  const handleUndo = useCallback(() => {
    if (undoStack.length === 0) return;
    const [previousSnapshot, ...rest] = undoStack;
    setUndoStack(rest);
    setOrders(previousSnapshot);

    if (cloudUser && activeWorkspaceUid) {
      const uid = activeWorkspaceUid;
      const prevIds = new Set(previousSnapshot.map((o) => sanitizeDocId(o.id)));
      orders.forEach((curr) => {
        if (!prevIds.has(sanitizeDocId(curr.id))) {
          deleteOrderInCloud(uid, curr.id).catch(console.error);
        }
      });
      previousSnapshot.forEach((o) => {
        upsertOrderInCloud(
          uid,
          o,
          cloudOrderIdsRef.current.has(sanitizeDocId(o.id)),
          activeAuthorizedEmails
        ).catch(console.error);
      });
    }

    setPeriodNotification({
      message: 'Ultima operazione annullata (Undo)',
      sub: 'Ripristinato lo stato precedente degli ordini.',
    });
    setTimeout(() => setPeriodNotification(null), 3500);
  }, [undoStack, cloudUser, activeWorkspaceUid, activeAuthorizedEmails, orders]);

  // Global Keyboard Shortcuts: Ctrl+K / Cmd+K (Command Palette) & Ctrl+Z / Cmd+Z (Undo)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const isMod = e.ctrlKey || e.metaKey;
      if (!isMod) return;

      if (e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsCommandPaletteOpen((prev) => !prev);
        return;
      }

      if (e.key.toLowerCase() === 'z' && !e.shiftKey) {
        const activeEl = document.activeElement;
        const tag = activeEl?.tagName.toLowerCase() || '';
        const isEditable =
          tag === 'input' ||
          tag === 'textarea' ||
          tag === 'select' ||
          (activeEl instanceof HTMLElement && activeEl.isContentEditable);
        if (!isEditable && undoStack.length > 0) {
          e.preventDefault();
          handleUndo();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleUndo, undoStack.length]);

  // Firebase Auth & Real-Time Firestore Listeners
  useEffect(() => {
    let unsubOrders: (() => void) | null = null;
    let unsubTemplates: (() => void) | null = null;
    let unsubRules: (() => void) | null = null;
    let unsubLogs: (() => void) | null = null;
    let unsubPlaceholders: (() => void) | null = null;
    let unsubDriveTargets: (() => void) | null = null;
    let unsubSecurity: (() => void) | null = null;
    let unsubGlobalLock: (() => void) | null = null;
    let cancelled = false;

    const unsubAuth = onAuthStateChanged(auth, async (user) => {
      if (unsubOrders) { unsubOrders(); unsubOrders = null; }
      if (unsubTemplates) { unsubTemplates(); unsubTemplates = null; }
      if (unsubRules) { unsubRules(); unsubRules = null; }
      if (unsubLogs) { unsubLogs(); unsubLogs = null; }
      if (unsubPlaceholders) { unsubPlaceholders(); unsubPlaceholders = null; }
      if (unsubDriveTargets) { unsubDriveTargets(); unsubDriveTargets = null; }
      if (unsubSecurity) { unsubSecurity(); unsubSecurity = null; }
      if (unsubGlobalLock) { unsubGlobalLock(); unsubGlobalLock = null; }

      setCloudUser(user);

      if (!user) {
        setWorkspaceContext(null);
        setCloudStatus('local');
        cloudOrderIdsRef.current.clear();
        pendingCloudUpsertsRef.current.clear();
        cloudTemplateIdsRef.current.clear();
        cloudRuleIdsRef.current.clear();
        cloudLogIdsRef.current.clear();
        cloudPlaceholderIdsRef.current.clear();
        hadCloudPlaceholdersRef.current = false;
        cloudDriveTargetIdsRef.current.clear();
        cloudSecurityExistsRef.current = false;
        setGlobalLock(null);
        return;
      }

      setCloudStatus('connecting');
      try {
        const myEmail = (user.email || '').trim().toLowerCase();
        const localWorkEmail = cleanSharedWorkEmailValue(loadSharedWorkEmail());
        const fallbackWorkEmail = localWorkEmail || getPairedWorkEmail(myEmail);
        let wsCtx = await resolveWorkspaceContext(user, fallbackWorkEmail);
        if (cancelled) return;

        // If birredda@gmail.com signs in, adopt any legacy data created earlier under work account
        if (!wsCtx.isCollaborator && myEmail === MASTER_ADMIN_EMAIL.toLowerCase()) {
          const adoptedCount = await adoptLegacyCollaboratorWorkspaceIfNeeded(user, wsCtx).catch(
            (aErr) => {
              console.warn('Adopt legacy workspace warning:', aErr);
              return 0;
            }
          );
          if (cancelled) return;
          if (adoptedCount > 0) {
            setPeriodNotification({
              message: `Archivio trasferito sotto account principale (${adoptedCount} elementi)`,
              sub: `Tutti i dati precedenti sono ora di proprietà di ${MASTER_ADMIN_EMAIL}.`,
            });
            setTimeout(() => setPeriodNotification(null), 6000);
          }
        }

        // Auto-pair birredda@gmail.com <-> andrea.piredda@progettoomnia.it ONLY if not explicitly detached
        if (!wsCtx.isCollaborator) {
          if (wsCtx.isExplicitlyDetached) {
            saveSharedWorkEmail('');
            setSharedWorkEmail('');
          } else {
            const desiredWorkEmail =
              localWorkEmail || wsCtx.sharedWorkEmail || getPairedWorkEmail(myEmail);
            if (
              desiredWorkEmail &&
              desiredWorkEmail !== myEmail &&
              (desiredWorkEmail !== wsCtx.sharedWorkEmail ||
                !wsCtx.authorizedEmails.includes(desiredWorkEmail))
            ) {
              try {
                const syncedShare = await syncSharedWorkEmailInCloud(
                  user,
                  desiredWorkEmail,
                  wsCtx.sharedWorkEmail
                );
                if (cancelled) return;
                wsCtx = {
                  ...wsCtx,
                  sharedWorkEmail: syncedShare.sharedWorkEmail,
                  authorizedEmails: syncedShare.authorizedEmails,
                  isExplicitlyDetached: syncedShare.isExplicitlyDetached,
                };
                if (syncedShare.sharedWorkEmail) {
                  saveSharedWorkEmail(syncedShare.sharedWorkEmail);
                  setSharedWorkEmail(syncedShare.sharedWorkEmail);
                }
              } catch (syncErr) {
                console.warn('Auto-pairing work email warning:', syncErr);
              }
            } else if (wsCtx.sharedWorkEmail) {
              saveSharedWorkEmail(wsCtx.sharedWorkEmail);
              setSharedWorkEmail(wsCtx.sharedWorkEmail);
            }
          }
        }

        setWorkspaceContext(wsCtx);

        if (!wsCtx.isCollaborator) {
          await migrateLocalDataToCloudIfNeeded(
            wsCtx.workspaceUid,
            loadOrders(),
            loadTemplates(),
            loadRules(),
            loadLogs(),
            loadPlaceholders(),
            wsCtx.authorizedEmails
          ).catch((mErr) => console.warn('Local->Cloud migration warning:', mErr));
          if (cancelled) return;
        } else {
          const mergedCount = await mergePersonalCloudDataIntoSharedWorkspace(user, wsCtx).catch(
            (mErr) => {
              console.warn('Personal->Shared workspace merge warning:', mErr);
              return 0;
            }
          );
          if (cancelled) return;
          if (mergedCount > 0) {
            setPeriodNotification({
              message: `Archivio unificato automaticamente (${mergedCount} elementi)`,
              sub: `I tuoi dati sono ora gestiti sotto ${wsCtx.ownerEmail} e sincronizzati con ${myEmail}.`,
            });
            setTimeout(() => setPeriodNotification(null), 6000);
          }
        }

        unsubOrders = subscribeUserOrders(
          wsCtx.workspaceUid,
          (cloudOrders) => {
            const legacyDemoOrders = cloudOrders.filter((o) => isLegacyDemoOrder(o));
            const cleanCloudOrders =
              legacyDemoOrders.length > 0
                ? cloudOrders.filter((o) => !isLegacyDemoOrder(o))
                : cloudOrders;
            cloudOrderIdsRef.current = new Set(cleanCloudOrders.map((o) => sanitizeDocId(o.id)));
            // Preserve any locally created/edited orders whose cloud write hasn't echoed back or failed
            const pendingMap = pendingCloudUpsertsRef.current;
            let mergedOrders = cleanCloudOrders;
            if (pendingMap.size > 0) {
              const cloudIds = new Set(cleanCloudOrders.map((o) => o.id));
              const extras: Order[] = [];
              pendingMap.forEach((pendingOrder) => {
                if (!cloudIds.has(pendingOrder.id)) {
                  extras.push(pendingOrder);
                }
              });
              if (extras.length > 0) {
                mergedOrders = [...extras, ...cleanCloudOrders];
              }
            }
            setOrders(mergedOrders);
            setCloudStatus('synced');

            if (
              legacyDemoOrders.length > 0 &&
              !purgedLegacyCloudWorkspacesRef.current.orders.has(wsCtx.workspaceUid)
            ) {
              purgedLegacyCloudWorkspacesRef.current.orders.add(wsCtx.workspaceUid);
              batchDeleteOrdersInCloud(
                wsCtx.workspaceUid,
                legacyDemoOrders.map((o) => o.id)
              ).catch(console.error);
            }
          },
          () => setCloudStatus('error'),
          user.email,
          wsCtx.isCollaborator
        );

        unsubTemplates = subscribeUserTemplates(
          wsCtx.workspaceUid,
          (cloudTpls) => {
            const legacyTpls = cloudTpls.filter((t) => isLegacyPreseededTemplate(t));
            const cleanCloudTpls =
              legacyTpls.length > 0
                ? cloudTpls.filter((t) => !isLegacyPreseededTemplate(t))
                : cloudTpls;
            cloudTemplateIdsRef.current = new Set(cleanCloudTpls.map((t) => sanitizeDocId(t.id)));
            setTemplates(cleanCloudTpls);

            if (
              legacyTpls.length > 0 &&
              !purgedLegacyCloudWorkspacesRef.current.templates.has(wsCtx.workspaceUid)
            ) {
              purgedLegacyCloudWorkspacesRef.current.templates.add(wsCtx.workspaceUid);
              batchDeleteTemplatesInCloud(
                wsCtx.workspaceUid,
                legacyTpls.map((t) => t.id)
              ).catch(console.error);
            }
          },
          user.email,
          wsCtx.isCollaborator
        );

        unsubRules = subscribeUserRules(
          wsCtx.workspaceUid,
          (cloudRules) => {
            const legacyRules = cloudRules.filter((r) => isLegacyPreseededRule(r));
            const cleanCloudRules =
              legacyRules.length > 0
                ? cloudRules.filter((r) => !isLegacyPreseededRule(r))
                : cloudRules;
            const cloudRuleIds = new Set(cleanCloudRules.map((r) => sanitizeDocId(r.id)));
            cloudRuleIdsRef.current = cloudRuleIds;
            const hasRealLogsNow = logsRef.current.some((l) => !isLegacyDemoLog(l));
            const { rules: sanitizedRules, changed } = sanitizeLegacyRuleStats(
              cleanCloudRules,
              hasRealLogsNow
            );
            setRules(sanitizedRules);
            if (!purgedLegacyCloudWorkspacesRef.current.rules.has(wsCtx.workspaceUid)) {
              if (legacyRules.length > 0 || changed) {
                purgedLegacyCloudWorkspacesRef.current.rules.add(wsCtx.workspaceUid);
              }
              if (legacyRules.length > 0) {
                batchDeleteRulesInCloud(
                  wsCtx.workspaceUid,
                  legacyRules.map((r) => r.id)
                ).catch(console.error);
              }
              if (changed && sanitizedRules.length > 0) {
                batchUpsertRulesInCloud(
                  wsCtx.workspaceUid,
                  sanitizedRules,
                  cloudRuleIds,
                  wsCtx.authorizedEmails
                ).catch(console.error);
              }
            }
          },
          user.email,
          wsCtx.isCollaborator
        );

        unsubLogs = subscribeUserLogs(
          wsCtx.workspaceUid,
          (cloudLogs) => {
            const legacyDemoLogs = cloudLogs.filter((l) => isLegacyDemoLog(l));
            const cleanCloudLogs =
              legacyDemoLogs.length > 0
                ? cloudLogs.filter((l) => !isLegacyDemoLog(l))
                : cloudLogs;
            cloudLogIdsRef.current = new Set(cleanCloudLogs.map((l) => sanitizeDocId(l.id)));
            setLogs(cleanCloudLogs);

            if (
              legacyDemoLogs.length > 0 &&
              !purgedLegacyCloudWorkspacesRef.current.logs.has(wsCtx.workspaceUid)
            ) {
              purgedLegacyCloudWorkspacesRef.current.logs.add(wsCtx.workspaceUid);
              clearLogsInCloud(
                wsCtx.workspaceUid,
                legacyDemoLogs.map((l) => l.id)
              ).catch(console.error);
            }
          },
          user.email,
          wsCtx.isCollaborator
        );

        unsubPlaceholders = subscribeUserPlaceholders(
          wsCtx.workspaceUid,
          (cloudPhs) => {
            cloudPlaceholderIdsRef.current = new Set(cloudPhs.map((p) => sanitizeDocId(p.id)));
            if (cloudPhs.length > 0) {
              hadCloudPlaceholdersRef.current = true;
              const existingTags = new Set(cloudPhs.map((p) => p.tag.toLowerCase()));
              const missingBuiltin = DEFAULT_PLACEHOLDERS.filter(
                (def) =>
                  ['{{anno_corrente}}', '{{step_lavorazione}}', '{{scadenza_trimestre}}'].includes(
                    def.tag
                  ) && !existingTags.has(def.tag.toLowerCase())
              );
              if (missingBuiltin.length > 0) {
                const mergedPhs = [...cloudPhs, ...missingBuiltin];
                setPlaceholders(mergedPhs);
                if (!wsCtx.isCollaborator) {
                  replaceAllPlaceholdersInCloud(
                    wsCtx.workspaceUid,
                    mergedPhs,
                    cloudPlaceholderIdsRef.current,
                    wsCtx.authorizedEmails
                  ).catch(console.error);
                }
              } else {
                setPlaceholders(cloudPhs);
              }
            } else if (hadCloudPlaceholdersRef.current) {
              setPlaceholders([]);
            }
          },
          user.email,
          wsCtx.isCollaborator
        );

        unsubDriveTargets = subscribeUserDriveTargets(
          wsCtx.workspaceUid,
          (cloudTargets) => {
            cloudDriveTargetIdsRef.current = new Set(cloudTargets.map((t) => sanitizeDocId(t.id)));
            setDriveTargets(cloudTargets);
          },
          user.email,
          wsCtx.isCollaborator
        );

        unsubSecurity = subscribeUserSecurityConfig(wsCtx.workspaceUid, (cloudSec) => {
          if (cloudSec) {
            cloudSecurityExistsRef.current = true;
            const isMigrated = hasSecurityPresetV2(cloudSec);
            const mergedSec: SecurityConfig = isMigrated
              ? {
                  ...DEFAULT_SECURITY_CONFIG,
                  ...cloudSec,
                  accessPasswordHash: cloudSec.accessPasswordHash || DEFAULT_ACCESS_PASSWORD_HASH,
                  accessPasswordEnabled: cloudSec.accessPasswordHash
                    ? cloudSec.accessPasswordEnabled
                    : true,
                  passepartoutHash: cloudSec.passepartoutHash || DEFAULT_PASSEPARTOUT_HASH,
                }
              : {
                  ...DEFAULT_SECURITY_CONFIG,
                  ...cloudSec,
                  accessPasswordEnabled: true,
                  accessPasswordHash: DEFAULT_ACCESS_PASSWORD_HASH,
                  passepartoutHash: DEFAULT_PASSEPARTOUT_HASH,
                  updatedBy: withSecurityPresetMarker(
                    cloudSec.updatedBy || cloudSec.adminEmail || MASTER_ADMIN_EMAIL
                  ),
                };
            setSecurityConfig(mergedSec);
            if (!isMigrated && !wsCtx.isCollaborator) {
              saveSecurityConfigInCloud(
                wsCtx.workspaceUid,
                mergedSec,
                true,
                wsCtx.authorizedEmails
              ).catch(console.error);
            }
            if ((mergedSec.accessPasswordEnabled || mergedSec.isLocked) && !hasUnlockedSessionRef.current) {
              setIsSessionUnlocked(false);
            }
          } else {
            cloudSecurityExistsRef.current = false;
          }
        });

        unsubGlobalLock = subscribeGlobalLock((gl) => {
          setGlobalLock(gl);
        });
      } catch (err) {
        console.error('Cloud sync setup error:', err);
        setCloudStatus('error');
      }
    });

    return () => {
      cancelled = true;
      unsubAuth();
      if (unsubOrders) unsubOrders();
      if (unsubTemplates) unsubTemplates();
      if (unsubRules) unsubRules();
      if (unsubLogs) unsubLogs();
      if (unsubPlaceholders) unsubPlaceholders();
      if (unsubDriveTargets) unsubDriveTargets();
      if (unsubSecurity) unsubSecurity();
      if (unsubGlobalLock) unsubGlobalLock();
    };
  }, []);

  const handleSaveSharedWorkEmail = async (nextWorkEmail: string) => {
    const rawTrimmed = nextWorkEmail.trim();
    const isDetaching =
      !rawTrimmed || rawTrimmed.toUpperCase() === DETACHED_WORK_EMAIL_MARKER;
    const clean = isDetaching ? '' : cleanSharedWorkEmailValue(rawTrimmed);
    saveSharedWorkEmail(clean);
    setSharedWorkEmail(clean);

    if (cloudUser && workspaceContext && !workspaceContext.isCollaborator) {
      const res = await syncSharedWorkEmailInCloud(
        cloudUser,
        isDetaching ? DETACHED_WORK_EMAIL_MARKER : clean,
        workspaceContext.sharedWorkEmail
      );
      setWorkspaceContext((prev) =>
        prev
          ? {
              ...prev,
              sharedWorkEmail: res.sharedWorkEmail,
              authorizedEmails: res.authorizedEmails,
              isExplicitlyDetached: res.isExplicitlyDetached,
            }
          : prev
      );
      setPeriodNotification({
        message: res.sharedWorkEmail
          ? `Account lavoro autorizzato: ${res.sharedWorkEmail}`
          : 'Account lavoro sganciato definitivamente dai dati',
        sub: res.sharedWorkEmail
          ? 'Ora accedendo dall’ufficio con questa email Google vedrai gli stessi identici dati.'
          : `Solo l’account principale (${workspaceContext.ownerEmail}) accede ora all’archivio Firebase.`,
      });
      setTimeout(() => setPeriodNotification(null), 6000);
    }
  };

  const handleDetachWorkEmail = () => handleSaveSharedWorkEmail(DETACHED_WORK_EMAIL_MARKER);

  const isSigningInRef = useRef(false);

  const handleCloudSignIn = async () => {
    if (isSigningInRef.current) return;
    isSigningInRef.current = true;
    setCloudStatus('connecting');
    try {
      await signInWithPopup(auth, googleProvider);
      setPeriodNotification({
        message: 'Sincronizzazione Cloud attivata!',
        sub: 'Tutti i dati ora si sincronizzano in tempo reale tra Casa e Ufficio.',
      });
      setTimeout(() => setPeriodNotification(null), 5000);
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setCloudStatus(cloudUser ? 'synced' : 'local');
        setPeriodNotification({
          message: 'Accesso Google annullato',
          sub: 'Hai chiuso la finestra prima di completare il login. Riprova quando vuoi.',
        });
      } else if (code === 'auth/popup-blocked') {
        setCloudStatus(cloudUser ? 'synced' : 'local');
        setPeriodNotification({
          message: 'Finestra popup bloccata dal browser',
          sub: 'Consenti i popup nella barra degli indirizzi del browser per accedere con Google.',
        });
      } else if (code === 'auth/unauthorized-domain') {
        console.warn('Google Sign-In unauthorized domain:', window.location.hostname);
        setCloudStatus('error');
        if (ACTIVE_FIREBASE_INFO.isCustomOverride) {
          setPeriodNotification({
            message: `Dominio "${window.location.hostname}" non autorizzato nel tuo Firebase`,
            sub: `Aggiungi "${window.location.hostname}" nei Domini autorizzati della Console Firebase oppure cambia credenziali.`,
            actionUrl: `https://console.firebase.google.com/project/${ACTIVE_FIREBASE_INFO.projectId}/authentication/settings`,
            actionLabel: 'Autorizza dominio in Firebase',
            secondaryUrl: getPreferredCloudAppUrl(),
            secondaryLabel: 'Apri App Cloud',
          });
        } else {
          setPeriodNotification({
            message: 'Accesso Google diretto disponibile dall’App Web Cloud',
            sub: 'In locale (localhost) Google blocca il login popup. Attiva "Share" su AI Studio una volta sola e accedi da lì con 1 clic (Outlook sul PC resta comunque collegato).',
            actionUrl: getPreferredCloudAppUrl(),
            actionLabel: 'Apri App Web Cloud',
          });
        }
      } else {
        console.warn('Google Sign-In failed:', code || err);
        setCloudStatus('error');
        setPeriodNotification({
          message: 'Accesso Google non riuscito',
          sub: 'Verifica la connessione o consenti i popup e riprova.',
        });
      }
      setTimeout(() => setPeriodNotification(null), code === 'auth/unauthorized-domain' ? 12000 : 5000);
    } finally {
      isSigningInRef.current = false;
    }
  };

  const handleCloudSignOut = async () => {
    try {
      clearAllDriveAccessTokensFromMemory();
      await signOut(auth);
      setPeriodNotification({
        message: 'Sincronizzazione Cloud disconnessa',
        sub: 'Stai lavorando in modalità locale su questo browser.',
      });
      setTimeout(() => setPeriodNotification(null), 4000);
    } catch (err) {
      console.error('Sign-out error:', err);
    }
  };

  // ==========================================
  // PLACEHOLDERS HANDLER
  // ==========================================
  const handleSavePlaceholders = (next: PlaceholderDefinition[]) => {
    setPlaceholders(next);
    if (cloudUser && activeWorkspaceUid) {
      replaceAllPlaceholdersInCloud(
        activeWorkspaceUid,
        next,
        cloudPlaceholderIdsRef.current,
        activeAuthorizedEmails
      ).catch(console.error);
    }
  };

  // ==========================================
  // SECURITY & ADMIN LOCK HANDLERS
  // ==========================================
  const effectiveSecurityConfig: SecurityConfig = globalLock?.isLocked
    ? {
        ...securityConfig,
        isLocked: true,
        lockReason: globalLock.lockReason || securityConfig.lockReason,
        lockedAt: globalLock.lockedAt || securityConfig.lockedAt,
      }
    : securityConfig;

  const handleSaveSecurityConfig = (next: SecurityConfig, lockCurrentSession = false) => {
    const taggedNext: SecurityConfig = {
      ...next,
      updatedBy: withSecurityPresetMarker(next.updatedBy || next.adminEmail || MASTER_ADMIN_EMAIL),
    };
    setSecurityConfig(taggedNext);
    if (lockCurrentSession) {
      hasUnlockedSessionRef.current = false;
      setIsSessionUnlocked(false);
    } else {
      hasUnlockedSessionRef.current = true;
      setIsSessionUnlocked(true);
    }
    if (cloudUser && activeWorkspaceUid && !workspaceContext?.isCollaborator) {
      saveSecurityConfigInCloud(
        activeWorkspaceUid,
        taggedNext,
        cloudSecurityExistsRef.current,
        activeAuthorizedEmails
      ).catch(console.error);
      if (isVerifiedGoogleAdmin(cloudUser.email)) {
        saveGlobalLockInCloud(taggedNext.isLocked, taggedNext.lockReason, taggedNext.lockedAt).catch(console.error);
      }
    }
  };

  const handleAdminEmergencyUnlockAll = () => {
    const unlocked: SecurityConfig = {
      ...securityConfig,
      adminEmail: MASTER_ADMIN_EMAIL,
      isLocked: false,
      lockReason: '',
      lockedAt: '',
      updatedAt: new Date().toISOString(),
      updatedBy: withSecurityPresetMarker(MASTER_ADMIN_EMAIL),
    };
    setSecurityConfig(unlocked);
    setGlobalLock(null);
    hasUnlockedSessionRef.current = true;
    setIsSessionUnlocked(true);
    if (cloudUser && activeWorkspaceUid && !workspaceContext?.isCollaborator) {
      saveSecurityConfigInCloud(
        activeWorkspaceUid,
        unlocked,
        cloudSecurityExistsRef.current,
        activeAuthorizedEmails
      ).catch(console.error);
      if (isVerifiedGoogleAdmin(cloudUser.email)) {
        saveGlobalLockInCloud(false, '', '').catch(console.error);
      }
    }
  };

  // ==========================================
  // GOOGLE DRIVE & MULTI-PLATFORM EXCEL SYNC
  // ==========================================
  const persistDriveTarget = useCallback(
    (target: DriveSyncTarget) => {
      setDriveTargets((prev) => {
        const idx = prev.findIndex((t) => t.id === target.id);
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = target;
          return next;
        }
        return [...prev, target];
      });
      if (cloudUser && activeWorkspaceUid) {
        upsertDriveTargetInCloud(
          activeWorkspaceUid,
          target,
          cloudDriveTargetIdsRef.current.has(sanitizeDocId(target.id)),
          activeAuthorizedEmails
        ).catch(console.error);
      }
    },
    [cloudUser, activeWorkspaceUid, activeAuthorizedEmails]
  );

  const handleSyncSingleDriveTarget = useCallback(
    async (target: DriveSyncTarget) => {
      setIsSyncingDrive(true);
      try {
        const res = await syncWorkbookToGoogleDriveAccount({
          target,
          orders: driveSyncOrders,
          currentYear,
        });
        markTargetOverwriteConfirmed(target.id);
        persistDriveTarget({
          ...target,
          fileId: res.fileId,
          lastSyncedAt: res.syncedAt,
          lastStatus: 'ok',
          lastError: '',
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Errore Drive';
        persistDriveTarget({
          ...target,
          lastStatus: 'error',
          lastError: msg,
        });
        throw err;
      } finally {
        setIsSyncingDrive(false);
      }
    },
    [driveSyncOrders, currentYear, persistDriveTarget]
  );

  const handleConnectDriveAccount = async () => {
    const conn = await connectGoogleDriveAccountPopup();
    const existing = driveTargets.find(
      (t) => t.email.toLowerCase() === conn.email.toLowerCase()
    );
    const target: DriveSyncTarget = existing
      ? {
          ...existing,
          displayName: conn.displayName || existing.displayName,
          lastStatus: 'ok',
          lastError: '',
        }
      : {
          id: `DRV-${Date.now().toString().slice(-6)}`,
          email: conn.email,
          displayName: conn.displayName,
          fileName: `PCCDesk_Lavorazioni_${currentYear}.xlsx`,
          autoSync: true,
          lastStatus: 'ok',
        };
    persistDriveTarget(target);
    // For a brand-new file (no fileId yet), upload immediately without overwriting anything
    if (!target.fileId) {
      await handleSyncSingleDriveTarget(target);
    }
  };

  const handleReconnectDriveTarget = async (target: DriveSyncTarget) => {
    const conn = await connectGoogleDriveAccountPopup(target.email);
    persistDriveTarget({
      ...target,
      displayName: conn.displayName || target.displayName,
      lastStatus: 'ok',
      lastError: '',
    });
  };

  const handleDeleteDriveTarget = (targetId: string) => {
    setDriveTargets((prev) => prev.filter((t) => t.id !== targetId));
    if (cloudUser && activeWorkspaceUid) {
      deleteDriveTargetInCloud(activeWorkspaceUid, targetId).catch(console.error);
    }
  };

  const handleAddLocalPlatformHandle = async () => {
    const picked = await pickLocalPlatformExcelFile(`PCCDesk_Lavorazioni_${currentYear}.xlsx`);
    const syncedAt = await writeWorkbookToLocalHandle(picked.handle, driveSyncOrders, currentYear);
    setLocalHandles((prev) => [...prev, { ...picked, lastSyncedAt: syncedAt }]);
  };

  const handleSyncLocalHandle = useCallback(
    async (idx: number) => {
      const target = localHandles[idx];
      if (!target) return;
      const syncedAt = await writeWorkbookToLocalHandle(target.handle, driveSyncOrders, currentYear);
      setLocalHandles((prev) =>
        prev.map((h, i) => (i === idx ? { ...h, lastSyncedAt: syncedAt } : h))
      );
    },
    [localHandles, driveSyncOrders, currentYear]
  );

  const handleRemoveLocalHandle = (idx: number) => {
    setLocalHandles((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSyncAllTargetsNow = async () => {
    setIsSyncingDrive(true);
    try {
      for (const target of driveTargets) {
        if (!getDriveAccessTokenFromMemory(target.email)) continue;
        if (target.fileId && !isTargetOverwriteConfirmed(target.id)) continue;
        await handleSyncSingleDriveTarget(target).catch(console.error);
      }
      for (let i = 0; i < localHandles.length; i++) {
        await handleSyncLocalHandle(i).catch(console.error);
      }
    } finally {
      setIsSyncingDrive(false);
    }
  };

  // Real-time debounced Excel auto-sync on order changes (Drive + OneDrive/Local)
  const autoSyncMountedRef = useRef(false);
  useEffect(() => {
    if (!autoSyncMountedRef.current) {
      autoSyncMountedRef.current = true;
      return;
    }
    const eligibleDrive = driveTargets.filter(
      (t) =>
        t.autoSync &&
        Boolean(getDriveAccessTokenFromMemory(t.email)) &&
        (!t.fileId || isTargetOverwriteConfirmed(t.id))
    );
    if (eligibleDrive.length === 0 && localHandles.length === 0) return;

    const timer = setTimeout(async () => {
      for (const target of eligibleDrive) {
        await handleSyncSingleDriveTarget(target).catch(console.error);
      }
      for (let i = 0; i < localHandles.length; i++) {
        await handleSyncLocalHandle(i).catch(console.error);
      }
    }, 3000);

    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orders, currentYear]);

  // Parallel sync helper for arrears-only orders linked between working year (e.g. 2026) and last ordered year Q4 (e.g. 2025)
  const syncOrderToArrearsSiblings = (
    allOrders: Order[],
    source: Order,
    prevSource?: Order,
    skipOrderIds?: Set<string>
  ): { nextOrders: Order[]; updatedSiblings: Order[] } => {
    if (source.cestinato) {
      return { nextOrders: allOrders, updatedSiblings: [] };
    }
    const currentMaxYear = extractMaxOrderedYear(source);
    const prevMaxYear = prevSource ? extractMaxOrderedYear(prevSource) : null;
    const effectiveMaxYear = currentMaxYear ?? prevMaxYear;
    if (effectiveMaxYear === null) {
      return { nextOrders: allOrders, updatedSiblings: [] };
    }

    const isWorkingCopy =
      source.annoCompetenza > effectiveMaxYear ||
      (prevMaxYear !== null && source.annoCompetenza > prevMaxYear);
    const isArchiveCopy =
      source.trimestre === 'T4_GENNAIO' &&
      (source.annoCompetenza === effectiveMaxYear ||
        (prevMaxYear !== null && source.annoCompetenza === prevMaxYear));

    if (!isWorkingCopy && !isArchiveCopy) {
      return { nextOrders: allOrders, updatedSiblings: [] };
    }

    const normName = cleanComuneName(source.nomeComune).toLowerCase();
    const prevNormName = prevSource
      ? cleanComuneName(prevSource.nomeComune).toLowerCase()
      : normName;

    const updatedSiblings: Order[] = [];
    const nextOrders = allOrders.map((o) => {
      if (o.cestinato || o.id === source.id || skipOrderIds?.has(o.id)) {
        return o;
      }
      const oNorm = cleanComuneName(o.nomeComune).toLowerCase();
      if (oNorm !== normName && oNorm !== prevNormName) {
        return o;
      }

      const oMaxYear = extractMaxOrderedYear(o);
      const maxMatches =
        (currentMaxYear !== null && oMaxYear === currentMaxYear) ||
        (prevMaxYear !== null && oMaxYear === prevMaxYear);

      const isLinkedArchiveTwin =
        isWorkingCopy &&
        o.trimestre === 'T4_GENNAIO' &&
        ((currentMaxYear !== null && o.annoCompetenza === currentMaxYear) ||
          (prevMaxYear !== null && o.annoCompetenza === prevMaxYear)) &&
        maxMatches;

      const isLinkedWorkingTwin = o.annoCompetenza > effectiveMaxYear && maxMatches;

      if (!isLinkedArchiveTwin && !isLinkedWorkingTwin) {
        return o;
      }

      const candidate: Order = {
        ...o,
        nomeComune: cleanComuneName(source.nomeComune),
        anniAllineare: source.anniAllineare,
        anniScadenze: source.anniScadenze,
        servizioScadenze: source.servizioScadenze
          ? { ...source.servizioScadenze }
          : o.servizioScadenze,
        altriServizi: source.altriServizi
          ? source.altriServizi.map((s) => ({ ...s }))
          : [],
        costiServizi: source.costiServizi ? { ...source.costiServizi } : undefined,
        credenziali: { ...source.credenziali },
        referenti: source.referenti ? source.referenti.map((r) => ({ ...r })) : [],
        emails: source.emails ? [...source.emails] : [],
        telefoni: source.telefoni ? source.telefoni.map((t) => ({ ...t })) : [],
        materiale: { ...source.materiale },
        dataOraInizioLavorazione: source.dataOraInizioLavorazione,
        dataOraAttivazione: source.dataOraAttivazione,
        attivazioniServizi: source.attivazioniServizi
          ? { ...source.attivazioniServizi }
          : o.attivazioniServizi,
        fattoStepPrecedente: source.fattoStepPrecedente,
        dataOraReport: source.dataOraReport,
        reportServizi: source.reportServizi
          ? { ...source.reportServizi }
          : o.reportServizi,
        dataFattura: source.dataFattura,
        haArretrati: source.haArretrati,
        arretratiFatturati: source.arretratiFatturati,
        anniArretrati: source.anniArretrati,
        finito: source.finito,
        gestionale: source.gestionale,
        note: source.note,
        rigaStato: source.rigaStato,
        rigaCompletata: source.rigaCompletata,
        rigaAnnullata: source.rigaAnnullata,
        rigaInAttesaOrdine: source.rigaInAttesaOrdine,
        dataInserimento: source.dataInserimento,
        meseAcquisto: source.meseAcquisto,
        stato: source.stato,
        ultimoInvio: source.ultimoInvio,
        ultimoSollecitoAt: source.ultimoSollecitoAt,
        stepSequenzaCompletato: source.stepSequenzaCompletato,
      };

      const trackedSibling = trackOrderChanges(o, candidate);
      updatedSiblings.push(trackedSibling);
      return trackedSibling;
    });

    return { nextOrders, updatedSiblings };
  };

  // Order Handlers
  const handleSaveOrder = (saved: Order, options?: { openActivationEmail?: boolean }) => {
    pushUndoSnapshot(orders);
    const prevOrder = orders.find((o) => o.id === saved.id);
    const isBrandNewOrder = !prevOrder;
    const compYear = saved.annoCompetenza || currentYear;
    const inferredWindow = inferPeriodFromOrderDate(saved.dataInserimento, compYear);

    const maxOrderedYear = extractMaxOrderedYear(saved);
    const isArrearsOnlyOrder =
      maxOrderedYear !== null &&
      inferredWindow !== null &&
      maxOrderedYear < inferredWindow.annoCompetenza;

    let normalizedSaved: Order = inferredWindow
      ? { ...saved, meseAcquisto: inferredWindow.meseAcquistoLabel }
      : saved;

    if (
      isBrandNewOrder &&
      isArrearsOnlyOrder &&
      inferredWindow &&
      normalizedSaved.annoCompetenza !== maxOrderedYear
    ) {
      normalizedSaved = {
        ...normalizedSaved,
        annoCompetenza: inferredWindow.annoCompetenza,
        trimestre: inferredWindow.trimestre,
        haArretrati: true,
      };
    } else if (
      isBrandNewOrder &&
      isArrearsOnlyOrder &&
      normalizedSaved.annoCompetenza === maxOrderedYear
    ) {
      normalizedSaved = {
        ...normalizedSaved,
        trimestre: 'T4_GENNAIO',
        haArretrati: true,
      };
    }

    const trackedSaved = trackOrderChanges(prevOrder, normalizedSaved);

    let createdFutureOrder: Order | null = null;
    let createdArrearsArchiveOrder: Order | null = null;
    let updatedExistingFutureOrder: Order | null = null;

    let nextOrders = [...orders];
    const idx = nextOrders.findIndex((o) => o.id === trackedSaved.id);
    if (idx >= 0) {
      nextOrders[idx] = trackedSaved;
    } else {
      nextOrders = [trackedSaved, ...nextOrders];
    }

    const isPropagable =
      !trackedSaved.cestinato &&
      trackedSaved.rigaStato !== 'Annullato' &&
      !trackedSaved.rigaAnnullata;

    // Arrears-only dual placement (e.g. 2014 - 2025 inserted in 2026):
    // Must appear BOTH in the quarter corresponding to dataInserimento (e.g. Q4 2026 or Q1 2026)
    // AND in Q4 of the last ordered year (e.g. Q4 2025).
    if (isPropagable && isArrearsOnlyOrder && inferredWindow && maxOrderedYear !== null) {
      const normSavedName = cleanComuneName(trackedSaved.nomeComune).toLowerCase();
      const targetPeriods: Array<{ year: number; quarter: Trimestre; role: 'archive' | 'working' }> = [
        { year: maxOrderedYear, quarter: 'T4_GENNAIO', role: 'archive' },
        {
          year: inferredWindow.annoCompetenza,
          quarter: inferredWindow.trimestre,
          role: 'working',
        },
      ];

      for (const target of targetPeriods) {
        if (
          trackedSaved.annoCompetenza === target.year &&
          trackedSaved.trimestre === target.quarter
        ) {
          continue;
        }
        const alreadyInTarget = nextOrders.some(
          (o) =>
            !o.cestinato &&
            cleanComuneName(o.nomeComune).toLowerCase() === normSavedName &&
            o.annoCompetenza === target.year &&
            o.trimestre === target.quarter
        );
        const wasTrashedInTarget =
          !isBrandNewOrder &&
          nextOrders.some(
            (o) =>
              Boolean(o.cestinato) &&
              cleanComuneName(o.nomeComune).toLowerCase() === normSavedName &&
              o.annoCompetenza === target.year &&
              o.trimestre === target.quarter
          );
        if (!alreadyInTarget && !wasTrashedInTarget) {
          const seqState = createPeriodOrderSequenceState(
            nextOrders,
            target.year,
            target.quarter
          );
          const companionId = allocateNextPeriodOrderId(seqState);
          const qTargetLabel =
            TRIMESTRI.find((t) => t.id === target.quarter)?.nome || target.quarter;
          const companionOrder = trackOrderChanges(undefined, {
            ...trackedSaved,
            id: companionId,
            annoCompetenza: target.year,
            trimestre: target.quarter,
            haArretrati: true,
            credenziali: { ...trackedSaved.credenziali },
            referenti: trackedSaved.referenti
              ? trackedSaved.referenti.map((r) => ({ ...r }))
              : [],
            emails: trackedSaved.emails ? [...trackedSaved.emails] : [],
            telefoni: trackedSaved.telefoni
              ? trackedSaved.telefoni.map((t) => ({ ...t }))
              : [],
            altriServizi: trackedSaved.altriServizi
              ? trackedSaved.altriServizi.map((s) => ({ ...s }))
              : [],
            costiServizi: trackedSaved.costiServizi
              ? { ...trackedSaved.costiServizi }
              : undefined,
            materiale: { ...trackedSaved.materiale },
            storicoModifiche: [
              {
                id: `ARR-${Date.now()}-${target.year}`,
                dataOra: formatNowIT().dataOra,
                isoTs: formatNowIT().isoTs,
                tipo: 'creazione' as const,
                titolo:
                  target.role === 'archive'
                    ? `Collegato a ultimo anno ordine (${target.year} · ${qTargetLabel})`
                    : `Inserito in finestra lavorazione (${target.year} · ${qTargetLabel})`,
                dettaglio: `Ordine di soli arretrati (${trackedSaved.anniAllineare !== '-' ? trackedSaved.anniAllineare : trackedSaved.anniScadenze}) con data ordine ${trackedSaved.dataInserimento}.`,
              },
            ],
          });
          nextOrders = [companionOrder, ...nextOrders];
          createdArrearsArchiveOrder = companionOrder;
        }
      }
    }

    // Future year auto-propagation logic:
    // Only create/update next-year entry for active non-cancelled orders, deterministically and without overwriting existing contacts/credentials
    const nextYear = (trackedSaved.annoCompetenza || currentYear) + 1;
    const coversNextYear =
      isPropagable &&
      (checkServiceCoversYear(trackedSaved.anniAllineare, nextYear) ||
        checkServiceCoversYear(trackedSaved.anniScadenze, nextYear));

    if (coversNextYear) {
      const normSavedName = cleanComuneName(trackedSaved.nomeComune).toLowerCase();
      const inferredQuarter = inferPeriodFromOrderDate(
        trackedSaved.dataInserimento,
        trackedSaved.annoCompetenza || currentYear
      );
      const targetQuarter = inferredQuarter
        ? inferredQuarter.trimestre
        : trackedSaved.meseAcquisto
        ? determineTargetQuarterFromAcquisition(
            trackedSaved.meseAcquisto,
            trackedSaved.annoCompetenza || currentYear
          )
        : trackedSaved.trimestre;

      // Search across ALL quarters of nextYear (active orders only) so cross-quarter duplicates are never created
      let existingFutureIdx = nextOrders.findIndex(
        (o) =>
          !o.cestinato &&
          cleanComuneName(o.nomeComune).toLowerCase() === normSavedName &&
          o.annoCompetenza === nextYear &&
          o.trimestre === targetQuarter
      );
      if (existingFutureIdx < 0) {
        existingFutureIdx = nextOrders.findIndex(
          (o) =>
            !o.cestinato &&
            cleanComuneName(o.nomeComune).toLowerCase() === normSavedName &&
            o.annoCompetenza === nextYear
        );
      }

      const updatedAnniAll = checkServiceCoversYear(trackedSaved.anniAllineare, nextYear)
        ? advanceYearRange(trackedSaved.anniAllineare, nextYear)
        : '-';
      const updatedAnniScad = checkServiceCoversYear(trackedSaved.anniScadenze, nextYear)
        ? advanceYearRange(trackedSaved.anniScadenze, nextYear)
        : 'Non acquistato';
      const updatedScadAcq: 'Sì' | 'No' = checkServiceCoversYear(trackedSaved.anniScadenze, nextYear) ? 'Sì' : 'No';

      if (existingFutureIdx >= 0) {
        const prevFuture = nextOrders[existingFutureIdx];
        const didYearRangeChange =
          !prevOrder ||
          prevOrder.anniAllineare !== trackedSaved.anniAllineare ||
          prevOrder.anniScadenze !== trackedSaved.anniScadenze;
        const futureDiffers =
          prevFuture.anniAllineare !== updatedAnniAll ||
          prevFuture.anniScadenze !== updatedAnniScad ||
          prevFuture.servizioScadenze?.acquistato !== updatedScadAcq;

        if (didYearRangeChange && futureDiffers) {
          updatedExistingFutureOrder = trackOrderChanges(prevFuture, {
            ...prevFuture,
            anniAllineare: updatedAnniAll,
            anniScadenze: updatedAnniScad,
            servizioScadenze: {
              acquistato: updatedScadAcq,
              completato: prevFuture.servizioScadenze?.completato || 'No',
            },
          });
          nextOrders[existingFutureIdx] = updatedExistingFutureOrder;
        }
      } else {
        const seqState = createPeriodOrderSequenceState(nextOrders, nextYear, targetQuarter);
        const futureOrderId = allocateNextPeriodOrderId(seqState);
        createdFutureOrder = trackOrderChanges(undefined, {
          id: futureOrderId,
          nomeComune: cleanComuneName(trackedSaved.nomeComune),
          anniAllineare: updatedAnniAll,
          anniScadenze: updatedAnniScad,
          annoCompetenza: nextYear,
          trimestre: targetQuarter,
          servizioScadenze: {
            acquistato: updatedScadAcq,
            completato: 'No',
          },
          credenziali: { ...trackedSaved.credenziali },
          referenti: trackedSaved.referenti ? trackedSaved.referenti.map((r) => ({ ...r })) : [],
          emails: trackedSaved.emails ? [...trackedSaved.emails] : [],
          telefoni: trackedSaved.telefoni ? trackedSaved.telefoni.map((t) => ({ ...t })) : [],
          altriServizi: [],
          materiale: createCleanMaterial(),
          dataOraAttivazione: undefined,
          fattoStepPrecedente: 'No',
          dataOraReport: undefined,
          dataFattura: undefined,
          haArretrati: false,
          finito: 'No',
          gestionale: trackedSaved.gestionale,
          note: trackedSaved.note,
          rigaStato: 'InCorso',
          rigaCompletata: false,
          rigaAnnullata: false,
          dataInserimento: new Date().toISOString().split('T')[0],
          stato: 'In attesa materiale',
        });
        nextOrders = [createdFutureOrder, ...nextOrders];
      }
    }

    const skipSyncIds = new Set<string>();
    if (createdArrearsArchiveOrder) skipSyncIds.add(createdArrearsArchiveOrder.id);
    if (createdFutureOrder) skipSyncIds.add(createdFutureOrder.id);
    if (updatedExistingFutureOrder) skipSyncIds.add(updatedExistingFutureOrder.id);

    const siblingSyncResult = syncOrderToArrearsSiblings(
      nextOrders,
      trackedSaved,
      prevOrder,
      skipSyncIds
    );
    nextOrders = siblingSyncResult.nextOrders;
    const syncedArrearsSiblings = siblingSyncResult.updatedSiblings;

    setOrders(nextOrders);

    // For brand new orders: switch main view to the order's year/quarter and clear blocking filters so it always appears immediately
    if (isBrandNewOrder) {
      setActiveTab('ordini');
      setCurrentYear(trackedSaved.annoCompetenza);
      setCurrentQuarter(trackedSaved.trimestre);
      setNewOrderResetTrigger((c) => c + 1);
    }

    const qLabelSaved =
      TRIMESTRI.find((t) => t.id === trackedSaved.trimestre)?.nome || trackedSaved.trimestre;
    if (createdArrearsArchiveOrder) {
      const qLabelCompanion =
        TRIMESTRI.find((t) => t.id === createdArrearsArchiveOrder!.trimestre)?.nome ||
        createdArrearsArchiveOrder.trimestre;
      setPeriodNotification({
        message: `${cleanComuneName(trackedSaved.nomeComune)} inserito in ${trackedSaved.annoCompetenza} (${qLabelSaved})`,
        sub: `Ordine soli arretrati collegato automaticamente anche in ${createdArrearsArchiveOrder.annoCompetenza} (${qLabelCompanion}).`,
      });
      setTimeout(() => setPeriodNotification(null), 6000);
    } else if (createdFutureOrder) {
      const qLabelFuture =
        TRIMESTRI.find((t) => t.id === createdFutureOrder!.trimestre)?.nome ||
        createdFutureOrder.trimestre;
      setPeriodNotification({
        message: `${cleanComuneName(trackedSaved.nomeComune)} salvato in ${trackedSaved.annoCompetenza} (${qLabelSaved})`,
        sub: `Ribaltato automaticamente anche nel ${createdFutureOrder.annoCompetenza} (${qLabelFuture}) in base alla data ordine.`,
      });
      setTimeout(() => setPeriodNotification(null), 5500);
    } else if (isBrandNewOrder) {
      setPeriodNotification({
        message: `Ordine inserito: ${cleanComuneName(trackedSaved.nomeComune)}`,
        sub: `Visualizzato in ${trackedSaved.annoCompetenza} · ${qLabelSaved}.`,
      });
      setTimeout(() => setPeriodNotification(null), 4500);
    }

    if (cloudUser && activeWorkspaceUid) {
      const uid = activeWorkspaceUid;
      const syncOneOrder = (ord: Order, isKnownInCloud: boolean) => {
        const safeId = sanitizeDocId(ord.id);
        pendingCloudUpsertsRef.current.set(safeId, ord);
        upsertOrderInCloud(uid, ord, isKnownInCloud, activeAuthorizedEmails)
          .then(() => {
            cloudOrderIdsRef.current.add(safeId);
            pendingCloudUpsertsRef.current.delete(safeId);
          })
          .catch((err) => {
            console.error('Errore salvataggio ordine su Cloud:', err);
            setCloudStatus('error');
            setPeriodNotification({
              message: `Ordine salvato localmente, ma errore sincronizzazione Cloud`,
              sub: `${cleanComuneName(ord.nomeComune)} resta visibile su questo browser. Verifica connessione/permessi Google.`,
            });
            setTimeout(() => setPeriodNotification(null), 6500);
          });
      };

      syncOneOrder(trackedSaved, cloudOrderIdsRef.current.has(sanitizeDocId(trackedSaved.id)));
      if (createdArrearsArchiveOrder) {
        syncOneOrder(createdArrearsArchiveOrder, false);
      }
      if (updatedExistingFutureOrder) {
        syncOneOrder(
          updatedExistingFutureOrder,
          cloudOrderIdsRef.current.has(sanitizeDocId(updatedExistingFutureOrder.id))
        );
      }
      if (createdFutureOrder) {
        syncOneOrder(createdFutureOrder, false);
      }
      for (const sib of syncedArrearsSiblings) {
        syncOneOrder(sib, cloudOrderIdsRef.current.has(sanitizeDocId(sib.id)));
      }
    }

    if (options?.openActivationEmail) {
      handleOpenSendEmail(trackedSaved, 'Avvio');
    }
  };

  const handleDeleteOrder = (orderId: string) => {
    const target = orders.find((o) => o.id === orderId);
    if (!target) return;
    const nowIso = new Date().toISOString();
    pushUndoSnapshot(orders);
    const trashedTarget: Order = { ...target, cestinato: true, cestinatoAt: nowIso };
    setOrders((prev) => prev.map((o) => (o.id === orderId ? trashedTarget : o)));
    if (cloudUser && activeWorkspaceUid) {
      batchSetTrashStateInCloud(
        activeWorkspaceUid,
        [trashedTarget],
        cloudOrderIdsRef.current,
        true,
        nowIso,
        activeAuthorizedEmails
      ).catch(console.error);
    }
    setPeriodNotification({
      message: `${cleanComuneName(target.nomeComune) || '1 ente'} spostato nel Cestino`,
      sub: 'Puoi ripristinarlo in qualsiasi momento dal pulsante "Cestino".',
    });
    setTimeout(() => setPeriodNotification(null), 5000);
  };

  const handleDeleteMultipleOrders = (orderIds: string[]) => {
    if (!orderIds || orderIds.length === 0) return;
    const idSet = new Set(orderIds);
    const targets = orders.filter((o) => idSet.has(o.id) && !o.cestinato);
    if (targets.length === 0) return;

    const nowIso = new Date().toISOString();
    pushUndoSnapshot(orders);
    const trashedTargets = targets.map((o) => ({ ...o, cestinato: true, cestinatoAt: nowIso }));
    setOrders((prev) =>
      prev.map((o) => (idSet.has(o.id) ? { ...o, cestinato: true, cestinatoAt: nowIso } : o))
    );
    if (cloudUser && activeWorkspaceUid) {
      batchSetTrashStateInCloud(
        activeWorkspaceUid,
        trashedTargets,
        cloudOrderIdsRef.current,
        true,
        nowIso,
        activeAuthorizedEmails
      ).catch(console.error);
    }

    setPeriodNotification({
      message:
        targets.length === 1
          ? '1 ente spostato nel Cestino'
          : `${targets.length} enti spostati nel Cestino`,
      sub: 'Puoi ripristinarli dal pulsante "Cestino" oppure usare "Annulla (Ctrl+Z)".',
    });
    setTimeout(() => setPeriodNotification(null), 5000);
  };

  const handleRestoreFromTrash = (orderIds: string[]) => {
    if (!orderIds || orderIds.length === 0) return;
    const idSet = new Set(orderIds);
    const targets = orders.filter((o) => idSet.has(o.id) && o.cestinato);
    if (targets.length === 0) return;

    pushUndoSnapshot(orders);
    const restoredTargets = targets.map((o) => ({
      ...o,
      cestinato: false,
      cestinatoAt: undefined,
    }));
    setOrders((prev) =>
      prev.map((o) => (idSet.has(o.id) ? { ...o, cestinato: false, cestinatoAt: undefined } : o))
    );
    if (cloudUser && activeWorkspaceUid) {
      batchSetTrashStateInCloud(
        activeWorkspaceUid,
        restoredTargets,
        cloudOrderIdsRef.current,
        false,
        '',
        activeAuthorizedEmails
      ).catch(console.error);
    }

    setPeriodNotification({
      message:
        targets.length === 1
          ? `${cleanComuneName(targets[0].nomeComune) || '1 ente'} ripristinato dal Cestino`
          : `${targets.length} enti ripristinati dal Cestino`,
      sub: 'Le voci sono tornate nei rispettivi anni e trimestri originali.',
    });
    setTimeout(() => setPeriodNotification(null), 5000);
  };

  const handlePermanentDeleteFromTrash = (orderIds: string[]) => {
    if (!orderIds || orderIds.length === 0) return;
    const idSet = new Set(orderIds);
    const actualCount = orders.filter((o) => idSet.has(o.id)).length;
    if (actualCount === 0) return;

    pushUndoSnapshot(orders);
    setOrders((prev) => prev.filter((o) => !idSet.has(o.id)));
    if (cloudUser && activeWorkspaceUid) {
      batchDeleteOrdersInCloud(activeWorkspaceUid, orderIds).catch(console.error);
    }

    setPeriodNotification({
      message:
        actualCount === 1
          ? '1 ente eliminato definitivamente'
          : `${actualCount} enti eliminati definitivamente dal Cestino`,
      sub: cloudUser ? 'Rimosso anche dal database Cloud.' : undefined,
    });
    setTimeout(() => setPeriodNotification(null), 5000);
  };

  const handleEditOrder = (order: Order) => {
    setEditingOrder(order);
    setIsOrderModalOpen(true);
  };

  const handleNewOrder = () => {
    setEditingOrder(null);
    setIsOrderModalOpen(true);
  };

  const handleBulkImportOrders = (
    imported: Order[],
    mode: ImportMergeMode,
    targetYear: number,
    targetQuarter: Trimestre
  ) => {
    pushUndoSnapshot(orders);
    let deleteIds: string[] = [];
    let finalUpserts: Order[] = imported;

    if (mode === 'append_new') {
      const stampSuffix = Date.now().toString().slice(-5);
      finalUpserts = imported.map((o, idx) => ({
        ...o,
        id: `ORD-${targetYear}-${targetQuarter.slice(0, 2)}-IMP-${idx + 1}-${stampSuffix}`,
      }));
      setOrders((prev) => [...finalUpserts, ...prev]);
    } else if (mode === 'replace_period') {
      deleteIds = orders
        .filter((o) => o.annoCompetenza === targetYear && o.trimestre === targetQuarter)
        .map((o) => o.id)
        .filter((id) => !imported.some((imp) => imp.id === id));

      setOrders((prev) => {
        const otherPeriods = prev.filter(
          (o) => !(o.annoCompetenza === targetYear && o.trimestre === targetQuarter)
        );
        return [...imported, ...otherPeriods];
      });
    } else {
      // merge_update
      const importedById = new Map(imported.map((o) => [o.id, o]));
      setOrders((prev) => {
        const updatedExisting = prev.map((o) => importedById.get(o.id) || o);
        const existingIds = new Set(prev.map((o) => o.id));
        const brandNew = imported.filter((o) => !existingIds.has(o.id));
        return [...brandNew, ...updatedExisting];
      });
    }

    setCurrentYear(targetYear);
    setCurrentQuarter(targetQuarter);
    setPeriodNotification({
      message: `Importazione completata: ${finalUpserts.length} enti caricati!`,
      sub: `Destinazione: ${targetYear} · ${targetQuarter}${cloudUser ? ' · Sincronizzato su Cloud' : ''}`,
    });
    setTimeout(() => setPeriodNotification(null), 5000);

    if (cloudUser && activeWorkspaceUid) {
      batchSyncImportedOrdersInCloud(
        activeWorkspaceUid,
        finalUpserts,
        cloudOrderIdsRef.current,
        deleteIds,
        activeAuthorizedEmails
      ).catch(console.error);
    }
  };

  // Generate Clean Sheet Period (Non-Destructive Yearly / Quarterly Rollover)
  const handleGenerateNewPeriod = (
    newYear: number,
    newQuarter: Trimestre,
    ordersToRollover: Order[]
  ) => {
    pushUndoSnapshot(orders);
    const rolloverStamp = formatNowIT();
    const { createdOrders, skippedExistingOrders, firstSequenceNumber } =
      prepareNonDestructiveRolloverOrders({
        existingOrders: orders,
        ordersToRollover,
        sourceYear: currentYear,
        sourceQuarter: currentQuarter,
        newYear,
        newQuarter,
        stamp: rolloverStamp,
      });

    if (createdOrders.length > 0) {
      setOrders((prev) => [...createdOrders, ...prev]);
      if (cloudUser && activeWorkspaceUid) {
        batchSyncImportedOrdersInCloud(
          activeWorkspaceUid,
          createdOrders,
          cloudOrderIdsRef.current,
          [],
          activeAuthorizedEmails
        ).catch(console.error);
      }
    }

    // Switch view to the target period
    setCurrentYear(newYear);
    setCurrentQuarter(newQuarter);

    const skippedCount = skippedExistingOrders.length;
    if (createdOrders.length === 0 && skippedCount > 0) {
      setPeriodNotification({
        message: `Nessun nuovo ente aggiunto in ${newYear} (${newQuarter})`,
        sub: `Tutti i ${skippedCount} enti selezionati erano già presenti nel periodo e sono stati mantenuti intatti.`,
      });
    } else if (skippedCount > 0) {
      setPeriodNotification({
        message: `${createdOrders.length} nuovi enti aggiunti in ${newYear} (${newQuarter})!`,
        sub: `${skippedCount} enti già presenti mantenuti intatti · Progressivo ID da #${String(firstSequenceNumber).padStart(3, '0')}.`,
      });
    } else {
      setPeriodNotification({
        message: `Foglio pulito generato per ${newYear} (${newQuarter})!`,
        sub: `${createdOrders.length} enti ribaltati con materiale ('-') e date azzerate · Progressivo ID da #${String(firstSequenceNumber).padStart(3, '0')}.`,
      });
    }
    setTimeout(() => setPeriodNotification(null), 5000);
  };

  // Template Handlers
  const handleSaveTemplate = (saved: EmailTemplate) => {
    setTemplates((prev) => {
      const idx = prev.findIndex((t) => t.id === saved.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = saved;
        return next;
      }
      return [...prev, saved];
    });
    if (cloudUser && activeWorkspaceUid) {
      upsertTemplateInCloud(
        activeWorkspaceUid,
        saved,
        cloudTemplateIdsRef.current.has(sanitizeDocId(saved.id)),
        activeAuthorizedEmails
      ).catch(console.error);
    }
  };

  const handleDeleteTemplate = (templateId: string) => {
    setTemplates((prev) => prev.filter((t) => t.id !== templateId));
    if (cloudUser && activeWorkspaceUid) {
      deleteTemplateInCloud(activeWorkspaceUid, templateId).catch(console.error);
    }
  };

  // Rule Handlers
  const handleSaveRule = (saved: AutomationRule) => {
    setRules((prev) => {
      const idx = prev.findIndex((r) => r.id === saved.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = saved;
        return next;
      }
      return [...prev, saved];
    });
    if (cloudUser && activeWorkspaceUid) {
      upsertRuleInCloud(
        activeWorkspaceUid,
        saved,
        cloudRuleIdsRef.current.has(sanitizeDocId(saved.id)),
        activeAuthorizedEmails
      ).catch(console.error);
    }
  };

  const handleDeleteRule = (ruleId: string) => {
    setRules((prev) => prev.filter((r) => r.id !== ruleId));
    if (cloudUser && activeWorkspaceUid) {
      deleteRuleInCloud(activeWorkspaceUid, ruleId).catch(console.error);
    }
  };

  const handleEditRule = (rule: AutomationRule) => {
    setEditingRule(rule);
    setIsRuleModalOpen(true);
  };

  const handleNewRule = () => {
    setEditingRule(null);
    setIsRuleModalOpen(true);
  };

  const handleRolloverRules = (
    rolledRules: AutomationRule[],
    mode: 'create_copies' | 'update_in_place',
    targetYear: number,
    targetQuarter: Trimestre
  ) => {
    setRules((prev) => {
      if (mode === 'update_in_place') {
        const byId = new Map(rolledRules.map((r) => [r.id, r]));
        return prev.map((r) => byId.get(r.id) || r);
      }
      return [...rolledRules, ...prev];
    });

    if (cloudUser && activeWorkspaceUid) {
      batchUpsertRulesInCloud(
        activeWorkspaceUid,
        rolledRules,
        cloudRuleIdsRef.current,
        activeAuthorizedEmails
      ).catch(console.error);
    }

    setPeriodNotification({
      message: `Automazione ribaltata su ${targetQuarter} ${targetYear}!`,
      sub: `${rolledRules.length} regol${rolledRules.length === 1 ? 'a' : 'e'} aggiornat${rolledRules.length === 1 ? 'a' : 'e'} con le nuove date configurate.`,
    });
    setTimeout(() => setPeriodNotification(null), 5000);
  };

  // Email Send Trigger Handler
  const handleOpenSendEmail = (order: Order, preferredCategory?: TemplateCategoria) => {
    setSendEmailPreferredCategory(preferredCategory);
    setSendEmailTargetOrder(order);
    setIsSendEmailModalOpen(true);
  };

  const handleLogSent = (newLog: EmailLog, targetOrderId?: string) => {
    setLogs((prev) => [newLog, ...prev]);

    const affectedOrders: Order[] = [];
    const primaryUpdated: Array<{ prev: Order; next: Order }> = [];

    let nextOrders = ordersRef.current.map((o) => {
      const isMatch = targetOrderId
        ? o.id === targetOrderId
        : !o.cestinato &&
          (o.annoCompetenza || currentYear) === currentYear &&
          (o.emails?.includes(newLog.email) || o.nomeComune === newLog.comune);
      if (isMatch) {
        const updated = { ...o, ultimoInvio: newLog.dataInvio };
        affectedOrders.push(updated);
        primaryUpdated.push({ prev: o, next: updated });
        return updated;
      }
      return o;
    });

    for (const item of primaryUpdated) {
      const sibRes = syncOrderToArrearsSiblings(nextOrders, item.next, item.prev);
      nextOrders = sibRes.nextOrders;
      for (const sib of sibRes.updatedSiblings) {
        if (!affectedOrders.some((a) => a.id === sib.id)) {
          affectedOrders.push(sib);
        }
      }
    }

    ordersRef.current = nextOrders;
    setOrders(nextOrders);

    if (cloudUser && activeWorkspaceUid) {
      const uid = activeWorkspaceUid;
      addLogInCloud(uid, newLog, activeAuthorizedEmails).catch(console.error);
      for (const ord of affectedOrders) {
        upsertOrderInCloud(
          uid,
          ord,
          cloudOrderIdsRef.current.has(sanitizeDocId(ord.id)),
          activeAuthorizedEmails
        ).catch(console.error);
      }
    }
  };

  const handleExportJsonBackup = () => {
    const backup = {
      app: "PCC Desk",
      version: "3.1",
      exportedAt: new Date().toISOString(),
      orders,
      templates,
      rules,
      placeholders,
      logs,
      queuedEmails,
    };
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pcc_desk_backup_completo_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportJsonBackup = async (file: File) => {
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      if (!data) {
        throw new Error('File JSON vuoto o non valido');
      }
      const importedOrders = Array.isArray(data) ? data : (Array.isArray(data.orders) ? data.orders : []);
      const importedTemplates = Array.isArray(data.templates) ? data.templates : [];
      const importedRules = Array.isArray(data.rules) ? data.rules : [];
      const importedPlaceholders = Array.isArray(data.placeholders) ? data.placeholders : [];
      const importedLogs = Array.isArray(data.logs) ? data.logs : [];
      const importedQueued = Array.isArray(data.queuedEmails) ? data.queuedEmails : [];

      if (importedOrders.length > 0) {
        setOrders(importedOrders);
        const firstOrder = importedOrders[0];
        if (firstOrder.annoCompetenza && typeof firstOrder.annoCompetenza === 'number') {
          setCurrentYear(firstOrder.annoCompetenza);
        }
        if (firstOrder.trimestre && ['T1_APRILE', 'T2_LUGLIO', 'T3_OTTOBRE', 'T4_GENNAIO'].includes(firstOrder.trimestre)) {
          setCurrentQuarter(firstOrder.trimestre);
        }
      }
      if (importedTemplates.length > 0) setTemplates(importedTemplates);
      if (importedRules.length > 0) setRules(importedRules);
      if (importedPlaceholders.length > 0) setPlaceholders(importedPlaceholders);
      if (importedLogs.length > 0) setLogs(importedLogs);
      if (importedQueued.length > 0) setQueuedEmails(importedQueued);

      if (cloudUser && activeWorkspaceUid) {
        if (importedOrders.length > 0) {
          await batchSyncImportedOrdersInCloud(activeWorkspaceUid, importedOrders, cloudOrderIdsRef.current, [], activeAuthorizedEmails).catch(console.error);
        }
        if (importedRules.length > 0) {
          await batchUpsertRulesInCloud(activeWorkspaceUid, importedRules, cloudRuleIdsRef.current, activeAuthorizedEmails).catch(console.error);
        }
        if (importedPlaceholders.length > 0) {
          await replaceAllPlaceholdersInCloud(activeWorkspaceUid, importedPlaceholders, cloudPlaceholderIdsRef.current, activeAuthorizedEmails).catch(console.error);
        }
        for (const tpl of importedTemplates) {
          await upsertTemplateInCloud(activeWorkspaceUid, tpl, cloudTemplateIdsRef.current.has(sanitizeDocId(tpl.id)), activeAuthorizedEmails).catch(console.error);
        }
      }

      setPeriodNotification({
        message: 'Backup completo ripristinato con successo!',
        sub: `Importati: ${importedOrders.length} ordini, ${importedTemplates.length} modelli, ${importedRules.length} regole.${cloudUser ? ' Sincronizzati su Cloud.' : ''}`,
      });
      setTimeout(() => setPeriodNotification(null), 6000);
    } catch (err) {
      console.error('Import backup error:', err);
      alert('Errore durante l’importazione del file di backup JSON.');
    }
  };

  const handlePostSendOrderUpdate = (
    orderId: string,
    opts: {
      template?: EmailTemplate;
      sequenzaStep?: number;
      ruleCondition?: string;
      timestamp?: string;
    }
  ) => {
    const targetOrder = ordersRef.current.find((o) => o.id === orderId);
    if (!targetOrder) return;

    const now = new Date();
    const dStr = now.toLocaleDateString('it-IT');
    const tStr = now.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
    const stamp = opts.timestamp || `${dStr} ${tStr}`;
    const isoNow = now.toISOString();
    const cat = opts.template?.categoria;

    let baseNext: Order = { ...targetOrder, ultimoInvio: isoNow };

    const isAvvio =
      isAvvioCategory(cat) ||
      opts.sequenzaStep === 1 ||
      opts.ruleCondition === 'attivazione_da_inviare';

    if (isAvvio) {
      const prevAtt = targetOrder.attivazioniServizi || {};
      const nextAtt = { ...prevAtt };
      if (cat === 'Avvio allineamento') {
        nextAtt.allineamento = stamp;
      } else if (cat === 'Avvio scadenze') {
        nextAtt.scadenze = stamp;
      } else if (cat === 'Avvio altro') {
        nextAtt.altro = stamp;
      }

      baseNext = {
        ...baseNext,
        dataOraAttivazione: stamp,
        attivazioniServizi:
          nextAtt.allineamento || nextAtt.scadenze || nextAtt.altro ? nextAtt : prevAtt,
        stepSequenzaCompletato: Math.max(targetOrder.stepSequenzaCompletato || 0, 1),
        stato:
          targetOrder.stato === 'In attesa materiale'
            ? 'Servizio attivo'
            : targetOrder.stato,
      };
    } else if (isReportCategory(cat)) {
      const prevRep = targetOrder.reportServizi || {};
      const nextRep = {
        ...prevRep,
        ...(cat === 'Report allineamento' ? { allineamento: stamp } : {}),
        ...(cat === 'Report scadenze' ? { scadenze: stamp } : {}),
      };
      baseNext = {
        ...baseNext,
        dataOraReport: stamp,
        reportServizi: nextRep,
      };
    } else {
      baseNext = {
        ...baseNext,
        ultimoSollecitoAt: isoNow,
        stepSequenzaCompletato: opts.sequenzaStep
          ? Math.max(targetOrder.stepSequenzaCompletato || 0, opts.sequenzaStep)
          : targetOrder.stepSequenzaCompletato,
      };
    }

    const tracked = trackOrderChanges(targetOrder, baseNext);
    let nextOrders = ordersRef.current.map((o) => (o.id === orderId ? tracked : o));
    const sibRes = syncOrderToArrearsSiblings(nextOrders, tracked, targetOrder);
    nextOrders = sibRes.nextOrders;

    ordersRef.current = nextOrders;
    setOrders(nextOrders);
    setSendEmailTargetOrder((prev) => (prev && prev.id === orderId ? tracked : prev));

    if (cloudUser && activeWorkspaceUid) {
      const toSync = [tracked, ...sibRes.updatedSiblings];
      for (const ord of toSync) {
        upsertOrderInCloud(
          activeWorkspaceUid,
          ord,
          cloudOrderIdsRef.current.has(sanitizeDocId(ord.id)),
          activeAuthorizedEmails
        ).catch(console.error);
      }
    }
  };

  // Keep latest callbacks accessible inside automatic background dispatch effect
  const autoCallbacksRef = useRef({
    handleLogSent,
    handlePostSendOrderUpdate,
    handleSaveRule: (r: AutomationRule) => {
      setRules((prev) => {
        const idx = prev.findIndex((x) => x.id === r.id);
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = r;
          return next;
        }
        return [...prev, r];
      });
    },
  });
  autoCallbacksRef.current = {
    handleLogSent,
    handlePostSendOrderUpdate,
    handleSaveRule: (saved: AutomationRule) => {
      setRules((prev) => {
        const idx = prev.findIndex((r) => r.id === saved.id);
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = saved;
          return next;
        }
        return [...prev, saved];
      });
      if (cloudUser && activeWorkspaceUid) {
        upsertRuleInCloud(
          activeWorkspaceUid,
          saved,
          cloudRuleIdsRef.current.has(sanitizeDocId(saved.id)),
          activeAuthorizedEmails
        ).catch(console.error);
      }
    },
  };

  useEffect(() => {
    if (!autoSchedulerEnabled || isAutoDispatchingRef.current) return;
    const eligible = queuedEmails.filter(
      (q) =>
        q.stato === 'In attesa' &&
        !q.isSimulation &&
        (q.modalitaInvioM365 === 'send' || q.modalitaInvioM365 === 'draft') &&
        Boolean(q.destinatarioEmail.trim()) &&
        !inFlightQueueIdsRef.current.has(q.id)
    );
    if (eligible.length === 0) return;

    isAutoDispatchingRef.current = true;

    (async () => {
      try {
        const health = await checkOutlookBridgeHealth();
        if (!isMountedRef.current || !autoSchedulerEnabledRef.current || !health?.ok) return;

        for (const item of eligible) {
          if (!isMountedRef.current || !autoSchedulerEnabledRef.current) break;
          if (inFlightQueueIdsRef.current.has(item.id)) continue;
          inFlightQueueIdsRef.current.add(item.id);
          const mode = item.modalitaInvioM365 === 'draft' ? 'draft' : 'send';

          try {
            const deps = autoDispatchDepsRef.current;
            const sender = deps.outlookSenderEmail.trim() || health.selectedSender || '';
            const res = await dispatchViaOutlookBridge({
              to: item.destinatarioEmail,
              subject: item.oggetto,
              body: item.corpo,
              bodyHtml: item.corpoHtml,
              mode,
              senderEmail: sender,
            });

            if (!isMountedRef.current) break;

            setQueuedEmails((prev) =>
              prev.map((q) =>
                q.id === item.id ? { ...q, stato: mode === 'send' ? 'Inviata' : 'Bozza' } : q
              )
            );

            const rule = deps.rules.find((r) => r.id === item.regolaId);
            if (rule) {
              autoCallbacksRef.current.handleSaveRule({
                ...rule,
                totaleInvii: (rule.totaleInvii || 0) + 1,
              });
            }

            autoCallbacksRef.current.handleLogSent(
              {
                id: `LOG-AUTO-${Date.now().toString().slice(-5)}-${Math.random()
                  .toString(36)
                  .slice(2, 5)}`,
                dataInvio: new Date().toISOString(),
                comune: item.nomeComune,
                email: item.destinatarioEmail,
                oggetto: item.oggetto,
                templateNome: item.templateNome,
                regolaNome: item.regolaNome,
                canale: 'Programma Outlook PC',
                stato: mode === 'send' ? 'Successo' : 'Bozza creata',
                note: `Invio automatico: ${res.status} (Mittente: ${
                  res.usedAccount || sender || 'predefinito'
                })`,
              },
              item.ordineId
            );

            if (mode === 'send') {
              const tpl = deps.templates.find((t) => t.id === item.templateId);
              autoCallbacksRef.current.handlePostSendOrderUpdate(item.ordineId, {
                template: tpl,
                sequenzaStep: item.sequenzaStep,
                ruleCondition: rule?.condizioneMateriale,
              });
            }
          } catch (err) {
            console.warn(`Auto-dispatch Outlook failed for ${item.nomeComune}:`, err);
          } finally {
            inFlightQueueIdsRef.current.delete(item.id);
          }
        }
      } finally {
        isAutoDispatchingRef.current = false;
      }
    })();
  }, [queuedEmails, autoSchedulerEnabled]);

  const handleClearLogs = () => {
    const idsToDelete = logs.map((l) => l.id);
    setLogs([]);
    if (cloudUser && activeWorkspaceUid && idsToDelete.length > 0) {
      clearLogsInCloud(activeWorkspaceUid, idsToDelete).catch(console.error);
    }
  };

  const handleEmptyAllOrders = () => {
    clearLocalOutlookBridgeData().catch(() => {});
    const allOrderIds = orders.map((o) => o.id);
    const allLogIds = logs.map((l) => l.id);
    const resetRules = rules.map((r) => ({ ...r, totaleInvii: 0, ultimoControllo: undefined }));
    const hasRuleCounters = rules.some((r) => (r.totaleInvii || 0) > 0 || Boolean(r.ultimoControllo));

    if (allOrderIds.length === 0 && allLogIds.length === 0 && queuedEmails.length === 0 && !hasRuleCounters) {
      return;
    }

    pushUndoSnapshot(orders);
    setOrders([]);
    setLogs([]);
    setQueuedEmails([]);
    if (hasRuleCounters) {
      setRules(resetRules);
    }

    if (cloudUser && activeWorkspaceUid) {
      if (allOrderIds.length > 0) {
        batchDeleteOrdersInCloud(activeWorkspaceUid, allOrderIds).catch(console.error);
      }
      if (allLogIds.length > 0) {
        clearLogsInCloud(activeWorkspaceUid, allLogIds).catch(console.error);
      }
      if (hasRuleCounters && resetRules.length > 0) {
        batchUpsertRulesInCloud(
          activeWorkspaceUid,
          resetRules,
          cloudRuleIdsRef.current,
          activeAuthorizedEmails
        ).catch(console.error);
      }
    }

    setPeriodNotification({
      message: 'Archivio completamente azzerato!',
      sub: '0 ordini, 0 log e 0 coda: ora puoi inserire i tuoi dati reali e simulare l’utilizzo.',
    });
    setTimeout(() => setPeriodNotification(null), 5000);
  };

  const handleCompleteSetupWizard = async ({
    year,
    quarter,
    dataChoice,
    outlookEmail,
    workGoogleEmail,
    postAction,
  }: {
    year: number;
    quarter: Trimestre;
    dataChoice: InitialDataChoice;
    outlookEmail: string;
    workGoogleEmail: string;
    postAction: 'none' | 'import_excel' | 'new_order';
  }) => {
    setCurrentYear(year);
    setCurrentQuarter(quarter);
    setOutlookSenderEmail(outlookEmail);

    const cleanWizardWorkEmail = cleanSharedWorkEmailValue(workGoogleEmail);
    if (
      !workspaceContext?.isCollaborator &&
      cleanWizardWorkEmail !== cleanSharedWorkEmailValue(sharedWorkEmail)
    ) {
      await handleSaveSharedWorkEmail(
        cleanWizardWorkEmail || DETACHED_WORK_EMAIL_MARKER
      ).catch(console.error);
    }

    // Protect shared Cloud database: never wipe cloud orders/logs/rules from the initial setup wizard
    if (dataChoice === 'empty_sheet' && !cloudUser) {
      clearLocalOutlookBridgeData().catch(() => {});
      const allOrderIds = orders.map((o) => o.id);
      const allLogIds = logs.map((l) => l.id);
      const resetRules = rules.map((r) => ({ ...r, totaleInvii: 0, ultimoControllo: undefined }));
      const hasRuleCounters = rules.some((r) => (r.totaleInvii || 0) > 0 || Boolean(r.ultimoControllo));

      if (allOrderIds.length > 0) {
        pushUndoSnapshot(orders);
        setOrders([]);
      }
      if (allLogIds.length > 0) {
        setLogs([]);
      }
      if (queuedEmails.length > 0) {
        setQueuedEmails([]);
      }
      if (hasRuleCounters) {
        setRules(resetRules);
      }
    }

    saveSetupCompleted(true);
    setIsSetupWizardOpen(false);
    setActiveTab('ordini');

    if (postAction === 'import_excel') {
      setOpenImportTrigger((c) => c + 1);
    } else if (postAction === 'new_order') {
      setEditingOrder(null);
      setIsOrderModalOpen(true);
    } else {
      setPeriodNotification({
        message: 'Configurazione iniziale salvata!',
        sub: `Periodo attivo: ${year} · ${quarter}. Puoi riaprire "Configura" in alto in qualsiasi momento.`,
      });
      setTimeout(() => setPeriodNotification(null), 5000);
    }
  };

  const pendingCount = queuedEmails.filter((q) => q.stato === 'In attesa').length;
  const driveSyncCount =
    driveTargets.filter((t) => t.autoSync).length + localHandles.length;

  // Enforce Security Lock Wall when system is locked by admin OR access password is enabled and not unlocked
  if (
    effectiveSecurityConfig.isLocked ||
    (effectiveSecurityConfig.accessPasswordEnabled && !isSessionUnlocked)
  ) {
    return (
      <LockScreen
        securityConfig={effectiveSecurityConfig}
        cloudUserEmail={cloudUser?.email || null}
        onUnlockSession={(openAdminAfter) => {
          hasUnlockedSessionRef.current = true;
          setIsSessionUnlocked(true);
          if (openAdminAfter) {
            setIsAdminSecurityModalOpen(true);
          }
        }}
        onAdminEmergencyUnlockAll={handleAdminEmergencyUnlockAll}
        onCloudSignIn={handleCloudSignIn}
      />
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col text-slate-900 font-sans">
      <OfflineIndicator />

      {/* Top Bar Navigation */}
      <Navbar
        activeTab={activeTab}
        onTabChange={setActiveTab}
        onNewOrder={handleNewOrder}
        pendingCount={pendingCount}
        cloudUserEmail={cloudUser?.email || null}
        cloudStatus={cloudStatus}
        onCloudSignIn={handleCloudSignIn}
        onCloudSignOut={handleCloudSignOut}
        onOpenDriveSync={() => setIsDriveSyncModalOpen(true)}
        driveSyncActiveCount={driveSyncCount}
        onOpenSecurityModal={() => setIsAdminSecurityModalOpen(true)}
        isPasswordProtected={effectiveSecurityConfig.accessPasswordEnabled}
        onOpenCommandPalette={() => setIsCommandPaletteOpen(true)}
        onOpenSetupWizard={() => setIsSetupWizardOpen(true)}
        isSharedCollaborator={Boolean(workspaceContext?.isCollaborator)}
        ownerEmail={workspaceContext?.ownerEmail || null}
      />

      {/* Main Container */}
      <main className="flex-1 w-full px-4 sm:px-6 lg:px-8 py-6">
        {activeTab === 'ordini' && (
          <OrdersTab
            orders={activeOrders}
            trashedOrders={trashedOrders}
            currentYear={currentYear}
            currentQuarter={currentQuarter}
            onSelectYear={setCurrentYear}
            onSelectQuarter={setCurrentQuarter}
            onUpdateOrder={handleSaveOrder}
            onDeleteOrder={handleDeleteOrder}
            onDeleteMultipleOrders={handleDeleteMultipleOrders}
            onRestoreOrders={handleRestoreFromTrash}
            onPermanentDeleteOrders={handlePermanentDeleteFromTrash}
            onEmptyAllOrders={handleEmptyAllOrders}
            onEditOrder={handleEditOrder}
            onOpenSendEmail={handleOpenSendEmail}
            onOpenDetailModal={(o) => setDetailOrderId(o.id)}
            onImportOrders={handleBulkImportOrders}
            onOpenNewPeriodModal={() => setIsNewPeriodModalOpen(true)}
            onGenerateNewPeriod={handleGenerateNewPeriod}
            canUndo={undoStack.length > 0}
            onUndo={handleUndo}
            openImportTrigger={openImportTrigger}
            newOrderResetTrigger={newOrderResetTrigger}
          />
        )}

        {activeTab === 'modelli' && (
          <TemplatesTab
            templates={templates}
            orders={activeOrders}
            placeholders={placeholders}
            onSaveTemplate={handleSaveTemplate}
            onDeleteTemplate={handleDeleteTemplate}
            onSavePlaceholders={handleSavePlaceholders}
            onOpenSendEmail={handleOpenSendEmail}
          />
        )}

        {activeTab === 'automazione' && (
          <AutomationTab
            rules={rules}
            templates={templates}
            orders={activeOrders}
            placeholders={placeholders}
            queuedEmails={queuedEmails}
            currentYear={currentYear}
            currentQuarter={currentQuarter}
            outlookSenderEmail={outlookSenderEmail}
            onChangeOutlookSenderEmail={setOutlookSenderEmail}
            onUpdateRule={handleSaveRule}
            onDeleteRule={handleDeleteRule}
            onUpdateOrder={handleSaveOrder}
            onPostSendOrderUpdate={handlePostSendOrderUpdate}
            onRolloverRules={handleRolloverRules}
            onOpenNewRuleModal={handleNewRule}
            onEditRule={handleEditRule}
            onSetQueuedEmails={setQueuedEmails}
            onLogSent={handleLogSent}
            autoSchedulerEnabled={autoSchedulerEnabled}
            onChangeAutoSchedulerEnabled={setAutoSchedulerEnabled}
            onScanRules={scanRulesIntoQueueGlobal}
          />
        )}

        {activeTab === 'python' && (
          <PythonAppTab
            orders={activeOrders}
            templates={templates}
            rules={rules}
            placeholders={placeholders}
            currentYear={currentYear}
            currentQuarter={currentQuarter}
            outlookSenderEmail={outlookSenderEmail}
            onChangeOutlookSenderEmail={setOutlookSenderEmail}
            securityConfig={effectiveSecurityConfig}
            onOpenSecurityModal={() => setIsAdminSecurityModalOpen(true)}
          />
        )}

        {activeTab === 'registro' && (
          <LogsTab logs={logs} onClearLogs={handleClearLogs} />
        )}

        {activeTab === 'statistiche' && (
          <StatsTab
            orders={activeOrders}
            currentYear={currentYear}
            onUpdateOrder={handleSaveOrder}
            onSelectOrderDetail={(o) => setDetailOrderId(o.id)}
          />
        )}

        {activeTab === 'guide' && (
          <GuideTab
            onNavigateTab={(tab) => setActiveTab(tab)}
            onOpenDriveSync={() => setIsDriveSyncModalOpen(true)}
            onOpenSecurityModal={() => setIsAdminSecurityModalOpen(true)}
            onOpenSetupWizard={() => setIsSetupWizardOpen(true)}
          />
        )}
      </main>

      {/* Modals */}
      <ComuneDetailModal
        isOpen={!!detailOrder}
        onClose={() => setDetailOrderId(null)}
        order={detailOrder}
        allOrders={activeOrders}
        allLogs={logs}
        onEditOrder={handleEditOrder}
        onOpenSendEmail={handleOpenSendEmail}
        onUpdateOrder={handleSaveOrder}
      />

      <OrderModal
        isOpen={isOrderModalOpen}
        onClose={() => setIsOrderModalOpen(false)}
        onSave={handleSaveOrder}
        initialOrder={editingOrder}
        currentYear={currentYear}
        currentQuarter={currentQuarter}
        allOrders={orders}
      />

      <SendEmailModal
        isOpen={isSendEmailModalOpen}
        onClose={() => {
          setIsSendEmailModalOpen(false);
          setSendEmailPreferredCategory(undefined);
        }}
        order={sendEmailTargetOrder}
        templates={templates}
        placeholders={placeholders}
        outlookSenderEmail={outlookSenderEmail}
        onChangeOutlookSenderEmail={setOutlookSenderEmail}
        onLogSent={handleLogSent}
        onPostSendOrderUpdate={handlePostSendOrderUpdate}
        preferredCategory={sendEmailPreferredCategory}
      />

      <RuleModal
        isOpen={isRuleModalOpen}
        onClose={() => setIsRuleModalOpen(false)}
        onSave={handleSaveRule}
        templates={templates}
        initialRule={editingRule}
      />

      <NewPeriodModal
        isOpen={isNewPeriodModalOpen}
        onClose={() => setIsNewPeriodModalOpen(false)}
        orders={activeOrders}
        currentYear={currentYear}
        currentQuarter={currentQuarter}
        onGenerateNewPeriod={handleGenerateNewPeriod}
      />

      <SetupWizardModal
        isOpen={isSetupWizardOpen}
        onClose={(markCompleted, confirmedOutlookEmail) => {
          const effectiveEmail = (confirmedOutlookEmail ?? outlookSenderEmail).trim();
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(effectiveEmail)) {
            return;
          }
          if (confirmedOutlookEmail !== undefined && effectiveEmail !== outlookSenderEmail.trim()) {
            setOutlookSenderEmail(effectiveEmail);
          }
          if (markCompleted) saveSetupCompleted(true);
          setWizardExpandFirebase(false);
          setIsSetupWizardOpen(false);
        }}
        currentYear={currentYear}
        currentQuarter={currentQuarter}
        ordersCount={activeOrders.length}
        templates={templates}
        rules={rules}
        placeholders={placeholders}
        cloudUserEmail={cloudUser?.email || null}
        cloudStatus={cloudStatus}
        workspaceContext={workspaceContext}
        sharedWorkEmail={cleanSharedWorkEmailValue(sharedWorkEmail)}
        driveTargetsCount={driveTargets.filter((t) => t.autoSync).length + localHandles.length}
        outlookSenderEmail={outlookSenderEmail}
        onCloudSignIn={handleCloudSignIn}
        onSaveSharedWorkEmail={handleSaveSharedWorkEmail}
        onDetachWorkEmail={handleDetachWorkEmail}
        onOpenDriveSync={() => setIsDriveSyncModalOpen(true)}
        initialExpandFirebase={wizardExpandFirebase}
        onExportJsonBackup={handleExportJsonBackup}
        onImportJsonBackup={handleImportJsonBackup}
        onCompleteSetup={handleCompleteSetupWizard}
      />

      <AdminSecurityModal
        isOpen={isAdminSecurityModalOpen}
        onClose={() => setIsAdminSecurityModalOpen(false)}
        securityConfig={effectiveSecurityConfig}
        cloudUserEmail={cloudUser?.email || null}
        sharedWorkEmail={cleanSharedWorkEmailValue(sharedWorkEmail)}
        isSharedCollaborator={Boolean(workspaceContext?.isCollaborator)}
        ownerEmail={workspaceContext?.ownerEmail || null}
        onSaveSecurityConfig={handleSaveSecurityConfig}
        onDetachWorkEmail={handleDetachWorkEmail}
        onOpenSetupWizard={() => {
          setIsAdminSecurityModalOpen(false);
          setIsSetupWizardOpen(true);
        }}
      />

      <DriveSyncModal
        isOpen={isDriveSyncModalOpen}
        onClose={() => setIsDriveSyncModalOpen(false)}
        currentYear={currentYear}
        driveTargets={driveTargets}
        localHandles={localHandles}
        isSyncingNow={isSyncingDrive}
        onConnectDriveAccount={handleConnectDriveAccount}
        onReconnectDriveTarget={handleReconnectDriveTarget}
        onUpdateDriveTarget={persistDriveTarget}
        onDeleteDriveTarget={handleDeleteDriveTarget}
        onSyncSingleDriveTarget={handleSyncSingleDriveTarget}
        onSyncAllTargetsNow={handleSyncAllTargetsNow}
        onAddLocalPlatformHandle={handleAddLocalPlatformHandle}
        onSyncLocalHandle={handleSyncLocalHandle}
        onRemoveLocalHandle={handleRemoveLocalHandle}
      />

      <CommandPaletteModal
        isOpen={isCommandPaletteOpen}
        onClose={() => setIsCommandPaletteOpen(false)}
        orders={activeOrders}
        currentYear={currentYear}
        currentQuarter={currentQuarter}
        canUndo={undoStack.length > 0}
        onUndo={handleUndo}
        onNavigateTab={setActiveTab}
        onSelectOrderDetail={(o) => setDetailOrderId(o.id)}
        onEditOrder={handleEditOrder}
        onOpenSendEmail={handleOpenSendEmail}
        onNewOrder={handleNewOrder}
      />

      {/* Period & Rollover Toast Notification */}
      {periodNotification && (
        <div className="fixed top-20 right-6 z-[90] bg-slate-900 text-white px-4 py-3 rounded-xl shadow-2xl border border-slate-700 flex items-start gap-3 max-w-md animate-in slide-in-from-top-4 duration-200">
          <div className="w-8 h-8 rounded-lg bg-indigo-500/20 text-indigo-400 flex items-center justify-center shrink-0 mt-0.5 font-bold">
            ⚡
          </div>
          <div className="flex-1 text-xs space-y-2">
            <div>
              <div className="font-bold text-slate-100">{periodNotification.message}</div>
              {periodNotification.sub && <div className="text-slate-400 mt-0.5">{periodNotification.sub}</div>}
            </div>
            {(periodNotification.onAction || periodNotification.actionUrl || periodNotification.secondaryUrl) && (
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                {periodNotification.onAction ? (
                  <button
                    type="button"
                    onClick={periodNotification.onAction}
                    className="px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px] transition cursor-pointer"
                  >
                    {periodNotification.actionLabel || 'Configura'}
                  </button>
                ) : (
                  periodNotification.actionUrl && (
                    <a
                      href={periodNotification.actionUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px] transition"
                    >
                      {periodNotification.actionLabel || 'Apri'}
                    </a>
                  )
                )}
                {periodNotification.secondaryUrl && (
                  <a
                    href={periodNotification.secondaryUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-2.5 py-1 rounded-md bg-slate-700 hover:bg-slate-600 text-slate-100 font-semibold text-[11px] transition"
                  >
                    {periodNotification.secondaryLabel || 'Impostazioni'}
                  </a>
                )}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => setPeriodNotification(null)}
            className="text-slate-400 hover:text-white p-1 rounded cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {/* Clean quiet footer */}
      <footer className="mt-auto border-t border-slate-200 bg-white py-4 text-center text-xs text-slate-500">
        <div className="w-full px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-2">
          <span className="font-semibold text-slate-700">
            PCC Desk © 2026 · Developed by Andrea Piredda
          </span>
          <span className="font-mono text-[11px] text-slate-400">
            Gestione Ordini PCC, Date Dinamiche &amp; Automazione Microsoft Outlook
          </span>
        </div>
      </footer>
    </div>
  );
}
