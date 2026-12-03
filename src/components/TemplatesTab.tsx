import React, { useState, useRef, useEffect, useCallback } from 'react';
import { EmailTemplate, Order, TemplateCategoria, PlaceholderDefinition, PlaceholderGroup } from '../types';
import {
  DEFAULT_PLACEHOLDERS,
  BASE_ORDER_BOOKMARKS,
  PLACEHOLDER_SOURCE_FIELDS,
  renderEmail,
  getDataSituazioneTrimestre,
  calculateOrderEmailDates,
  resolveSinglePlaceholderPreview,
} from '../utils/emailRenderer';
import { triggerFileDownload } from '../utils/storage';
import { createZipBlob, parseZipArchive } from '../utils/zipBuilder';
import { SUGGESTED_DEFAULT_TEMPLATES } from '../data/initialData';
import {
  sanitizeTemplateHtml,
  plainTextToHtml,
  htmlToPlainText,
  wrapEmailHtmlDocument,
} from '../utils/htmlSanitizer';
import {
  Upload,
  Download,
  Plus,
  Trash2,
  Eye,
  Check,
  Save,
  Send,
  Tag,
  Edit2,
  RotateCcw,
  X,
  Bold,
  Italic,
  Underline,
  Strikethrough,
  List,
  ListOrdered,
  AlignLeft,
  AlignCenter,
  AlignRight,
  AlignJustify,
  Eraser,
  Bookmark,
  Search,
  Sparkles,
  Archive,
} from 'lucide-react';

interface TemplatesTabProps {
  templates: EmailTemplate[];
  orders: Order[];
  placeholders: PlaceholderDefinition[];
  onSaveTemplate: (template: EmailTemplate) => void;
  onDeleteTemplate: (templateId: string) => void;
  onSavePlaceholders: (next: PlaceholderDefinition[]) => void;
  onOpenSendEmail: (order: Order) => void;
}

const TEMPLATE_CATEGORIES: { id: TemplateCategoria | 'Tutti'; label: string }[] = [
  { id: 'Tutti', label: 'Tutti i Modelli' },
  { id: 'Avvio', label: 'Avvio (Generico)' },
  { id: 'Avvio allineamento', label: 'Avvio allineamento' },
  { id: 'Avvio scadenze', label: 'Avvio scadenze' },
  { id: 'Avvio altro', label: 'Avvio altro' },
  { id: 'Report allineamento', label: 'Report allineamento' },
  { id: 'Report scadenze', label: 'Report scadenze' },
  { id: 'Sollecito materiale (avvio)', label: 'Sollecito materiale (avvio)' },
  { id: 'Sollecito materiale (mancante)', label: 'Sollecito materiale (mancante)' },
  { id: 'Sollecito materiale (senza mandati)', label: 'Sollecito materiale (senza mandati)' },
  { id: 'Comunicazione debito', label: 'Comunicazione debito' },
  { id: 'Scadenza', label: 'Scadenza' },
  { id: 'Altro', label: 'Altro' },
];

export const TemplatesTab: React.FC<TemplatesTabProps> = ({
  templates,
  orders,
  placeholders,
  onSaveTemplate,
  onDeleteTemplate,
  onSavePlaceholders,
  onOpenSendEmail,
}) => {
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(
    templates[0]?.id || ''
  );
  const [previewOrderId, setPreviewOrderId] = useState<string>(
    orders[0]?.id || ''
  );
  const [categoryFilter, setCategoryFilter] = useState<TemplateCategoria | 'Tutti'>('Tutti');
  const [placeholderFilter, setPlaceholderFilter] = useState<'Tutti' | PlaceholderGroup>('Tutti');

  // Placeholder manager state
  const [managePlaceholdersMode, setManagePlaceholdersMode] = useState(false);
  const [showBaseBookmarksCatalog, setShowBaseBookmarksCatalog] = useState(false);
  const [baseCatalogSearch, setBaseCatalogSearch] = useState('');
  const [baseCatalogGroup, setBaseCatalogGroup] = useState<'Tutti' | PlaceholderGroup>('Tutti');
  const [placeholderSearch, setPlaceholderSearch] = useState('');
  const [confirmRestoreDefaults, setConfirmRestoreDefaults] = useState(false);
  const [phFormError, setPhFormError] = useState<string | null>(null);
  const [editingPhId, setEditingPhId] = useState<string | null>(null);
  const [phDraft, setPhDraft] = useState<{
    tag: string;
    label: string;
    example: string;
    group: PlaceholderGroup;
    sourceField: string;
    customValue: string;
  }>({
    tag: '',
    label: '',
    example: '',
    group: 'Personalizzato',
    sourceField: 'custom',
    customValue: '',
  });

  const [editForm, setEditForm] = useState<EmailTemplate>(
    templates[0] || {
      id: 'TPL-NEW',
      nome: 'Nuovo Modello',
      descrizione: '',
      categoria: 'Avvio',
      oggetto: '',
      corpo: '',
      dataModifica: new Date().toISOString().split('T')[0],
    }
  );

  const [savedNotice, setSavedNotice] = useState(false);
  const [autoSavedAt, setAutoSavedAt] = useState<string | null>(null);
  const [uploadNotice, setUploadNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [confirmDeleteTplId, setConfirmDeleteTplId] = useState<string | null>(null);
  const [lastFocusedField, setLastFocusedField] = useState<'oggetto' | 'corpo'>('corpo');
  const [editorFontFamily, setEditorFontFamily] = useState<string>('Arial, sans-serif');
  const [editorFontSize, setEditorFontSize] = useState<string>('10pt');
  const [textColor, setTextColor] = useState<string>('#0f172a');
  const [editorLoadKey, setEditorLoadKey] = useState<number>(0);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const zipInputRef = useRef<HTMLInputElement>(null);
  const subjectInputRef = useRef<HTMLInputElement>(null);
  const bodyEditorRef = useRef<HTMLDivElement>(null);
  const savedRangeRef = useRef<Range | null>(null);
  const customValueTextareaRef = useRef<HTMLTextAreaElement>(null);

  const dirtyRef = useRef<boolean>(false);
  const latestEditFormRef = useRef<EmailTemplate>(editForm);
  const onSaveTemplateRef = useRef(onSaveTemplate);
  useEffect(() => {
    latestEditFormRef.current = editForm;
  }, [editForm]);
  useEffect(() => {
    onSaveTemplateRef.current = onSaveTemplate;
  }, [onSaveTemplate]);

  const currentTemplateExists = templates.some((t) => t.id === selectedTemplateId);

  const persistTemplateSnapshot = useCallback(
    (formSnapshot: EmailTemplate, readFromDom: boolean) => {
      if (!formSnapshot.id || formSnapshot.id === 'TPL-NEW') return;
      const canReadDom =
        readFromDom &&
        bodyEditorRef.current &&
        selectedTemplateId === formSnapshot.id;
      const currentHtml = canReadDom && bodyEditorRef.current
        ? sanitizeTemplateHtml(bodyEditorRef.current.innerHTML)
        : formSnapshot.corpoHtml;
      const currentPlain = currentHtml ? htmlToPlainText(currentHtml) : formSnapshot.corpo;
      const updated: EmailTemplate = {
        ...formSnapshot,
        corpo: currentPlain || formSnapshot.corpo,
        corpoHtml: currentHtml || formSnapshot.corpoHtml,
        dataModifica: new Date().toISOString().split('T')[0],
      };
      dirtyRef.current = false;
      onSaveTemplateRef.current(updated);
      const timeLabel = new Date().toLocaleTimeString('it-IT', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      setAutoSavedAt(timeLabel);
      return updated;
    },
    [selectedTemplateId]
  );

  // Debounced auto-save whenever user edits any field or rich editor content
  useEffect(() => {
    if (!currentTemplateExists || !dirtyRef.current) return;
    const timer = setTimeout(() => {
      if (dirtyRef.current) {
        persistTemplateSnapshot(latestEditFormRef.current, true);
      }
    }, 450);
    return () => clearTimeout(timer);
  }, [editForm, currentTemplateExists, persistTemplateSnapshot]);

  // Flush pending unsaved template changes cleanly when leaving Modelli tab
  useEffect(() => {
    return () => {
      if (dirtyRef.current && latestEditFormRef.current.id !== 'TPL-NEW') {
        persistTemplateSnapshot(latestEditFormRef.current, false);
      }
    };
  }, [persistTemplateSnapshot]);

  useEffect(() => {
    if (templates.length === 0) {
      if (selectedTemplateId !== '') {
        setSelectedTemplateId('');
      }
      return;
    }
    if (!templates.some((t) => t.id === selectedTemplateId)) {
      const first = templates[0];
      dirtyRef.current = false;
      setSelectedTemplateId(first.id);
      setEditForm(first);
      setEditorLoadKey((k) => k + 1);
    }
  }, [templates, selectedTemplateId]);

  const getInitialEditorHtml = (tpl: EmailTemplate): string => {
    if (tpl.corpoHtml && tpl.corpoHtml.trim()) {
      return sanitizeTemplateHtml(tpl.corpoHtml);
    }
    return plainTextToHtml(tpl.corpo || '', 'Arial, sans-serif', '10pt');
  };

  useEffect(() => {
    if (!bodyEditorRef.current) return;
    bodyEditorRef.current.innerHTML = getInitialEditorHtml(editForm);
    savedRangeRef.current = null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editForm.id, editorLoadKey]);

  const saveEditorSelection = () => {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || !bodyEditorRef.current) return;
    const range = sel.getRangeAt(0);
    if (bodyEditorRef.current.contains(range.commonAncestorContainer)) {
      savedRangeRef.current = range.cloneRange();
    }
  };

  const restoreEditorSelection = () => {
    const sel = window.getSelection();
    if (!sel || !bodyEditorRef.current) return;
    bodyEditorRef.current.focus();
    if (savedRangeRef.current && bodyEditorRef.current.contains(savedRangeRef.current.commonAncestorContainer)) {
      sel.removeAllRanges();
      sel.addRange(savedRangeRef.current);
    }
  };

  const syncEditorToForm = () => {
    if (!bodyEditorRef.current) return;
    const cleanHtml = sanitizeTemplateHtml(bodyEditorRef.current.innerHTML);
    const plain = htmlToPlainText(cleanHtml);
    dirtyRef.current = true;
    setEditForm((prev) => ({
      ...prev,
      corpo: plain,
      corpoHtml: cleanHtml,
    }));
  };

  const execEditorCommand = (command: string, value?: string) => {
    restoreEditorSelection();
    document.execCommand('styleWithCSS', false, 'true');
    document.execCommand(command, false, value);
    saveEditorSelection();
    syncEditorToForm();
  };

  const applyCssStyleToSelectionOrAll = (
    prop: 'fontFamily' | 'fontSize' | 'color',
    val: string,
    applyToWholeBody = false
  ) => {
    if (!bodyEditorRef.current) return;
    if (applyToWholeBody) {
      const spans = bodyEditorRef.current.querySelectorAll('span, p, div, td, li');
      spans.forEach((node) => {
        const el = node as HTMLElement;
        el.style[prop] = val;
      });
      bodyEditorRef.current.style[prop] = val;
      syncEditorToForm();
      return;
    }

    restoreEditorSelection();
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) {
      // No text selected: apply as base style on editor and wrap future typing
      bodyEditorRef.current.style[prop] = val;
      syncEditorToForm();
      return;
    }

    const range = sel.getRangeAt(0);
    if (!bodyEditorRef.current.contains(range.commonAncestorContainer)) return;

    const span = document.createElement('span');
    span.style[prop] = val;
    try {
      const contents = range.extractContents();
      // Remove conflicting inline style on nested elements for the same property
      contents.querySelectorAll('*').forEach((child) => {
        const h = child as HTMLElement;
        if (h.style) h.style[prop] = '';
      });
      span.appendChild(contents);
      range.insertNode(span);
      const nextRange = document.createRange();
      nextRange.selectNodeContents(span);
      sel.removeAllRanges();
      sel.addRange(nextRange);
      savedRangeRef.current = nextRange.cloneRange();
    } catch {
      document.execCommand('styleWithCSS', false, 'true');
      if (prop === 'color') document.execCommand('foreColor', false, val);
    }
    syncEditorToForm();
  };

  const handleEditorPaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    const htmlData = e.clipboardData.getData('text/html');
    if (htmlData && htmlData.trim()) {
      e.preventDefault();
      const sanitized = sanitizeTemplateHtml(htmlData);
      restoreEditorSelection();
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0) {
        const range = sel.getRangeAt(0);
        range.deleteContents();
        const temp = document.createElement('div');
        temp.innerHTML = sanitized;
        const frag = document.createDocumentFragment();
        let lastNode: Node | null = null;
        while (temp.firstChild) {
          lastNode = frag.appendChild(temp.firstChild);
        }
        range.insertNode(frag);
        if (lastNode) {
          const nextRange = document.createRange();
          nextRange.setStartAfter(lastNode);
          nextRange.collapse(true);
          sel.removeAllRanges();
          sel.addRange(nextRange);
          savedRangeRef.current = nextRange.cloneRange();
        }
      }
      syncEditorToForm();
    }
  };

  const handleSelectTemplate = (tpl: EmailTemplate) => {
    if (dirtyRef.current && currentTemplateExists && latestEditFormRef.current.id !== tpl.id) {
      persistTemplateSnapshot(latestEditFormRef.current, true);
    }
    dirtyRef.current = false;
    setAutoSavedAt(null);
    setSelectedTemplateId(tpl.id);
    setEditForm(tpl);
    setEditorLoadKey((k) => k + 1);
  };

  const handleNewTemplate = () => {
    const bodyText = `Alla cortese attenzione di: {{referenti}}
Ente: {{nome_comune}}

Gentili Referenti,
vi comunichiamo che in merito all'allineamento per gli anni {{anni_allineare}} con ricostruzione situazione al {{data_situazione}}...

DOCUMENTAZIONE RICHIESTA:
{{materiale_mancante_elenco}}

Stato materiali:
{{materiale_inviato}}

Credenziali portale:
- Utente: {{nome_utente}}
- Tipologia: {{tipo_credenziali}}

Restiamo a vostra disposizione per chiarimenti.
Cordiali saluti,
Ufficio Gestione Servizi`;

    const newTpl: EmailTemplate = {
      id: `TPL-${Date.now().toString().slice(-4)}`,
      nome: 'Nuovo Modello Personalizzato',
      descrizione: 'Modello con segnaposto dinamici per lavorazioni e allineamenti',
      categoria: 'Avvio',
      oggetto: 'AVVIO: Servizio {{anni_allineare}} al {{data_situazione}} - {{nome_comune}}',
      corpo: bodyText,
      corpoHtml: plainTextToHtml(bodyText, 'Arial, sans-serif', '10pt'),
      dataModifica: new Date().toISOString().split('T')[0],
    };
    onSaveTemplate(newTpl);
    setSelectedTemplateId(newTpl.id);
    setEditForm(newTpl);
    setEditorLoadKey((k) => k + 1);
  };

  const handleLoadSuggestedTemplates = () => {
    const stamp = Date.now().toString().slice(-5);
    const today = new Date().toISOString().split('T')[0];
    const cloned = SUGGESTED_DEFAULT_TEMPLATES.map((tpl, idx) => ({
      ...tpl,
      id: `TPL-STD-${stamp}-${idx + 1}`,
      corpoHtml: tpl.corpoHtml || plainTextToHtml(tpl.corpo, 'Arial, sans-serif', '10pt'),
      dataModifica: today,
    }));
    cloned.forEach((tpl) => onSaveTemplate(tpl));
    if (cloned.length > 0) {
      setSelectedTemplateId(cloned[0].id);
      setEditForm(cloned[0]);
      setEditorLoadKey((k) => k + 1);
    }
    setUploadNotice({
      type: 'ok',
      text: `Caricati ${cloned.length} modelli base suggeriti pronti da personalizzare.`,
    });
    setTimeout(() => setUploadNotice(null), 4000);
  };

  const handleConfirmDeleteTemplate = (tplId: string) => {
    onDeleteTemplate(tplId);
    setConfirmDeleteTplId(null);

    if (selectedTemplateId === tplId) {
      const remaining = templates.filter((t) => t.id !== tplId);
      if (remaining.length > 0) {
        setSelectedTemplateId(remaining[0].id);
        setEditForm(remaining[0]);
        setEditorLoadKey((k) => k + 1);
      } else {
        setSelectedTemplateId('');
      }
    }
  };

  const handleSaveCurrent = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const currentHtml = bodyEditorRef.current
      ? sanitizeTemplateHtml(bodyEditorRef.current.innerHTML)
      : editForm.corpoHtml;
    const currentPlain = currentHtml ? htmlToPlainText(currentHtml) : editForm.corpo;
    const targetId =
      editForm.id && editForm.id !== 'TPL-NEW'
        ? editForm.id
        : `TPL-${Date.now().toString().slice(-4)}`;
    const updated: EmailTemplate = {
      ...editForm,
      id: targetId,
      corpo: currentPlain || editForm.corpo,
      corpoHtml: currentHtml || editForm.corpoHtml,
      dataModifica: new Date().toISOString().split('T')[0],
    };
    dirtyRef.current = false;
    setEditForm(updated);
    setSelectedTemplateId(updated.id);
    onSaveTemplate(updated);
    setSavedNotice(true);
    setAutoSavedAt(
      new Date().toLocaleTimeString('it-IT', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    );
    setTimeout(() => setSavedNotice(false), 2500);
  };

  // Upload file text (.txt or .html)
  const handleUploadTextFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const content = event.target?.result as string;
        const isHtmlFile = /\.html?$/i.test(file.name) || /<(div|p|span|b|strong|u|table|html|body)\b/i.test(content);

        const baseTpl = currentTemplateExists
          ? editForm
          : {
              id: `TPL-${Date.now().toString().slice(-4)}`,
              nome: '',
              descrizione: 'Modello importato da file',
              categoria: 'Avvio' as TemplateCategoria,
              oggetto: 'Comunicazione {{nome_comune}}',
              corpo: '',
              dataModifica: new Date().toISOString().split('T')[0],
            };

        let newSubject = baseTpl.oggetto;
        let newBody = content;
        let newBodyHtml: string | undefined;

        if (isHtmlFile) {
          const cleanHtml = sanitizeTemplateHtml(content);
          newBodyHtml = cleanHtml;
          newBody = htmlToPlainText(cleanHtml);
        } else {
          if (content.includes('---CORPO---')) {
            const parts = content.split('---CORPO---');
            newSubject = parts[0].replace(/OGGETTO:/i, '').trim();
            newBody = parts[1].trim();
          } else if (content.startsWith('OGGETTO:')) {
            const lines = content.split(/\r?\n/);
            newSubject = lines[0].replace(/OGGETTO:/i, '').trim();
            newBody = lines.slice(1).join('\n').trim();
          }
          newBodyHtml = plainTextToHtml(newBody, 'Arial, sans-serif', '10pt');
        }

        const updated: EmailTemplate = {
          ...baseTpl,
          nome: file.name.replace(/\.[^/.]+$/, '').replace(/[_-]/g, ' '),
          oggetto: newSubject || baseTpl.oggetto,
          corpo: newBody,
          corpoHtml: newBodyHtml,
          dataModifica: new Date().toISOString().split('T')[0],
        };

        setSelectedTemplateId(updated.id);
        setEditForm(updated);
        setEditorLoadKey((k) => k + 1);
        onSaveTemplate(updated);
        setUploadNotice({
          type: 'ok',
          text: `File "${file.name}" caricato con successo nel modello!`,
        });
        setTimeout(() => setUploadNotice(null), 4000);
      } catch {
        setUploadNotice({
          type: 'err',
          text: 'Errore durante la lettura del file.',
        });
        setTimeout(() => setUploadNotice(null), 4000);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  // Download template as .html (preserving formatting) or .txt
  const handleDownloadTemplateFile = () => {
    if (editForm.corpoHtml?.trim()) {
      const htmlContent = wrapEmailHtmlDocument(editForm.corpoHtml);
      const filename = `${editForm.nome.replace(/[^a-zA-Z0-9_-]/g, '_')}.html`;
      triggerFileDownload(htmlContent, filename, 'text/html;charset=utf-8');
    } else {
      const fileContent = `OGGETTO: ${editForm.oggetto}\r\n---CORPO---\r\n${editForm.corpo}`;
      const filename = `${editForm.nome.replace(/[^a-zA-Z0-9_-]/g, '_')}.txt`;
      triggerFileDownload(fileContent, filename, 'text/plain;charset=utf-8');
    }
  };

  // Download all configured templates into a single .ZIP archive (manifest + readable .html/.txt files)
  const handleDownloadAllTemplatesZip = () => {
    if (templates.length === 0) return;
    if (dirtyRef.current && currentTemplateExists) {
      persistTemplateSnapshot(latestEditFormRef.current, true);
    }

    const usedNames = new Set<string>();
    const entries: { name: string; content: string }[] = [
      {
        name: 'templates_manifest.json',
        content: JSON.stringify(templates, null, 2),
      },
    ];

    for (const tpl of templates) {
      const baseSlug =
        tpl.nome
          .trim()
          .replace(/[^a-zA-Z0-9_-]+/g, '_')
          .replace(/^_+|_+$/g, '') || tpl.id;
      const ext = tpl.corpoHtml?.trim() ? 'html' : 'txt';
      let fileName = `modelli/${baseSlug}.${ext}`;
      let counter = 2;
      while (usedNames.has(fileName.toLowerCase())) {
        fileName = `modelli/${baseSlug}_${counter}.${ext}`;
        counter++;
      }
      usedNames.add(fileName.toLowerCase());

      const fileContent = tpl.corpoHtml?.trim()
        ? wrapEmailHtmlDocument(tpl.corpoHtml)
        : `OGGETTO: ${tpl.oggetto}\r\n---CORPO---\r\n${tpl.corpo}`;
      entries.push({ name: fileName, content: fileContent });
    }

    const zipBlob = createZipBlob(entries);
    const today = new Date().toISOString().split('T')[0];
    const url = URL.createObjectURL(zipBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `PCCDesk_Modelli_${today}.zip`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    setUploadNotice({
      type: 'ok',
      text: `Scaricato archivio ZIP con ${templates.length} modelli email.`,
    });
    setTimeout(() => setUploadNotice(null), 4000);
  };

  // Upload and restore templates from a .ZIP archive
  const handleUploadTemplatesZip = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const buffer = await file.arrayBuffer();
      const entries = await parseZipArchive(buffer);
      const decoder = new TextDecoder('utf-8');
      const today = new Date().toISOString().split('T')[0];

      const manifestKey = Array.from(entries.keys()).find((k) =>
        k.toLowerCase().endsWith('templates_manifest.json')
      );

      const importedTemplates: EmailTemplate[] = [];

      if (manifestKey) {
        const manifestBytes = entries.get(manifestKey);
        const manifestJson = manifestBytes ? decoder.decode(manifestBytes) : '[]';
        const parsed = JSON.parse(manifestJson);
        if (!Array.isArray(parsed)) {
          throw new Error('Manifest dei modelli non valido nello ZIP.');
        }

        for (let idx = 0; idx < parsed.length; idx++) {
          const raw = parsed[idx] as Partial<EmailTemplate>;
          if (!raw || typeof raw.nome !== 'string') continue;
          const existingMatch =
            templates.find((t) => raw.id && t.id === raw.id) ||
            templates.find(
              (t) =>
                t.nome.trim().toLowerCase() === raw.nome!.trim().toLowerCase() &&
                t.categoria === raw.categoria
            );
          const cleanHtml = raw.corpoHtml ? sanitizeTemplateHtml(raw.corpoHtml) : undefined;
          const cleanPlain = raw.corpo || (cleanHtml ? htmlToPlainText(cleanHtml) : '');
          importedTemplates.push({
            id: existingMatch?.id || raw.id || `TPL-ZIP-${Date.now().toString().slice(-5)}-${idx + 1}`,
            nome: raw.nome.trim(),
            descrizione: typeof raw.descrizione === 'string' ? raw.descrizione : '',
            categoria: (raw.categoria as TemplateCategoria) || 'Altro',
            oggetto: typeof raw.oggetto === 'string' ? raw.oggetto : '',
            corpo: cleanPlain,
            corpoHtml: cleanHtml || plainTextToHtml(cleanPlain, 'Arial, sans-serif', '10pt'),
            dataModifica: today,
          });
        }
      } else {
        // Fallback: import raw .html / .txt files from the ZIP archive
        let idx = 0;
        for (const [entryName, bytes] of entries.entries()) {
          if (!/\.(html?|txt)$/i.test(entryName)) continue;
          const content = decoder.decode(bytes);
          const baseName = entryName.split('/').pop() || entryName;
          const cleanName = baseName.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim();
          const isHtml =
            /\.html?$/i.test(entryName) ||
            /<(div|p|span|b|strong|u|table|html|body)\b/i.test(content);

          let subject = `Comunicazione {{nome_comune}}`;
          let plainBody = content;
          let htmlBody: string | undefined;

          if (isHtml) {
            htmlBody = sanitizeTemplateHtml(content);
            plainBody = htmlToPlainText(htmlBody);
          } else {
            if (content.includes('---CORPO---')) {
              const parts = content.split('---CORPO---');
              subject = parts[0].replace(/OGGETTO:/i, '').trim() || subject;
              plainBody = (parts[1] || '').trim();
            } else if (content.startsWith('OGGETTO:')) {
              const lines = content.split(/\r?\n/);
              subject = lines[0].replace(/OGGETTO:/i, '').trim() || subject;
              plainBody = lines.slice(1).join('\n').trim();
            }
            htmlBody = plainTextToHtml(plainBody, 'Arial, sans-serif', '10pt');
          }

          const existingMatch = templates.find(
            (t) => t.nome.trim().toLowerCase() === cleanName.toLowerCase()
          );
          importedTemplates.push({
            id: existingMatch?.id || `TPL-ZIP-${Date.now().toString().slice(-5)}-${++idx}`,
            nome: cleanName || `Modello ${idx}`,
            descrizione: 'Modello importato da archivio ZIP',
            categoria: existingMatch?.categoria || 'Altro',
            oggetto: existingMatch?.oggetto || subject,
            corpo: plainBody,
            corpoHtml: htmlBody,
            dataModifica: today,
          });
        }
      }

      if (importedTemplates.length === 0) {
        throw new Error('Nessun modello valido trovato nel file ZIP.');
      }

      importedTemplates.forEach((tpl) => onSaveTemplate(tpl));
      dirtyRef.current = false;
      setSelectedTemplateId(importedTemplates[0].id);
      setEditForm(importedTemplates[0]);
      setEditorLoadKey((k) => k + 1);
      setUploadNotice({
        type: 'ok',
        text: `Caricati ${importedTemplates.length} modelli dallo ZIP "${file.name}"!`,
      });
      setTimeout(() => setUploadNotice(null), 5000);
    } catch (err) {
      setUploadNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Errore durante la lettura del file ZIP.',
      });
      setTimeout(() => setUploadNotice(null), 5000);
    }
  };

  // Insert placeholder at cursor position in either subject or rich body
  const insertPlaceholder = (tag: string) => {
    if (lastFocusedField === 'oggetto') {
      const input = subjectInputRef.current;
      if (!input) return;
      const start = input.selectionStart || editForm.oggetto.length;
      const end = input.selectionEnd || editForm.oggetto.length;
      const current = editForm.oggetto;
      const updated = current.substring(0, start) + tag + current.substring(end);
      dirtyRef.current = true;
      setEditForm({ ...editForm, oggetto: updated });
      setTimeout(() => {
        input.focus();
        input.setSelectionRange(start + tag.length, start + tag.length);
      }, 50);
    } else {
      const editor = bodyEditorRef.current;
      if (!editor) return;
      restoreEditorSelection();
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0 && editor.contains(sel.getRangeAt(0).commonAncestorContainer)) {
        const range = sel.getRangeAt(0);
        range.deleteContents();
        const textNode = document.createTextNode(tag);
        range.insertNode(textNode);
        range.setStartAfter(textNode);
        range.collapse(true);
        sel.removeAllRanges();
        sel.addRange(range);
        savedRangeRef.current = range.cloneRange();
      } else {
        const textNode = document.createTextNode(tag);
        editor.appendChild(textNode);
      }
      syncEditorToForm();
    }
  };

  // Normalize tag format -> ensure {{...}}
  const normalizePlaceholderTag = (raw: string): string => {
    const cleaned = raw.trim().replace(/^\{+|\}+$/g, '').trim();
    if (!cleaned) return '';
    return `{{${cleaned}}}`;
  };

  const handleStartNewPlaceholder = () => {
    setPhFormError(null);
    setEditingPhId('__NEW__');
    setPhDraft({
      tag: '{{mio_segnaposto}}',
      label: '',
      example: '',
      group: 'Personalizzato',
      sourceField: 'custom',
      customValue: '',
    });
  };

  const handleStartEditPlaceholder = (ph: PlaceholderDefinition) => {
    setPhFormError(null);
    setManagePlaceholdersMode(true);
    setEditingPhId(ph.id);
    setPhDraft({
      tag: ph.tag,
      label: ph.label,
      example: ph.example || '',
      group: ph.group,
      sourceField: ph.sourceField || 'custom',
      customValue: ph.customValue || '',
    });
  };

  const insertOrderTagIntoCustomValue = (orderTag: string) => {
    const textarea = customValueTextareaRef.current;
    if (!textarea) {
      setPhDraft((prev) => ({
        ...prev,
        customValue: prev.customValue ? `${prev.customValue} ${orderTag}` : orderTag,
      }));
      return;
    }
    const start = textarea.selectionStart ?? phDraft.customValue.length;
    const end = textarea.selectionEnd ?? phDraft.customValue.length;
    const current = phDraft.customValue;
    const nextVal = current.substring(0, start) + orderTag + current.substring(end);
    setPhDraft((prev) => ({ ...prev, customValue: nextVal }));
    setTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(start + orderTag.length, start + orderTag.length);
    }, 20);
  };

  const handleSavePlaceholderDraft = () => {
    setPhFormError(null);
    const formattedTag = normalizePlaceholderTag(phDraft.tag);
    if (!formattedTag) {
      setPhFormError('Inserisci un nome valido per il tag del segnaposto (es. {{saluto_referenti}}).');
      return;
    }
    const duplicate = placeholders.find(
      (p) => p.tag.toLowerCase() === formattedTag.toLowerCase() && p.id !== editingPhId
    );
    if (duplicate) {
      setPhFormError(`Esiste già un segnaposto con il tag ${formattedTag} (${duplicate.label}).`);
      return;
    }
    const cleanLabel = phDraft.label.trim() || formattedTag;

    if (editingPhId === '__NEW__') {
      const created: PlaceholderDefinition = {
        id: `PH-${Date.now().toString().slice(-6)}-${Math.random().toString(36).slice(2, 5)}`,
        tag: formattedTag,
        label: cleanLabel,
        example: phDraft.example.trim() || phDraft.customValue.trim().slice(0, 120) || 'Personalizzato',
        group: phDraft.group,
        sourceField: phDraft.sourceField,
        customValue: phDraft.sourceField === 'custom' ? phDraft.customValue : '',
      };
      onSavePlaceholders([...placeholders, created]);
    } else if (editingPhId) {
      const next = placeholders.map((p) =>
        p.id === editingPhId
          ? {
              ...p,
              tag: formattedTag,
              label: cleanLabel,
              example: phDraft.example.trim(),
              group: phDraft.group,
              sourceField: phDraft.sourceField,
              customValue: phDraft.sourceField === 'custom' ? phDraft.customValue : '',
            }
          : p
      );
      onSavePlaceholders(next);
    }
    setEditingPhId(null);
  };

  const handleDeletePlaceholder = (ph: PlaceholderDefinition) => {
    onSavePlaceholders(placeholders.filter((p) => p.id !== ph.id));
    if (editingPhId === ph.id) setEditingPhId(null);
  };

  const handleToggleBaseBookmark = (basePh: PlaceholderDefinition) => {
    const exists = placeholders.some((p) => p.tag.toLowerCase() === basePh.tag.toLowerCase());
    if (exists) {
      onSavePlaceholders(
        placeholders.filter((p) => p.tag.toLowerCase() !== basePh.tag.toLowerCase())
      );
    } else {
      const idTaken = placeholders.some((p) => p.id === basePh.id);
      const nextItem: PlaceholderDefinition = idTaken
        ? { ...basePh, id: `PH-${Date.now().toString().slice(-6)}-${Math.random().toString(36).slice(2, 5)}` }
        : { ...basePh };
      onSavePlaceholders([...placeholders, nextItem]);
    }
  };

  const handleAddAllMissingBaseBookmarks = () => {
    const existingTags = new Set(placeholders.map((p) => p.tag.toLowerCase()));
    const existingIds = new Set(placeholders.map((p) => p.id));
    const toAdd: PlaceholderDefinition[] = [];
    for (const basePh of BASE_ORDER_BOOKMARKS) {
      if (existingTags.has(basePh.tag.toLowerCase())) continue;
      const safeId = existingIds.has(basePh.id)
        ? `PH-${Date.now().toString().slice(-5)}-${Math.random().toString(36).slice(2, 5)}`
        : basePh.id;
      existingIds.add(safeId);
      toAdd.push({ ...basePh, id: safeId });
    }
    if (toAdd.length > 0) {
      onSavePlaceholders([...placeholders, ...toAdd]);
    }
  };

  const handleRestoreDefaultPlaceholders = () => {
    onSavePlaceholders(DEFAULT_PLACEHOLDERS);
    setEditingPhId(null);
    setConfirmRestoreDefaults(false);
  };

  const DYNAMIC_DATE_PH_IDS = ['PH-23', 'PH-24', 'PH-25', 'PH-26', 'PH-27', 'PH-28', 'PH-29', 'PH-30', 'PH-56', 'PH-57', 'PH-58'];
  const missingDynamicPlaceholders = DEFAULT_PLACEHOLDERS.filter(
    (defPh) => DYNAMIC_DATE_PH_IDS.includes(defPh.id) && !placeholders.some((p) => p.tag === defPh.tag)
  );

  const handleAddMissingDynamicPlaceholders = () => {
    if (missingDynamicPlaceholders.length === 0) return;
    onSavePlaceholders([...placeholders, ...missingDynamicPlaceholders]);
  };

  // Filter templates by category
  const filteredTemplates = templates.filter((t) => {
    if (categoryFilter === 'Tutti') return true;
    return t.categoria === categoryFilter;
  });

  // Filter active placeholders
  const filteredPlaceholders = placeholders.filter((ph) => {
    if (placeholderFilter !== 'Tutti' && ph.group !== placeholderFilter) return false;
    const q = placeholderSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      ph.tag.toLowerCase().includes(q) ||
      ph.label.toLowerCase().includes(q) ||
      (ph.customValue || '').toLowerCase().includes(q)
    );
  });

  // Base catalog stats & filtering
  const activeTagSet = new Set(placeholders.map((p) => p.tag.toLowerCase()));
  const activeBaseBookmarksCount = BASE_ORDER_BOOKMARKS.filter((b) =>
    activeTagSet.has(b.tag.toLowerCase())
  ).length;
  const missingBaseBookmarksCount = BASE_ORDER_BOOKMARKS.length - activeBaseBookmarksCount;

  const filteredBaseCatalog = BASE_ORDER_BOOKMARKS.filter((ph) => {
    if (baseCatalogGroup !== 'Tutti' && ph.group !== baseCatalogGroup) return false;
    const q = baseCatalogSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      ph.tag.toLowerCase().includes(q) ||
      ph.label.toLowerCase().includes(q) ||
      (ph.sourceField || '').toLowerCase().includes(q)
    );
  });

  // Order for live preview
  const selectedOrder = orders.find((o) => o.id === previewOrderId) || orders[0];
  const previewDates = selectedOrder ? calculateOrderEmailDates(selectedOrder) : null;
  const renderedPreview = selectedOrder
    ? renderEmail(editForm, selectedOrder, placeholders)
    : {
        to: '',
        subject: editForm.oggetto,
        body: editForm.corpo,
        bodyHtml: editForm.corpoHtml ? sanitizeTemplateHtml(editForm.corpoHtml) : undefined,
      };

  return (
    <div className="space-y-6">
      {/* Top Banner / Explainer */}
      <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            Modelli Email e Gestione Segnaposto Dinamici
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Crea, modifica ed elimina modelli per ogni categoria. Inserisci i segnaposto con un clic (compresa la data situazione al 31/03, 30/06, 30/09, 31/12).
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <input
            type="file"
            ref={fileInputRef}
            accept=".txt,.html"
            className="hidden"
            onChange={handleUploadTextFile}
          />
          <input
            type="file"
            ref={zipInputRef}
            accept=".zip"
            className="hidden"
            onChange={handleUploadTemplatesZip}
          />
          <button
            type="button"
            onClick={() => zipInputRef.current?.click()}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-indigo-800 bg-indigo-50 border border-indigo-200 hover:bg-indigo-100 rounded-lg transition cursor-pointer"
            title="Carica tutti i modelli email da un archivio .ZIP precedentemente scaricato"
          >
            <Upload className="w-3.5 h-3.5 text-indigo-600" />
            <span>Carica Modelli (.ZIP)</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadAllTemplatesZip}
            disabled={templates.length === 0}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            title="Scarica in un unico file .ZIP tutti i modelli impostati"
          >
            <Archive className="w-3.5 h-3.5 text-emerald-600" />
            <span>Scarica Tutti (.ZIP)</span>
          </button>

          <button
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition cursor-pointer"
            title="Carica un file .txt o .html dal computer mantenendo la formattazione"
          >
            <Upload className="w-3.5 h-3.5 text-slate-500" />
            <span>Carica .html / .txt</span>
          </button>

          <button
            onClick={handleDownloadTemplateFile}
            disabled={!currentTemplateExists}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            title="Scarica il modello attuale mantenendo la formattazione originale"
          >
            <Download className="w-3.5 h-3.5 text-slate-500" />
            <span>{editForm.corpoHtml ? 'Scarica .html' : 'Scarica .txt'}</span>
          </button>

          <button
            onClick={handleNewTemplate}
            className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition shadow-xs cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Nuovo Modello</span>
          </button>
        </div>
      </div>

      {uploadNotice && (
        <div
          className={`px-4 py-2.5 rounded-lg border text-xs font-semibold flex items-center justify-between ${
            uploadNotice.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <span>{uploadNotice.text}</span>
          <button
            type="button"
            onClick={() => setUploadNotice(null)}
            className="text-current opacity-60 hover:opacity-100 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main Workspace: 2-column layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Template Selector List (4 cols) */}
        <div className="lg:col-span-4 bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden flex flex-col">
          <div className="p-3.5 border-b border-slate-100 bg-slate-50/70">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                Modelli Disponibili ({filteredTemplates.length})
              </span>
              <span className="text-[10px] text-slate-400 font-mono">
                Totale: {templates.length}
              </span>
            </div>

            {/* Category Filter Pills */}
            <div className="flex items-center gap-1 overflow-x-auto pb-1 scrollbar-thin">
              {TEMPLATE_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategoryFilter(cat.id)}
                  className={`px-2 py-0.5 text-[10px] font-semibold rounded-md whitespace-nowrap transition cursor-pointer ${
                    categoryFilter === cat.id
                      ? 'bg-blue-600 text-white shadow-2xs'
                      : 'bg-white text-slate-600 hover:bg-slate-200/80 border border-slate-200'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>
          </div>

          <div className="divide-y divide-slate-100 max-h-[620px] overflow-y-auto">
            {filteredTemplates.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">
                {templates.length === 0
                  ? 'Nessun modello email configurato. Crea o carica i tuoi modelli qui accanto.'
                  : 'Nessun modello trovato in questa categoria.'}
              </div>
            ) : (
              filteredTemplates.map((tpl) => {
                const isSelected = tpl.id === selectedTemplateId;
                const isConfirmingDel = confirmDeleteTplId === tpl.id;
                return (
                  <div
                    key={tpl.id}
                    onClick={() => handleSelectTemplate(tpl)}
                    className={`p-3.5 cursor-pointer transition-colors group relative ${
                      isSelected
                        ? 'bg-blue-50/70 border-l-3 border-blue-600'
                        : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="text-xs font-bold text-slate-900 leading-snug">
                        {tpl.nome}
                      </h4>
                      {isConfirmingDel ? (
                        <div
                          className="flex items-center gap-1 shrink-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => handleConfirmDeleteTemplate(tpl.id)}
                            className="px-1.5 py-0.5 text-[10px] font-bold text-white bg-rose-600 hover:bg-rose-700 rounded cursor-pointer"
                          >
                            Elimina
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteTplId(null)}
                            className="px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded cursor-pointer"
                          >
                            Annulla
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setConfirmDeleteTplId(tpl.id);
                          }}
                          className="text-slate-300 hover:text-rose-600 p-1 rounded-md hover:bg-rose-50 transition cursor-pointer"
                          title={`Elimina modello "${tpl.nome}"`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                      <span className="inline-block px-1.5 py-0.5 text-[10px] font-bold rounded-sm bg-blue-100/80 text-blue-800 border border-blue-200">
                        {tpl.categoria}
                      </span>
                      <span className="text-[10px] text-slate-400 font-mono">
                        {tpl.id}
                      </span>
                    </div>

                    <p className="text-[11px] text-slate-500 line-clamp-2 mt-1.5">
                      {tpl.descrizione || tpl.oggetto}
                    </p>

                    <div className="text-[10px] text-slate-400 mt-2 font-mono flex items-center justify-between">
                      <span>Modificato: {tpl.dataModifica}</span>
                      {isSelected && (
                        <span className="text-blue-600 font-semibold text-[10px]">
                          Attivo in editor ✓
                        </span>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right Column: Editor & Live Preview (8 cols) */}
        <div className="lg:col-span-8 space-y-6">
          {!currentTemplateExists ? (
            <div className="bg-white rounded-xl border border-dashed border-slate-300 shadow-xs p-8 text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mx-auto">
                <Sparkles className="w-6 h-6" />
              </div>
              <div className="max-w-md mx-auto space-y-1.5">
                <h3 className="text-base font-bold text-slate-900">
                  Nessun modello email configurato
                </h3>
                <p className="text-xs text-slate-500 leading-relaxed">
                  L&apos;archivio parte pulito così puoi impostare qui i tuoi modelli personalizzati (o caricare file <code className="font-mono bg-slate-100 px-1 rounded">.html</code> / <code className="font-mono bg-slate-100 px-1 rounded">.txt</code> dal PC). Se vuoi, puoi anche caricare i 6 modelli base suggeriti come punto di partenza.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={handleNewTemplate}
                  className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition shadow-xs cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Crea Primo Modello Email</span>
                </button>
                <button
                  type="button"
                  onClick={() => zipInputRef.current?.click()}
                  className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-indigo-800 bg-indigo-50 border border-indigo-200 hover:bg-indigo-100 rounded-lg transition cursor-pointer"
                >
                  <Upload className="w-4 h-4 text-indigo-600" />
                  <span>Carica Modelli (.ZIP)</span>
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition cursor-pointer"
                >
                  <Upload className="w-4 h-4 text-slate-500" />
                  <span>Carica .html / .txt</span>
                </button>
                <button
                  type="button"
                  onClick={handleLoadSuggestedTemplates}
                  className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-indigo-800 bg-indigo-50 border border-indigo-200 hover:bg-indigo-100 rounded-lg transition cursor-pointer"
                >
                  <Sparkles className="w-4 h-4 text-indigo-600" />
                  <span>Carica {SUGGESTED_DEFAULT_TEMPLATES.length} Modelli Base Suggeriti</span>
                </button>
              </div>
            </div>
          ) : (
            <>
          {/* Template Editor */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <span>Modifica Modello:</span>
                  <span className="text-blue-700">{editForm.nome}</span>
                </h3>
                <span className="text-xs text-slate-400 font-mono">{editForm.id}</span>
              </div>

              <div className="flex items-center gap-2">
                {confirmDeleteTplId === editForm.id ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleConfirmDeleteTemplate(editForm.id)}
                      className="px-2.5 py-1.5 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-lg cursor-pointer"
                    >
                      Conferma Eliminazione
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteTplId(null)}
                      className="px-2.5 py-1.5 text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                    >
                      Annulla
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteTplId(editForm.id)}
                    className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:text-rose-800 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg transition cursor-pointer"
                    title="Elimina questo modello"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Elimina</span>
                  </button>
                )}

                {autoSavedAt && !savedNotice && (
                  <span className="text-[11px] text-emerald-700 font-medium flex items-center gap-1 bg-emerald-50 border border-emerald-200 px-2 py-1 rounded-md">
                    <Check className="w-3 h-3" /> Salvato auto ({autoSavedAt})
                  </span>
                )}
                {savedNotice && (
                  <span className="text-xs text-emerald-600 font-medium flex items-center gap-1">
                    <Check className="w-3.5 h-3.5" /> Salvato!
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => handleSaveCurrent()}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition shadow-xs cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Salva Modifiche</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nome del Modello
                </label>
                <input
                  type="text"
                  value={editForm.nome}
                  onChange={(e) => {
                    dirtyRef.current = true;
                    setEditForm({ ...editForm, nome: e.target.value });
                  }}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Categoria Modello
                </label>
                <select
                  value={editForm.categoria}
                  onChange={(e) => {
                    dirtyRef.current = true;
                    setEditForm({
                      ...editForm,
                      categoria: e.target.value as TemplateCategoria,
                    });
                  }}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 bg-white font-medium"
                >
                  <option value="Avvio">Avvio (Generico)</option>
                  <option value="Avvio allineamento">Avvio allineamento</option>
                  <option value="Avvio scadenze">Avvio scadenze</option>
                  <option value="Avvio altro">Avvio altro</option>
                  <option value="Report allineamento">Report allineamento</option>
                  <option value="Report scadenze">Report scadenze</option>
                  <option value="Sollecito materiale (avvio)">Sollecito materiale (avvio)</option>
                  <option value="Sollecito materiale (mancante)">Sollecito materiale (mancante)</option>
                  <option value="Sollecito materiale (senza mandati)">Sollecito materiale (senza mandati)</option>
                  <option value="Comunicazione debito">Comunicazione debito</option>
                  <option value="Scadenza">Scadenza</option>
                  <option value="Altro">Altro</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Descrizione o Note Operative
              </label>
              <input
                type="text"
                value={editForm.descrizione}
                onChange={(e) => {
                  dirtyRef.current = true;
                  setEditForm({ ...editForm, descrizione: e.target.value });
                }}
                placeholder="es. Usato per sollecitare i dati alla chiusura della situazione trimestrale..."
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
              />
            </div>

            {/* Oggetto Email */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-semibold text-slate-700">
                  Oggetto Email (Supporta tutti i segnaposto)
                </label>
                {lastFocusedField === 'oggetto' && (
                  <span className="text-[10px] text-blue-600 font-semibold">
                    ← I segnaposto cliccati andranno qui
                  </span>
                )}
              </div>
              <input
                ref={subjectInputRef}
                type="text"
                value={editForm.oggetto}
                onFocus={() => setLastFocusedField('oggetto')}
                onChange={(e) => {
                  dirtyRef.current = true;
                  setEditForm({ ...editForm, oggetto: e.target.value });
                }}
                className="w-full px-3 py-2 text-xs font-medium border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
              />
            </div>

            {/* Placeholder Insertion & Management Toolbar */}
            <div className="bg-slate-50 p-3.5 rounded-lg border border-slate-200 space-y-2.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5 flex-wrap">
                  <Tag className="w-3.5 h-3.5 text-blue-600" />
                  <span>Segnaposto ({placeholders.length}):</span>
                  <span className="text-[10px] text-slate-500 font-normal">
                    (Clicca per inserire in {lastFocusedField === 'oggetto' ? 'Oggetto' : 'Corpo'})
                  </span>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  {missingDynamicPlaceholders.length > 0 && (
                    <button
                      type="button"
                      onClick={handleAddMissingDynamicPlaceholders}
                      title="Aggiungi automaticamente i nuovi segnaposto per date 003, non pagate e blocchi dinamici senza modificare i tuoi segnaposto esistenti"
                      className="flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold rounded-md bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Aggiungi date dinamiche ({missingDynamicPlaceholders.length})</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowBaseBookmarksCatalog((v) => !v)}
                    title="Scegli quali segnalibri base dei dati Ordini (Referenti, Ente, Materiale, Credenziali, Date) aggiungere o eliminare"
                    className={`flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold rounded-md border cursor-pointer transition ${
                      showBaseBookmarksCatalog
                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                        : 'bg-indigo-50 text-indigo-800 border-indigo-200 hover:bg-indigo-100'
                    }`}
                  >
                    <Bookmark className="w-3 h-3" />
                    <span>
                      Segnalibri Base Ordini ({activeBaseBookmarksCount}/{BASE_ORDER_BOOKMARKS.length})
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={handleStartNewPlaceholder}
                    className="flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold rounded-md bg-blue-600 hover:bg-blue-700 text-white cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Nuovo Segnaposto Particolare</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setManagePlaceholdersMode((v) => !v);
                      setEditingPhId(null);
                    }}
                    className={`flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold rounded-md border cursor-pointer ${
                      managePlaceholdersMode
                        ? 'bg-amber-100 text-amber-900 border-amber-300'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <Edit2 className="w-3 h-3" />
                    <span>{managePlaceholdersMode ? 'Fine Modifiche' : 'Modifica / Elimina'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmRestoreDefaults((v) => !v)}
                    title="Ripristina segnaposto predefiniti"
                    className="flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium rounded-md bg-white text-slate-500 hover:text-slate-800 border border-slate-200 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Ripristina</span>
                  </button>
                </div>
              </div>

              {/* Inline Restore Confirmation */}
              {confirmRestoreDefaults && (
                <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-lg flex flex-wrap items-center justify-between gap-2 text-[11px] text-amber-950">
                  <span>
                    Ripristinare i <strong>{DEFAULT_PLACEHOLDERS.length} segnalibri base predefiniti</strong>? Eventuali segnaposto personalizzati aggiuntivi verranno rimossi.
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setConfirmRestoreDefaults(false)}
                      className="px-2 py-0.5 text-[10px] font-semibold bg-white border border-amber-200 rounded hover:bg-amber-100 cursor-pointer"
                    >
                      Annulla
                    </button>
                    <button
                      type="button"
                      onClick={handleRestoreDefaultPlaceholders}
                      className="px-2.5 py-0.5 text-[10px] font-bold bg-amber-600 hover:bg-amber-700 text-white rounded cursor-pointer"
                    >
                      Conferma Ripristino
                    </button>
                  </div>
                </div>
              )}

              {/* Base Order Bookmarks Add/Remove Catalog */}
              {showBaseBookmarksCatalog && (
                <div className="p-3 bg-white rounded-lg border border-indigo-200 shadow-xs space-y-2.5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-100">
                    <div>
                      <div className="text-xs font-bold text-indigo-950 flex items-center gap-1.5">
                        <Bookmark className="w-3.5 h-3.5 text-indigo-600" />
                        <span>Catalogo Segnalibri Base dalla Sezione Ordini</span>
                      </div>
                      <p className="text-[10px] text-slate-500 mt-0.5">
                        Aggiungi o elimina con un clic i segnalibri base (es. Solo Nomi Referenti, Comune di, Stati Materiale, Credenziali SPID, Importi).
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {missingBaseBookmarksCount > 0 && (
                        <button
                          type="button"
                          onClick={handleAddAllMissingBaseBookmarks}
                          className="px-2.5 py-1 text-[10px] font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded-md cursor-pointer flex items-center gap-1"
                        >
                          <Plus className="w-3 h-3" />
                          <span>Aggiungi tutti ({missingBaseBookmarksCount})</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setShowBaseBookmarksCatalog(false)}
                        className="p-1 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
                        title="Chiudi catalogo"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2">
                    <div className="relative flex-1">
                      <Search className="w-3 h-3 text-slate-400 absolute left-2.5 top-2" />
                      <input
                        type="text"
                        value={baseCatalogSearch}
                        onChange={(e) => setBaseCatalogSearch(e.target.value)}
                        placeholder="Cerca segnalibro (es. referenti, comune, password, 003)..."
                        className="w-full pl-7 pr-2.5 py-1 text-[11px] border border-slate-200 rounded-md focus:outline-hidden focus:border-indigo-400"
                      />
                    </div>
                    <div className="flex items-center gap-1 flex-wrap">
                      {(['Tutti', 'Referenti', 'Ente', 'Periodo', 'Contatti', 'Accesso', 'Materiale', 'Avanzamento', 'Note'] as const).map((g) => (
                        <button
                          key={g}
                          type="button"
                          onClick={() => setBaseCatalogGroup(g)}
                          className={`px-2 py-0.5 text-[10px] font-semibold rounded transition cursor-pointer ${
                            baseCatalogGroup === g
                              ? 'bg-indigo-600 text-white'
                              : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                          }`}
                        >
                          {g}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5 max-h-64 overflow-y-auto pr-1">
                    {filteredBaseCatalog.map((basePh) => {
                      const isActive = activeTagSet.has(basePh.tag.toLowerCase());
                      const liveSample = selectedOrder
                        ? resolveSinglePlaceholderPreview(basePh, selectedOrder, placeholders)
                        : basePh.example;
                      return (
                        <div
                          key={basePh.id}
                          className={`p-2 rounded-md border flex items-center justify-between gap-2 text-[11px] ${
                            isActive
                              ? 'bg-emerald-50/50 border-emerald-200'
                              : 'bg-slate-50/60 border-slate-200'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <code className="font-mono font-bold text-slate-900 bg-white px-1.5 py-0.5 rounded border border-slate-200 text-[10px]">
                                {basePh.tag}
                              </code>
                              <span className="text-[9px] font-semibold px-1.5 py-0.2 rounded bg-slate-200/70 text-slate-700">
                                {basePh.group}
                              </span>
                            </div>
                            <div className="text-[10px] font-medium text-slate-700 truncate mt-0.5">
                              {basePh.label}
                            </div>
                            {liveSample && (
                              <div className="text-[10px] text-slate-500 truncate font-mono">
                                → {liveSample}
                              </div>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => handleToggleBaseBookmark(basePh)}
                            className={`px-2 py-1 text-[10px] font-bold rounded-md border shrink-0 cursor-pointer flex items-center gap-1 transition ${
                              isActive
                                ? 'bg-white text-rose-700 border-rose-200 hover:bg-rose-50'
                                : 'bg-indigo-600 text-white border-indigo-600 hover:bg-indigo-700'
                            }`}
                          >
                            {isActive ? (
                              <>
                                <Trash2 className="w-3 h-3" />
                                <span>Elimina</span>
                              </>
                            ) : (
                              <>
                                <Plus className="w-3 h-3" />
                                <span>Aggiungi</span>
                              </>
                            )}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Filter pills + search */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-1 flex-wrap">
                  {(['Tutti', 'Periodo', 'Ente', 'Referenti', 'Contatti', 'Accesso', 'Materiale', 'Avanzamento', 'Note', 'Personalizzato'] as const).map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => setPlaceholderFilter(g)}
                      className={`px-2 py-0.5 text-[10px] font-semibold rounded-md transition cursor-pointer ${
                        placeholderFilter === g
                          ? 'bg-slate-800 text-white'
                          : 'bg-white text-slate-600 hover:bg-slate-200 border border-slate-200'
                      }`}
                    >
                      {g === 'Periodo' ? 'Periodo / Fotografia' : g}
                    </button>
                  ))}
                </div>
                <div className="relative sm:w-44">
                  <Search className="w-3 h-3 text-slate-400 absolute left-2 top-1.5" />
                  <input
                    type="text"
                    value={placeholderSearch}
                    onChange={(e) => setPlaceholderSearch(e.target.value)}
                    placeholder="Filtra segnaposto..."
                    className="w-full pl-6 pr-2 py-0.5 text-[10px] bg-white border border-slate-200 rounded-md focus:outline-hidden focus:border-blue-400"
                  />
                </div>
              </div>

              {/* Create / Edit Placeholder Form (supports composite Order-referencing placeholders!) */}
              {editingPhId && (
                <div className="p-3.5 bg-white rounded-lg border border-blue-300 shadow-xs space-y-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-900 flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-blue-600" />
                      <span>
                        {editingPhId === '__NEW__'
                          ? 'Crea Nuovo Segnaposto Particolare'
                          : `Modifica Segnaposto ${phDraft.tag}`}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingPhId(null);
                        setPhFormError(null);
                      }}
                      className="text-slate-400 hover:text-slate-700 p-0.5 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {phFormError && (
                    <div className="px-2.5 py-1.5 bg-rose-50 border border-rose-200 text-rose-800 rounded text-[11px] font-medium">
                      {phFormError}
                    </div>
                  )}

                  {/* Mode switcher */}
                  <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 p-1 rounded-lg">
                    <button
                      type="button"
                      onClick={() => setPhDraft((prev) => ({ ...prev, sourceField: 'custom' }))}
                      className={`flex-1 px-2.5 py-1 text-[11px] font-bold rounded-md transition cursor-pointer ${
                        phDraft.sourceField === 'custom'
                          ? 'bg-white text-blue-700 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Particolare / Composto (Testo + Dati Ordini)
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setPhDraft((prev) => ({
                          ...prev,
                          sourceField:
                            prev.sourceField && prev.sourceField !== 'custom'
                              ? prev.sourceField
                              : 'referentiNomi',
                        }))
                      }
                      className={`flex-1 px-2.5 py-1 text-[11px] font-bold rounded-md transition cursor-pointer ${
                        phDraft.sourceField !== 'custom'
                          ? 'bg-white text-blue-700 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Collegato a Campo Singolo Ordini
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                        Tag Segnaposto (es. {'{{saluto_referenti}}'})
                      </label>
                      <input
                        type="text"
                        value={phDraft.tag}
                        onChange={(e) => setPhDraft({ ...phDraft, tag: e.target.value })}
                        placeholder="{{nome_tag}}"
                        className="w-full px-2 py-1 text-xs font-mono border border-slate-300 rounded"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                        Etichetta descrittiva
                      </label>
                      <input
                        type="text"
                        value={phDraft.label}
                        onChange={(e) => setPhDraft({ ...phDraft, label: e.target.value })}
                        placeholder="es. Intestazione con nomi referenti..."
                        className="w-full px-2 py-1 text-xs border border-slate-300 rounded"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                        Gruppo
                      </label>
                      <select
                        value={phDraft.group}
                        onChange={(e) =>
                          setPhDraft({ ...phDraft, group: e.target.value as PlaceholderGroup })
                        }
                        className="w-full px-2 py-1 text-xs border border-slate-300 rounded bg-white"
                      >
                        <option value="Personalizzato">Personalizzato</option>
                        <option value="Referenti">Referenti</option>
                        <option value="Ente">Ente</option>
                        <option value="Periodo">Periodo</option>
                        <option value="Contatti">Contatti</option>
                        <option value="Accesso">Accesso</option>
                        <option value="Materiale">Materiale</option>
                        <option value="Avanzamento">Avanzamento</option>
                        <option value="Note">Note</option>
                      </select>
                    </div>
                  </div>

                  {phDraft.sourceField === 'custom' ? (
                    <div className="space-y-2">
                      <div className="p-2 bg-indigo-50/70 border border-indigo-200 rounded-md space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[10px] font-bold text-indigo-950">
                            Richiama dati dalla sezione Ordini dentro questo segnaposto (clicca per inserire):
                          </span>
                          <select
                            value=""
                            onChange={(e) => {
                              if (e.target.value) insertOrderTagIntoCustomValue(e.target.value);
                            }}
                            className="px-2 py-0.5 text-[10px] font-semibold bg-white border border-indigo-200 rounded text-indigo-900 cursor-pointer"
                          >
                            <option value="">+ Scegli qualsiasi altro dato Ordini...</option>
                            {BASE_ORDER_BOOKMARKS.map((b) => (
                              <option key={b.id} value={b.tag}>
                                {b.tag} — {b.label}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {[
                            '{{referenti_nomi}}',
                            '{{referente}}',
                            '{{referenti}}',
                            '{{referente_ruolo}}',
                            '{{nome_comune}}',
                            '{{comune_di}}',
                            '{{anni_allineare}}',
                            '{{anni_scadenze}}',
                            '{{anno_corrente}}',
                            '{{anno_competenza}}',
                            '{{step_lavorazione}}',
                            '{{scadenza_trimestre}}',
                            '{{gestionale}}',
                            '{{data_non_pagate}}',
                            '{{periodo_003}}',
                            '{{emails}}',
                            '{{telefoni}}',
                            '{{nome_utente}}',
                            '{{password}}',
                          ].map((quickTag) => (
                            <button
                              key={quickTag}
                              type="button"
                              onClick={() => insertOrderTagIntoCustomValue(quickTag)}
                              className="px-1.5 py-0.5 text-[10px] font-mono font-semibold bg-white hover:bg-indigo-100 text-indigo-900 border border-indigo-200 rounded cursor-pointer"
                            >
                              + {quickTag}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                          Contenuto del Segnaposto (puoi combinare testo fisso, più righe e segnalibri Ordini)
                        </label>
                        <textarea
                          ref={customValueTextareaRef}
                          rows={3}
                          value={phDraft.customValue}
                          onChange={(e) => setPhDraft({ ...phDraft, customValue: e.target.value })}
                          placeholder="es. Alla cortese attenzione di {{referenti_nomi}} ({{comune_di}}) - Pratica {{anni_allineare}}"
                          className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                        />
                      </div>

                      {selectedOrder && phDraft.customValue.trim() && (
                        <div className="p-2 bg-emerald-50/70 border border-emerald-200 rounded text-[11px]">
                          <span className="font-bold text-emerald-900">
                            Anteprima su {selectedOrder.nomeComune}:{' '}
                          </span>
                          <span className="text-slate-800 whitespace-pre-wrap">
                            {resolveSinglePlaceholderPreview(
                              {
                                tag: phDraft.tag,
                                sourceField: 'custom',
                                customValue: phDraft.customValue,
                              },
                              selectedOrder,
                              placeholders
                            )}
                          </span>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                          Campo della Sezione Ordini Collegato
                        </label>
                        <select
                          value={phDraft.sourceField}
                          onChange={(e) => setPhDraft({ ...phDraft, sourceField: e.target.value })}
                          className="w-full px-2 py-1 text-xs border border-slate-300 rounded bg-white"
                        >
                          {PLACEHOLDER_SOURCE_FIELDS.filter((sf) => sf.id !== 'custom').map((sf) => (
                            <option key={sf.id} value={sf.id}>
                              {sf.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                          Esempio / Anteprima su {selectedOrder?.nomeComune || 'Ordine'}
                        </label>
                        <div className="px-2 py-1 text-xs bg-slate-50 border border-slate-200 rounded text-slate-700 font-mono truncate">
                          {selectedOrder
                            ? resolveSinglePlaceholderPreview(
                                { tag: phDraft.tag, sourceField: phDraft.sourceField, customValue: '' },
                                selectedOrder,
                                placeholders
                              ) || '(vuoto)'
                            : phDraft.example || 'Valore dinamico'}
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingPhId(null);
                        setPhFormError(null);
                      }}
                      className="px-2.5 py-1 text-[11px] bg-slate-100 hover:bg-slate-200 text-slate-700 rounded cursor-pointer"
                    >
                      Annulla
                    </button>
                    <button
                      type="button"
                      onClick={handleSavePlaceholderDraft}
                      className="px-3 py-1 text-[11px] font-bold bg-blue-600 hover:bg-blue-700 text-white rounded cursor-pointer"
                    >
                      Salva Segnaposto
                    </button>
                  </div>
                </div>
              )}

              {/* Tag Pills */}
              <div className="flex flex-wrap gap-1.5 pt-1">
                {filteredPlaceholders.length === 0 ? (
                  <span className="text-[11px] text-slate-400 italic py-1">
                    Nessun segnaposto attivo per questo filtro. Usa &ldquo;Segnalibri Base Ordini&rdquo; o &ldquo;Nuovo Segnaposto Particolare&rdquo; per aggiungerne.
                  </span>
                ) : (
                  filteredPlaceholders.map((ph) => {
                    const isSmartDateTag = [
                      '{{data_situazione}}',
                      '{{data_fotografia}}',
                      '{{data_non_pagate}}',
                      '{{data_003_da}}',
                      '{{data_003_a}}',
                      '{{periodo_003}}',
                      '{{nota_arretrati_pre_2019}}',
                      '{{step_lavorazione}}',
                      '{{scadenza_trimestre}}',
                    ].includes(ph.tag);
                    const isDynamicBlockTag = [
                      '{{richiesta_materiale_avvio}}',
                      '{{richiesta_materiale_mancante}}',
                      '{{materiale_mancante_elenco}}',
                    ].includes(ph.tag);
                    const isCustomComposite = ph.sourceField === 'custom';
                    return (
                      <div
                        key={ph.id}
                        className={`inline-flex items-center rounded-md border shadow-2xs overflow-hidden ${
                          isDynamicBlockTag
                            ? 'bg-blue-50 border-blue-300 ring-1 ring-blue-400/40'
                            : isSmartDateTag
                            ? 'bg-amber-50 border-amber-300 ring-1 ring-amber-400/40'
                            : isCustomComposite
                            ? 'bg-indigo-50/70 border-indigo-300'
                            : 'bg-white border-slate-200'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => insertPlaceholder(ph.tag)}
                          title={`Inserisci ${ph.tag} (${ph.label}${ph.customValue ? ` → "${ph.customValue}"` : ` - es. ${ph.example}`})`}
                          className={`px-2 py-1 text-[11px] font-mono transition cursor-pointer flex items-center gap-1 ${
                            isDynamicBlockTag
                              ? 'hover:bg-blue-100 text-blue-900 font-bold'
                              : isSmartDateTag
                              ? 'hover:bg-amber-100 text-amber-900 font-bold'
                              : isCustomComposite
                              ? 'hover:bg-indigo-100 text-indigo-950 font-semibold'
                              : 'hover:bg-blue-50 text-slate-800 hover:text-blue-700'
                          }`}
                        >
                          <span>{ph.tag}</span>
                          {isCustomComposite && (
                            <span className="text-[9px] bg-indigo-100 text-indigo-800 px-1 rounded font-sans font-semibold">
                              Part.
                            </span>
                          )}
                        </button>

                        {managePlaceholdersMode && (
                          <div className="flex items-center border-l border-slate-200 bg-slate-50 px-0.5">
                            <button
                              type="button"
                              onClick={() => handleStartEditPlaceholder(ph)}
                              title={`Modifica ${ph.tag}`}
                              className="p-1 text-slate-500 hover:text-blue-700 cursor-pointer"
                            >
                              <Edit2 className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeletePlaceholder(ph)}
                              title={`Elimina ${ph.tag}`}
                              className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>

              <div className="text-[10px] text-slate-500 pt-1 border-t border-slate-200/80 flex items-center gap-2">
                <span className="font-semibold text-slate-700">Consiglio:</span>
                <span>
                  Usa <strong>Segnalibri Base Ordini</strong> per aggiungere o rimuovere campi dalla sezione Ordini (es. <code>{'{{referenti_nomi}}'}</code>), oppure <strong>Nuovo Segnaposto Particolare</strong> per combinare testo fisso e dati degli Ordini.
                </span>
              </div>
            </div>

            {/* Corpo Email Rich Editor */}
            <div>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 mb-1.5">
                <label className="block text-xs font-semibold text-slate-700">
                  Corpo del Messaggio (Editor Formattazione Originale: Carattere, Dimensione, Grassetto, Sottolineato, Incolla da Word/Outlook)
                </label>
                {lastFocusedField === 'corpo' && (
                  <span className="text-[10px] text-blue-600 font-semibold">
                    ← I segnaposto cliccati andranno qui
                  </span>
                )}
              </div>

              {/* Formatting Toolbar */}
              <div className="flex flex-wrap items-center gap-1.5 p-2 bg-slate-50 border border-slate-300 border-b-0 rounded-t-lg">
                {/* Font Family */}
                <select
                  value={editorFontFamily}
                  onChange={(e) => {
                    const nextFont = e.target.value;
                    setEditorFontFamily(nextFont);
                    applyCssStyleToSelectionOrAll('fontFamily', nextFont, false);
                  }}
                  title="Carattere (Font)"
                  className="px-2 py-1 text-[11px] border border-slate-300 rounded bg-white font-medium text-slate-800 cursor-pointer"
                >
                  <option value="Arial, sans-serif">Arial</option>
                  <option value="Calibri, sans-serif">Calibri</option>
                  <option value="Verdana, sans-serif">Verdana</option>
                  <option value="Tahoma, sans-serif">Tahoma</option>
                  <option value="Segoe UI, sans-serif">Segoe UI</option>
                  <option value="'Times New Roman', serif">Times New Roman</option>
                  <option value="Georgia, serif">Georgia</option>
                  <option value="'Courier New', monospace">Courier New</option>
                </select>

                {/* Font Size */}
                <select
                  value={editorFontSize}
                  onChange={(e) => {
                    const nextSize = e.target.value;
                    setEditorFontSize(nextSize);
                    applyCssStyleToSelectionOrAll('fontSize', nextSize, false);
                  }}
                  title="Dimensione carattere (pt)"
                  className="px-2 py-1 text-[11px] border border-slate-300 rounded bg-white font-mono font-semibold text-slate-800 cursor-pointer"
                >
                  <option value="8pt">8 pt</option>
                  <option value="9pt">9 pt</option>
                  <option value="10pt">10 pt</option>
                  <option value="11pt">11 pt</option>
                  <option value="12pt">12 pt</option>
                  <option value="14pt">14 pt</option>
                  <option value="16pt">16 pt</option>
                  <option value="18pt">18 pt</option>
                  <option value="24pt">24 pt</option>
                </select>

                <button
                  type="button"
                  onClick={() => {
                    applyCssStyleToSelectionOrAll('fontFamily', editorFontFamily, true);
                    applyCssStyleToSelectionOrAll('fontSize', editorFontSize, true);
                  }}
                  title={`Imposta tutto il testo del modello in ${editorFontFamily.split(',')[0]} ${editorFontSize}`}
                  className="px-2 py-1 text-[10px] font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded cursor-pointer"
                >
                  Applica a tutto
                </button>

                <span className="h-4 w-px bg-slate-300 mx-0.5" />

                {/* Bold / Italic / Underline / Strike */}
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => execEditorCommand('bold')}
                  title="Grassetto (Ctrl+B)"
                  className="p-1.5 text-slate-700 hover:bg-white hover:text-slate-950 border border-transparent hover:border-slate-300 rounded cursor-pointer"
                >
                  <Bold className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => execEditorCommand('italic')}
                  title="Corsivo (Ctrl+I)"
                  className="p-1.5 text-slate-700 hover:bg-white hover:text-slate-950 border border-transparent hover:border-slate-300 rounded cursor-pointer"
                >
                  <Italic className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => execEditorCommand('underline')}
                  title="Sottolineato (Ctrl+U)"
                  className="p-1.5 text-slate-700 hover:bg-white hover:text-slate-950 border border-transparent hover:border-slate-300 rounded cursor-pointer"
                >
                  <Underline className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => execEditorCommand('strikeThrough')}
                  title="Barrato"
                  className="p-1.5 text-slate-700 hover:bg-white hover:text-slate-950 border border-transparent hover:border-slate-300 rounded cursor-pointer"
                >
                  <Strikethrough className="w-3.5 h-3.5" />
                </button>

                {/* Text Color */}
                <label
                  title="Colore testo"
                  className="flex items-center gap-1 px-1.5 py-0.5 border border-slate-300 rounded bg-white cursor-pointer"
                >
                  <span className="text-[10px] font-bold" style={{ color: textColor }}>
                    A
                  </span>
                  <input
                    type="color"
                    value={textColor}
                    onChange={(e) => {
                      const c = e.target.value;
                      setTextColor(c);
                      applyCssStyleToSelectionOrAll('color', c, false);
                    }}
                    className="w-4 h-4 border-0 p-0 bg-transparent cursor-pointer"
                  />
                </label>

                <span className="h-4 w-px bg-slate-300 mx-0.5" />

                {/* Lists & Alignment */}
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => execEditorCommand('insertUnorderedList')}
                  title="Elenco puntato"
                  className="p-1.5 text-slate-700 hover:bg-white border border-transparent hover:border-slate-300 rounded cursor-pointer"
                >
                  <List className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => execEditorCommand('insertOrderedList')}
                  title="Elenco numerato"
                  className="p-1.5 text-slate-700 hover:bg-white border border-transparent hover:border-slate-300 rounded cursor-pointer"
                >
                  <ListOrdered className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => execEditorCommand('justifyLeft')}
                  title="Allinea a sinistra"
                  className="p-1.5 text-slate-700 hover:bg-white border border-transparent hover:border-slate-300 rounded cursor-pointer"
                >
                  <AlignLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => execEditorCommand('justifyCenter')}
                  title="Centra testo"
                  className="p-1.5 text-slate-700 hover:bg-white border border-transparent hover:border-slate-300 rounded cursor-pointer"
                >
                  <AlignCenter className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => execEditorCommand('justifyRight')}
                  title="Allinea a destra"
                  className="p-1.5 text-slate-700 hover:bg-white border border-transparent hover:border-slate-300 rounded cursor-pointer"
                >
                  <AlignRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => execEditorCommand('justifyFull')}
                  title="Giustifica"
                  className="p-1.5 text-slate-700 hover:bg-white border border-transparent hover:border-slate-300 rounded cursor-pointer"
                >
                  <AlignJustify className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => execEditorCommand('removeFormat')}
                  title="Rimuovi formattazione selezione"
                  className="p-1.5 text-slate-500 hover:bg-white hover:text-rose-600 border border-transparent hover:border-slate-300 rounded cursor-pointer"
                >
                  <Eraser className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* ContentEditable Rich Text Surface */}
              <div
                ref={bodyEditorRef}
                contentEditable
                suppressContentEditableWarning
                onFocus={() => {
                  setLastFocusedField('corpo');
                  saveEditorSelection();
                }}
                onKeyUp={saveEditorSelection}
                onMouseUp={saveEditorSelection}
                onBlur={saveEditorSelection}
                onInput={() => {
                  saveEditorSelection();
                  syncEditorToForm();
                }}
                onPaste={handleEditorPaste}
                style={{
                  fontFamily: editorFontFamily,
                  fontSize: editorFontSize,
                  lineHeight: 1.5,
                }}
                className="w-full min-h-[260px] max-h-[460px] overflow-y-auto px-4 py-3 bg-white text-slate-900 border border-slate-300 rounded-b-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6"
              />
              <p className="text-[10px] text-slate-500 mt-1">
                Puoi incollare direttamente testo formattato da Microsoft Word o Outlook (es. tutto in Arial 10 con parole in{' '}
                <strong className="underline">grassetto sottolineato</strong>): lo stile originale verrà conservato esattamente.
              </p>
            </div>
          </div>

          {/* Live Rendered Preview Panel with real data selector */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <Eye className="w-4 h-4 text-blue-600" />
                <h3 className="text-sm font-bold text-slate-900">
                  Anteprima Dinamica con Dati Reali del Gestionale
                </h3>
              </div>

              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-500 font-medium">Testa con Comune:</span>
                <select
                  value={previewOrderId}
                  onChange={(e) => setPreviewOrderId(e.target.value)}
                  className="px-2.5 py-1 text-xs border border-slate-200 rounded-md bg-white text-slate-800 font-medium focus:outline-hidden"
                >
                  {orders.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.nomeComune} (Situazione: {getDataSituazioneTrimestre(o.trimestre, o.annoCompetenza)})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Preview Box styled like an email client message */}
            <div className="bg-slate-50/60 rounded-lg border border-slate-200 overflow-hidden text-xs">
              <div className="p-3 border-b border-slate-200 bg-white space-y-1.5">
                <div className="flex items-center gap-2 text-slate-600">
                  <span className="text-slate-400 font-medium w-16">A:</span>
                  <span className="font-mono text-slate-900 font-medium">
                    {renderedPreview.to || 'nessuna-email@comune.it'}
                  </span>
                </div>
                <div className="flex items-center gap-2 text-slate-600">
                  <span className="text-slate-400 font-medium w-16">Oggetto:</span>
                  <span className="font-semibold text-slate-900">
                    {renderedPreview.subject}
                  </span>
                </div>
              </div>

              {renderedPreview.bodyHtml ? (
                <div
                  className="p-4 bg-white text-slate-900 min-h-[160px] [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6"
                  style={{ fontFamily: 'Arial, sans-serif', fontSize: '10pt', lineHeight: 1.5 }}
                  dangerouslySetInnerHTML={{ __html: renderedPreview.bodyHtml }}
                />
              ) : (
                <div className="p-4 bg-white font-sans text-slate-800 whitespace-pre-wrap leading-relaxed min-h-[160px]">
                  {renderedPreview.body}
                </div>
              )}
            </div>

            {/* Test Action & Calculated Dates Strip */}
            {selectedOrder && previewDates && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2">
                <div className="flex items-center gap-2 flex-wrap text-[11px] text-slate-600">
                  <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200">
                    Non pagate al <strong className="text-slate-900 font-mono">{previewDates.dataNonPagate}</strong>
                  </span>
                  <span className="px-2 py-0.5 rounded bg-blue-50 border border-blue-200 text-blue-900">
                    003 <strong className="font-mono">{previewDates.periodo003}</strong>
                  </span>
                  {previewDates.hasPre2019Arrears && (
                    <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-900 font-semibold">
                      Esenti &lt;2019
                    </span>
                  )}
                  {previewDates.includePreviousQuarters && (
                    <span className="px-2 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-indigo-900 font-semibold">
                      Include trimestri prec.
                    </span>
                  )}
                </div>
                <button
                  onClick={() => onOpenSendEmail(selectedOrder)}
                  className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-lg transition cursor-pointer shrink-0"
                >
                  <Send className="w-3.5 h-3.5 text-blue-600" />
                  <span>Prepara con Outlook per {selectedOrder.nomeComune}</span>
                </button>
              </div>
            )}
          </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
