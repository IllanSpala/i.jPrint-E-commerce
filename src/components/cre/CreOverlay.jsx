import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Boxes,
  Calculator,
  Clock,
  ClipboardList,
  DollarSign,
  Download,
  Layers,
  Menu,
  RefreshCw,
  SlidersHorizontal,
  Upload,
  X,
} from 'lucide-react';
import AdminModal from '../AdminModal.jsx';
import { creDb } from '../../lib/cre/db.js';
import { exportCreBackup, importCreBackup } from '../../lib/cre/backup.js';
import FilamentosTab from './FilamentosTab.jsx';
import AlmoxarifadoTab from './AlmoxarifadoTab.jsx';
import CalculadoraTab from './CalculadoraTab.jsx';
import PedidosTab from './PedidosTab.jsx';
import HistoricoTab from './HistoricoTab.jsx';
import SumarioTab from './SumarioTab.jsx';

const CRE_TABS = [
  { id: 'filamentos', label: 'Filamentos', icon: SlidersHorizontal, enabled: true, component: FilamentosTab },
  { id: 'almoxarifado', label: 'Almoxarifado', icon: Boxes, enabled: true, component: AlmoxarifadoTab },
  { id: 'financeiro', label: 'Calculadora', icon: Calculator, enabled: true, component: CalculadoraTab },
  { id: 'pedidos', label: 'Pedidos', icon: ClipboardList, enabled: true, component: PedidosTab },
  // Mantida no registro para futura reativação, mas desativada conforme solicitado.
  { id: 'producao', label: 'Produção (Sprint)', icon: Layers, enabled: false, component: null },
  { id: 'historico', label: 'Histórico', icon: Clock, enabled: true, component: HistoricoTab },
  { id: 'sumario', label: 'Sumário', icon: DollarSign, enabled: true, component: SumarioTab },
];

const ACTIVE_TABS = CRE_TABS.filter((tab) => tab.enabled);

export default function CreOverlay() {
  const [open, setOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [activeTabId, setActiveTabId] = useState(ACTIVE_TABS[0].id);
  const [reloadKey, setReloadKey] = useState(0);

  const [schemaState, setSchemaState] = useState({ checked: false, ready: false, error: null });
  const [backupTask, setBackupTask] = useState(null); // { mode: 'import'|'export', pct, label }
  const [backupNotice, setBackupNotice] = useState(null); // { type: 'ok'|'err', text }

  const fileInputRef = useRef(null);

  async function verifySchema() {
    setSchemaState({ checked: false, ready: false, error: null });
    const res = await creDb.checkSchema();
    setSchemaState({ checked: true, ready: res.ready, error: res.error });
  }

  useEffect(() => {
    if (open && !schemaState.checked) {
      verifySchema();
    }
  }, [open, schemaState.checked]);

  async function handleImportFile(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.zip')) {
      setBackupNotice({ type: 'err', text: 'Selecione um arquivo .zip exportado pelo IJ 3D.' });
      return;
    }
    if (
      !window.confirm(
        `Importar "${file.name}" para a nuvem? Os registros atuais das tabelas do CRE serão substituídos pelo conteúdo do backup.`
      )
    ) {
      return;
    }

    setBackupNotice(null);
    setBackupTask({ mode: 'import', pct: 1, label: 'Preparando importação…' });
    try {
      const stats = await importCreBackup(file, (pct, label) => {
        setBackupTask({ mode: 'import', pct, label });
      });
      setReloadKey((k) => k + 1);
      setBackupNotice({
        type: 'ok',
        text: `Backup importado: ${stats.tables} tabelas e ${stats.media} imagem(ns)${
          stats.mediaFailed ? ` (${stats.mediaFailed} falha(s) de mídia)` : ''
        }.`,
      });
    } catch (err) {
      setBackupNotice({ type: 'err', text: err.message || 'Falha ao importar backup.' });
    } finally {
      setBackupTask(null);
    }
  }

  async function handleExportBackup() {
    setBackupNotice(null);
    setBackupTask({ mode: 'export', pct: 2, label: 'Iniciando exportação…' });
    try {
      const stats = await exportCreBackup((pct, label) => {
        setBackupTask({ mode: 'export', pct, label });
      });
      setBackupNotice({
        type: 'ok',
        text: `Backup .zip baixado (${stats.tables} tabelas e ${stats.media} imagem(ns)).`,
      });
    } catch (err) {
      setBackupNotice({ type: 'err', text: err.message || 'Falha ao exportar backup.' });
    } finally {
      setBackupTask(null);
    }
  }

  const activeTab = ACTIVE_TABS.find((t) => t.id === activeTabId) || ACTIVE_TABS[0];
  const ActiveComponent = activeTab.component;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
        className="group flex items-center gap-3 rounded-xl border border-sand-400/35 bg-zinc-900/90 px-4 py-3.5 text-left transition-all hover:border-sand-400/70 hover:bg-zinc-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sand-400"
      >
        <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg border border-sand-400/30 bg-sand-400/10 text-sand-400 transition-colors group-hover:bg-sand-400/20">
          <Layers size={19} />
        </div>
        <div className="min-w-0">
          <div className="text-sm font-semibold text-sand-300">CRE Gerencial (IJ 3D)</div>
          <div className="text-xs text-zinc-400">Estoque, almoxarifado, calculadora e sumário</div>
        </div>
      </button>

      <input
        ref={fileInputRef}
        type="file"
        accept=".zip"
        onChange={handleImportFile}
        className="hidden"
      />

      <AdminModal
        open={open}
        onClose={() => {
          if (backupTask) return;
          setMobileNavOpen(false);
          setOpen(false);
        }}
        title="CRE Gerencial — IJ 3D"
        subtitle={activeTab.label}
        icon={<Layers size={18} />}
        size="near-full"
        headerLeft={
          <button
            type="button"
            onClick={() => setMobileNavOpen((v) => !v)}
            aria-label={mobileNavOpen ? 'Fechar menu lateral' : 'Abrir menu lateral'}
            aria-expanded={mobileNavOpen}
            className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-200 transition-colors hover:border-sand-400 hover:text-sand-300 md:hidden focus-visible:outline focus-visible:outline-2 focus-visible:outline-sand-400"
          >
            {mobileNavOpen ? <X size={18} /> : <Menu size={18} />}
          </button>
        }
        headerActions={
          schemaState.ready ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={Boolean(backupTask)}
                onClick={() => fileInputRef.current?.click()}
                title="Importar backup .zip do IJ 3D"
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs font-semibold text-zinc-200 transition-colors hover:border-sand-400 hover:text-sand-300 disabled:opacity-40"
              >
                <Upload size={14} />
                <span className="hidden sm:inline">Importar .zip</span>
              </button>
              <button
                type="button"
                disabled={Boolean(backupTask)}
                onClick={handleExportBackup}
                title="Exportar backup .zip completo"
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs font-semibold text-zinc-200 transition-colors hover:border-sand-400 hover:text-sand-300 disabled:opacity-40"
              >
                <Download size={14} />
                <span className="hidden sm:inline">Exportar .zip</span>
              </button>
            </div>
          ) : null
        }
        bodyClassName="relative flex flex-1 min-h-0 flex-row overflow-hidden"
      >
        {/* Backdrop da barra lateral mobile */}
        {mobileNavOpen && (
          <div
            className="absolute inset-0 z-20 bg-zinc-950/70 backdrop-blur-sm md:hidden"
            onClick={() => setMobileNavOpen(false)}
          />
        )}

        {/* Barra lateral: fixa no desktop (md+) e expansível no mobile */}
        <nav
          aria-label="Navegação do CRE Gerencial"
          className={`absolute inset-y-0 left-0 z-30 flex w-60 max-w-[80%] flex-col gap-1.5 overflow-y-auto border-r border-zinc-800 bg-zinc-950/95 p-3 shadow-2xl transition-transform duration-200 ease-out md:static md:z-auto md:w-52 md:max-w-none md:translate-x-0 md:bg-zinc-950/60 md:shadow-none ${
            mobileNavOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          <div className="mb-1 flex items-center justify-between border-b border-zinc-800/80 pb-2 md:hidden">
            <span className="text-[11px] font-bold uppercase tracking-widest text-zinc-400">
              Menu CRE
            </span>
            <button
              type="button"
              onClick={() => setMobileNavOpen(false)}
              aria-label="Fechar menu lateral"
              className="rounded p-1 text-zinc-400 hover:text-white"
            >
              <X size={15} />
            </button>
          </div>
          {ACTIVE_TABS.map((tab) => {
            const Icon = tab.icon;
            const selected = tab.id === activeTab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveTabId(tab.id);
                  setMobileNavOpen(false);
                }}
                aria-current={selected ? 'page' : undefined}
                className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-xs font-semibold transition-colors ${
                  selected
                    ? 'border border-sand-400/40 bg-sand-400/15 text-sand-300'
                    : 'border border-transparent text-zinc-400 hover:bg-zinc-800/70 hover:text-zinc-200'
                }`}
              >
                <Icon size={16} className="flex-shrink-0" />
                <span className="whitespace-nowrap">{tab.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Área principal */}
        <div className="flex flex-1 min-h-0 flex-col overflow-hidden">
          {backupTask && (
            <div className="border-b border-zinc-800 bg-zinc-950 px-5 py-3">
              <div className="mb-1.5 flex items-center justify-between text-xs">
                <span className="font-semibold text-sand-300">{backupTask.label}</span>
                <span className="font-mono text-zinc-400">{backupTask.pct}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-800">
                <div
                  className="h-full bg-sand-400 transition-all duration-200"
                  style={{ width: `${backupTask.pct}%` }}
                />
              </div>
            </div>
          )}

          {backupNotice && (
            <div
              role="status"
              className={`border-b px-5 py-2.5 text-xs flex items-center justify-between gap-2 ${
                backupNotice.type === 'ok'
                  ? 'border-emerald-900/60 bg-emerald-950/40 text-emerald-300'
                  : 'border-red-900/60 bg-red-950/40 text-red-300'
              }`}
            >
              <span>{backupNotice.text}</span>
              <button
                type="button"
                onClick={() => setBackupNotice(null)}
                className="text-zinc-400 hover:text-white"
              >
                ✕
              </button>
            </div>
          )}

          <section className="flex-1 overflow-y-auto p-4 sm:p-6">
            {!schemaState.checked ? (
              <div className="py-16 text-center text-sm text-zinc-400">
                Verificando banco de dados do CRE no Supabase…
              </div>
            ) : !schemaState.ready ? (
              <div className="mx-auto max-w-xl rounded-2xl border border-amber-500/30 bg-zinc-950/80 p-6 space-y-4">
                <div className="flex items-start gap-3">
                  <AlertTriangle size={22} className="mt-0.5 flex-shrink-0 text-amber-400" />
                  <div className="space-y-1">
                    <h3 className="font-display text-base font-bold uppercase text-amber-300">
                      Configuração inicial do banco pendente
                    </h3>
                    <p className="text-xs text-zinc-300 leading-relaxed">{schemaState.error}</p>
                  </div>
                </div>
                <ol className="list-decimal space-y-1.5 pl-5 text-xs text-zinc-400">
                  <li>Abra o <strong>SQL Editor</strong> no painel do seu projeto Supabase.</li>
                  <li>
                    Cole e execute o conteúdo de{' '}
                    <code className="rounded bg-zinc-900 px-1.5 py-0.5 text-sand-300">
                      supabase/migrations/20261202_cre_gerencial.up.sql
                    </code>
                    .
                  </li>
                  <li>Volte aqui e clique em <strong>Verificar novamente</strong> — depois use <strong>Importar .zip</strong> para subir seus dados atuais.</li>
                </ol>
                <button
                  type="button"
                  onClick={verifySchema}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-sand-400 px-4 py-2 text-xs font-bold uppercase tracking-wider text-zinc-950 hover:bg-sand-300"
                >
                  <RefreshCw size={14} />
                  Verificar novamente
                </button>
              </div>
            ) : (
              <ActiveComponent reloadKey={reloadKey} />
            )}
          </section>
        </div>
      </AdminModal>
    </>
  );
}
