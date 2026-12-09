import { useEffect, useMemo, useState } from 'react';
import { ExternalLink, Pencil, Plus, Receipt, Search, Trash2, X } from 'lucide-react';
import { creDb } from '../../lib/cre/db.js';
import {
  compressImage,
  formatBRL,
  getExternalPayer,
  isAccountItem,
  isExternalPayment,
  parseExternalPaymentForm,
  resolveExternalPayment,
} from '../../lib/cre/utils.js';
import CreMediaImage from './CreMediaImage.jsx';
import ExternalPaymentSelector from './ExternalPaymentSelector.jsx';

const PAGE_SIZE = 48;

const emptyForm = (asAccount = false) => ({
  id: '',
  nome: '',
  e_conta: asAccount,
  categoria: asAccount ? 'CONTAS' : '',
  ultimo_valor: '0',
  link_compra: '',
  quantidade: '',
  status: 'Ativo',
  externalChoice: '',
  externalCustom: '',
});

export default function AlmoxarifadoTab({ reloadKey }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('Ativo');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  const [costsOpen, setCostsOpen] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState(() => emptyForm(false));
  const [photoFile, setPhotoFile] = useState(null);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState(null);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError('');
      try {
        const raw = await creDb.getAll('ferramentas_insumos');
        const changed = [];
        const normalized = raw.map((item) => {
          let dirty = false;
          const copy = { ...item };
          if (copy.e_conta == null) {
            copy.e_conta = isAccountItem(copy);
            dirty = true;
          }
          if (!copy.status) {
            const oldStatus = String(copy.quantidade_status || '').toLowerCase();
            copy.status = oldStatus.includes('esgotado') ? 'Esgotado' : 'Ativo';
            copy.quantidade = copy.quantidade || copy.quantidade_status || '';
            dirty = true;
          }
          if (dirty) changed.push(copy);
          return copy;
        });
        if (changed.length > 0) await creDb.putMany('ferramentas_insumos', changed);
        if (active) setItems(normalized);
      } catch (err) {
        if (active) setError(err.message || 'Erro ao carregar almoxarifado.');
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
    return items.filter((item) => {
      if (isAccountItem(item)) return false;
      if (statusFilter !== 'all' && (item.status || 'Ativo') !== statusFilter) return false;
      if (q) {
        const hay = `${item.nome || ''} ${item.categoria || ''} ${item.descricao || ''} ${item.pago_por || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, search, statusFilter]);

  const accounts = useMemo(() => items.filter(isAccountItem), [items]);
  const accountsTotal = useMemo(
    () => accounts.reduce((sum, item) => sum + (Number(item.ultimo_valor) || 0), 0),
    [accounts]
  );
  const accountsExternalTotal = useMemo(
    () =>
      accounts
        .filter(isExternalPayment)
        .reduce((sum, item) => sum + (Number(item.ultimo_valor) || 0), 0),
    [accounts]
  );

  function openAdd(asAccount = false) {
    setCostsOpen(false);
    setForm(emptyForm(asAccount));
    setPhotoFile(null);
    setModalOpen(true);
  }

  function openEdit(item) {
    setCostsOpen(false);
    setForm({
      id: String(item.id),
      nome: item.nome || '',
      e_conta: isAccountItem(item),
      categoria: item.categoria || '',
      ultimo_valor: String(item.ultimo_valor ?? 0),
      link_compra: item.link_compra || '',
      quantidade: item.quantidade || '',
      status: item.status || 'Ativo',
      ...parseExternalPaymentForm(item),
    });
    setPhotoFile(null);
    setModalOpen(true);
  }

  async function handleSave(e) {
    e.preventDefault();
    if (form.externalChoice === 'Outro' && !form.externalCustom.trim()) {
      setError('Informe quem realizou o pagamento externo.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const existing = form.id
        ? items.find((x) => String(x.id) === String(form.id))
        : null;
      let caminho_foto = existing?.caminho_foto || null;

      if (photoFile) {
        const compressed = await compressImage(photoFile, 800, 0.8);
        const safeName = photoFile.name.replace(/\.[^/.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '_');
        const filename = `almoxarifado/${Date.now()}_${safeName || 'foto'}.webp`;
        await creDb.putMedia(`src_media/${filename}`, compressed);
        caminho_foto = filename;
      }

      const externalFields = resolveExternalPayment(form.externalChoice, form.externalCustom);

      const payload = {
        ...(existing || {}),
        id: existing ? existing.id : Date.now(),
        e_conta: Boolean(form.e_conta),
        nome: form.nome.trim() || 'Insumo',
        categoria: form.categoria.trim() || (form.e_conta ? 'CONTAS' : 'Geral'),
        ultimo_valor: parseFloat(form.ultimo_valor) || 0,
        link_compra: form.link_compra.trim(),
        quantidade: form.quantidade.trim(),
        status: form.status,
        quantidade_status: form.status,
        caminho_foto,
        ...externalFields,
      };

      const saved = await creDb.put('ferramentas_insumos', payload);
      setItems((prev) =>
        existing
          ? prev.map((x) => (String(x.id) === String(saved.id) ? saved : x))
          : [saved, ...prev]
      );
      setModalOpen(false);
    } catch (err) {
      setError(err.message || 'Erro ao salvar item.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(item) {
    if (!window.confirm(`Excluir "${item.nome || 'este item'}"?`)) return;
    setBusyId(item.id);
    setError('');
    try {
      await creDb.deleteItem('ferramentas_insumos', item.id);
      if (item.caminho_foto) {
        await creDb.deleteMedia(item.caminho_foto).catch(() => {});
      }
      setItems((prev) => prev.filter((x) => String(x.id) !== String(item.id)));
    } catch (err) {
      setError(err.message || 'Erro ao excluir item.');
    } finally {
      setBusyId(null);
    }
  }

  function renderCard(item) {
    const ativo = (item.status || 'Ativo') !== 'Esgotado';
    const busy = busyId === item.id;
    const safeLink = /^https?:\/\//i.test(item.link_compra || '') ? item.link_compra : null;
    const external = isExternalPayment(item);
    const payer = getExternalPayer(item);
    return (
      <li
        key={item.id}
        className={`flex flex-col overflow-hidden rounded-lg border ${
          external
            ? 'border-blue-500/60 bg-blue-950/25 ring-1 ring-blue-500/20'
            : 'border-zinc-800 bg-zinc-950/80'
        }`}
      >
        <div className="relative aspect-square w-full overflow-hidden bg-zinc-950">
          <CreMediaImage
            path={item.caminho_foto}
            subfolder="almoxarifado"
            alt={item.nome || 'Insumo'}
            className="h-full w-full object-cover"
          />
          <span
            className={`absolute left-1 top-1 rounded px-1 py-0.5 text-[8px] font-bold uppercase tracking-wider ${
              ativo ? 'bg-emerald-950/90 text-emerald-300' : 'bg-zinc-950/90 text-zinc-400'
            }`}
          >
            {item.status || 'Ativo'}
          </span>
          <div className="absolute right-1 top-1 flex gap-0.5">
            <button
              type="button"
              onClick={() => openEdit(item)}
              title="Editar"
              className="flex h-5 w-5 items-center justify-center rounded bg-zinc-950/80 text-zinc-200 backdrop-blur hover:bg-zinc-800 hover:text-sand-300"
            >
              <Pencil size={10} />
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleDelete(item)}
              title="Excluir"
              className="flex h-5 w-5 items-center justify-center rounded bg-zinc-950/80 text-red-400 backdrop-blur hover:bg-red-950/90 disabled:opacity-40"
            >
              <Trash2 size={10} />
            </button>
          </div>
        </div>

        <div className="flex flex-1 flex-col p-1.5">
          <h1
            className="line-clamp-2 text-[11px] font-bold leading-tight text-zinc-100"
            title={item.nome}
          >
            {item.nome}
          </h1>
          <h2
            className="mt-0.5 truncate text-[10px] font-medium text-zinc-400"
            title={item.categoria || '—'}
          >
            {item.categoria || '—'}
          </h2>
          {item.quantidade && (
            <div className="mt-0.5 truncate text-[9px] text-zinc-500">
              {item.quantidade}
            </div>
          )}
          {external && (
            <div
              className="mt-1 inline-flex max-w-full items-center rounded border border-blue-400/40 bg-blue-500/20 px-1.5 py-0.5 text-[9px] font-bold text-blue-300"
              title={`Pago fora do caixa por ${payer}`}
            >
              <span className="truncate">Por fora: {payer}</span>
            </div>
          )}

          <div
            className={`mt-auto flex items-end justify-between gap-1 border-t pt-1.5 ${
              external ? 'border-blue-500/30' : 'border-zinc-800/80'
            }`}
          >
            <div
              className={`truncate text-xs sm:text-sm font-extrabold leading-none tracking-tight ${
                external ? 'text-blue-300' : 'text-sand-300'
              }`}
            >
              {formatBRL(item.ultimo_valor || 0)}
            </div>
            {safeLink && (
              <a
                href={safeLink}
                target="_blank"
                rel="noopener noreferrer"
                title="Abrir link de compra"
                aria-label={`Abrir link de compra de ${item.nome}`}
                className="flex h-5 w-5 flex-shrink-0 items-center justify-center rounded border border-zinc-800 bg-zinc-900 text-sky-400 hover:border-sky-500/60 hover:bg-sky-950/40"
              >
                <ExternalLink size={10} />
              </a>
            )}
          </div>
        </div>
      </li>
    );
  }

  const visibleItems = filtered.slice(0, visibleCount);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-lg font-bold uppercase tracking-wide text-zinc-100">
            Almoxarifado
          </h3>
          <p className="text-xs text-zinc-400">
            {filtered.length} insumo(s) · {accounts.length} conta(s) mensal(is)
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setCostsOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-semibold text-zinc-200 transition-colors hover:border-sand-400 hover:text-sand-300"
          >
            <Receipt size={15} />
            Custos ({accounts.length})
          </button>
          <button
            type="button"
            onClick={() => openAdd(false)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sand-400 px-3.5 py-2 text-xs font-bold uppercase tracking-wider text-zinc-950 transition-colors hover:bg-sand-300"
          >
            <Plus size={15} />
            Adicionar Insumo
          </button>
        </div>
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
            placeholder="Buscar ferramenta ou insumo…"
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
        <p className="py-12 text-center text-sm text-zinc-400">Carregando almoxarifado…</p>
      ) : visibleItems.length === 0 ? (
        <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 py-12 text-center text-sm text-zinc-500">
          Nenhum item encontrado.
        </div>
      ) : (
        <ul className="grid grid-cols-4 gap-1.5 sm:grid-cols-5 sm:gap-2 md:grid-cols-6 lg:grid-cols-9 xl:grid-cols-12">
          {visibleItems.map(renderCard)}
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

      {/* Janela de Custos / Contas Mensais */}
      {costsOpen && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-zinc-950/75 p-4 backdrop-blur-sm"
          onClick={() => setCostsOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[85vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-zinc-700 bg-zinc-900 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-4">
              <div>
                <h4 className="font-display text-base font-bold uppercase text-sand-300">
                  Custos — Contas mensais
                </h4>
                <p className="text-xs text-zinc-400">
                  {accounts.length} conta(s) · Total lançado: <strong className="text-zinc-100">{formatBRL(accountsTotal)}</strong>
                  {accountsExternalTotal > 0 && (
                    <span className="ml-1 text-blue-300">
                      ({formatBRL(accountsExternalTotal)} por fora)
                    </span>
                  )}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => openAdd(true)}
                  className="inline-flex items-center gap-1 rounded-lg bg-sand-400 px-3 py-1.5 text-xs font-bold uppercase text-zinc-950 hover:bg-sand-300"
                >
                  <Plus size={14} />
                  Adicionar conta
                </button>
                <button
                  type="button"
                  onClick={() => setCostsOpen(false)}
                  className="rounded p-1.5 text-zinc-400 hover:text-white"
                >
                  <X size={17} />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-5">
              {accounts.length === 0 ? (
                <p className="py-10 text-center text-sm text-zinc-500">
                  Nenhuma conta cadastrada. Use &ldquo;Adicionar conta&rdquo; para começar.
                </p>
              ) : (
                <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6">
                  {accounts.map(renderCard)}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal Adicionar / Editar */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-[95] flex items-center justify-center bg-zinc-950/75 p-4 backdrop-blur-sm"
          onClick={() => setModalOpen(false)}
        >
          <form
            onSubmit={handleSave}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-zinc-700 bg-zinc-900 p-5 shadow-2xl space-y-3.5 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
              <h4 className="font-display text-base font-bold uppercase text-sand-300">
                {form.id ? (form.e_conta ? 'Editar Conta' : 'Editar Insumo') : (form.e_conta ? 'Adicionar Conta' : 'Adicionar Insumo')}
              </h4>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded p-1 text-zinc-400 hover:text-white"
              >
                <X size={16} />
              </button>
            </div>

            <div className="space-y-3">
              <label className="block text-xs text-zinc-300">
                Nome
                <input
                  type="text"
                  required
                  value={form.nome}
                  onChange={(e) => setForm((f) => ({ ...f, nome: e.target.value }))}
                  className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-sand-400 focus:outline-none"
                />
              </label>

              <label className="flex items-center gap-2 text-xs text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.e_conta}
                  onChange={(e) => setForm((f) => ({ ...f, e_conta: e.target.checked }))}
                  className="h-4 w-4 accent-sand-400"
                />
                É uma conta mensal (fica na janela Custos)
              </label>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="text-xs text-zinc-300">
                  Categoria
                  <input
                    type="text"
                    value={form.categoria}
                    onChange={(e) => setForm((f) => ({ ...f, categoria: e.target.value }))}
                    className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-sand-400 focus:outline-none"
                  />
                </label>
                <label className="text-xs text-zinc-300">
                  Preço / Último Valor (R$)
                  <input
                    type="number"
                    step="0.01"
                    value={form.ultimo_valor}
                    onChange={(e) => setForm((f) => ({ ...f, ultimo_valor: e.target.value }))}
                    className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-sand-400 focus:outline-none"
                  />
                </label>
                <label className="text-xs text-zinc-300">
                  Quantidade (Opcional)
                  <input
                    type="text"
                    placeholder="Ex.: 5 unidades"
                    value={form.quantidade}
                    onChange={(e) => setForm((f) => ({ ...f, quantidade: e.target.value }))}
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

              <label className="block text-xs text-zinc-300">
                Link de compra (Opcional)
                <input
                  type="text"
                  value={form.link_compra}
                  onChange={(e) => setForm((f) => ({ ...f, link_compra: e.target.value }))}
                  placeholder="https://..."
                  className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-sand-400 focus:outline-none"
                />
              </label>

              <label className="block text-xs text-zinc-300">
                Foto (Opcional — otimizada em WebP)
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => setPhotoFile(e.target.files?.[0] || null)}
                  className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-xs text-zinc-300"
                />
              </label>
            </div>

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
