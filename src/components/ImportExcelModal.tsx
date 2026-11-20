import React, { useState, useMemo, useRef } from 'react';
import {
  X,
  Upload,
  FileSpreadsheet,
  CheckCircle2,
  AlertCircle,
  SlidersHorizontal,
  ChevronDown,
  ChevronUp,
  Check,
  EyeOff,
} from 'lucide-react';
import { Order, Trimestre, TRIMESTRI } from '../types';
import {
  ParsedSheetData,
  DetectedColumn,
  ImportTargetField,
  IMPORT_FIELD_LABELS,
  inspectSpreadsheetFile,
  findHeaderRowIndex,
  detectColumnsFromSheet,
  buildOrdersFromMappedRows,
} from '../utils/xlsxImport';

export type ImportMergeMode = 'merge_update' | 'append_new' | 'replace_period';

interface ImportExcelModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentYear: number;
  currentQuarter: Trimestre;
  existingOrders: Order[];
  onConfirmImport: (
    importedOrders: Order[],
    mode: ImportMergeMode,
    targetYear: number,
    targetQuarter: Trimestre
  ) => void;
}

export const ImportExcelModal: React.FC<ImportExcelModalProps> = ({
  isOpen,
  onClose,
  currentYear,
  currentQuarter,
  existingOrders,
  onConfirmImport,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [fileName, setFileName] = useState<string>('');
  const [loadingFile, setLoadingFile] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sheets, setSheets] = useState<ParsedSheetData[]>([]);
  const [selectedSheetIdx, setSelectedSheetIdx] = useState(0);
  const [headerRowIdx, setHeaderRowIdx] = useState(0);
  const [ignoreColumnG, setIgnoreColumnG] = useState(true);
  const [targetYear, setTargetYear] = useState<number>(currentYear);
  const [targetQuarter, setTargetQuarter] = useState<Trimestre>(currentQuarter);
  const [mergeMode, setMergeMode] = useState<ImportMergeMode>('merge_update');

  const [columnOverrides, setColumnOverrides] = useState<Record<number, ImportTargetField>>({});
  const [showMappingPanel, setShowMappingPanel] = useState(true);
  const [excludedRowNumbers, setExcludedRowNumbers] = useState<Set<number>>(new Set());
  const [onlyAnomalies, setOnlyAnomalies] = useState(false);

  const activeSheet = sheets[selectedSheetIdx] || null;

  const detectedColumns: DetectedColumn[] = useMemo(() => {
    if (!activeSheet) return [];
    const auto = detectColumnsFromSheet(activeSheet, headerRowIdx, ignoreColumnG);
    return auto.map((c) => {
      if (columnOverrides[c.colIndex] !== undefined) {
        return {
          ...c,
          field: columnOverrides[c.colIndex],
          ignoredAsColG: c.colIndex === 6 && columnOverrides[c.colIndex] === 'ignore' && ignoreColumnG,
        };
      }
      return c;
    });
  }, [activeSheet, headerRowIdx, ignoreColumnG, columnOverrides]);

  const parsedRows = useMemo(() => {
    if (!activeSheet) return [];
    return buildOrdersFromMappedRows({
      sheet: activeSheet,
      headerRowIdx,
      columns: detectedColumns,
      targetYear,
      targetQuarter,
      existingOrders,
    });
  }, [activeSheet, headerRowIdx, detectedColumns, targetYear, targetQuarter, existingOrders]);

  const rowAnomalies = useMemo(() => {
    const counts = new Map<string, number>();
    parsedRows.forEach((r) => {
      const key = r.order.nomeComune.trim().toLowerCase();
      counts.set(key, (counts.get(key) || 0) + 1);
    });
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const map = new Map<number, { isDuplicate: boolean; invalidEmails: string[]; missingEmail: boolean; missingCreds: boolean }>();
    let duplicateCount = 0;
    let invalidEmailCount = 0;
    let missingEmailCount = 0;
    let missingCredsCount = 0;

    parsedRows.forEach((r) => {
      const key = r.order.nomeComune.trim().toLowerCase();
      const isDuplicate = (counts.get(key) || 0) > 1;
      const emails = r.order.emails || [];
      const invalidEmails = emails.filter((e) => !emailRegex.test(e.trim()));
      const missingEmail = emails.length === 0;
      const missingCreds =
        r.order.credenziali?.tipo !== 'SPID' &&
        (!r.order.credenziali?.nomeUtente?.trim() || !r.order.credenziali?.password?.trim());

      if (isDuplicate) duplicateCount++;
      if (invalidEmails.length > 0) invalidEmailCount++;
      if (missingEmail) missingEmailCount++;
      if (missingCreds) missingCredsCount++;

      map.set(r.rowNumber, { isDuplicate, invalidEmails, missingEmail, missingCreds });
    });

    return {
      map,
      duplicateCount,
      invalidEmailCount,
      missingEmailCount,
      missingCredsCount,
      totalWithAnomalies: parsedRows.filter((r) => {
        const a = map.get(r.rowNumber);
        return a && (a.isDuplicate || a.invalidEmails.length > 0 || a.missingEmail);
      }).length,
    };
  }, [parsedRows]);

  const displayedRows = useMemo(() => {
    if (!onlyAnomalies) return parsedRows;
    return parsedRows.filter((r) => {
      const a = rowAnomalies.map.get(r.rowNumber);
      return a && (a.isDuplicate || a.invalidEmails.length > 0 || a.missingEmail);
    });
  }, [parsedRows, onlyAnomalies, rowAnomalies]);

  const selectedRows = useMemo(
    () => parsedRows.filter((r) => !excludedRowNumbers.has(r.rowNumber)),
    [parsedRows, excludedRowNumbers]
  );

  if (!isOpen) return null;

  const resetAll = () => {
    setFileName('');
    setSheets([]);
    setSelectedSheetIdx(0);
    setHeaderRowIdx(0);
    setColumnOverrides({});
    setExcludedRowNumbers(new Set());
    setErrorMsg(null);
  };

  const handleClose = () => {
    resetAll();
    onClose();
  };

  const processFile = async (file: File) => {
    setLoadingFile(true);
    setErrorMsg(null);
    setColumnOverrides({});
    setExcludedRowNumbers(new Set());

    try {
      const parsedSheets = await inspectSpreadsheetFile(file);
      if (!parsedSheets || parsedSheets.length === 0) {
        setErrorMsg('Il file non contiene fogli o righe leggibili.');
        setLoadingFile(false);
        return;
      }

      setFileName(file.name);
      setSheets(parsedSheets);
      setSelectedSheetIdx(0);
      const firstHeaderIdx = findHeaderRowIndex(parsedSheets[0].rows);
      setHeaderRowIdx(firstHeaderIdx);
      setTargetYear(currentYear);
      setTargetQuarter(currentQuarter);
    } catch (err) {
      console.error('Import parse error:', err);
      setErrorMsg('Impossibile leggere il file. Verifica che sia un Excel (.xlsx / .xls) o CSV valido.');
    } finally {
      setLoadingFile(false);
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (f) processFile(f);
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const f = e.dataTransfer.files?.[0];
    if (f) processFile(f);
  };

  const handleSelectSheet = (idx: number) => {
    setSelectedSheetIdx(idx);
    setColumnOverrides({});
    setExcludedRowNumbers(new Set());
    if (sheets[idx]) {
      setHeaderRowIdx(findHeaderRowIndex(sheets[idx].rows));
    }
  };

  const toggleRowIncluded = (rowNumber: number) => {
    setExcludedRowNumbers((prev) => {
      const next = new Set(prev);
      if (next.has(rowNumber)) next.delete(rowNumber);
      else next.add(rowNumber);
      return next;
    });
  };

  const toggleAllRows = () => {
    if (excludedRowNumbers.size === 0) {
      setExcludedRowNumbers(new Set(parsedRows.map((r) => r.rowNumber)));
    } else {
      setExcludedRowNumbers(new Set());
    }
  };

  const handleConfirm = () => {
    if (selectedRows.length === 0) return;
    onConfirmImport(
      selectedRows.map((r) => r.order),
      mergeMode,
      targetYear,
      targetQuarter
    );
    handleClose();
  };

  const updateCount = selectedRows.filter((r) => r.isUpdateMatch).length;
  const newCount = selectedRows.length - updateCount;
  const hasComuneMapped = detectedColumns.some((c) => c.field === 'comune');

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50/80">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shadow-xs">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Importazione Massiva da Excel (.xlsx / .xls / .csv)
              </h2>
              <p className="text-xs text-slate-500">
                Riconosce automaticamente Comune + Anni, Scadenze, SPID/MEF, Materiale, Contatti, Note, Report, Finito, Gestionale e colori riga
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Upload Zone */}
          {!activeSheet ? (
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              className="border-2 border-dashed border-slate-300 hover:border-emerald-500 bg-slate-50/70 hover:bg-emerald-50/30 rounded-2xl p-10 text-center cursor-pointer transition group"
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleFileInputChange}
                className="hidden"
              />
              <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center mb-3 group-hover:scale-105 transition">
                <Upload className="w-7 h-7" />
              </div>
              <div className="text-sm font-bold text-slate-800">
                {loadingFile
                  ? 'Lettura del file Excel in corso...'
                  : 'Trascina qui il tuo file Excel oppure clicca per selezionarlo'}
              </div>
              <p className="text-xs text-slate-500 mt-1.5 max-w-xl mx-auto">
                Supporta file <span className="font-mono font-semibold">.xlsx</span>,{' '}
                <span className="font-mono font-semibold">.xls</span> e{' '}
                <span className="font-mono font-semibold">.csv</span>. La{' '}
                <span className="font-semibold text-amber-700">Colonna G</span> viene ignorata in automatico come configurato.
              </p>
              {errorMsg && (
                <div className="mt-4 inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}
            </div>
          ) : (
            <>
              {/* Top File & Target Period Bar */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
                <div className="lg:col-span-4 flex items-center justify-between gap-2 bg-white px-3 py-2 rounded-lg border border-slate-200">
                  <div className="min-w-0">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      File Caricato
                    </div>
                    <div className="text-xs font-bold text-slate-800 truncate" title={fileName}>
                      {fileName}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-2.5 py-1 text-[11px] font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md shrink-0 cursor-pointer"
                  >
                    Cambia file
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    onChange={handleFileInputChange}
                    className="hidden"
                  />
                </div>

                {/* Sheet selector & Header Row */}
                <div className="lg:col-span-4 grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                      Foglio Excel
                    </label>
                    <select
                      value={selectedSheetIdx}
                      onChange={(e) => handleSelectSheet(Number(e.target.value))}
                      className="w-full px-2.5 py-1.5 text-xs font-semibold bg-white border border-slate-300 rounded-lg"
                    >
                      {sheets.map((s, idx) => (
                        <option key={s.name} value={idx}>
                          {s.name} ({s.rows.length} righe)
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                      Riga Intestazioni
                    </label>
                    <select
                      value={headerRowIdx}
                      onChange={(e) => {
                        setHeaderRowIdx(Number(e.target.value));
                        setColumnOverrides({});
                      }}
                      className="w-full px-2.5 py-1.5 text-xs font-semibold bg-white border border-slate-300 rounded-lg"
                    >
                      {activeSheet.rows.slice(0, 6).map((_, idx) => (
                        <option key={idx} value={idx}>
                          Riga {idx + 1}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Target Year & Quarter */}
                <div className="lg:col-span-4 grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                      Anno Destinazione
                    </label>
                    <select
                      value={targetYear}
                      onChange={(e) => setTargetYear(Number(e.target.value))}
                      className="w-full px-2.5 py-1.5 text-xs font-bold bg-white border border-slate-300 rounded-lg text-slate-900"
                    >
                      {[2024, 2025, 2026, 2027, 2028, 2029].map((y) => (
                        <option key={y} value={y}>
                          {y}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                      Trimestre Destinazione
                    </label>
                    <select
                      value={targetQuarter}
                      onChange={(e) => setTargetQuarter(e.target.value as Trimestre)}
                      className="w-full px-2.5 py-1.5 text-xs font-bold bg-white border border-slate-300 rounded-lg text-slate-900"
                    >
                      {TRIMESTRI.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.nome} ({t.dataFotografia})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* Options Row: Ignore Col G + Merge Mode */}
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-amber-50/70 border border-amber-200/80 px-4 py-2.5 rounded-xl">
                <label className="flex items-center gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={ignoreColumnG}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setIgnoreColumnG(next);
                      setColumnOverrides((prev) => {
                        const copy = { ...prev };
                        delete copy[6];
                        return copy;
                      });
                    }}
                    className="w-4 h-4 rounded border-amber-400 text-amber-600 focus:ring-amber-500 cursor-pointer"
                  />
                  <div className="text-xs">
                    <span className="font-bold text-amber-950 flex items-center gap-1.5">
                      <EyeOff className="w-3.5 h-3.5 text-amber-700" />
                      Ignora sempre la Colonna G (colonna "ho i dati sì/no")
                    </span>
                    <span className="text-[11px] text-amber-800 block">
                      Attivo come richiesto: la colonna G del tuo foglio Excel non viene importata.
                    </span>
                  </div>
                </label>

                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-bold text-slate-600 whitespace-nowrap">
                    Modalità:
                  </span>
                  <select
                    value={mergeMode}
                    onChange={(e) => setMergeMode(e.target.value as ImportMergeMode)}
                    className="px-2.5 py-1.5 text-xs font-semibold bg-white border border-slate-300 rounded-lg text-slate-800"
                  >
                    <option value="merge_update">
                      Unisci e aggiorna esistenti nel trimestre (Consigliato)
                    </option>
                    <option value="append_new">
                      Aggiungi tutti come nuovi ordini
                    </option>
                    <option value="replace_period">
                      Sostituisci solo gli ordini di questo trimestre
                    </option>
                  </select>
                </div>
              </div>

              {/* Column Mapping Collapsible Panel */}
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowMappingPanel((v) => !v)}
                  className="w-full px-4 py-2.5 bg-slate-100/80 hover:bg-slate-100 flex items-center justify-between text-xs font-bold text-slate-700 cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <SlidersHorizontal className="w-3.5 h-3.5 text-slate-500" />
                    Mappatura Colonne Rilevate ({detectedColumns.filter((c) => c.field !== 'ignore').length} attive su {detectedColumns.length})
                  </span>
                  {showMappingPanel ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </button>

                {showMappingPanel && (
                  <div className="p-3 bg-white grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2">
                    {detectedColumns.map((col) => {
                      const isIgnoredG = col.colIndex === 6 && col.field === 'ignore';
                      return (
                        <div
                          key={col.colIndex}
                          className={`p-2 rounded-lg border text-[11px] ${
                            isIgnoredG
                              ? 'bg-amber-50 border-amber-300'
                              : col.field === 'ignore'
                              ? 'bg-slate-50 border-slate-200 opacity-75'
                              : 'bg-emerald-50/50 border-emerald-200'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1 mb-1">
                            <span className="font-mono font-bold px-1.5 py-0.2 rounded bg-slate-800 text-white text-[10px]">
                              Col {col.colLetter}
                            </span>
                            <span
                              className="truncate text-[10px] font-semibold text-slate-600"
                              title={col.headerText || '(vuota)'}
                            >
                              {col.headerText || '(vuota)'}
                            </span>
                          </div>
                          <select
                            value={col.field}
                            onChange={(e) => {
                              const val = e.target.value as ImportTargetField;
                              setColumnOverrides((prev) => ({ ...prev, [col.colIndex]: val }));
                            }}
                            className={`w-full px-1.5 py-1 rounded border text-[11px] font-semibold ${
                              isIgnoredG
                                ? 'bg-amber-100 border-amber-300 text-amber-900'
                                : 'bg-white border-slate-300 text-slate-800'
                            }`}
                          >
                            {Object.entries(IMPORT_FIELD_LABELS).map(([k, label]) => (
                              <option key={k} value={k}>
                                {isIgnoredG && k === 'ignore' ? 'IGNORATA (Colonna G)' : label}
                              </option>
                            ))}
                          </select>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {!hasComuneMapped && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2 font-semibold">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  Nessuna colonna è stata mappata su &quot;Comune + Anni&quot;. Seleziona la colonna corretta o cambia la Riga Intestazioni.
                </div>
              )}

              {rowAnomalies.totalWithAnomalies > 0 && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-xs flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <AlertCircle className="w-4 h-4 text-amber-700 shrink-0" />
                    <span className="font-bold">Controllo Qualità Excel:</span>
                    {rowAnomalies.duplicateCount > 0 && (
                      <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-900 font-bold text-[11px]">
                        {rowAnomalies.duplicateCount} righe duplicate nel foglio
                      </span>
                    )}
                    {rowAnomalies.invalidEmailCount > 0 && (
                      <span className="px-2 py-0.5 rounded bg-amber-200 text-amber-950 font-bold text-[11px]">
                        {rowAnomalies.invalidEmailCount} email non valide
                      </span>
                    )}
                    {rowAnomalies.missingEmailCount > 0 && (
                      <span className="px-2 py-0.5 rounded bg-white border border-amber-300 text-amber-900 font-semibold text-[11px]">
                        {rowAnomalies.missingEmailCount} senza email
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setOnlyAnomalies((v) => !v)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-bold border transition cursor-pointer ${
                      onlyAnomalies
                        ? 'bg-amber-700 text-white border-amber-700'
                        : 'bg-white text-amber-900 border-amber-300 hover:bg-amber-100'
                    }`}
                  >
                    {onlyAnomalies ? 'Mostra tutte le righe' : `Filtra solo ${rowAnomalies.totalWithAnomalies} anomalie`}
                  </button>
                </div>
              )}

              {/* Preview Table */}
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-800 text-white flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="font-bold flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    <span>
                      Anteprima Righe Pronte: {selectedRows.length} selezionate su {parsedRows.length} rilevate
                    </span>
                  </div>
                  <div className="flex items-center gap-3 text-[11px]">
                    <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-200 font-semibold">
                      Nuovi: {newCount}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-blue-500/20 text-blue-200 font-semibold">
                      Aggiornamenti: {updateCount}
                    </span>
                    <button
                      type="button"
                      onClick={toggleAllRows}
                      className="underline hover:text-emerald-300 cursor-pointer"
                    >
                      {excludedRowNumbers.size === 0 ? 'Deseleziona tutti' : 'Seleziona tutti'}
                    </button>
                  </div>
                </div>

                <div className="max-h-72 overflow-auto">
                  <table className="w-full text-left border-collapse text-[11px]">
                    <thead className="sticky top-0 bg-slate-100 text-slate-700 border-b border-slate-200 z-10">
                      <tr>
                        <th className="p-2 w-8 text-center">✓</th>
                        <th className="p-2">Comune &amp; Anni</th>
                        <th className="p-2">Scadenze</th>
                        <th className="p-2">Credenziali</th>
                        <th className="p-2">Materiale</th>
                        <th className="p-2">Referente / Contatti</th>
                        <th className="p-2">Attiv. / Report</th>
                        <th className="p-2 text-center">Finito</th>
                        <th className="p-2">Gestionale</th>
                        <th className="p-2">Esito</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {displayedRows.length === 0 ? (
                        <tr>
                          <td colSpan={10} className="p-6 text-center text-slate-400">
                            Nessuna riga valida trovata sotto la riga intestazioni.
                          </td>
                        </tr>
                      ) : (
                        displayedRows.map((item) => {
                          const o = item.order;
                          const anomaly = rowAnomalies.map.get(item.rowNumber);
                          const isSelected = !excludedRowNumbers.has(item.rowNumber);
                          const rowBg =
                            o.rigaStato === 'Completato'
                              ? 'bg-emerald-50/70'
                              : o.rigaStato === 'InAttesaOrdine'
                              ? 'bg-blue-50/70'
                              : o.rigaStato === 'Annullato'
                              ? 'bg-rose-50/70'
                              : 'bg-white';

                          return (
                            <tr
                              key={item.rowNumber}
                              className={`${rowBg} ${!isSelected ? 'opacity-40' : ''} hover:bg-slate-50 transition-colors`}
                            >
                              <td className="p-2 text-center">
                                <input
                                  type="checkbox"
                                  checked={isSelected}
                                  onChange={() => toggleRowIncluded(item.rowNumber)}
                                  className="w-3.5 h-3.5 rounded border-slate-300 text-emerald-600 cursor-pointer"
                                />
                              </td>
                              <td className="p-2 font-bold text-slate-900">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span>{o.nomeComune}</span>
                                  {anomaly?.isDuplicate && (
                                    <span className="px-1 py-0.2 rounded bg-rose-100 text-rose-800 text-[9px] font-bold">
                                      Duplicato
                                    </span>
                                  )}
                                  {anomaly && anomaly.invalidEmails.length > 0 && (
                                    <span className="px-1 py-0.2 rounded bg-amber-100 text-amber-900 text-[9px] font-bold" title={anomaly.invalidEmails.join(', ')}>
                                      Email errata
                                    </span>
                                  )}
                                  {anomaly?.missingEmail && (
                                    <span className="px-1 py-0.2 rounded bg-slate-200 text-slate-700 text-[9px] font-bold">
                                      No Email
                                    </span>
                                  )}
                                </div>
                                <div className="text-[10px] font-medium text-slate-500">
                                  Allin: {o.anniAllineare} · Scad: {o.anniScadenze}
                                </div>
                              </td>
                              <td className="p-2">
                                <span
                                  className={`px-1.5 py-0.5 rounded font-semibold ${
                                    o.servizioScadenze.acquistato === 'Sì'
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : 'bg-amber-100 text-amber-800'
                                  }`}
                                >
                                  Acq: {o.servizioScadenze.acquistato}
                                </span>{' '}
                                <span className="text-[10px] text-slate-600">
                                  / 2°Step: {o.servizioScadenze.completato}
                                </span>
                              </td>
                              <td className="p-2">
                                <div className="font-semibold text-slate-800">
                                  {o.credenziali.tipo === 'SPID'
                                    ? `SPID (${o.credenziali.spidProvider})`
                                    : 'MEF'}
                                </div>
                                <div className="text-[10px] font-mono text-slate-600 truncate max-w-[140px]">
                                  {o.credenziali.nomeUtente || '-'}
                                </div>
                              </td>
                              <td className="p-2">
                                <span
                                  className={`px-1.5 py-0.5 rounded font-bold ${
                                    o.materiale.nonPagate === 'Sì'
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : o.materiale.nonPagate === 'No'
                                      ? 'bg-amber-100 text-amber-800'
                                      : 'bg-slate-100 text-slate-600'
                                  }`}
                                >
                                  {o.materiale.nonPagate === 'Sì'
                                    ? 'Chiuso / Completo'
                                    : o.materiale.nonPagate === 'No'
                                    ? 'Mancante'
                                    : '-'}
                                </span>
                              </td>
                              <td className="p-2 max-w-[180px]">
                                <div className="font-semibold text-slate-800 truncate">
                                  {o.referenti.map((r) => r.nome).join(', ') || '-'}
                                </div>
                                <div className="text-[10px] text-slate-500 truncate">
                                  {o.emails.length} email · {o.telefoni.length} tel
                                </div>
                              </td>
                              <td className="p-2 text-[10px] text-slate-700">
                                <div>Att: {o.dataOraAttivazione || '-'}</div>
                                <div>Rep: {o.dataOraReport || '-'}</div>
                              </td>
                              <td className="p-2 text-center font-bold">
                                <span
                                  className={`px-1.5 py-0.5 rounded ${
                                    o.finito === 'Sì'
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : 'bg-slate-100 text-slate-600'
                                  }`}
                                >
                                  {o.finito}
                                </span>
                              </td>
                              <td className="p-2 font-medium text-slate-700">
                                {o.gestionale || '-'}
                              </td>
                              <td className="p-2">
                                {item.isUpdateMatch && mergeMode === 'merge_update' ? (
                                  <span className="px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 font-bold">
                                    Aggiorna
                                  </span>
                                ) : (
                                  <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold">
                                    Nuovo
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
          <div className="text-xs text-slate-500">
            {activeSheet
              ? `Destinazione: ${targetYear} · ${TRIMESTRI.find((t) => t.id === targetQuarter)?.nome || targetQuarter}`
              : 'Seleziona un file Excel per vedere l’anteprima prima di importare.'}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleClose}
              className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer"
            >
              Annulla
            </button>
            <button
              type="button"
              disabled={!activeSheet || selectedRows.length === 0 || !hasComuneMapped}
              onClick={handleConfirm}
              className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 disabled:cursor-not-allowed rounded-lg shadow-xs cursor-pointer transition"
            >
              <Check className="w-4 h-4" />
              <span>Importa {selectedRows.length} Enti nel Foglio</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
