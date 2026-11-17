import React, { useState } from 'react';
import { EmailLog } from '../types';
import { formatDateIT } from '../utils/emailRenderer';
import {
  Search,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  Mail,
  FileText,
  Clock,
  Filter,
} from 'lucide-react';

interface LogsTabProps {
  logs: EmailLog[];
  onClearLogs: () => void;
}

export const LogsTab: React.FC<LogsTabProps> = ({ logs, onClearLogs }) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [channelFilter, setChannelFilter] = useState('all');

  const filteredLogs = logs.filter((log) => {
    const matchSearch =
      log.comune.toLowerCase().includes(searchTerm.toLowerCase()) ||
      log.email.toLowerCase().includes(searchTerm.toLowerCase()) ||
      log.oggetto.toLowerCase().includes(searchTerm.toLowerCase()) ||
      log.templateNome.toLowerCase().includes(searchTerm.toLowerCase());

    const matchChannel = channelFilter === 'all' || log.canale === channelFilter;

    return matchSearch && matchChannel;
  });

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            Registro & Cronologia Invii Email
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Tracciamento completo di tutte le comunicazioni, solleciti e attivazioni generate per i comuni.
          </p>
        </div>

        {logs.length > 0 && (
          <button
            onClick={() => {
              if (confirm('Vuoi svuotare tutto il registro delle email inviate?')) {
                onClearLogs();
              }
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-red-700 bg-white border border-slate-200 hover:bg-red-50 rounded-lg transition"
          >
            <Trash2 className="w-3.5 h-3.5 text-slate-400" />
            <span>Svuota Registro</span>
          </button>
        )}
      </div>

      {/* Filter and Search */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
        <div className="relative w-full sm:max-w-md">
          <Search className="absolute left-3 top-2.5 w-4 h-4 text-slate-400" />
          <input
            type="text"
            placeholder="Cerca per comune, email, oggetto o modello..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-9 pr-4 py-2 border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
          />
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          <span className="text-slate-500 font-medium">Canale:</span>
          <select
            value={channelFilter}
            onChange={(e) => setChannelFilter(e.target.value)}
            className="px-2.5 py-1.5 border border-slate-200 rounded-md bg-white text-slate-700 focus:outline-hidden"
          >
            <option value="all">Tutti i canali</option>
            <option value="Outlook Desktop (.eml)">Outlook Desktop (.eml)</option>
            <option value="Outlook Web">Outlook Web</option>
            <option value="Python Automation">Python Automation</option>
            <option value="Mailto Client">Mailto Client</option>
          </select>
        </div>
      </div>

      {/* Logs Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-500 uppercase tracking-wider text-[11px] font-semibold">
                <th className="py-3 px-4">Data e Ora</th>
                <th className="py-3 px-3">Comune & Destinatario</th>
                <th className="py-3 px-3">Modello & Oggetto</th>
                <th className="py-3 px-3">Canale Utilizzato</th>
                <th className="py-3 px-3">Stato</th>
                <th className="py-3 px-4">Dettagli / Note</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-400">
                    <Clock className="w-8 h-8 mx-auto text-slate-300 mb-2" />
                    <p className="text-sm font-medium">Nessun invio registrato nel log</p>
                    <p className="text-xs mt-1">Le email inviate tramite Outlook o generate dalle regole appariranno qui.</p>
                  </td>
                </tr>
              ) : (
                filteredLogs.map((log) => {
                  const dateFormatted = new Date(log.dataInvio).toLocaleString('it-IT', {
                    day: '2-digit',
                    month: '2-digit',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                  });

                  return (
                    <tr key={log.id} className="hover:bg-slate-50 transition-colors">
                      {/* Date */}
                      <td className="py-3 px-4 whitespace-nowrap font-mono text-slate-600">
                        {dateFormatted}
                      </td>

                      {/* Recipient */}
                      <td className="py-3 px-3">
                        <div className="font-semibold text-slate-900">{log.comune}</div>
                        <div className="text-slate-500 font-mono text-[11px] mt-0.5">{log.email}</div>
                      </td>

                      {/* Template & Subject */}
                      <td className="py-3 px-3">
                        <div className="font-medium text-slate-800">{log.templateNome}</div>
                        <div className="text-slate-500 text-[11px] truncate max-w-xs mt-0.5" title={log.oggetto}>
                          {log.oggetto}
                        </div>
                      </td>

                      {/* Channel */}
                      <td className="py-3 px-3">
                        <span className="font-medium text-slate-700 bg-slate-100 px-2 py-0.5 rounded text-[11px]">
                          {log.canale}
                        </span>
                      </td>

                      {/* Status */}
                      <td className="py-3 px-3">
                        <span
                          className={`inline-flex items-center gap-1 font-semibold text-[11px] ${
                            log.stato === 'Successo'
                              ? 'text-emerald-700'
                              : log.stato === 'Bozza creata'
                              ? 'text-blue-700'
                              : 'text-red-700'
                          }`}
                        >
                          <CheckCircle2 className="w-3 h-3" />
                          {log.stato}
                        </span>
                      </td>

                      {/* Details / Notes */}
                      <td className="py-3 px-4 text-slate-500 text-[11px]">
                        {log.note || '-'}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
