import { useEffect, useMemo, useRef, useState } from 'react';
import { Clock, FileCode2, Pencil, Plus, Scale, Search, Trash2, X } from 'lucide-react';
import { creDb } from '../../lib/cre/db.js';
import { matchBambuFilaments, parseBambuFile } from '../../lib/cre/bambuParser.js';
import {
  cashDate,
  formatDate,
  formatDuracao,
  formatWeight,
  getCanonicalColor,
  parseDuracao,
  parsePeso,
} from '../../lib/cre/utils.js';

const PAGE_SIZE = 20;

export default function HistoricoTab({ reloadKey }) {
  const [items, setItems] = useState([]);
  const [filRows, setFilRows] = useState([]);
  const [filamentos, setFilamentos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [dataImp, setDataImp] = useState(cashDate());
  const [nomePeca, setNomePeca] = useState('');
  const [durH, setDurH] = useState('01');
  const [durM, setDurM] = useState('00');
  const [status, setStatus] = useState('Sucesso');
  const [currentFils, setCurrentFils] = useState([]);
  const [selectedFilId, setSelectedFilId] = useState('');
  const [selectedPeso, setSelectedPeso] = useState('');
  const [saving, setSaving] = useState(false);
  const [importingBambu, setImportingBambu] = useState(false);
  const bambuInputRef = useRef(null);

  async function loadAll() {
    setLoading(true);
    setError('');
    try {
      const [hist, histFils, allFils] = await Promise.all([
        creDb.getAll('hist_impressoes'),
        creDb.getAll('hist_filamentos'),
        creDb.getAll('filamentos'),
      ]);
      hist.sort((a, b) => (Number(b.id) || 0) - (Number(a.id) || 0));
      setItems(hist);
      setFilRows(histFils);
      setFilamentos(allFils);
      const firstActive = allFils.find((f) => (f.status || 'Ativo') === 'Ativo');
      if (firstActive) setSelectedFilId(String(firstActive.id));
    } catch (err) {
      setError(err.message || 'Erro ao carregar histórico.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, [reloadKey]);

  const filMap = useMemo(() => {
    const map = {};
    for (const f of filamentos) map[String(f.id)] = f;
    return map;
  }, [filamentos]);

  const activeFilamentos = useMemo(
    () => filamentos.filter((f) => (f.status || 'Ativo') === 'Ativo'),
    [filamentos]
  );

  const enrichedItems = useMemo(() => {
    const byHist = {};
    for (const row of filRows) {
      const real = filMap[String(row.filamento_id)] || {};
      const enriched = {
        ...row,
        marca: real.marca || row.marca || '',
        material: real.material || row.material || '',
        cor: real.cor || row.cor || '',
      };
      (byHist[String(row.hist_id)] ??= []).push(enriched);
    }
    return items.map((h) => ({ ...h, _filamentos: byHist[String(h.id)] || [] }));
  }, [items, filRows, filMap]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return enrichedItems;
    return enrichedItems.filter((h) => {
      const hay = `${h.nome_peca || ''} ${h._filamentos
        .map((f) => `${f.marca} ${f.cor} ${f.nome_custom || ''}`)
        .join(' ')}`.toLowerCase();
      return hay.includes(q);
    });
  }, [enrichedItems, search]);

  const analytics = useMemo(() => {
    let totalH = 0;
    let totalM = 0;
    for (const item of items) {
      const dur = parseDuracao(item.tempo_impressao);
      totalH += dur.h;
      totalM += dur.m;
    }
    totalH += Math.floor(totalM / 60);
    totalM = totalM % 60;

    let grandTotalGrams = 0;
    const colorsMap = {};

    for (const tf of filamentos) {
      if (tf.cor) {
        const { name, hex } = getCanonicalColor(tf.cor);
        if (!colorsMap[name]) colorsMap[name] = { name, hex, totalGrams: 0, materials: {} };
      }
    }

    for (const f of filRows) {
      const real = filMap[String(f.filamento_id)] || {};
      const corName = f.cor || real.cor || '';
      const matName = (f.material || real.material || 'PLA').trim().toUpperCase();
      const weightG = (parseFloat(f.peso_modelo_g) || 0) + (parseFloat(f.peso_purga_g) || 0);
      grandTotalGrams += weightG;

      const { name, hex } = getCanonicalColor(corName);
      if (!colorsMap[name]) colorsMap[name] = { name, hex, totalGrams: 0, materials: {} };
      colorsMap[name].totalGrams += weightG;
      colorsMap[name].materials[matName] = (colorsMap[name].materials[matName] || 0) + weightG;
    }

    const colorsList = Object.values(colorsMap).sort(
      (a, b) => b.totalGrams - a.totalGrams || a.name.localeCompare(b.name)
    );
    const maxGrams = colorsList.length ? Math.max(...colorsList.map((c) => c.totalGrams)) : 1;

    return {
      tempoTotalStr: `${totalH}h ${String(totalM).padStart(2, '0')}min`,
      grandTotalGrams,
      grandTotalKg: (grandTotalGrams / 1000).toLocaleString('pt-BR', {
        minimumFractionDigits: 3,
        maximumFractionDigits: 3,
      }),
      colorsList,
      maxGrams,
    };
  }, [items, filRows, filamentos, filMap]);

  function openAdd() {
    setEditingId(null);
    setDataImp(cashDate());
    setNomePeca('');
    setDurH('01');
    setDurM('00');
    setStatus('Sucesso');
    setCurrentFils([]);
    setSelectedPeso('');
    if (activeFilamentos[0]) setSelectedFilId(String(activeFilamentos[0].id));
    setModalOpen(true);
  }

  async function handleImportBambuToHistory(file) {
    if (!file) return;
    setImportingBambu(true);
    setError('');
    try {
      const parsed = await parseBambuFile(file);
      const matched = matchBambuFilaments(parsed.filaments, activeFilamentos);
      setEditingId(null);
      setDataImp(cashDate());
      setNomePeca(parsed.name || '');
      setDurH(String(parsed.hours || 0).padStart(2, '0'));
      setDurM(String(parsed.minutes || 0).padStart(2, '0'));
      setStatus('Sucesso');
      setCurrentFils(
        matched
          .filter((m) => m.matchedFilamentId)
          .map((m) => {
            const fil = filMap[m.matchedFilamentId];
            return {
              id: fil ? fil.id : m.matchedFilamentId,
              cor: fil?.cor || m.colorHint || m.material || '—',
              peso: m.totalGrams || 0,
            };
          })
      );
      setSelectedPeso('');
      setModalOpen(true);
    } catch (err) {
      setError(err.message || 'Falha ao importar arquivo do Bambu Studio.');
    } finally {
      setImportingBambu(false);
    }
  }

  function openEdit(h) {
    const dur = parseDuracao(h.tempo_impressao);
    setEditingId(h.id);
    setDataImp(h.data_impressao || '');
    setNomePeca(h.nome_peca || '');
    setDurH(String(dur.h).padStart(2, '0'));
    setDurM(String(dur.m).padStart(2, '0'));
    setStatus(h.status || 'Sucesso');
    setCurrentFils(
      (h._filamentos || []).map((f) => ({
        id: f.filamento_id,
        cor: f.cor || '—',
        peso: (parseFloat(f.peso_modelo_g) || 0) + (parseFloat(f.peso_purga_g) || 0),
      }))
    );
    setSelectedPeso('');
    setModalOpen(true);
  }

  function handleAddFilamentToForm() {
    const fil = activeFilamentos.find((f) => String(f.id) === String(selectedFilId));
    if (!fil) return;
    const peso = parsePeso(selectedPeso);
    setCurrentFils((prev) => [...prev, { id: fil.id, cor: fil.cor || fil.marca, peso }]);
    setSelectedPeso('');
  }

  async function handleSave(e) {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const hId = editingId != null ? editingId : Date.now();
      const registro = {
        id: hId,
        data_impressao: dataImp,
        nome_peca: nomePeca.trim() || 'Sem nome',
        tempo_impressao: formatDuracao(durH, durM),
        status,
      };
      await creDb.put('hist_impressoes', registro);

      if (editingId != null) {
        const oldIds = filRows
          .filter((r) => String(r.hist_id) === String(hId))
          .map((r) => r.id);
        if (oldIds.length > 0) await creDb.deleteMany('hist_filamentos', oldIds);
      }

      const newRows = currentFils.map((f, idx) => ({
        id: Date.now() + idx + 1 + Math.floor(Math.random() * 9999),
        hist_id: hId,
        filamento_id: f.id,
        peso_modelo_g: f.peso,
        peso_purga_g: 0,
      }));
      if (newRows.length > 0) await creDb.putMany('hist_filamentos', newRows);

      setModalOpen(false);
      await loadAll();
    } catch (err) {
      setError(err.message || 'Erro ao salvar registro.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(h) {
    if (!window.confirm('Excluir este registro do histórico? Esta ação não pode ser desfeita.')) {
      return;
    }
    setError('');
    try {
      const childIds = filRows
        .filter((r) => String(r.hist_id) === String(h.id))
        .map((r) => r.id);
      if (childIds.length > 0) await creDb.deleteMany('hist_filamentos', childIds);
      await creDb.deleteItem('hist_impressoes', h.id);
      setItems((prev) => prev.filter((x) => String(x.id) !== String(h.id)));
      setFilRows((prev) => prev.filter((r) => String(r.hist_id) !== String(h.id)));
    } catch (err) {
      setError(err.message || 'Erro ao excluir registro.');
    }
  }

  const visibleItems = filtered.slice(0, visibleCount);

  return (
    <div className="space-y-6">
      {/* Cabeçalho e Tabela */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-lg font-bold uppercase tracking-wide text-zinc-100">
              Histórico de Impressões
            </h3>
            <p className="text-xs text-zinc-400">{filtered.length} registro(s)</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              ref={bambuInputRef}
              type="file"
              accept=".gcode,.gco,.3mf"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) handleImportBambuToHistory(f);
              }}
              className="hidden"
            />
            <button
              type="button"
              disabled={importingBambu}
              onClick={() => bambuInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-semibold text-zinc-200 hover:border-sand-400 hover:text-sand-300 disabled:opacity-40"
            >
              <FileCode2 size={14} />
              {importingBambu ? 'Lendo…' : 'Importar .gcode / .3mf'}
            </button>
            <button
              type="button"
              onClick={openAdd}
              className="inline-flex items-center gap-1.5 rounded-lg bg-sand-400 px-3.5 py-2 text-xs font-bold uppercase tracking-wider text-zinc-950 hover:bg-sand-300"
            >
              <Plus size={15} />
              Registro Manual
            </button>
          </div>
        </div>

        {error && (
          <p role="alert" className="rounded-lg border border-red-900/60 bg-red-950/40 px-3 py-2 text-xs text-red-300">
            {error}
          </p>
        )}

        <div className="relative">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setVisibleCount(PAGE_SIZE);
            }}
            placeholder="Buscar peça ou filamento…"
            className="w-full rounded-lg border border-zinc-800 bg-zinc-950 py-2 pl-9 pr-3 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-sand-400 focus:outline-none"
          />
        </div>

        <div className="overflow-x-auto rounded-xl border border-zinc-800 bg-zinc-950/70">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-zinc-800 bg-zinc-950 text-zinc-400">
              <tr>
                <th className="px-3 py-2.5">Data</th>
                <th className="px-3 py-2.5">Pedido / Peça</th>
                <th className="px-3 py-2.5">Horas (hh:mm)</th>
                <th className="px-3 py-2.5">Filamento por Cor</th>
                <th className="px-3 py-2.5">Status</th>
                <th className="px-3 py-2.5 text-center">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/70">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-zinc-400">
                    Carregando histórico…
                  </td>
                </tr>
              ) : visibleItems.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-zinc-500">
                    Nenhum registro encontrado.
                  </td>
                </tr>
              ) : (
                visibleItems.map((h) => {
                  const ok = String(h.status || 'Sucesso').toLowerCase() === 'sucesso';
                  return (
                    <tr key={h.id} className="hover:bg-zinc-900/50">
                      <td className="px-3 py-2.5 text-zinc-400 whitespace-nowrap">
                        {formatDate(h.data_impressao)}
                      </td>
                      <td className="px-3 py-2.5 font-medium text-zinc-100">
                        {h.nome_peca || '—'}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-zinc-300 whitespace-nowrap">
                        {h.tempo_impressao || '—'}
                      </td>
                      <td className="px-3 py-2.5">
                        {h._filamentos.length > 0 ? (
                          <div className="space-y-0.5">
                            {h._filamentos.map((f, i) => (
                              <div key={f.id || i} className="text-zinc-300">
                                {f.cor || '—'} —{' '}
                                <span className="text-zinc-400">
                                  {formatWeight((parseFloat(f.peso_modelo_g) || 0) + (parseFloat(f.peso_purga_g) || 0))}
                                </span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <span className="text-zinc-600">Sem filamento</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span
                          className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                            ok
                              ? 'bg-emerald-950 text-emerald-300'
                              : 'bg-red-950 text-red-300'
                          }`}
                        >
                          {h.status || 'Sucesso'}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-center whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openEdit(h)}
                          title="Editar"
                          className="mr-1 rounded p-1.5 text-zinc-300 hover:bg-zinc-800 hover:text-sand-300"
                        >
                          <Pencil size={13} />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(h)}
                          title="Excluir"
                          className="rounded p-1.5 text-red-400 hover:bg-red-950/50"
                        >
                          <Trash2 size={13} />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {visibleCount < filtered.length && (
          <div className="text-center">
            <button
              type="button"
              onClick={() => setVisibleCount((n) => n + PAGE_SIZE)}
              className="rounded-lg border border-zinc-700 px-4 py-2 text-xs font-semibold text-zinc-300 hover:border-sand-400 hover:text-sand-300"
            >
              Carregar mais ({filtered.length - visibleCount} restantes)
            </button>
          </div>
        )}
      </div>

      {/* Dashboard Analítico */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-4">
          <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-5">
            <div className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-zinc-400">
              <Clock size={15} className="text-sky-400" />
              Tempo Total de Impressão
            </div>
            <div className="text-3xl font-extrabold text-sky-400">{analytics.tempoTotalStr}</div>
            <p className="mt-1 text-xs text-zinc-500">Total de horas de funcionamento da máquina</p>
          </div>

          <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-5">
            <div className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-zinc-400">
              <Scale size={15} className="text-emerald-400" />
              Filamento Total Gasto
            </div>
            <div className="text-3xl font-extrabold text-emerald-400">{analytics.grandTotalKg} kg</div>
            <p className="mt-0.5 text-xs text-zinc-400">
              ({analytics.grandTotalGrams.toLocaleString('pt-BR')} gramas)
            </p>
          </div>
        </div>

        <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-5 lg:col-span-8">
          <h4 className="mb-4 border-b border-zinc-800 pb-2.5 text-sm font-bold uppercase tracking-wider text-zinc-100">
            Consumo de Filamento por Cor
          </h4>
          {analytics.colorsList.length === 0 ? (
            <p className="py-8 text-center text-xs text-zinc-500">Nenhuma cor registrada.</p>
          ) : (
            <div className="space-y-3">
              {analytics.colorsList.map((c) => {
                const pctBar = analytics.maxGrams > 0 ? (c.totalGrams / analytics.maxGrams) * 100 : 0;
                const pctTotal =
                  analytics.grandTotalGrams > 0
                    ? ((c.totalGrams / analytics.grandTotalGrams) * 100).toFixed(1)
                    : '0.0';
                const kgStr = (c.totalGrams / 1000).toLocaleString('pt-BR', {
                  minimumFractionDigits: 3,
                  maximumFractionDigits: 3,
                });
                const mats = Object.entries(c.materials)
                  .filter(([, g]) => g > 0)
                  .sort((a, b) => b[1] - a[1]);

                return (
                  <div key={c.name} className="space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 font-semibold text-zinc-100">
                        <span
                          className="inline-block h-3 w-3 rounded-full border border-white/20"
                          style={{ background: c.hex }}
                        />
                        <span>{c.name}</span>
                        {mats.length > 0 && (
                          <span className="text-[11px] font-normal text-zinc-500">
                            ({mats.map(([m, g]) => `${m}: ${(g / 1000).toFixed(2)}kg`).join(' · ')})
                          </span>
                        )}
                      </div>
                      <div className="text-zinc-400">
                        <strong className="text-zinc-100">{kgStr} kg</strong> ({c.totalGrams.toLocaleString('pt-BR')}g)
                        {analytics.grandTotalGrams > 0 && (
                          <span className="ml-1.5 font-semibold text-sky-400">• {pctTotal}%</span>
                        )}
                      </div>
                    </div>
                    <div className="h-3.5 w-full overflow-hidden rounded-md border border-zinc-800 bg-zinc-900">
                      <div
                        className="h-full rounded-sm transition-all"
                        style={{
                          width: `${c.totalGrams > 0 ? Math.max(pctBar, 2) : 0}%`,
                          background: c.hex,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Modal Registro Manual / Editar */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-[95] flex items-center justify-center bg-zinc-950/75 p-4 backdrop-blur-sm"
          onClick={() => setModalOpen(false)}
        >
          <form
            onSubmit={handleSave}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-zinc-700 bg-zinc-900 p-5 shadow-2xl space-y-3.5 max-h-[88vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-zinc-800 pb-2.5">
              <h4 className="font-display text-base font-bold uppercase text-sand-300">
                {editingId != null ? 'Editar Registro' : 'Adicionar Registro Manual'}
              </h4>
              <button type="button" onClick={() => setModalOpen(false)} className="text-zinc-400 hover:text-white">
                <X size={16} />
              </button>
            </div>

            <div className="space-y-3">
              <label className="block text-xs text-zinc-300">
                Data
                <input
                  type="date"
                  value={dataImp}
                  onChange={(e) => setDataImp(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"
                />
              </label>

              <label className="block text-xs text-zinc-300">
                Nome da Peça / Pedido
                <input
                  required
                  value={nomePeca}
                  onChange={(e) => setNomePeca(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"
                />
              </label>

              <div className="grid grid-cols-3 gap-2">
                <label className="text-xs text-zinc-300">
                  Horas
                  <input
                    type="number"
                    min="0"
                    value={durH}
                    onChange={(e) => setDurH(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-sm text-zinc-100"
                  />
                </label>
                <label className="text-xs text-zinc-300">
                  Minutos
                  <input
                    type="number"
                    min="0"
                    max="59"
                    value={durM}
                    onChange={(e) => setDurM(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-sm text-zinc-100"
                  />
                </label>
                <label className="text-xs text-zinc-300">
                  Status
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-sm text-zinc-100"
                  >
                    <option value="Sucesso">Sucesso</option>
                    <option value="Falha">Falha</option>
                  </select>
                </label>
              </div>

              <div className="space-y-2 border-t border-zinc-800 pt-3">
                <div className="text-xs font-semibold text-zinc-300">Filamentos Utilizados</div>
                {currentFils.map((f, idx) => (
                  <div key={idx} className="flex items-center justify-between rounded bg-zinc-950 px-2.5 py-1.5 text-xs">
                    <span className="text-zinc-200">{f.cor} — {f.peso}g</span>
                    <button
                      type="button"
                      onClick={() => setCurrentFils((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-red-400"
                    >
                      <X size={13} />
                    </button>
                  </div>
                ))}
                <div className="flex gap-1.5">
                  <select
                    value={selectedFilId}
                    onChange={(e) => setSelectedFilId(e.target.value)}
                    className="flex-1 rounded border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-100"
                  >
                    {activeFilamentos.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.marca} - {f.cor}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={selectedPeso}
                    onChange={(e) => setSelectedPeso(e.target.value)}
                    placeholder="Peso (g)"
                    className="w-24 rounded border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-100"
                  />
                  <button
                    type="button"
                    onClick={handleAddFilamentToForm}
                    className="rounded border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-xs font-semibold text-zinc-200"
                  >
                    + Add
                  </button>
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-zinc-800 pt-3">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg border border-zinc-700 px-3.5 py-2 text-xs text-zinc-300"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-sand-400 px-4 py-2 text-xs font-bold uppercase text-zinc-950 disabled:opacity-40"
              >
                {saving ? 'Salvando…' : 'Salvar Registro'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
