import { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  Check,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { creDb } from '../../lib/cre/db.js';
import {
  cashDate,
  formatBRL,
  formatDate,
  normalizePedidoStatus,
} from '../../lib/cre/utils.js';

const STATUS_COLUMNS = [
  { id: 'A MODELAR', label: 'A Modelar', short: 'Modelar', accent: 'border-red-500/70 bg-red-950/30 text-red-300', badge: 'bg-red-600' },
  { id: 'A IMPRIMIR', label: 'A Imprimir', short: 'Imprimir', accent: 'border-sky-500/70 bg-sky-950/30 text-sky-300', badge: 'bg-sky-600' },
  { id: 'IMPRESSO/PINTANDO', label: 'Impresso / Pintando', short: 'Produção', accent: 'border-amber-500/70 bg-amber-950/30 text-amber-300', badge: 'bg-amber-600' },
  { id: 'CONCLUIDO', label: 'Concluído', short: 'Concluído', accent: 'border-emerald-500/70 bg-emerald-950/30 text-emerald-300', badge: 'bg-emerald-600' },
];

const emptyNewOrder = () => ({
  nome_cliente: '',
  data_entrega: '',
  valor_cobrado: '',
  plataforma_venda: 'Direto',
  status: 'A MODELAR',
});

export default function PedidosTab({ reloadKey }) {
  const [pedidos, setPedidos] = useState([]);
  const [itens, setItens] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [mobileCol, setMobileCol] = useState(STATUS_COLUMNS[0].id);

  // Novo pedido
  const [showNewForm, setShowNewForm] = useState(false);
  const [newOrder, setNewOrder] = useState(emptyNewOrder);
  const [newPecas, setNewPecas] = useState([]);
  const [pecaNome, setPecaNome] = useState('');
  const [pecaCusto, setPecaCusto] = useState('');
  const [saving, setSaving] = useState(false);

  // Modais
  const [editingOrder, setEditingOrder] = useState(null);
  const [editNewItemNome, setEditNewItemNome] = useState('');
  const [editNewItemCusto, setEditNewItemCusto] = useState('');
  const [showFinalizados, setShowFinalizados] = useState(false);

  async function loadAll() {
    setLoading(true);
    setError('');
    try {
      const [p2, pItens] = await Promise.all([
        creDb.getAll('pedidos_v2'),
        creDb.getAll('pedidos_itens'),
      ]);
      setPedidos(p2);
      setItens(pItens);
    } catch (err) {
      setError(err.message || 'Erro ao carregar pedidos.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, [reloadKey]);

  const byColumn = useMemo(() => {
    const map = Object.fromEntries(STATUS_COLUMNS.map((c) => [c.id, []]));
    for (const p of pedidos) {
      const st = normalizePedidoStatus(p.status);
      if (map[st]) map[st].push(p);
    }
    return map;
  }, [pedidos]);

  const finalizados = useMemo(
    () =>
      pedidos
        .filter((p) => String(p.status || '').toUpperCase() === 'FINALIZADO')
        .sort((a, b) =>
          cashDate(b.data_recebimento || b.data_finalizacao || '').localeCompare(
            cashDate(a.data_recebimento || a.data_finalizacao || '')
          )
        ),
    [pedidos]
  );

  function addDraftPeca() {
    const nome = pecaNome.trim();
    if (!nome) return;
    setNewPecas((prev) => [...prev, { nome, custo: parseFloat(pecaCusto) || 0 }]);
    setPecaNome('');
    setPecaCusto('');
  }

  async function handleCreateOrder(e) {
    e.preventDefault();
    const cliente = newOrder.nome_cliente.trim();
    if (!cliente) {
      setError('Informe o nome do cliente.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const created = await creDb.put('pedidos_v2', {
        id: Date.now(),
        nome_cliente: cliente,
        data_entrega: newOrder.data_entrega || '',
        valor_cobrado: parseFloat(newOrder.valor_cobrado) || 0,
        plataforma_venda: newOrder.plataforma_venda,
        status: newOrder.status,
      });

      const createdItems = [];
      for (let i = 0; i < newPecas.length; i++) {
        const savedItem = await creDb.put('pedidos_itens', {
          id: Date.now() + i + 1 + Math.floor(Math.random() * 1000),
          pedido_id: created.id,
          tipo: 'avulso',
          nome_avulso: newPecas[i].nome,
          custo_est: newPecas[i].custo,
        });
        createdItems.push(savedItem);
      }

      setPedidos((prev) => [...prev, created]);
      if (createdItems.length > 0) setItens((prev) => [...prev, ...createdItems]);
      setNewOrder(emptyNewOrder());
      setNewPecas([]);
      setShowNewForm(false);
    } catch (err) {
      setError(err.message || 'Erro ao criar pedido.');
    } finally {
      setSaving(false);
    }
  }

  async function handleMove(pedido, targetStatus) {
    setError('');
    if (targetStatus === 'FINALIZADO' && !(Number(pedido.valor_cobrado) > 0)) {
      setError('Informe um valor cobrado maior que zero ao editar o pedido antes de finalizar.');
      return;
    }
    const updated = {
      ...pedido,
      status: targetStatus,
      ...(targetStatus === 'FINALIZADO'
        ? {
            data_recebimento: cashDate(),
            data_finalizacao: new Date().toISOString(),
          }
        : {}),
    };
    try {
      const saved = await creDb.put('pedidos_v2', updated);
      setPedidos((prev) => prev.map((x) => (String(x.id) === String(pedido.id) ? saved : x)));
    } catch (err) {
      setError(err.message || 'Erro ao mover pedido.');
    }
  }

  async function handleDeleteOrder(pedido) {
    if (!window.confirm(`Excluir o pedido de "${pedido.nome_cliente || 'Cliente'}"?`)) return;
    setError('');
    try {
      const childIds = itens
        .filter((i) => String(i.pedido_id) === String(pedido.id))
        .map((i) => i.id);
      if (childIds.length > 0) await creDb.deleteMany('pedidos_itens', childIds);
      await creDb.deleteItem('pedidos_v2', pedido.id);
      setPedidos((prev) => prev.filter((x) => String(x.id) !== String(pedido.id)));
      setItens((prev) => prev.filter((i) => String(i.pedido_id) !== String(pedido.id)));
    } catch (err) {
      setError(err.message || 'Erro ao excluir pedido.');
    }
  }

  function openEditModal(pedido) {
    setEditingOrder({
      ...pedido,
      valor_cobrado: String(pedido.valor_cobrado ?? 0),
      data_entrega: pedido.data_entrega || '',
    });
    setEditNewItemNome('');
    setEditNewItemCusto('');
  }

  async function handleAddEditItem() {
    const nome = editNewItemNome.trim();
    if (!nome || !editingOrder) return;
    const saved = await creDb.put('pedidos_itens', {
      id: Date.now() + Math.floor(Math.random() * 1000),
      pedido_id: editingOrder.id,
      tipo: 'avulso',
      nome_avulso: nome,
      custo_est: parseFloat(editNewItemCusto) || 0,
    });
    setItens((prev) => [...prev, saved]);
    setEditNewItemNome('');
    setEditNewItemCusto('');
  }

  async function handleRemoveEditItem(itemId) {
    await creDb.deleteItem('pedidos_itens', itemId);
    setItens((prev) => prev.filter((i) => String(i.id) !== String(itemId)));
  }

  async function handleSaveEdit(e) {
    e.preventDefault();
    if (!editingOrder) return;
    setSaving(true);
    try {
      const saved = await creDb.put('pedidos_v2', {
        ...editingOrder,
        nome_cliente: editingOrder.nome_cliente.trim() || 'Cliente',
        valor_cobrado: parseFloat(editingOrder.valor_cobrado) || 0,
        data_entrega: editingOrder.data_entrega || '',
      });
      setPedidos((prev) => prev.map((x) => (String(x.id) === String(saved.id) ? saved : x)));
      setEditingOrder(null);
    } catch (err) {
      setError(err.message || 'Erro ao atualizar pedido.');
    } finally {
      setSaving(false);
    }
  }

  async function handleUpdateFinalizadoValue(pedido, newVal) {
    const saved = await creDb.put('pedidos_v2', {
      ...pedido,
      valor_cobrado: parseFloat(newVal) || 0,
    });
    setPedidos((prev) => prev.map((x) => (String(x.id) === String(saved.id) ? saved : x)));
  }

  const editingItems = editingOrder
    ? itens.filter((i) => String(i.pedido_id) === String(editingOrder.id))
    : [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-lg font-bold uppercase tracking-wide text-zinc-100">
            Quadro de Pedidos (Kanban)
          </h3>
          <p className="text-xs text-zinc-400">
            {pedidos.length - finalizados.length} ativo(s) · {finalizados.length} finalizado(s)
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setShowFinalizados(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-semibold text-zinc-200 hover:border-sand-400 hover:text-sand-300"
          >
            <Archive size={14} />
            Finalizados ({finalizados.length})
          </button>
          <button
            type="button"
            onClick={() => setShowNewForm((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sand-400 px-3.5 py-2 text-xs font-bold uppercase tracking-wider text-zinc-950 hover:bg-sand-300"
          >
            {showNewForm ? <X size={14} /> : <Plus size={14} />}
            {showNewForm ? 'Cancelar' : 'Adicionar Pedido'}
          </button>
        </div>
      </div>

      {error && (
        <p role="alert" className="rounded-lg border border-red-900/60 bg-red-950/40 px-3 py-2 text-xs text-red-300">
          {error}
        </p>
      )}

      {/* Formulário Novo Pedido */}
      {showNewForm && (
        <form
          onSubmit={handleCreateOrder}
          className="rounded-xl border border-sand-400/30 bg-zinc-950/90 p-4 space-y-4"
        >
          <h4 className="text-xs font-bold uppercase tracking-widest text-sand-300">
            Criar Novo Pedido
          </h4>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <label className="text-xs text-zinc-300">
              Nome do Cliente *
              <input
                required
                value={newOrder.nome_cliente}
                onChange={(e) => setNewOrder((o) => ({ ...o, nome_cliente: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-100"
              />
            </label>
            <label className="text-xs text-zinc-300">
              Data de Entrega
              <input
                type="date"
                value={newOrder.data_entrega}
                onChange={(e) => setNewOrder((o) => ({ ...o, data_entrega: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-100"
              />
            </label>
            <label className="text-xs text-zinc-300">
              Valor Cobrado (R$)
              <input
                type="number"
                step="0.01"
                value={newOrder.valor_cobrado}
                onChange={(e) => setNewOrder((o) => ({ ...o, valor_cobrado: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-100"
              />
            </label>
            <label className="text-xs text-zinc-300">
              Plataforma
              <select
                value={newOrder.plataforma_venda}
                onChange={(e) => setNewOrder((o) => ({ ...o, plataforma_venda: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-100"
              >
                <option value="Direto">Direto</option>
                <option value="Shopee">Shopee</option>
                <option value="MercadoLivre">MercadoLivre</option>
                <option value="OLX">OLX</option>
              </select>
            </label>
            <label className="text-xs text-zinc-300">
              Status Inicial
              <select
                value={newOrder.status}
                onChange={(e) => setNewOrder((o) => ({ ...o, status: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-100"
              >
                <option value="A MODELAR">A MODELAR</option>
                <option value="A IMPRIMIR">A IMPRIMIR</option>
                <option value="IMPRESSO/PINTANDO">IMPRESSO/PINTANDO</option>
                <option value="CONCLUIDO">CONCLUÍDO</option>
              </select>
            </label>
          </div>

          <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-3 space-y-2">
            <div className="text-xs font-semibold text-zinc-300">Peças do Pedido</div>
            {newPecas.map((p, idx) => (
              <div key={idx} className="flex items-center justify-between rounded bg-zinc-950 px-2.5 py-1.5 text-xs">
                <span className="text-zinc-200">
                  • {p.nome} {p.custo > 0 && <span className="text-zinc-500">({formatBRL(p.custo)})</span>}
                </span>
                <button
                  type="button"
                  onClick={() => setNewPecas((prev) => prev.filter((_, i) => i !== idx))}
                  className="text-red-400 hover:text-red-300"
                >
                  <X size={13} />
                </button>
              </div>
            ))}
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={pecaNome}
                onChange={(e) => setPecaNome(e.target.value)}
                placeholder="Nome da peça"
                className="flex-1 min-w-[160px] rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100"
              />
              <input
                type="number"
                step="0.01"
                value={pecaCusto}
                onChange={(e) => setPecaCusto(e.target.value)}
                placeholder="Custo est. R$"
                className="w-28 rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100"
              />
              <button
                type="button"
                onClick={addDraftPeca}
                className="rounded border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:border-sand-400"
              >
                + Add Peça
              </button>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowNewForm(false)}
              className="rounded-lg border border-zinc-700 px-3.5 py-2 text-xs text-zinc-300"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-bold uppercase text-zinc-950 hover:bg-emerald-400 disabled:opacity-40"
            >
              {saving ? 'Salvando…' : 'Salvar Pedido'}
            </button>
          </div>
        </form>
      )}

      {/* Abas de etapa no mobile */}
      <div className="grid grid-cols-4 gap-1.5 lg:hidden" role="tablist">
        {STATUS_COLUMNS.map((col) => (
          <button
            key={col.id}
            type="button"
            role="tab"
            aria-selected={mobileCol === col.id}
            onClick={() => setMobileCol(col.id)}
            className={`rounded-lg border px-2 py-2 text-[11px] font-bold transition-colors ${
              mobileCol === col.id
                ? col.accent
                : 'border-zinc-800 bg-zinc-950 text-zinc-400'
            }`}
          >
            <div className="truncate">{col.short}</div>
            <div className="text-[10px] opacity-80">{byColumn[col.id].length}</div>
          </button>
        ))}
      </div>

      {/* Colunas Kanban */}
      {loading ? (
        <p className="py-12 text-center text-sm text-zinc-400">Carregando pedidos…</p>
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-4 items-start">
          {STATUS_COLUMNS.map((col, colIdx) => {
            const colOrders = byColumn[col.id];
            const prevCol = colIdx > 0 ? STATUS_COLUMNS[colIdx - 1] : null;
            const nextCol = colIdx < STATUS_COLUMNS.length - 1 ? STATUS_COLUMNS[colIdx + 1] : null;
            const visibleOnMobile = mobileCol === col.id;

            return (
              <div
                key={col.id}
                className={`${visibleOnMobile ? 'flex' : 'hidden lg:flex'} min-h-[380px] flex-col overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950/70`}
              >
                <div className={`flex items-center justify-between border-b px-3.5 py-2.5 ${col.accent}`}>
                  <span className="text-xs font-bold uppercase tracking-wider">{col.label}</span>
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold text-white ${col.badge}`}>
                    {colOrders.length}
                  </span>
                </div>

                <div className="flex-1 space-y-2.5 p-2.5">
                  {colOrders.length === 0 && (
                    <p className="py-8 text-center text-xs text-zinc-600">Sem pedidos</p>
                  )}
                  {colOrders.map((p) => {
                    const pItens = itens.filter((i) => String(i.pedido_id) === String(p.id));
                    return (
                      <article
                        key={p.id}
                        className="rounded-lg border border-zinc-800 bg-zinc-900/90 p-3 space-y-2.5 shadow"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => openEditModal(p)}
                            className="flex items-center gap-1.5 text-left text-sm font-bold text-zinc-100 hover:text-sand-300"
                          >
                            <span>{p.nome_cliente || 'Cliente Sem Nome'}</span>
                            <Pencil size={12} className="text-zinc-500" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteOrder(p)}
                            title="Excluir pedido"
                            className="text-red-400/80 hover:text-red-400"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>

                        <div className="space-y-0.5 border-b border-dashed border-zinc-800 pb-2 text-xs text-zinc-400">
                          {pItens.length > 0 ? (
                            pItens.map((it) => (
                              <div key={it.id} className="truncate">
                                • {it.nome_avulso || it.nome_custom || it.peca || 'Peça'}
                              </div>
                            ))
                          ) : (
                            <div className="italic text-zinc-600">Sem peças cadastradas</div>
                          )}
                        </div>

                        <div className="flex items-center justify-between text-xs">
                          <span className="text-zinc-400">
                            {p.data_entrega ? formatDate(p.data_entrega) : 'Sem data'}
                          </span>
                          <span className="font-bold text-sky-400">
                            {formatBRL(p.valor_cobrado || 0)}
                          </span>
                        </div>

                        <div className="flex gap-1.5">
                          {prevCol ? (
                            <button
                              type="button"
                              onClick={() => handleMove(p, prevCol.id)}
                              className="inline-flex flex-1 items-center justify-center gap-1 rounded border border-zinc-700 px-2 py-1.5 text-[11px] font-semibold text-zinc-300 hover:border-zinc-500"
                            >
                              <ChevronLeft size={12} />
                              {prevCol.short}
                            </button>
                          ) : (
                            <div className="flex-1" />
                          )}
                          {nextCol ? (
                            <button
                              type="button"
                              onClick={() => handleMove(p, nextCol.id)}
                              className="inline-flex flex-1 items-center justify-center gap-1 rounded border border-sky-500/40 bg-sky-500/10 px-2 py-1.5 text-[11px] font-semibold text-sky-300 hover:bg-sky-500/20"
                            >
                              {nextCol.short}
                              <ChevronRight size={12} />
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleMove(p, 'FINALIZADO')}
                              className="inline-flex flex-1 items-center justify-center gap-1 rounded bg-emerald-500 px-2 py-1.5 text-[11px] font-bold text-zinc-950 hover:bg-emerald-400"
                            >
                              <Check size={12} />
                              Finalizar
                            </button>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal Editar Pedido */}
      {editingOrder && (
        <div
          className="fixed inset-0 z-[95] flex items-center justify-center bg-zinc-950/75 p-4 backdrop-blur-sm"
          onClick={() => setEditingOrder(null)}
        >
          <form
            onSubmit={handleSaveEdit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-zinc-700 bg-zinc-900 p-5 shadow-2xl space-y-3.5 max-h-[88vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-zinc-800 pb-2.5">
              <h4 className="font-display text-base font-bold uppercase text-sand-300">
                Editar Pedido
              </h4>
              <button type="button" onClick={() => setEditingOrder(null)} className="text-zinc-400 hover:text-white">
                <X size={16} />
              </button>
            </div>

            <label className="block text-xs text-zinc-300">
              Cliente
              <input
                value={editingOrder.nome_cliente || ''}
                onChange={(e) => setEditingOrder((o) => ({ ...o, nome_cliente: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs text-zinc-300">
                Valor (R$)
                <input
                  type="number"
                  step="0.01"
                  value={editingOrder.valor_cobrado}
                  onChange={(e) => setEditingOrder((o) => ({ ...o, valor_cobrado: e.target.value }))}
                  className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"
                />
              </label>
              <label className="text-xs text-zinc-300">
                Data de Entrega
                <input
                  type="date"
                  value={editingOrder.data_entrega}
                  onChange={(e) => setEditingOrder((o) => ({ ...o, data_entrega: e.target.value }))}
                  className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"
                />
              </label>
            </div>

            <div className="space-y-2 border-t border-zinc-800 pt-3">
              <div className="text-xs font-semibold text-zinc-300">Itens do Pedido</div>
              {editingItems.length === 0 ? (
                <p className="text-xs text-zinc-500">Nenhum item vinculado.</p>
              ) : (
                editingItems.map((it) => (
                  <div key={it.id} className="flex items-center justify-between gap-2 rounded bg-zinc-950 px-2.5 py-1.5 text-xs">
                    <span className="truncate text-zinc-200">
                      {it.nome_avulso || it.peca || 'Peça'}{' '}
                      {Number(it.custo_est) > 0 && (
                        <span className="text-zinc-500">({formatBRL(it.custo_est)})</span>
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleRemoveEditItem(it.id)}
                      className="text-red-400 hover:text-red-300"
                    >
                      <X size={13} />
                    </button>
                  </div>
                ))
              )}

              <div className="flex gap-1.5 pt-1">
                <input
                  type="text"
                  value={editNewItemNome}
                  onChange={(e) => setEditNewItemNome(e.target.value)}
                  placeholder="Novo item"
                  className="flex-1 rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100"
                />
                <input
                  type="number"
                  step="0.01"
                  value={editNewItemCusto}
                  onChange={(e) => setEditNewItemCusto(e.target.value)}
                  placeholder="Custo"
                  className="w-20 rounded border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-100"
                />
                <button
                  type="button"
                  onClick={handleAddEditItem}
                  className="rounded border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-xs font-semibold text-zinc-200"
                >
                  + Add
                </button>
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-zinc-800 pt-3">
              <button
                type="button"
                onClick={() => setEditingOrder(null)}
                className="rounded-lg border border-zinc-700 px-3.5 py-2 text-xs text-zinc-300"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-sand-400 px-4 py-2 text-xs font-bold uppercase text-zinc-950 disabled:opacity-40"
              >
                Salvar
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Pedidos Finalizados */}
      {showFinalizados && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-zinc-950/75 p-4 backdrop-blur-sm"
          onClick={() => setShowFinalizados(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[85vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-zinc-700 bg-zinc-900 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-4">
              <h4 className="font-display text-base font-bold uppercase text-sand-300">
                Pedidos Finalizados / Arquivo
              </h4>
              <button type="button" onClick={() => setShowFinalizados(false)} className="text-zinc-400 hover:text-white">
                <X size={18} />
              </button>
            </div>
            <div className="flex-1 overflow-auto p-4">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-zinc-800 text-zinc-400">
                  <tr>
                    <th className="py-2 pr-3">Recebimento</th>
                    <th className="py-2 pr-3">Cliente</th>
                    <th className="py-2 pr-3">Plataforma</th>
                    <th className="py-2 pr-3">Valor (R$)</th>
                    <th className="py-2 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/70">
                  {finalizados.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-10 text-center text-zinc-500">
                        Nenhum pedido finalizado.
                      </td>
                    </tr>
                  ) : (
                    finalizados.map((p) => (
                      <tr key={p.id}>
                        <td className="py-2.5 pr-3 text-zinc-400">
                          {formatDate(p.data_recebimento || p.data_finalizacao)}
                        </td>
                        <td className="py-2.5 pr-3 font-medium text-zinc-100">{p.nome_cliente}</td>
                        <td className="py-2.5 pr-3 text-zinc-400">{p.plataforma_venda || 'Direto'}</td>
                        <td className="py-2.5 pr-3">
                          <input
                            type="number"
                            step="0.01"
                            defaultValue={p.valor_cobrado}
                            onBlur={(e) => handleUpdateFinalizadoValue(p, e.target.value)}
                            className="w-24 rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-xs text-zinc-100"
                          />
                        </td>
                        <td className="py-2.5 text-right whitespace-nowrap space-x-2">
                          <button
                            type="button"
                            onClick={() => handleMove(p, 'CONCLUIDO')}
                            className="inline-flex items-center gap-1 rounded border border-sky-500/40 px-2 py-1 text-[11px] text-sky-300 hover:bg-sky-950/40"
                          >
                            <RotateCcw size={11} />
                            Restaurar
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteOrder(p)}
                            className="inline-flex items-center gap-1 rounded border border-red-900/60 px-2 py-1 text-[11px] text-red-400 hover:bg-red-950/40"
                          >
                            <Trash2 size={11} />
                            Excluir
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
