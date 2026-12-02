import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Download,
  FolderOpen,
  Plus,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { creDb } from '../../lib/cre/db.js';
import { formatBRL, TAXAS_PLATAFORMA } from '../../lib/cre/utils.js';
import { loadHtml2Canvas } from '../../lib/cre/vendor.js';
import CreMediaImage from './CreMediaImage.jsx';

function uid() {
  return `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export default function CalculadoraTab({ reloadKey }) {
  const [filamentos, setFilamentos] = useState([]);
  const [filRows, setFilRows] = useState([{ key: uid(), filId: '', mod: '50', purga: '0', torre: '0' }]);
  const [extraRows, setExtraRows] = useState([]);

  const [custoHora, setCustoHora] = useState('1.50');
  const [horas, setHoras] = useState('1');
  const [mins, setMins] = useState('0');
  const [qty, setQty] = useState('1');
  const [metodo, setMetodo] = useState('markup');
  const [lucroPct, setLucroPct] = useState('100');
  const [reservaPct, setReservaPct] = useState('0');
  const [plat, setPlat] = useState('Direto');

  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');

  const [galleryCount, setGalleryCount] = useState(0);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [galleryRecords, setGalleryRecords] = useState([]);
  const [viewerRecord, setViewerRecord] = useState(null);
  const [viewerUrl, setViewerUrl] = useState(null);

  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [productName, setProductName] = useState('');
  const [productQty, setProductQty] = useState('1');
  const [capturing, setCapturing] = useState(false);

  const captureRef = useRef(null);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const [configs, allFils, saved] = await Promise.all([
          creDb.getAll('configuracoes'),
          creDb.getAll('filamentos'),
          creDb.getAll('orcamentos_salvos'),
        ]);
        if (!active) return;
        const cfg = configs[0] || {};
        const activeFils = allFils.filter((f) => (f.status || 'Ativo') === 'Ativo');
        setFilamentos(activeFils);
        setGalleryCount(saved.length);

        const defaultHora = parseFloat(cfg.calc_custo_hora) || 1.5;
        const defaultLucro = parseFloat(cfg.calc_lucro_pct) || 100;
        const defaultEmb = parseFloat(cfg.calc_embalagem) || 0;
        const defaultRes = parseFloat(cfg.calc_reserva_perdas_pct) || 0;

        setCustoHora(defaultHora.toFixed(2));
        setLucroPct(String(defaultLucro));
        setReservaPct(String(defaultRes));
        if (activeFils.length > 0) {
          setFilRows((prev) =>
            prev.map((r, idx) => (idx === 0 && !r.filId ? { ...r, filId: String(activeFils[0].id) } : r))
          );
        }
        if (defaultEmb > 0) {
          setExtraRows((prev) =>
            prev.length === 0 ? [{ key: uid(), nome: 'Embalagem', valor: defaultEmb.toFixed(2) }] : prev
          );
        }
      } catch (err) {
        if (active) setError(err.message || 'Erro ao carregar dados da calculadora.');
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [reloadKey]);

  function notify(msg) {
    setToast(msg);
    setTimeout(() => setToast(''), 2500);
  }

  function handleCalculate() {
    setError('');
    const metodoVal = metodo;
    const lucro = parseFloat(lucroPct) || 0;
    const reserva = parseFloat(reservaPct) || 0;

    if (metodoVal === 'margem' && lucro >= 100) {
      setError('A margem de lucro deve ser menor que 100%.');
      return;
    }
    if (lucro < 0 || reserva < 0) {
      setError('Os percentuais não podem ser negativos.');
      return;
    }

    let custoMateriaisTotal = 0;
    let pesoTotalGeral = 0;
    const matLines = [];

    for (const r of filRows) {
      const fil = filamentos.find((f) => String(f.id) === String(r.filId));
      if (!fil) continue;
      const pMod = parseFloat(r.mod) || 0;
      const pPurga = parseFloat(r.purga) || 0;
      const pTorre = parseFloat(r.torre) || 0;
      const pesoIniKg = parseFloat(fil.peso_inicial) || 1.0;
      const precoGrama = (parseFloat(fil.preco_rolo) || 0) / (pesoIniKg * 1000);
      const pesoRow = pMod + pPurga + pTorre;
      const custoRow = pesoRow * precoGrama;

      custoMateriaisTotal += custoRow;
      pesoTotalGeral += pesoRow;
      matLines.push({
        label: `${fil.marca || ''} ${fil.material || ''} (${fil.cor || ''})`.trim(),
        detalhe:
          `Modelo: ${pMod.toFixed(1)}g` +
          (pPurga > 0 ? ` | Purga: ${pPurga.toFixed(1)}g` : '') +
          (pTorre > 0 ? ` | Torre: ${pTorre.toFixed(1)}g` : '') +
          ` (Total: ${pesoRow.toFixed(1)}g)`,
        custo: custoRow,
      });
    }

    let custoExtrasUnit = 0;
    const extraLines = [];
    for (const r of extraRows) {
      const val = parseFloat(r.valor) || 0;
      if (val > 0) {
        custoExtrasUnit += val;
        extraLines.push({ nome: r.nome.trim() || 'Outro Custo', valor: val });
      }
    }

    const ch = parseFloat(custoHora) || 0;
    const h = parseInt(horas, 10) || 0;
    const m = parseInt(mins, 10) || 0;
    const copias = Math.max(1, parseInt(qty, 10) || 1);
    const taxaPlat = TAXAS_PLATAFORMA[plat] || 0;

    const custoOperacional = ch * (h + m / 60);
    const custoImpressaoTotal = custoMateriaisTotal + custoOperacional;
    const custoExtrasPedido = custoExtrasUnit * copias;
    const custoBaseReserva = custoImpressaoTotal + custoExtrasPedido;
    const custoReservaTotal = custoBaseReserva * (reserva / 100);
    const custoTotalGlobal = custoBaseReserva + custoReservaTotal;
    const custoUnitario = custoTotalGlobal / copias;

    const precoSemTaxaUnit =
      metodoVal === 'margem'
        ? custoUnitario / (1 - lucro / 100)
        : custoUnitario * (1 + lucro / 100);
    const valorLucroUnit = precoSemTaxaUnit - custoUnitario;
    const margemEfetiva = precoSemTaxaUnit > 0 ? (valorLucroUnit / precoSemTaxaUnit) * 100 : 0;
    const markupEfetivo = custoUnitario > 0 ? (valorLucroUnit / custoUnitario) * 100 : 0;

    const precoFinalUnit = taxaPlat > 0 ? precoSemTaxaUnit / (1 - taxaPlat) : precoSemTaxaUnit;
    const valorTaxaUnit = precoFinalUnit - precoSemTaxaUnit;
    const precoFinalTotal = precoFinalUnit * copias;

    setProductQty(String(copias));
    setResult({
      calculatedAt: new Date(),
      matLines,
      pesoTotalGeral,
      custoMateriaisTotal,
      extraLines,
      custoExtrasUnit,
      reservaPct: reserva,
      custoReservaTotal,
      h,
      m,
      custoHora: ch,
      custoOperacional,
      custoTotalGlobal,
      custoUnitario,
      copias,
      metodo: metodoVal,
      lucroPct: lucro,
      valorLucroTotal: valorLucroUnit * copias,
      margemEfetiva,
      markupEfetivo,
      plat,
      taxaPlat,
      valorTaxaTotal: valorTaxaUnit * copias,
      precoFinalUnit,
      precoFinalTotal,
    });
  }

  async function handleSaveSnapshot(e) {
    e.preventDefault();
    const nome = productName.trim();
    if (!nome || !captureRef.current) return;
    setCapturing(true);
    setError('');
    try {
      const html2canvas = await loadHtml2Canvas();
      const element = captureRef.current;
      const ignored = [...element.querySelectorAll('[data-capture-ignore]')];
      const prevDisplays = ignored.map((el) => el.style.display);
      ignored.forEach((el) => {
        el.style.display = 'none';
      });
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

      let blob;
      try {
        const canvas = await html2canvas(element, {
          backgroundColor: '#18181b',
          scale: Math.max(2, window.devicePixelRatio || 1),
          logging: false,
          useCORS: true,
        });
        blob = await new Promise((resolve, reject) =>
          canvas.toBlob(
            (b) => (b ? resolve(b) : reject(new Error('Falha ao converter captura para PNG.'))),
            'image/png'
          )
        );
      } finally {
        ignored.forEach((el, i) => {
          el.style.display = prevDisplays[i];
        });
      }

      const id = `orc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const mediaPath = `src_media/orcamentos/${id}.png`;
      await creDb.putMedia(mediaPath, blob);
      await creDb.put('orcamentos_salvos', {
        id,
        nome_produto: nome,
        quantidade: Math.max(1, parseInt(productQty, 10) || 1),
        media_path: mediaPath,
        criado_em: new Date().toISOString(),
      });

      setGalleryCount((c) => c + 1);
      setSaveModalOpen(false);
      setProductName('');
      notify('Orçamento salvo na coleção.');
    } catch (err) {
      setError(err.message || 'Falha ao salvar imagem do orçamento.');
    } finally {
      setCapturing(false);
    }
  }

  async function openGallery() {
    setGalleryOpen(true);
    try {
      const recs = await creDb.getAll('orcamentos_salvos');
      recs.sort((a, b) => String(b.criado_em || '').localeCompare(String(a.criado_em || '')));
      setGalleryRecords(recs);
      setGalleryCount(recs.length);
    } catch (err) {
      setError(err.message || 'Erro ao carregar coleção.');
    }
  }

  async function handleDownloadRecord(rec) {
    const url = await creDb.resolveMediaUrl(rec.media_path);
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.download = `${String(rec.nome_produto || 'orcamento').replace(/[^a-z0-9_-]+/gi, '_')}_${rec.quantidade || 1}un.png`;
    a.click();
  }

  async function handleDeleteRecord(rec) {
    if (!window.confirm(`Excluir o orçamento de "${rec.nome_produto}"?`)) return;
    await creDb.deleteItem('orcamentos_salvos', rec.id);
    if (rec.media_path) await creDb.deleteMedia(rec.media_path).catch(() => {});
    setGalleryRecords((prev) => prev.filter((r) => String(r.id) !== String(rec.id)));
    setGalleryCount((c) => Math.max(0, c - 1));
  }

  async function openViewer(rec) {
    const url = await creDb.resolveMediaUrl(rec.media_path);
    if (!url) return;
    setViewerRecord(rec);
    setViewerUrl(url);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-lg font-bold uppercase tracking-wide text-zinc-100">
            Calculadora de Impressão 3D
          </h3>
          <p className="text-xs text-zinc-400">
            Simulador multi-filamento com custos extras, reserva de perdas e taxa de plataforma
          </p>
        </div>
        <button
          type="button"
          onClick={openGallery}
          className="inline-flex items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-xs font-semibold text-zinc-200 hover:border-sand-400 hover:text-sand-300"
        >
          <FolderOpen size={15} />
          Orçamentos salvos
          {galleryCount > 0 && (
            <span className="rounded-full bg-sand-400/20 px-1.5 py-0.5 text-[10px] font-bold text-sand-300">
              {galleryCount}
            </span>
          )}
        </button>
      </div>

      {error && (
        <p role="alert" className="rounded-lg border border-red-900/60 bg-red-950/40 px-3 py-2 text-xs text-red-300">
          {error}
        </p>
      )}
      {toast && (
        <p role="status" className="rounded-lg border border-emerald-800/60 bg-emerald-950/50 px-3 py-2 text-xs text-emerald-300">
          {toast}
        </p>
      )}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12 items-start">
        {/* Coluna 1: Filamentos + Custos Adicionais */}
        <div className="space-y-4 xl:col-span-4">
          <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-zinc-200">
                Filamentos Utilizados
              </span>
              <span className="text-[11px] text-zinc-500">Gasto em gramas (g)</span>
            </div>

            {filRows.map((row) => (
              <div
                key={row.key}
                className="space-y-2 rounded-lg border border-zinc-800/90 bg-zinc-900/70 p-2.5"
              >
                <select
                  value={row.filId}
                  onChange={(e) =>
                    setFilRows((prev) =>
                      prev.map((r) => (r.key === row.key ? { ...r, filId: e.target.value } : r))
                    )
                  }
                  className="w-full rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-sand-400 focus:outline-none"
                >
                  {filamentos.length === 0 && <option value="">Nenhum filamento ativo</option>}
                  {filamentos.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.marca} {f.material} ({f.cor}) - {formatBRL(f.preco_rolo)}
                    </option>
                  ))}
                </select>
                <div className="grid grid-cols-7 gap-1.5 items-end">
                  <label className="col-span-2 text-[10px] text-zinc-400">
                    Modelo (g)
                    <input
                      type="number"
                      step="0.1"
                      value={row.mod}
                      onChange={(e) =>
                        setFilRows((prev) =>
                          prev.map((r) => (r.key === row.key ? { ...r, mod: e.target.value } : r))
                        )
                      }
                      className="mt-0.5 w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-xs text-zinc-100"
                    />
                  </label>
                  <label className="col-span-2 text-[10px] text-zinc-400">
                    Purga (g)
                    <input
                      type="number"
                      step="0.1"
                      value={row.purga}
                      onChange={(e) =>
                        setFilRows((prev) =>
                          prev.map((r) => (r.key === row.key ? { ...r, purga: e.target.value } : r))
                        )
                      }
                      className="mt-0.5 w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-xs text-zinc-100"
                    />
                  </label>
                  <label className="col-span-2 text-[10px] text-zinc-400">
                    Torre (g)
                    <input
                      type="number"
                      step="0.1"
                      value={row.torre}
                      onChange={(e) =>
                        setFilRows((prev) =>
                          prev.map((r) => (r.key === row.key ? { ...r, torre: e.target.value } : r))
                        )
                      }
                      className="mt-0.5 w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-xs text-zinc-100"
                    />
                  </label>
                  <button
                    type="button"
                    disabled={filRows.length <= 1}
                    onClick={() => setFilRows((prev) => prev.filter((r) => r.key !== row.key))}
                    title="Remover filamento"
                    className="flex h-7 items-center justify-center rounded border border-zinc-800 text-red-400 hover:bg-red-950/40 disabled:opacity-30"
                  >
                    <X size={13} />
                  </button>
                </div>
              </div>
            ))}

            <button
              type="button"
              onClick={() =>
                setFilRows((prev) => [
                  ...prev,
                  { key: uid(), filId: filamentos[0] ? String(filamentos[0].id) : '', mod: '50', purga: '0', torre: '0' },
                ])
              }
              className="w-full rounded-lg border border-dashed border-zinc-700 py-2 text-xs text-zinc-300 hover:border-sand-400 hover:text-sand-300"
            >
              + Adicionar Outro Filamento
            </button>
          </div>

          <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-zinc-200">
                Custos Adicionais
              </span>
              <span className="text-[11px] text-zinc-500">Por unidade</span>
            </div>

            {extraRows.map((row) => (
              <div key={row.key} className="flex items-center gap-2">
                <input
                  type="text"
                  placeholder="Nome (ex.: Embalagem)"
                  value={row.nome}
                  onChange={(e) =>
                    setExtraRows((prev) =>
                      prev.map((r) => (r.key === row.key ? { ...r, nome: e.target.value } : r))
                    )
                  }
                  className="flex-1 rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100"
                />
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="R$"
                  value={row.valor}
                  onChange={(e) =>
                    setExtraRows((prev) =>
                      prev.map((r) => (r.key === row.key ? { ...r, valor: e.target.value } : r))
                    )
                  }
                  className="w-24 rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100"
                />
                <button
                  type="button"
                  onClick={() => setExtraRows((prev) => prev.filter((r) => r.key !== row.key))}
                  className="rounded p-1.5 text-red-400 hover:bg-red-950/40"
                >
                  <X size={14} />
                </button>
              </div>
            ))}

            <button
              type="button"
              onClick={() => setExtraRows((prev) => [...prev, { key: uid(), nome: '', valor: '' }])}
              className="w-full rounded-lg border border-dashed border-zinc-700 py-2 text-xs text-zinc-300 hover:border-sand-400 hover:text-sand-300"
            >
              + Adicionar Custo Adicional
            </button>
          </div>
        </div>

        {/* Coluna 2: Parâmetros */}
        <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4 space-y-3 xl:col-span-3">
          <label className="block text-xs text-zinc-300">
            Custo Operacional / Hora (R$)
            <input
              type="number"
              step="0.01"
              value={custoHora}
              onChange={(e) => setCustoHora(e.target.value)}
              className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-100"
            />
          </label>

          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs text-zinc-300">
              Horas
              <input
                type="number"
                min="0"
                value={horas}
                onChange={(e) => setHoras(e.target.value)}
                className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-100"
              />
            </label>
            <label className="text-xs text-zinc-300">
              Minutos
              <input
                type="number"
                min="0"
                max="59"
                value={mins}
                onChange={(e) => setMins(e.target.value)}
                className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-100"
              />
            </label>
          </div>

          <label className="block text-xs text-zinc-300">
            Quantidade de Cópias
            <input
              type="number"
              min="1"
              value={qty}
              onChange={(e) => setQty(e.target.value)}
              className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-100"
            />
          </label>

          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs text-zinc-300">
              Método
              <select
                value={metodo}
                onChange={(e) => setMetodo(e.target.value)}
                className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-2 text-xs text-zinc-100"
              >
                <option value="markup">Markup (%)</option>
                <option value="margem">Margem (%)</option>
              </select>
            </label>
            <label className="text-xs text-zinc-300">
              Percentual (%)
              <input
                type="number"
                min="0"
                step="0.01"
                value={lucroPct}
                onChange={(e) => setLucroPct(e.target.value)}
                className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-100"
              />
            </label>
          </div>

          <label className="block text-xs text-zinc-300">
            Reserva para perdas/reimpressões (%)
            <input
              type="number"
              min="0"
              step="0.01"
              value={reservaPct}
              onChange={(e) => setReservaPct(e.target.value)}
              className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-100"
            />
          </label>

          <label className="block text-xs text-zinc-300">
            Plataforma de Venda / Taxa
            <select
              value={plat}
              onChange={(e) => setPlat(e.target.value)}
              className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-100"
            >
              {Object.entries(TAXAS_PLATAFORMA).map(([nome, taxa]) => (
                <option key={nome} value={nome}>
                  {nome} ({Math.round(taxa * 100)}%)
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            onClick={handleCalculate}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-sand-400 py-3 text-sm font-bold uppercase tracking-wider text-zinc-950 transition-colors hover:bg-sand-300"
          >
            <Zap size={16} />
            Calcular Extrato
          </button>
        </div>

        {/* Coluna 3: Extrato */}
        <div className="xl:col-span-5">
          {!result ? (
            <div className="flex min-h-[360px] flex-col items-center justify-center rounded-xl border border-zinc-800 bg-zinc-950/50 p-8 text-center text-sm text-zinc-500">
              <Zap size={32} className="mb-3 opacity-30" />
              Preencha os filamentos e parâmetros e clique em <strong className="text-zinc-300">Calcular Extrato</strong>.
            </div>
          ) : (
            <div
              ref={captureRef}
              className="rounded-xl border border-zinc-700 bg-zinc-900 p-5 shadow-xl space-y-4"
            >
              <div className="border-b border-zinc-800 pb-3 text-center">
                <h4 className="font-display text-base font-bold uppercase text-white">
                  Extrato do Orçamento
                </h4>
                <p className="text-[11px] text-zinc-400">
                  {result.calculatedAt.toLocaleDateString('pt-BR')}{' '}
                  {result.calculatedAt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                </p>
              </div>

              <div className="space-y-1.5">
                <div className="text-[10px] font-bold uppercase tracking-widest text-sand-400">
                  Materiais de Impressão
                </div>
                {result.matLines.length === 0 ? (
                  <p className="text-xs text-zinc-500">Nenhum filamento selecionado.</p>
                ) : (
                  result.matLines.map((m, idx) => (
                    <div key={idx} className="flex justify-between gap-2 border-b border-dashed border-zinc-800 py-1 text-xs">
                      <div>
                        <div className="font-semibold text-zinc-200">{m.label}</div>
                        <div className="text-[11px] text-zinc-500">{m.detalhe}</div>
                      </div>
                      <span className="font-mono font-semibold text-sand-300">{formatBRL(m.custo)}</span>
                    </div>
                  ))
                )}
                <div className="flex justify-between pt-1 text-xs text-zinc-400">
                  <span>Peso Total: <strong className="text-zinc-200">{result.pesoTotalGeral.toFixed(1)}g</strong></span>
                  <span>Subtotal: <strong className="text-zinc-200">{formatBRL(result.custoMateriaisTotal)}</strong></span>
                </div>
              </div>

              <div className="space-y-1 border-t border-zinc-800 pt-3">
                <div className="text-[10px] font-bold uppercase tracking-widest text-indigo-300">
                  Custos Adicionais
                </div>
                {result.extraLines.length === 0 ? (
                  <p className="text-xs text-zinc-500">Sem custos adicionais.</p>
                ) : (
                  result.extraLines.map((ex, idx) => (
                    <div key={idx} className="flex justify-between text-xs text-zinc-300">
                      <span>{ex.nome}</span>
                      <span className="font-mono">{formatBRL(ex.valor)}</span>
                    </div>
                  ))
                )}
                {result.reservaPct > 0 && (
                  <div className="flex justify-between text-xs text-zinc-400">
                    <span>Reserva para perdas ({result.reservaPct}%):</span>
                    <span className="font-mono text-zinc-200">{formatBRL(result.custoReservaTotal)}</span>
                  </div>
                )}
              </div>

              <div className="flex justify-between border-t border-zinc-800 pt-3 text-xs">
                <span className="text-zinc-400">
                  Operacional ({result.h > 0 ? `${result.h}h ` : ''}{result.m}min @ {formatBRL(result.custoHora)}/h)
                </span>
                <span className="font-mono font-semibold text-amber-400">
                  {formatBRL(result.custoOperacional)}
                </span>
              </div>

              <div className="space-y-1 rounded-lg border border-zinc-800 bg-zinc-950 p-3 text-xs">
                <div className="flex justify-between">
                  <span className="text-zinc-400">Custo de Produção Total:</span>
                  <span className="font-semibold text-zinc-100">{formatBRL(result.custoTotalGlobal)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-red-400">Custo Unitário:</span>
                  <span className="font-semibold text-red-400">{formatBRL(result.custoUnitario)}</span>
                </div>
                {result.copias > 1 && (
                  <div className="flex justify-between">
                    <span className="text-zinc-400">Quantidade:</span>
                    <span className="font-semibold text-zinc-100">{result.copias} unid.</span>
                  </div>
                )}
                <div className="flex justify-between text-emerald-400">
                  <span>Lucro ({result.metodo === 'margem' ? 'Margem' : 'Markup'} {result.lucroPct.toFixed(1)}%):</span>
                  <span className="font-semibold">{formatBRL(result.valorLucroTotal)}</span>
                </div>
                <div className="flex justify-between text-zinc-400">
                  <span>Margem efetiva / Markup efetivo:</span>
                  <span className="text-zinc-200">
                    {result.margemEfetiva.toFixed(1)}% / {result.markupEfetivo.toFixed(1)}%
                  </span>
                </div>
                <div className="flex justify-between text-amber-400">
                  <span>Taxa {result.plat} ({Math.round(result.taxaPlat * 100)}%):</span>
                  <span className="font-semibold">{formatBRL(result.valorTaxaTotal)}</span>
                </div>
              </div>

              <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/30 p-4 text-center">
                <div className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">
                  Preço Sugerido de Venda
                </div>
                <div className="text-3xl font-extrabold text-emerald-400">
                  {formatBRL(result.precoFinalTotal)}
                </div>
                <div className="text-xs text-zinc-400 mt-0.5">
                  Unitário: {formatBRL(result.precoFinalUnit)}
                </div>
              </div>

              <div className="flex justify-end" data-capture-ignore="true">
                <button
                  type="button"
                  onClick={() => setSaveModalOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs font-semibold text-zinc-200 hover:border-sand-400 hover:text-sand-300"
                >
                  <Camera size={14} />
                  Salvar recorte
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Modal Salvar Recorte */}
      {saveModalOpen && (
        <div
          className="fixed inset-0 z-[95] flex items-center justify-center bg-zinc-950/75 p-4 backdrop-blur-sm"
          onClick={() => setSaveModalOpen(false)}
        >
          <form
            onSubmit={handleSaveSnapshot}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl border border-zinc-700 bg-zinc-900 p-5 shadow-2xl space-y-3"
          >
            <div className="flex items-center justify-between border-b border-zinc-800 pb-2.5">
              <h4 className="font-display text-sm font-bold uppercase text-sand-300">
                Salvar recorte do orçamento
              </h4>
              <button type="button" onClick={() => setSaveModalOpen(false)} className="text-zinc-400 hover:text-white">
                <X size={16} />
              </button>
            </div>
            <label className="block text-xs text-zinc-300">
              Nome do produto
              <input
                required
                autoFocus
                maxLength={100}
                value={productName}
                onChange={(e) => setProductName(e.target.value)}
                placeholder="Ex.: Vaso espiral"
                className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"
              />
            </label>
            <label className="block text-xs text-zinc-300">
              Quantidade
              <input
                type="number"
                min="1"
                value={productQty}
                onChange={(e) => setProductQty(e.target.value)}
                className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"
              />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSaveModalOpen(false)}
                className="rounded-lg border border-zinc-700 px-3 py-2 text-xs text-zinc-300"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={capturing}
                className="inline-flex items-center gap-1.5 rounded-lg bg-sand-400 px-4 py-2 text-xs font-bold uppercase text-zinc-950 disabled:opacity-40"
              >
                <Camera size={14} />
                {capturing ? 'Salvando…' : 'Salvar foto'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Galeria de Orçamentos Salvos */}
      {galleryOpen && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-zinc-950/75 p-4 backdrop-blur-sm"
          onClick={() => setGalleryOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[85vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-zinc-700 bg-zinc-900 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-4">
              <div>
                <h4 className="font-display text-base font-bold uppercase text-sand-300">
                  Coleção de orçamentos
                </h4>
                <p className="text-xs text-zinc-400">{galleryRecords.length} recorte(s) salvo(s)</p>
              </div>
              <button type="button" onClick={() => setGalleryOpen(false)} className="text-zinc-400 hover:text-white">
                <X size={18} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5">
              {galleryRecords.length === 0 ? (
                <p className="py-12 text-center text-sm text-zinc-500">
                  Nenhum orçamento salvo ainda. Calcule um extrato e clique em &ldquo;Salvar recorte&rdquo;.
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {galleryRecords.map((rec) => (
                    <article
                      key={rec.id}
                      className="flex flex-col overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950"
                    >
                      <button
                        type="button"
                        onClick={() => openViewer(rec)}
                        className="aspect-[4/3] w-full overflow-hidden bg-zinc-900 text-left"
                        title="Clique para ampliar"
                      >
                        <CreMediaImage
                          path={rec.media_path}
                          alt={rec.nome_produto}
                          className="h-full w-full object-contain"
                        />
                      </button>
                      <div className="flex items-center justify-between gap-2 p-3">
                        <div className="min-w-0">
                          <div className="truncate text-xs font-semibold text-zinc-100">
                            {rec.nome_produto || 'Sem nome'}
                          </div>
                          <div className="text-[11px] text-zinc-500">
                            {Number(rec.quantidade) || 1} unid. ·{' '}
                            {rec.criado_em ? new Date(rec.criado_em).toLocaleDateString('pt-BR') : '—'}
                          </div>
                        </div>
                        <div className="flex gap-1">
                          <button
                            type="button"
                            onClick={() => handleDownloadRecord(rec)}
                            title="Baixar PNG"
                            className="rounded border border-zinc-800 p-1.5 text-zinc-300 hover:border-sand-400 hover:text-sand-300"
                          >
                            <Download size={13} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteRecord(rec)}
                            title="Excluir"
                            className="rounded border border-zinc-800 p-1.5 text-red-400 hover:border-red-500/60"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Visualizador ampliado */}
      {viewerRecord && viewerUrl && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm"
          onClick={() => {
            setViewerRecord(null);
            setViewerUrl(null);
          }}
        >
          <img
            src={viewerUrl}
            alt={viewerRecord.nome_produto}
            className="max-h-[90vh] max-w-[92vw] rounded-xl border border-zinc-700 shadow-2xl"
          />
        </div>
      )}
    </div>
  );
}
