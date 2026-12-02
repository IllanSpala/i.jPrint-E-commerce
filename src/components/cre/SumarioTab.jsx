import { useEffect, useMemo, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { creDb } from '../../lib/cre/db.js';
import {
  cashDate,
  financialDate,
  formatBRL,
  formatDate,
  migrateFilamentPurchase,
  validCashDate,
} from '../../lib/cre/utils.js';

export default function SumarioTab({ reloadKey }) {
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [category, setCategory] = useState('all');
  const [dateOrder, setDateOrder] = useState('desc');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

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
          list.push({
            key: `fil-${f.id}`,
            date: f.data_pagamento || f.data_compra || null,
            desc: `Filamento: ${f.marca} ${f.material} (${f.cor}) x${qtd}`,
            value: -(Number(f.preco_rolo) * qtd),
            type: 'despesa',
            category: 'filamentos',
          });
        }
      }

      for (const a of almox) {
        if (Number(a.ultimo_valor)) {
          const qtdRaw = parseInt(a.quantidade, 10);
          const qtdLabel = Number.isNaN(qtdRaw) ? '' : ` x${qtdRaw}`;
          list.push({
            key: `almox-${a.id}`,
            date: financialDate(a, ['data_pagamento', 'data_compra', 'data', 'data_registro']),
            desc: `Insumo/Ferramenta: ${a.nome}${qtdLabel}`,
            value: -Number(a.ultimo_valor),
            type: 'despesa',
            category: 'insumos',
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

  const { visibleEntries, totalRec, totalDesp, saldo } = useMemo(() => {
    const byCat = entries.filter((e) => category === 'all' || e.category === category);
    const pending = byCat
      .filter((e) => !e.date && !startDate && !endDate)
      .sort((a, b) => a.desc.localeCompare(b.desc, 'pt-BR', { sensitivity: 'base' }));
    const dated = byCat.filter(
      (e) => e.date && (!startDate || e.date >= startDate) && (!endDate || e.date <= endDate)
    );
    const dir = dateOrder === 'asc' ? 1 : -1;
    dated.sort((a, b) => a.date.localeCompare(b.date) * dir);

    const visible = [...dated, ...pending];
    const rec = visible
      .filter((e) => e.type === 'receita')
      .reduce((sum, e) => sum + e.value, 0);
    const desp = visible
      .filter((e) => e.type === 'despesa')
      .reduce((sum, e) => sum + Math.abs(e.value), 0);

    return { visibleEntries: visible, totalRec: rec, totalDesp: desp, saldo: rec - desp };
  }, [entries, category, dateOrder, startDate, endDate]);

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
        <div className="rounded-xl border border-red-500/25 bg-red-950/20 p-4 text-center">
          <div className="text-[11px] font-bold uppercase tracking-wider text-red-400">
            Saídas no período
          </div>
          <div className="mt-1 text-2xl font-extrabold text-red-400">
            {formatBRL(totalDesp)}
          </div>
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
              visibleEntries.map((e) => (
                <tr key={e.key} className="hover:bg-zinc-900/50">
                  <td className="px-3 py-2.5 text-zinc-400 whitespace-nowrap">
                    {e.date ? formatDate(e.date) : 'Data desconhecida'}
                  </td>
                  <td className="px-3 py-2.5 text-zinc-200">{e.desc}</td>
                  <td
                    className={`px-3 py-2.5 text-right font-mono font-bold whitespace-nowrap ${
                      e.type === 'receita' ? 'text-emerald-400' : 'text-red-400'
                    }`}
                  >
                    {e.type === 'receita' ? '+' : '-'} {formatBRL(Math.abs(e.value))}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
