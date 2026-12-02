import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Download,
  FileCode2,
  FolderOpen,
  Trash2,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import { creDb } from '../../lib/cre/db.js';
import {
  cashDate,
  formatBRL,
  formatDuracao,
} from '../../lib/cre/utils.js';
import {
  A1_DEFAULTS,
  calculatePrintPricing,
  PLATAFORMAS_BR,
} from '../../lib/cre/pricing.js';
import { loadHtml2Canvas } from '../../lib/cre/vendor.js';
import { matchBambuFilaments, parseBambuFile } from '../../lib/cre/bambuParser.js';
import CreMediaImage from './CreMediaImage.jsx';

function uid() {
  return `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

const PACKAGING_PRESETS = [
  { label: 'Direta (R$ 1,00)', nome: 'Embalagem Direta', valor: '1.00' },
  { label: 'E-comm Fidget (R$ 2,50)', nome: 'Caixa/Bolha/Etiq.', valor: '2.50' },
  { label: 'E-comm Varinha (R$ 3,50)', nome: 'Caixa/Bolha/Etiq.', valor: '3.50' },
];

export default function CalculadoraTab({ reloadKey }) {
  const [filamentos, setFilamentos] = useState([]);
  const [filRows, setFilRows] = useState([{ key: uid(), filId: '', mod: '50', purga: '0', torre: '0' }]);
  const [extraRows, setExtraRows] = useState([{ key: uid(), nome: 'Embalagem', valor: '1.00' }]);

  const [custoHora, setCustoHora] = useState(A1_DEFAULTS.custoHora.toFixed(2));
  const [horas, setHoras] = useState('1');
  const [mins, setMins] = useState('0');
  const [qty, setQty] = useState('1');
  const [maoDeObra, setMaoDeObra] = useState(A1_DEFAULTS.maoDeObraUnit.toFixed(2));
  const [reservaPct, setReservaPct] = useState(String(A1_DEFAULTS.falhaPct));
  const [plat, setPlat] = useState('Direto');
  const [metodo, setMetodo] = useState('margem');
  const [lucroPct, setLucroPct] = useState(String(A1_DEFAULTS.margemDiretaPct));
  const [manualPrice, setManualPrice] = useState('');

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

  const [bambuInfo, setBambuInfo] = useState(null);
  const [bambuLoading, setBambuLoading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [loggingHistory, setLoggingHistory] = useState(false);

  const captureRef = useRef(null);
  const bambuInputRef = useRef(null);

  useEffect(() => {
    return () => {
      if (bambuInfo?.thumbnailUrl?.startsWith('blob:')) {
        URL.revokeObjectURL(bambuInfo.thumbnailUrl);
      }
    };
  }, [bambuInfo]);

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

        const cfgHora = parseFloat(cfg.calc_custo_hora);
        if (Number.isFinite(cfgHora) && cfgHora > 0) {
          setCustoHora(cfgHora.toFixed(2));
        }
        const cfgRes = parseFloat(cfg.calc_reserva_perdas_pct);
        if (Number.isFinite(cfgRes) && cfgRes > 0) {
          setReservaPct(String(cfgRes));
        }
        const cfgEmb = parseFloat(cfg.calc_embalagem);
        if (Number.isFinite(cfgEmb) && cfgEmb > 0) {
          setExtraRows([{ key: uid(), nome: 'Embalagem', valor: cfgEmb.toFixed(2) }]);
        }
        if (activeFils.length > 0) {
          setFilRows((prev) =>
            prev.map((r, idx) => (idx === 0 && !r.filId ? { ...r, filId: String(activeFils[0].id) } : r))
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
    setTimeout(() => setToast(''), 2800);
  }

  function handlePlatformChange(nextPlat) {
    setPlat(nextPlat);
    // Ajusta margem padrão coerente com o canal se usuário ainda estiver no modo margem sem preço manual
    if (metodo === 'margem' && !manualPrice) {
      if (nextPlat === 'Direto' && lucroPct === String(A1_DEFAULTS.margemMarketplacePct)) {
        setLucroPct(String(A1_DEFAULTS.margemDiretaPct));
      } else if (
        (nextPlat === 'Shopee' || nextPlat === 'Mercado Livre') &&
        lucroPct === String(A1_DEFAULTS.margemDiretaPct)
      ) {
        setLucroPct(String(A1_DEFAULTS.margemMarketplacePct));
      }
    }
  }

  function applyPackagingPreset(preset) {
    setExtraRows((prev) => {
      const idx = prev.findIndex((r) => /emb|caixa|bolha|etiq/i.test(r.nome || ''));
      if (idx > -1) {
        return prev.map((r, i) => (i === idx ? { ...r, nome: preset.nome, valor: preset.valor } : r));
      }
      return [{ key: uid(), nome: preset.nome, valor: preset.valor }, ...prev];
    });
  }

  function computeExtract({
    filRowsInput = filRows,
    horasInput = horas,
    minsInput = mins,
  } = {}) {
    setError('');
    const lucro = parseFloat(lucroPct) || 0;
    const reserva = parseFloat(reservaPct) || 0;
    const manualNum = manualPrice.trim() ? parseFloat(manualPrice.replace(',', '.')) : null;

    if (lucro < 0 || reserva < 0) {
      setError('Os percentuais não podem ser negativos.');
      return;
    }
    if (manualNum != null && (!Number.isFinite(manualNum) || manualNum <= 0)) {
      setError('Informe um preço manual válido maior que zero ou deixe o campo em branco.');
      return;
    }

    let custoMateriaisTotal = 0;
    let pesoTotalGeral = 0;
    const matLines = [];

    for (const r of filRowsInput) {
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
        filId: fil.id,
        modelGrams: pMod,
        purgeGrams: pPurga + pTorre,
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
    const h = parseInt(horasInput, 10) || 0;
    const m = parseInt(minsInput, 10) || 0;
    const copias = Math.max(1, parseInt(qty, 10) || 1);
    const moUnit = parseFloat(maoDeObra) || 0;

    const pricing = calculatePrintPricing({
      materialCostTotal: custoMateriaisTotal,
      hours: h,
      minutes: m,
      hourlyCost: ch,
      failurePct: reserva,
      qty: copias,
      laborUnit: moUnit,
      extrasUnit: custoExtrasUnit,
      platformId: plat,
      method: metodo,
      targetPct: lucro,
      manualUnitPrice: manualNum,
    });

    if (pricing.error) {
      setError(pricing.error);
      return;
    }

    // Comparativo rápido nos 3 principais canais (Direta, Shopee, Mercado Livre)
    const comparison = ['Direto', 'Shopee', 'Mercado Livre'].map((chId) => {
      const targetForChannel =
        manualNum != null
          ? null
          : metodo === 'margem' && chId !== plat
            ? chId === 'Direto'
              ? A1_DEFAULTS.margemDiretaPct
              : A1_DEFAULTS.margemMarketplacePct
            : lucro;
      const comp = calculatePrintPricing({
        materialCostTotal: custoMateriaisTotal,
        hours: h,
        minutes: m,
        hourlyCost: ch,
        failurePct: reserva,
        qty: copias,
        laborUnit: moUnit,
        extrasUnit: custoExtrasUnit,
        platformId: chId,
        method: metodo,
        targetPct: targetForChannel ?? lucro,
        manualUnitPrice: chId === plat ? manualNum : null,
      });
      return { id: chId, ...comp };
    });

    setProductQty(String(copias));
    setResult({
      calculatedAt: new Date(),
      matLines,
      pesoTotalGeral,
      extraLines,
      h,
      m,
      custoHora: ch,
      reservaPct: reserva,
      metodo,
      lucroPct: lucro,
      manualMode: manualNum != null,
      plat,
      comparison,
      ...pricing,
    });
  }

  function handleCalculate() {
    computeExtract();
  }

  async function handleImportBambu(file) {
    if (!file) return;
    setBambuLoading(true);
    setError('');
    try {
      const parsed = await parseBambuFile(file);
      const matched = matchBambuFilaments(parsed.filaments, filamentos);
      const nextFilRows =
        matched.length > 0
          ? matched.map((m) => ({
              key: uid(),
              filId: m.matchedFilamentId || (filamentos[0] ? String(filamentos[0].id) : ''),
              mod: String(m.modelGrams || 0),
              purga: String(m.flushGrams || 0),
              torre: String(m.towerGrams || 0),
            }))
          : filRows;

      const nextH = String(parsed.hours || 0);
      const nextM = String(parsed.minutes || 0);

      setBambuInfo({ ...parsed, matched });
      setFilRows(nextFilRows);
      setHoras(nextH);
      setMins(nextM);
      setProductName(parsed.name || '');

      computeExtract({ filRowsInput: nextFilRows, horasInput: nextH, minsInput: nextM });
      notify(`Bambu importado: ${parsed.name} (${parsed.hours}h ${String(parsed.minutes).padStart(2, '0')}min · ${parsed.totalGrams}g).`);
    } catch (err) {
      setError(err.message || 'Falha ao ler arquivo do Bambu Studio.');
    } finally {
      setBambuLoading(false);
    }
  }

  async function handleLogToHistory() {
    if (!result) return;
    const defaultName = bambuInfo?.name || productName || '';
    const chosenName = window.prompt('Nome da peça/pedido para registrar no Histórico:', defaultName);
    if (!chosenName || !chosenName.trim()) return;

    setLoggingHistory(true);
    setError('');
    try {
      const hId = Date.now();
      await creDb.put('hist_impressoes', {
        id: hId,
        data_impressao: cashDate(),
        nome_peca: chosenName.trim(),
        tempo_impressao: formatDuracao(result.h, result.m),
        status: 'Sucesso',
      });

      const histFils = result.matLines
        .filter((m) => m.filId)
        .map((m, idx) => ({
          id: Date.now() + idx + 1 + Math.floor(Math.random() * 9999),
          hist_id: hId,
          filamento_id: m.filId,
          peso_modelo_g: Number((m.modelGrams || 0).toFixed(2)),
          peso_purga_g: Number((m.purgeGrams || 0).toFixed(2)),
        }));
      if (histFils.length > 0) {
        await creDb.putMany('hist_filamentos', histFils);
      }
      notify(`"${chosenName.trim()}" lançado no Histórico de Impressões!`);
    } catch (err) {
      setError(err.message || 'Erro ao lançar no histórico.');
    } finally {
      setLoggingHistory(false);
    }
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
            Calculadora de Impressão 3D (Bambu Lab A1)
          </h3>
          <p className="text-xs text-zinc-400">
            Fórmula auditável: Produção Pura (Material + A1 + Falha) + Sua MO + Embalagem + Taxas reais BR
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

      {/* Importador rápido do Bambu Studio (.gcode / .gcode.3mf) */}
      <input
        ref={bambuInputRef}
        type="file"
        accept=".gcode,.gco,.3mf"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) handleImportBambu(f);
        }}
        className="hidden"
      />
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          const f = e.dataTransfer.files?.[0];
          if (f) handleImportBambu(f);
        }}
        className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed px-4 py-3 transition-colors ${
          dragOver
            ? 'border-sand-400 bg-sand-400/10'
            : 'border-zinc-700/90 bg-zinc-950/60 hover:border-zinc-600'
        }`}
      >
        <div className="flex min-w-0 items-center gap-3">
          {bambuInfo?.thumbnailUrl ? (
            <img
              src={bambuInfo.thumbnailUrl}
              alt={bambuInfo.name}
              className="h-11 w-11 flex-shrink-0 rounded-lg border border-zinc-700 bg-zinc-900 object-contain"
            />
          ) : (
            <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-sand-400">
              <FileCode2 size={18} />
            </div>
          )}
          <div className="min-w-0">
            {bambuInfo ? (
              <>
                <div className="truncate text-xs font-bold text-sand-300">
                  {bambuInfo.name}
                  {bambuInfo.printer ? ` · ${bambuInfo.printer}` : ''}
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-zinc-400">
                  <span>
                    {bambuInfo.hours}h {String(bambuInfo.minutes).padStart(2, '0')}min ·{' '}
                    <strong className="text-zinc-200">{bambuInfo.totalGrams}g</strong>
                  </span>
                  {bambuInfo.matched?.map((m, idx) => (
                    <span key={idx} className="inline-flex items-center gap-1">
                      {m.hex && (
                        <span
                          className="inline-block h-2.5 w-2.5 rounded-full border border-white/25"
                          style={{ background: m.hex }}
                        />
                      )}
                      {m.material} {m.totalGrams}g
                    </span>
                  ))}
                </div>
              </>
            ) : (
              <>
                <div className="text-xs font-semibold text-zinc-200">
                  Importar arquivo fatiado do Bambu Studio (.gcode ou .gcode.3mf)
                </div>
                <div className="text-[11px] text-zinc-500">
                  Arraste aqui ou clique para preencher tempo da mesa, filamentos e calcular custo e R$/hora
                </div>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={bambuLoading}
            onClick={() => bambuInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-sand-400/50 bg-sand-400/10 px-3 py-1.5 text-xs font-semibold text-sand-300 hover:bg-sand-400/20 disabled:opacity-40"
          >
            <Upload size={13} />
            {bambuLoading ? 'Lendo…' : bambuInfo ? 'Trocar arquivo' : 'Selecionar .gcode / .3mf'}
          </button>
          {bambuInfo && (
            <button
              type="button"
              onClick={() => setBambuInfo(null)}
              title="Limpar arquivo importado"
              className="rounded p-1.5 text-zinc-400 hover:text-white"
            >
              <X size={14} />
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12 items-start">
        {/* Coluna 1: Filamentos da Mesa + Embalagem / Extras */}
        <div className="space-y-4 xl:col-span-4">
          <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-zinc-200">
                Filamentos da Mesa
              </span>
              <span className="text-[11px] text-zinc-500">Total da placa (g)</span>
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
                Embalagem & Extras
              </span>
              <span className="text-[11px] text-zinc-500">Por unidade (sem falha)</span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {PACKAGING_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => applyPackagingPreset(preset)}
                  className="rounded border border-zinc-800 bg-zinc-900 px-2 py-1 text-[10px] font-medium text-zinc-300 hover:border-sand-400 hover:text-sand-300"
                >
                  {preset.label}
                </button>
              ))}
            </div>

            {extraRows.map((row) => (
              <div key={row.key} className="flex items-center gap-2">
                <input
                  type="text"
                  placeholder="Nome (ex.: Caixa/Bolha)"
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
              + Adicionar Custo Extra
            </button>
          </div>
        </div>

        {/* Coluna 2: Parâmetros A1 & Precificação */}
        <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4 space-y-3 xl:col-span-3">
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs text-zinc-300">
              Máquina A1 (R$/h)
              <input
                type="number"
                step="0.01"
                value={custoHora}
                onChange={(e) => setCustoHora(e.target.value)}
                className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-2 text-sm text-zinc-100"
              />
              <span className="mt-0.5 block text-[10px] text-zinc-500">En. 0,12 + Depr. 1,75</span>
            </label>
            <label className="text-xs text-zinc-300">
              Falha / Perda (%)
              <input
                type="number"
                min="0"
                step="0.5"
                value={reservaPct}
                onChange={(e) => setReservaPct(e.target.value)}
                className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-2 text-sm text-zinc-100"
              />
              <span className="mt-0.5 block text-[10px] text-zinc-500">Só Material + A1</span>
            </label>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <label className="text-xs text-zinc-300">
              Horas (mesa)
              <input
                type="number"
                min="0"
                value={horas}
                onChange={(e) => setHoras(e.target.value)}
                className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-2 text-sm text-zinc-100"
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
                className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-2 text-sm text-zinc-100"
              />
            </label>
            <label className="text-xs text-zinc-300">
              Peças / Lote
              <input
                type="number"
                min="1"
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-2 text-sm text-zinc-100"
              />
            </label>
          </div>

          <label className="block text-xs text-zinc-300">
            Sua Mão de Obra (R$/unid.)
            <input
              type="number"
              min="0"
              step="0.05"
              value={maoDeObra}
              onChange={(e) => setMaoDeObra(e.target.value)}
              className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-100"
            />
            <span className="mt-0.5 block text-[10px] text-zinc-500">
              Entra no custo e soma no seu &ldquo;Bolso&rdquo; (Lucro + MO)
            </span>
          </label>

          <label className="block text-xs text-zinc-300">
            Canal de Venda / Taxas BR
            <select
              value={plat}
              onChange={(e) => handlePlatformChange(e.target.value)}
              className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-2 text-xs text-zinc-100"
            >
              {Object.values(PLATAFORMAS_BR).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>

          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs text-zinc-300">
              Método
              <select
                value={metodo}
                onChange={(e) => setMetodo(e.target.value)}
                className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-2 text-xs text-zinc-100"
              >
                <option value="margem">Margem Líq. (%)</option>
                <option value="markup">Markup Custo (%)</option>
              </select>
            </label>
            <label className="text-xs text-zinc-300">
              Percentual (%)
              <input
                type="number"
                min="0"
                step="0.5"
                disabled={Boolean(manualPrice.trim())}
                value={lucroPct}
                onChange={(e) => setLucroPct(e.target.value)}
                className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-2 text-sm text-zinc-100 disabled:opacity-40"
              />
            </label>
          </div>
          <p className="text-[10px] text-zinc-500 leading-snug -mt-1">
            {metodo === 'margem'
              ? 'Margem: % de lucro líquido sobre o preço final de venda (padrão do relatório: ~46% Direta / ~26% Mkt).'
              : 'Markup: % adicionado diretamente sobre o custo total unitário.'}
          </p>

          <label className="block text-xs text-zinc-300">
            Simular Preço Fixo (R$/unid. — opcional)
            <input
              type="number"
              min="0"
              step="0.10"
              placeholder="Automático (deixe vazio)"
              value={manualPrice}
              onChange={(e) => setManualPrice(e.target.value)}
              className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600"
            />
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

        {/* Coluna 3: Extrato Auditável */}
        <div className="xl:col-span-5">
          {!result ? (
            <div className="flex min-h-[380px] flex-col items-center justify-center rounded-xl border border-zinc-800 bg-zinc-950/50 p-8 text-center text-sm text-zinc-500">
              <Zap size={32} className="mb-3 opacity-30" />
              Importe um arquivo do Bambu Studio ou preencha os parâmetros e clique em{' '}
              <strong className="text-zinc-300">Calcular Extrato</strong>.
            </div>
          ) : (
            <div
              ref={captureRef}
              className="rounded-xl border border-zinc-700 bg-zinc-900 p-4 sm:p-5 shadow-xl space-y-3.5"
            >
              <div className="border-b border-zinc-800 pb-2.5 text-center">
                <h4 className="font-display text-base font-bold uppercase text-white">
                  Extrato de Custos & Precificação
                </h4>
                <p className="text-[11px] text-zinc-400">
                  {result.plat} · {result.copias} unid. na mesa ({result.h}h {String(result.m).padStart(2, '0')}min) ·{' '}
                  {result.calculatedAt.toLocaleDateString('pt-BR')}
                </p>
              </div>

              {/* 1. Produção Pura */}
              <div className="space-y-1">
                <div className="text-[10px] font-bold uppercase tracking-widest text-sand-400">
                  1. Produção Pura (Mesa ÷ {result.copias})
                </div>
                {result.matLines.map((m, idx) => (
                  <div key={idx} className="flex justify-between gap-2 border-b border-dashed border-zinc-800 py-1 text-xs">
                    <div>
                      <div className="font-semibold text-zinc-200">{m.label}</div>
                      <div className="text-[10px] text-zinc-500">{m.detalhe}</div>
                    </div>
                    <span className="font-mono font-semibold text-sand-300">{formatBRL(m.custo)}</span>
                  </div>
                ))}
                <div className="flex justify-between pt-1 text-xs text-zinc-300">
                  <span>Máquina + Energia ({result.h}h {result.m}min @ {formatBRL(result.custoHora)}/h)</span>
                  <span className="font-mono text-amber-400">{formatBRL(result.custoOperacionalTotal)}</span>
                </div>
                {result.reservaPct > 0 && (
                  <div className="flex justify-between text-xs text-zinc-400">
                    <span>Falha / Perda ({result.reservaPct}% sobre Material + A1)</span>
                    <span className="font-mono text-zinc-200">{formatBRL(result.custoReservaTotal)}</span>
                  </div>
                )}
                <div className="flex justify-between border-t border-zinc-800/80 pt-1 text-xs font-semibold text-zinc-100">
                  <span>Produção Pura Unitária ({(result.pesoTotalGeral / result.copias).toFixed(1)}g/un)</span>
                  <span className="font-mono">{formatBRL(result.producaoPuraUnit)}</span>
                </div>
              </div>

              {/* 2. MO + Embalagem */}
              <div className="space-y-1 border-t border-zinc-800 pt-2.5 text-xs">
                <div className="text-[10px] font-bold uppercase tracking-widest text-indigo-300">
                  2. Mão de Obra & Embalagem (por unidade)
                </div>
                <div className="flex justify-between text-zinc-300">
                  <span>Sua Mão de Obra (MO)</span>
                  <span className="font-mono">{formatBRL(result.maoDeObraUnit)}</span>
                </div>
                {result.extraLines.map((ex, idx) => (
                  <div key={idx} className="flex justify-between text-zinc-300">
                    <span>{ex.nome}</span>
                    <span className="font-mono">{formatBRL(ex.valor)}</span>
                  </div>
                ))}
                <div className="flex justify-between border-t border-zinc-800/80 pt-1 font-bold text-red-400">
                  <span>Custo Total Unitário</span>
                  <span className="font-mono">{formatBRL(result.custoUnitario)}</span>
                </div>
              </div>

              {/* 3. Resultado do Canal */}
              <div className="space-y-1 rounded-lg border border-zinc-800 bg-zinc-950 p-3 text-xs">
                <div className="flex justify-between text-amber-400">
                  <span>
                    Taxa {result.plat} ({(result.taxaPct * 100).toFixed(0)}%
                    {result.taxaFixa > 0 ? ` + ${formatBRL(result.taxaFixa)}` : ''})
                  </span>
                  <span className="font-mono font-semibold">-{formatBRL(result.valorTaxaUnit)}/un</span>
                </div>
                <div className="flex justify-between text-emerald-400 font-semibold">
                  <span>Lucro Líquido Unitário ({result.margemEfetiva.toFixed(1)}% margem)</span>
                  <span className="font-mono">+{formatBRL(result.valorLucroUnit)}</span>
                </div>
                <div className="flex justify-between text-zinc-400">
                  <span>Markup equivalente sobre o custo</span>
                  <span className="font-mono text-zinc-200">{result.markupEfetivo.toFixed(1)}%</span>
                </div>
              </div>

              {/* Alerta de degrau Shopee R$ 80 / ML R$ 79 */}
              {result.crossedThreshold && result.threshold && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-950/30 px-3 py-2 text-[11px] text-amber-200">
                  <AlertTriangle size={14} className="mt-0.5 flex-shrink-0 text-amber-400" />
                  <span>
                    Preço ≥ {formatBRL(result.threshold)} em <strong>{result.plat}</strong> ativou a faixa de taxa fixa maior ({formatBRL(result.taxaFixa)}). Avalie manter abaixo de {formatBRL(result.threshold - 0.1)} ou vender em kit.
                  </span>
                </div>
              )}

              {/* Preço + Bolso + Retorno/h */}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/30 p-3 text-center sm:col-span-2">
                  <div className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">
                    {result.manualMode ? 'Preço Simulado (Unid.)' : 'Preço Sugerido (Unid.)'}
                  </div>
                  <div className="text-2xl font-extrabold text-emerald-400">
                    {formatBRL(result.precoFinalUnit)}
                  </div>
                  {result.copias > 1 && (
                    <div className="text-[11px] text-zinc-400">
                      Lote ({result.copias}x): <strong className="text-zinc-200">{formatBRL(result.precoFinalTotal)}</strong>
                    </div>
                  )}
                </div>

                <div
                  className="flex flex-col justify-center rounded-xl border border-sand-400/35 bg-sand-400/10 p-3 text-center"
                  title="Bolso (Lucro Líquido + Sua MO) dividido pelas horas de impressão na A1"
                >
                  <div className="text-[10px] font-bold uppercase tracking-wider text-sand-300">
                    Ganho / hora (A1)
                  </div>
                  <div className="text-xl font-extrabold text-sand-300">
                    {formatBRL(result.retornoHora)}/h
                  </div>
                  <div className="text-[10px] text-zinc-300">
                    Bolso: <strong>{formatBRL(result.bolsoUnit)}</strong>/un
                  </div>
                </div>
              </div>

              {/* Comparativo Rápido dos 3 Canais */}
              <div className="rounded-lg border border-zinc-800 bg-zinc-950/80 p-2.5">
                <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                  Comparativo por Canal (Unitário)
                </div>
                <div className="grid grid-cols-3 gap-1.5 text-[11px]">
                  {result.comparison.map((c) => (
                    <div
                      key={c.id}
                      className={`rounded border p-2 ${
                        c.id === result.plat
                          ? 'border-sand-400/50 bg-sand-400/10'
                          : 'border-zinc-800 bg-zinc-900/60'
                      }`}
                    >
                      <div className="font-bold text-zinc-200 truncate">{c.id}</div>
                      {c.error ? (
                        <div className="text-[10px] text-red-400">Margem alta</div>
                      ) : (
                        <>
                          <div className="font-mono text-xs font-extrabold text-emerald-400">
                            {formatBRL(c.precoFinalUnit)}
                          </div>
                          <div className="text-[10px] text-zinc-400">
                            Líq: {formatBRL(c.valorLucroUnit)} ({c.margemEfetiva.toFixed(0)}%)
                          </div>
                          <div className="text-[10px] text-sand-300 font-semibold">
                            {formatBRL(c.retornoHora)}/h
                          </div>
                        </>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap justify-end gap-2" data-capture-ignore="true">
                <button
                  type="button"
                  disabled={loggingHistory}
                  onClick={handleLogToHistory}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-950/40 px-3 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-950/70 disabled:opacity-40"
                >
                  <CheckCircle2 size={14} />
                  {loggingHistory ? 'Lançando…' : 'Lançar no Histórico'}
                </button>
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
                placeholder="Ex.: Estrela 10 Pontas"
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
