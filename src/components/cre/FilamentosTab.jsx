import { useEffect, useMemo, useState } from 'react';
import { Minus, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { creDb } from '../../lib/cre/db.js';
import {
  cashDate,
  compressImage,
  formatBRL,
  getExternalPayer,
  isExternalPayment,
  migrateFilamentPurchase,
  parseExternalPaymentForm,
  resolveExternalPayment,
} from '../../lib/cre/utils.js';
import CreMediaImage from './CreMediaImage.jsx';
import ExternalPaymentSelector from './ExternalPaymentSelector.jsx';

const PAGE_SIZE = 40;

const emptyForm = () => ({
  id: '',
  marca: '',
  material: 'PLA',
  cor: '',
  preco_rolo: '0',
  quantidade_comprada: '1',
  data_compra: cashDate(),
  status: 'Ativo',
  externalChoice: '',
  externalCustom: '',
});

export default function FilamentosTab({ reloadKey }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('Ativo');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [photoFile, setPhotoFile] = useState(null);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState(null);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError('');
      try {
        const raw = await creDb.getAll('filamentos');
        const migrated = raw.map(migrateFilamentPurchase);
        const changed = migrated.filter((f, idx) => f !== raw[idx]);
        if (changed.length > 0) {
          await creDb.putMany('filamentos', changed);
        }
        if (active) setItems(migrated);
      } catch (err) {
        if (active) setError(err.message || 'Erro ao carregar filamentos.');
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [reloadKey]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((f) => {
      if (statusFilter !== 'all' && (f.status || 'Ativo') !== statusFilter) return false;
      if (q) {
        const hay = `${f.marca || ''} ${f.material || ''} ${f.cor || ''} ${f.descricao || ''} ${f.pago_por || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, search, statusFilter]);

  function openAdd() {
    setForm(emptyForm());
    setPhotoFile(null);
    setModalOpen(true);
  }

  function openEdit(fil) {
    setForm({
      id: String(fil.id),
      marca: fil.marca || '',
      material: fil.material || 'PLA',
      cor: fil.cor || '',
      preco_rolo: String(fil.preco_rolo ?? 0),
      quantidade_comprada: String(fil.quantidade_comprada ?? 1),
      data_compra: fil.data_compra ? cashDate(fil.data_compra) : '',
      status: fil.status || 'Ativo',
      ...parseExternalPaymentForm(fil),
    });
    setPhotoFile(null);
    setModalOpen(true);
  }

  async function handleSave(e) {
    e.preventDefault();
    const purchased = Number(form.quantidade_comprada);
    if (!Number.isInteger(purchased) || purchased < 1) {
      setError('Informe uma quantidade comprada inteira, de pelo menos 1 rolo.');
      return;
    }
    if (form.externalChoice === 'Outro' && !form.externalCustom.trim()) {
      setError('Informe quem realizou o pagamento externo.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      const previous = form.id
        ? items.find((x) => String(x.id) === String(form.id))
        : null;
      let caminho_foto = previous?.caminho_foto || null;

      if (photoFile) {
        const compressed = await compressImage(photoFile, 800, 0.8);
        const safeName = photoFile.name.replace(/\.[^/.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '_');
        const filename = `filamentos/${Date.now()}_${safeName || 'foto'}.webp`;
        await creDb.putMedia(`src_media/${filename}`, compressed);
        caminho_foto = filename;
      }

      const externalFields = resolveExternalPayment(form.externalChoice, form.externalCustom);

      const payload = {
        ...(previous || {}),
        id: previous ? previous.id : Date.now(),
        marca: form.marca.trim() || 'Desconhecida',
        material: form.material.trim() || 'PLA',
        cor: form.cor.trim() || 'Sem Cor',
        preco_rolo: parseFloat(form.preco_rolo) || 0,
        status: form.status,
        caminho_foto,
        quantidade_rolos: previous ? Number(previous.quantidade_rolos || 0) : purchased,
        quantidade_comprada: purchased,
        data_compra: form.data_compra || '',
        compra_versao: 1,
        ...externalFields,
      };

      const saved = await creDb.put('filamentos', payload);
      setItems((prev) =>
        previous
          ? prev.map((x) => (String(x.id) === String(saved.id) ? saved : x))
          : [saved, ...prev]
      );
      setModalOpen(false);
    } catch (err) {
      setError(err.message || 'Erro ao salvar filamento.');
    } finally {
      setSaving(false);
    }
  }

  async function handleStepStock(fil, delta) {
    const nextQty = Math.max(0, (parseInt(fil.quantidade_rolos, 10) || 0) + delta);
    setBusyId(fil.id);
    setError('');
    try {
      const saved = await creDb.put('filamentos', { ...fil, quantidade_rolos: nextQty });
      setItems((prev) => prev.map((x) => (String(x.id) === String(fil.id) ? saved : x)));
    } catch (err) {
      setError(err.message || 'Erro ao atualizar estoque.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(fil) {
    if (!window.confirm('Excluir este filamento, sua despesa de compra e seus vínculos no histórico?')) {
      return;
    }
    setBusyId(fil.id);
    setError('');
    try {
      await creDb.deleteFilament(fil.id);
      if (fil.caminho_foto) {
        await creDb.deleteMedia(fil.caminho_foto).catch(() => {});
      }
      setItems((prev) => prev.filter((x) => String(x.id) !== String(fil.id)));
    } catch (err) {
      setError(err.message || 'Não foi possível excluir o filamento.');
    } finally {
      setBusyId(null);
    }
  }

  const visibleItems = filtered.slice(0, visibleCount);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-lg font-bold uppercase tracking-wide text-zinc-100">
            Filamentos
          </h3>
          <p className="text-xs text-zinc-400">
            {filtered.length} filamento(s) exibido(s) · {items.length} no total
          </p>
        </div>
        <button
          type="button"
          onClick={openAdd}
          className="inline-flex items-center gap-1.5 rounded-lg bg-sand-400 px-3.5 py-2 text-xs font-bold uppercase tracking-wider text-zinc-950 transition-colors hover:bg-sand-300"
        >
          <Plus size={15} />
          Adicionar Filamento
        </button>
      </div>

      {error && (
        <p role="alert" className="rounded-lg border border-red-900/60 bg-red-950/40 px-3 py-2 text-xs text-red-300">
          {error}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setVisibleCount(PAGE_SIZE);
            }}
            placeholder="Buscar por marca, material ou cor…"
            className="w-full rounded-lg border border-zinc-800 bg-zinc-950 py-2 pl-9 pr-3 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-sand-400 focus:outline-none"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setVisibleCount(PAGE_SIZE);
          }}
          className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-200 focus:border-sand-400 focus:outline-none"
        >
          <option value="all">Todos</option>
          <option value="Ativo">Ativos</option>
          <option value="Esgotado">Esgotados</option>
        </select>
      </div>

      {loading ? (
        <p className="py-12 text-center text-sm text-zinc-400">Carregando filamentos…</p>
      ) : visibleItems.length === 0 ? (
        <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 py-12 text-center text-sm text-zinc-500">
          Nenhum filamento encontrado.
        </div>
      ) : (
        <ul className="grid grid-cols-4 gap-1.5 sm:grid-cols-5 sm:gap-2 md:grid-cols-6 lg:grid-cols-8 xl:grid-cols-10">
          {visibleItems.map((fil) => {
            const ativo = (fil.status || 'Ativo') === 'Ativo';
            const rolos = parseInt(fil.quantidade_rolos, 10) || 0;
            const busy = busyId === fil.id;
            const nomeFilamento = `${fil.marca || ''} ${fil.material || ''}`.trim() || 'Filamento';
            const external = isExternalPayment(fil);
            const payer = getExternalPayer(fil);
            return (
              <li
                key={fil.id}
                className={`flex flex-col overflow-hidden rounded-lg border ${
                  external
                    ? 'border-blue-500/60 bg-blue-950/25 ring-1 ring-blue-500/20'
                    : 'border-zinc-800 bg-zinc-950/80'
                }`}
              >
                <div className="relative aspect-square w-full overflow-hidden bg-zinc-950">
                  <CreMediaImage
                    path={fil.caminho_foto}
                    subfolder="filamentos"
                    alt={fil.cor || 'Filamento'}
                    className="h-full w-full object-cover"
                  />
                  <span
                    className={`absolute left-1 top-1 rounded px-1 py-0.5 text-[8px] font-bold uppercase tracking-wider ${
                      ativo
                        ? 'bg-emerald-950/90 text-emerald-300'
                        : 'bg-zinc-950/90 text-zinc-400'
                    }`}
                  >
                    {fil.status || 'Ativo'}
                  </span>
                  <div className="absolute right-1 top-1 flex gap-0.5">
                    <button
                      type="button"
                      onClick={() => openEdit(fil)}
                      title="Editar"
                      aria-label={`Editar ${nomeFilamento} ${fil.cor}`}
                      className="flex h-5 w-5 items-center justify-center rounded bg-zinc-950/80 text-zinc-200 backdrop-blur hover:bg-zinc-800 hover:text-sand-300"
                    >
                      <Pencil size={10} />
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleDelete(fil)}
                      title="Excluir"
                      aria-label={`Excluir ${nomeFilamento} ${fil.cor}`}
                      className="flex h-5 w-5 items-center justify-center rounded bg-zinc-950/80 text-red-400 backdrop-blur hover:bg-red-950/90 disabled:opacity-40"
                    >
                      <Trash2 size={10} />
                    </button>
                  </div>
                </div>

                <div className="flex flex-1 flex-col p-1.5 sm:p-2">
                  <h1
                    className="truncate text-[11px] sm:text-xs font-bold leading-tight text-zinc-100"
                    title={nomeFilamento}
                  >
                    {nomeFilamento}
                  </h1>
                  <h2
                    className="mt-0.5 truncate text-[10px] sm:text-[11px] font-medium leading-snug text-zinc-400"
                    title={fil.cor || 'Sem cor'}
                  >
                    {fil.cor || 'Sem cor'}
                  </h2>
                  {external && (
                    <div
                      className="mt-1 inline-flex max-w-full items-center rounded border border-blue-400/40 bg-blue-500/20 px-1.5 py-0.5 text-[9px] font-bold text-blue-300"
                      title={`Pago fora do caixa por ${payer}`}
                    >
                      <span className="truncate">Por fora: {payer}</span>
                    </div>
                  )}

                  <div
                    className={`mt-auto space-y-1.5 border-t pt-1.5 ${
                      external ? 'border-blue-500/30' : 'border-zinc-800/80'
                    }`}
                  >
                    <div
                      className={`truncate text-sm sm:text-base font-extrabold leading-none tracking-tight ${
                        external ? 'text-blue-300' : 'text-sand-300'
                      }`}
                    >
                      {formatBRL(fil.preco_rolo)}
                    </div>
                    <div
                      className="flex items-center justify-between gap-1"
                      title="Rolos em estoque"
                    >
                      <button
                        type="button"
                        disabled={busy || rolos <= 0}
                        onClick={() => handleStepStock(fil, -1)}
                        aria-label="Remover um rolo"
                        className="flex h-5 w-5 items-center justify-center rounded border border-zinc-700 bg-zinc-900 text-zinc-200 hover:border-sand-400 disabled:opacity-40"
                      >
                        <Minus size={10} />
                      </button>
                      <span className="text-[11px] font-bold text-zinc-100">
                        {rolos}
                      </span>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleStepStock(fil, 1)}
                        aria-label="Adicionar um rolo"
                        className="flex h-5 w-5 items-center justify-center rounded border border-zinc-700 bg-zinc-900 text-zinc-200 hover:border-sand-400 disabled:opacity-40"
                      >
                        <Plus size={10} />
                      </button>
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {visibleCount < filtered.length && (
        <div className="text-center pt-2">
          <button
            type="button"
            onClick={() => setVisibleCount((n) => n + PAGE_SIZE)}
            className="rounded-lg border border-zinc-700 px-4 py-2 text-xs font-semibold text-zinc-300 hover:border-sand-400 hover:text-sand-300"
          >
            Carregar mais ({filtered.length - visibleCount} restantes)
          </button>
        </div>
      )}

      {modalOpen && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-zinc-950/75 p-4 backdrop-blur-sm"
          onClick={() => setModalOpen(false)}
        >
          <form
            onSubmit={handleSave}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-zinc-700 bg-zinc-900 p-5 shadow-2xl space-y-3.5 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
              <h4 className="font-display text-base font-bold uppercase text-sand-300">
                {form.id ? 'Editar Filamento' : 'Adicionar Filamento'}
              </h4>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded p-1 text-zinc-400 hover:text-white"
              >
                <X size={16} />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="text-xs text-zinc-300">
                Marca
                <input
                  type="text"
                  value={form.marca}
                  onChange={(e) => setForm((f) => ({ ...f, marca: e.target.value }))}
                  placeholder="Ex.: 3D Lab, Voolt"
                  className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-sand-400 focus:outline-none"
                />
              </label>
              <label className="text-xs text-zinc-300">
                Material
                <input
                  type="text"
                  value={form.material}
                  onChange={(e) => setForm((f) => ({ ...f, material: e.target.value }))}
                  placeholder="PLA, PETG, ABS..."
                  className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-sand-400 focus:outline-none"
                />
              </label>
              <label className="text-xs text-zinc-300 sm:col-span-2">
                Cor
                <input
                  type="text"
                  value={form.cor}
                  onChange={(e) => setForm((f) => ({ ...f, cor: e.target.value }))}
                  placeholder="Ex.: Preto Fosco"
                  className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-sand-400 focus:outline-none"
                />
              </label>
              <label className="text-xs text-zinc-300">
                Preço do Rolo (R$)
                <input
                  type="number"
                  step="0.01"
                  value={form.preco_rolo}
                  onChange={(e) => setForm((f) => ({ ...f, preco_rolo: e.target.value }))}
                  className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-sand-400 focus:outline-none"
                />
              </label>
              <label className="text-xs text-zinc-300">
                Rolos comprados
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={form.quantidade_comprada}
                  onChange={(e) => setForm((f) => ({ ...f, quantidade_comprada: e.target.value }))}
                  className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-sand-400 focus:outline-none"
                />
              </label>
              <label className="text-xs text-zinc-300">
                Data da compra
                <input
                  type="date"
                  value={form.data_compra}
                  onChange={(e) => setForm((f) => ({ ...f, data_compra: e.target.value }))}
                  className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-sand-400 focus:outline-none"
                />
              </label>
              <label className="text-xs text-zinc-300">
                Status
                <select
                  value={form.status}
                  onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))}
                  className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-sand-400 focus:outline-none"
                >
                  <option value="Ativo">Ativo</option>
                  <option value="Esgotado">Esgotado</option>
                </select>
              </label>
              <label className="text-xs text-zinc-300 sm:col-span-2">
                Foto (Opcional — otimizada em WebP)
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => setPhotoFile(e.target.files?.[0] || null)}
                  className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-xs text-zinc-300"
                />
              </label>
            </div>

            <ExternalPaymentSelector
              choice={form.externalChoice}
              customName={form.externalCustom}
              onChangeChoice={(externalChoice) =>
                setForm((f) => ({ ...f, externalChoice }))
              }
              onChangeCustomName={(externalCustom) =>
                setForm((f) => ({ ...f, externalCustom }))
              }
            />

            <p className="text-[11px] text-zinc-500">
              O contador do card altera apenas o estoque. Para uma nova compra, cadastre um novo filamento.
            </p>

            <div className="flex justify-end gap-2 border-t border-zinc-800 pt-3">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg border border-zinc-700 px-3.5 py-2 text-xs font-semibold text-zinc-300 hover:bg-zinc-800"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-sand-400 px-4 py-2 text-xs font-bold uppercase tracking-wider text-zinc-950 hover:bg-sand-300 disabled:opacity-40"
              >
                {saving ? 'Salvando…' : 'Salvar'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
