import { useEffect, useMemo, useState } from 'react';
import { Plus, Wallet, X } from 'lucide-react';
import { creDb } from '../../lib/cre/db.js';
import {
  cashDate,
  financialDate,
  formatBRL,
  formatDate,
  getExternalPayer,
  isExternalPayment,
  migrateFilamentPurchase,
  parseExternalPaymentForm,
  resolveExternalPayment,
  summarizeCashEntries,
  validCashDate,
} from '../../lib/cre/utils.js';
import ExternalPaymentSelector from './ExternalPaymentSelector.jsx';

export default function SumarioTab({ reloadKey }) {
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [category, setCategory] = useState('all');
  const [dateOrder, setDateOrder] = useState('desc');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [includeExternal, setIncludeExternal] = useState(false);

  const [editingEntry, setEditingEntry] = useState(null);
  const [editExtChoice, setEditExtChoice] = useState('');
  const [editExtCustom, setEditExtCustom] = useState('');
  const [savingExternal, setSavingExternal] = useState(false);

  const [showManualForm, setShowManualForm] = useState(false);
  const [vmCliente, setVmCliente] = useState('');
  const [vmDesc, setVmDesc] = useState('');
  const [vmPreco, setVmPreco] = useState('');
  const [vmData, setVmData] = useState(cashDate());
  const [saving, setSaving] = useState(false);

  async function loadAll() {
    setLoading(true);
    setError('');
    try {
      const [pedidos, almox, rawFils, vendas] = await Promise.all([
        creDb.getAll('pedidos_v2'),
        creDb.getAll('ferramentas_insumos'),
        creDb.getAll('filamentos'),
        creDb.getAll('vendas_manuais'),
      ]);

      const fils = rawFils.map(migrateFilamentPurchase);
      const changedFils = fils.filter((f, idx) => f !== rawFils[idx]);
      if (changedFils.length > 0) await creDb.putMany('filamentos', changedFils);

      const list = [];

      for (const p of pedidos) {
        if (String(p.status || '').toUpperCase() === 'FINALIZADO' && Number(p.valor_cobrado)) {
          list.push({
            key: `ped-${p.id}`,
            date: p.data_recebimento || p.data_finalizacao || p.finalizado_em || null,
            desc: `Pedido Kanban: ${p.nome_cliente || '—'}`,
            value: parseFloat(p.valor_cobrado),
            type: 'receita',
            category: 'pedidos',
          });
        }
      }

      for (const v of vendas) {
        if (Number(v.preco)) {
          list.push({
            key: `vm-${v.id}`,
            date: financialDate(v, ['data_recebimento', 'data']),
            desc: `Venda Manual (${v.cliente}): ${v.descricao_item || '—'}`,
            value: parseFloat(v.preco),
            type: 'receita',
            category: 'vendas_manuais',
          });
        }
      }

      for (const f of fils) {
        if (Number(f.preco_rolo)) {
          const qtd = Number(f.quantidade_comprada) || 1;
          const external = isExternalPayment(f);
          list.push({
            key: `fil-${f.id}`,
            store: 'filamentos',
            rawRecord: f,
            date: f.data_pagamento || f.data_compra || null,
            desc: `Filamento: ${f.marca} ${f.material} (${f.cor}) x${qtd}`,
            value: -(Number(f.preco_rolo) * qtd),
            type: 'despesa',
            category: 'filamentos',
            external,
            payer: getExternalPayer(f),
          });
        }
      }

      for (const a of almox) {
        if (Number(a.ultimo_valor)) {
          const qtdRaw = parseInt(a.quantidade, 10);
          const qtdLabel = Number.isNaN(qtdRaw) ? '' : ` x${qtdRaw}`;
          const external = isExternalPayment(a);
          list.push({
            key: `almox-${a.id}`,
            store: 'ferramentas_insumos',
            rawRecord: a,
            date: financialDate(a, ['data_pagamento', 'data_compra', 'data', 'data_registro']),
            desc: `Insumo/Ferramenta: ${a.nome}${qtdLabel}`,
            value: -Number(a.ultimo_valor),
            type: 'despesa',
            category: 'insumos',
            external,
            payer: getExternalPayer(a),
          });
        }
      }

      const clean = list
        .filter((e) => Number.isFinite(e.value) && e.value !== 0)
        .map((e) => ({ ...e, date: e.date ? cashDate(e.date) : '' }));

      setEntries(clean);
    } catch (err) {
      setError(err.message || 'Erro ao carregar DRE.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, [reloadKey]);

  const { visibleEntries, totalRec, totalDesp, totalDespExterno, saldo } = useMemo(() => {
    const byCat = entries.filter((e) => {
      if (category === 'all') return true;
      if (category === 'externos') return Boolean(e.external);
      return e.category === category;
    });
    const pending = byCat
      .filter((e) => !e.date && !startDate && !endDate)
      .sort((a, b) => a.desc.localeCompare(b.desc, 'pt-BR', { sensitivity: 'base' }));
    const dated = byCat.filter(
      (e) => e.date && (!startDate || e.date >= startDate) && (!endDate || e.date <= endDate)
    );
    const dir = dateOrder === 'asc' ? 1 : -1;
    dated.sort((a, b) => a.date.localeCompare(b.date) * dir);

    const visible = [...dated, ...pending];
    const summary = summarizeCashEntries(visible, { includeExternal });

    return {
      visibleEntries: visible,
      totalRec: summary.totalRec,
      totalDesp: summary.totalDesp,
      totalDespExterno: summary.totalDespExterno,
      saldo: summary.saldo,
    };
  }, [entries, category, dateOrder, startDate, endDate, includeExternal]);

  function openExternalEdit(entry) {
    if (!entry?.store || !entry?.rawRecord) return;
    const parsed = parseExternalPaymentForm(entry.rawRecord);
    setEditExtChoice(parsed.externalChoice);
    setEditExtCustom(parsed.externalCustom);
    setEditingEntry(entry);
  }

  async function handleSaveExternalEdit(e) {
    e.preventDefault();
    if (!editingEntry) return;
    if (editExtChoice === 'Outro' && !editExtCustom.trim()) {
      setError('Informe quem realizou o pagamento externo.');
      return;
    }
    setSavingExternal(true);
    setError('');
    try {
      const externalFields = resolveExternalPayment(editExtChoice, editExtCustom);
      await creDb.put(editingEntry.store, {
        ...editingEntry.rawRecord,
        ...externalFields,
      });
      setEditingEntry(null);
      await loadAll();
    } catch (err) {
      setError(err.message || 'Erro ao atualizar origem do pagamento.');
    } finally {
      setSavingExternal(false);
    }
  }

  async function handleSaveManualSale(e) {
    e.preventDefault();
    const cliente = vmCliente.trim();
    const desc = vmDesc.trim();
    const preco = parseFloat(vmPreco);
    const data = vmData || cashDate();

    if (!cliente || !desc || !Number.isFinite(preco) || preco <= 0 || !validCashDate(data)) {
      setError('Preencha cliente, descrição, preço positivo e uma data de recebimento válida (não futura).');
      return;
    }

    setSaving(true);
    setError('');
    try {
      await creDb.put('vendas_manuais', {
        id: Date.now(),
        cliente,
        descricao_item: desc,
        preco,
        data_recebimento: data,
        data,
      });
      setVmCliente('');
      setVmDesc('');
      setVmPreco('');
      setVmData(cashDate());
      setShowManualForm(false);
      await loadAll();
    } catch (err) {
      setError(err.message || 'Erro ao salvar venda manual.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-lg font-bold uppercase tracking-wide text-zinc-100">
            DRE / Movimentação de Caixa
          </h3>
          <p className="text-xs text-zinc-400">
            {visibleEntries.length} lançamento(s) no filtro atual
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-200"
          >
            <option value="all">Todas as Categorias</option>
            <option value="insumos">Apenas Insumos / Ferramentas</option>
            <option value="filamentos">Apenas Filamentos</option>
            <option value="externos">Apenas Gastos por Fora</option>
            <option value="pedidos">Apenas Pedidos (Kanban)</option>
            <option value="vendas_manuais">Apenas Vendas Manuais</option>
          </select>
          <select
            value={dateOrder}
            onChange={(e) => setDateOrder(e.target.value)}
            className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-200"
          >
            <option value="desc">Mais recentes primeiro</option>
            <option value="asc">Mais antigos primeiro</option>
          </select>
          <button
            type="button"
            onClick={() => setShowManualForm((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sand-400 px-3.5 py-2 text-xs font-bold uppercase tracking-wider text-zinc-950 hover:bg-sand-300"
          >
            {showManualForm ? <X size={14} /> : <Plus size={14} />}
            {showManualForm ? 'Cancelar' : 'Venda Manual'}
          </button>
        </div>
      </div>

      {/* Filtro de período */}
      <div className="flex flex-wrap items-end gap-2 rounded-xl border border-zinc-800 bg-zinc-950/60 p-3">
        <label className="text-xs text-zinc-400">
          De
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="mt-1 block rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100"
          />
        </label>
        <label className="text-xs text-zinc-400">
          Até
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="mt-1 block rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100"
          />
        </label>
        <button
          type="button"
          onClick={() => {
            setStartDate(`${cashDate().slice(0, 7)}-01`);
            setEndDate(cashDate());
          }}
          className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-200 hover:border-sand-400 hover:text-sand-300"
        >
          Este mês
        </button>
        <button
          type="button"
          onClick={() => {
            setStartDate('');
            setEndDate('');
          }}
          className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-200 hover:border-sand-400 hover:text-sand-300"
        >
          Todo o histórico
        </button>
        <button
          type="button"
          aria-pressed={includeExternal}
          onClick={() => setIncludeExternal((v) => !v)}
          className={`ml-auto inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
            includeExternal
              ? 'border-blue-400 bg-blue-500/20 text-blue-200 ring-1 ring-blue-400/30'
              : 'border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-blue-500/60 hover:text-blue-300'
          }`}
        >
          <Wallet size={14} className={includeExternal ? 'text-blue-300' : 'text-zinc-400'} />
          <span>
            {includeExternal
              ? 'Gastos por fora ativos (valor absoluto)'
              : 'Ativar gastos pagos por fora'}
          </span>
          {totalDespExterno > 0 && (
            <span
              className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                includeExternal
                  ? 'bg-blue-400/25 text-blue-100'
                  : 'bg-blue-500/15 text-blue-300'
              }`}
            >
              {formatBRL(totalDespExterno)}
            </span>
          )}
        </button>
      </div>

      {error && (
        <p role="alert" className="rounded-lg border border-red-900/60 bg-red-950/40 px-3 py-2 text-xs text-red-300">
          {error}
        </p>
      )}

      {/* Formulário Venda Manual */}
      {showManualForm && (
        <form
          onSubmit={handleSaveManualSale}
          className="rounded-xl border border-sand-400/30 bg-zinc-950/90 p-4 space-y-3"
        >
          <h4 className="text-xs font-bold uppercase tracking-widest text-sand-300">
            Cadastrar Venda Manual (Lote / Balcão)
          </h4>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="text-xs text-zinc-300">
              Nome do Cliente *
              <input
                required
                value={vmCliente}
                onChange={(e) => setVmCliente(e.target.value)}
                className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-100"
              />
            </label>
            <label className="text-xs text-zinc-300">
              Descrição do Item *
              <input
                required
                value={vmDesc}
                onChange={(e) => setVmDesc(e.target.value)}
                className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-100"
              />
            </label>
            <label className="text-xs text-zinc-300">
              Preço (R$) *
              <input
                required
                type="number"
                step="0.01"
                value={vmPreco}
                onChange={(e) => setVmPreco(e.target.value)}
                className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-100"
              />
            </label>
            <label className="text-xs text-zinc-300">
              Data do recebimento
              <input
                type="date"
                value={vmData}
                onChange={(e) => setVmData(e.target.value)}
                className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-100"
              />
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowManualForm(false)}
              className="rounded-lg border border-zinc-700 px-3 py-2 text-xs text-zinc-300"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-bold uppercase text-zinc-950 disabled:opacity-40"
            >
              {saving ? 'Registrando…' : 'Registrar recebimento'}
            </button>
          </div>
        </form>
      )}

      {/* Cards de Totais */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-emerald-500/25 bg-emerald-950/20 p-4 text-center">
          <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
            Entradas no período
          </div>
          <div className="mt-1 text-2xl font-extrabold text-emerald-400">
            {formatBRL(totalRec)}
          </div>
        </div>
        <div
          className={`rounded-xl border p-4 text-center transition-colors ${
            includeExternal && totalDespExterno > 0
              ? 'border-blue-500/40 bg-blue-950/20'
              : 'border-red-500/25 bg-red-950/20'
          }`}
        >
          <div
            className={`text-[11px] font-bold uppercase tracking-wider ${
              includeExternal && totalDespExterno > 0 ? 'text-blue-300' : 'text-red-400'
            }`}
          >
            {includeExternal ? 'Saídas absolutas no período' : 'Saídas no período (caixa)'}
          </div>
          <div className="mt-1 text-2xl font-extrabold text-red-400">
            {formatBRL(totalDesp)}
          </div>
          {totalDespExterno > 0 && (
            <div className="mt-1 text-[11px] font-medium text-blue-300">
              {includeExternal
                ? `Inclui ${formatBRL(totalDespExterno)} pagos por fora`
                : `${formatBRL(totalDespExterno)} pagos por fora (não somados)`}
            </div>
          )}
        </div>
        <div className="rounded-xl border border-zinc-700 bg-zinc-950/70 p-4 text-center">
          <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
            Resultado do período
          </div>
          <div
            className={`mt-1 text-2xl font-extrabold ${
              saldo >= 0 ? 'text-emerald-400' : 'text-red-400'
            }`}
          >
            {formatBRL(saldo)}
          </div>
          {totalDespExterno > 0 && (
            <div className="mt-1 text-[11px] text-zinc-400">
              {includeExternal ? 'Considerando gastos por fora' : 'Apenas fluxo direto do caixa'}
            </div>
          )}
        </div>
      </div>

      {/* Tabela DRE */}
      <div className="overflow-x-auto rounded-xl border border-zinc-800 bg-zinc-950/70">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-zinc-800 bg-zinc-950 text-zinc-400">
            <tr>
              <th className="px-3 py-2.5">Data do caixa</th>
              <th className="px-3 py-2.5">Descrição do Lançamento</th>
              <th className="px-3 py-2.5 text-right">Valor (R$)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800/70">
            {loading ? (
              <tr>
                <td colSpan={3} className="py-10 text-center text-zinc-400">
                  Carregando movimentações…
                </td>
              </tr>
            ) : visibleEntries.length === 0 ? (
              <tr>
                <td colSpan={3} className="py-10 text-center text-zinc-500">
                  Nenhum lançamento financeiro registrado.
                </td>
              </tr>
            ) : (
              visibleEntries.map((e) => {
                const isExternal = Boolean(e.external);
                const canEditPayment = Boolean(e.store && e.rawRecord);
                return (
                  <tr
                    key={e.key}
                    className={
                      isExternal
                        ? 'bg-blue-950/25 hover:bg-blue-950/40'
                        : 'hover:bg-zinc-900/50'
                    }
                  >
                    <td
                      className={`px-3 py-2.5 whitespace-nowrap ${
                        isExternal
                          ? 'border-l-2 border-l-blue-400 text-blue-300/90'
                          : 'text-zinc-400'
                      }`}
                    >
                      {e.date ? formatDate(e.date) : 'Data desconhecida'}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={isExternal ? 'text-blue-100 font-medium' : 'text-zinc-200'}>
                          {e.desc}
                        </span>
                        {isExternal && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-blue-400/40 bg-blue-500/20 px-2 py-0.5 text-[10px] font-bold text-blue-300">
                            Pago por {e.payer}
                          </span>
                        )}
                        {isExternal && !includeExternal && (
                          <span className="text-[10px] text-blue-400/80">
                            (fora da soma)
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-2">
                        <span
                          className={`font-mono font-bold ${
                            e.type === 'receita'
                              ? 'text-emerald-400'
                              : isExternal
                                ? 'text-blue-400'
                                : 'text-red-400'
                          }`}
                        >
                          {e.type === 'receita' ? '+' : '-'} {formatBRL(Math.abs(e.value))}
                        </span>
                        {canEditPayment && (
                          <button
                            type="button"
                            onClick={() => openExternalEdit(e)}
                            title={
                              isExternal
                                ? `Alterar pagador externo (${e.payer})`
                                : 'Marcar como pago fora do caixa'
                            }
                            aria-label={`Alterar origem de pagamento de ${e.desc}`}
                            className={`flex h-6 w-6 items-center justify-center rounded border transition-colors ${
                              isExternal
                                ? 'border-blue-400/40 bg-blue-500/20 text-blue-300 hover:border-blue-300 hover:bg-blue-500/30'
                                : 'border-zinc-800 bg-zinc-900 text-zinc-500 hover:border-blue-500/50 hover:text-blue-300'
                            }`}
                          >
                            <Wallet size={12} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Modal rápido para editar origem de pagamento em itens existentes */}
      {editingEntry && (
        <div
          className="fixed inset-0 z-[95] flex items-center justify-center bg-zinc-950/75 p-4 backdrop-blur-sm"
          onClick={() => setEditingEntry(null)}
        >
          <form
            onSubmit={handleSaveExternalEdit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-zinc-700 bg-zinc-900 p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
              <div>
                <h4 className="font-display text-base font-bold uppercase text-blue-300">
                  Origem do Pagamento
                </h4>
                <p className="mt-0.5 text-xs text-zinc-400 line-clamp-1">
                  {editingEntry.desc} · {formatBRL(Math.abs(editingEntry.value))}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingEntry(null)}
                className="rounded p-1 text-zinc-400 hover:text-white"
              >
                <X size={16} />
              </button>
            </div>

            <ExternalPaymentSelector
              choice={editExtChoice}
              customName={editExtCustom}
              onChangeChoice={setEditExtChoice}
              onChangeCustomName={setEditExtCustom}
            />

            <div className="flex justify-end gap-2 border-t border-zinc-800 pt-3">
              <button
                type="button"
                onClick={() => setEditingEntry(null)}
                className="rounded-lg border border-zinc-700 px-3.5 py-2 text-xs font-semibold text-zinc-300 hover:bg-zinc-800"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingExternal}
                className="rounded-lg bg-blue-500 px-4 py-2 text-xs font-bold uppercase tracking-wider text-zinc-950 hover:bg-blue-400 disabled:opacity-40"
              >
                {savingExternal ? 'Salvando…' : 'Salvar'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
