export const TAXAS_PLATAFORMA = {
  Shopee: 0.18,
  'Mercado Livre': 0.15,
  OLX: 0.1,
  Direto: 0.0,
};

export function formatBRL(val) {
  if (val == null || Number.isNaN(Number(val))) return 'R$ 0,00';
  return 'R$ ' + Number(val).toFixed(2).replace('.', ',');
}

export function formatDate(dateStr) {
  if (!dateStr) return '—';
  const str = String(dateStr);
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(str)) return str;
  const isoMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) return `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`;
  return str;
}

export function dateTimestamp(value) {
  if (!value) return 0;
  const str = String(value).trim();
  const br = str.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (br) return new Date(Number(br[3]), Number(br[2]) - 1, Number(br[1])).getTime();
  const parsed = Date.parse(str);
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function formatWeight(val) {
  const num = Number(val);
  if (val == null || Number.isNaN(num) || num === 0) return '—';
  return `${num.toFixed(1)} g`;
}

export function cashDate(value = new Date()) {
  const str = String(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  const br = str.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (br) return `${br[3]}-${br[2]}-${br[1]}`;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function validCashDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return false;
  const d = new Date(`${value}T12:00:00`);
  return !Number.isNaN(d.getTime()) && cashDate(d) === value && value <= cashDate();
}

export function withAutomaticDate(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj) || obj.criado_em) return obj;
  const copy = { ...obj };
  const numericId = Number(copy.id);
  const minTimestamp = Date.UTC(2000, 0, 1);
  const maxTimestamp = Date.now() + 366 * 24 * 60 * 60 * 1000;
  copy.criado_em =
    Number.isFinite(numericId) && numericId >= minTimestamp && numericId <= maxTimestamp
      ? new Date(numericId).toISOString()
      : new Date().toISOString();
  return copy;
}

export function migrateFilamentPurchase(record) {
  if (!record || Number(record.compra_versao) >= 1) return record;
  const id = Number(record.id);
  const datedId =
    Number.isFinite(id) && id >= Date.UTC(2000, 0, 1) && id <= Date.now() + 86400000;
  const quantity = Number.parseInt(record.quantidade_comprada ?? record.quantidade_rolos, 10);
  return {
    ...record,
    quantidade_comprada: Math.max(1, Number.isFinite(quantity) ? quantity : 1),
    data_compra:
      record.data_pagamento ||
      record.data_compra ||
      record.data_registro ||
      (datedId ? new Date(id).toISOString() : ''),
    compra_versao: 1,
  };
}

export function isAccountItem(item) {
  if (item?.e_conta != null) return [true, 1, '1', 'true'].includes(item.e_conta);
  return ['conta', 'contas', 'contas mensais'].includes(
    String(item?.categoria || '').trim().toLowerCase()
  );
}

export const EXTERNAL_PAYER_PRESETS = ['Illan', 'Jheimmys'];

export function isExternalPayment(item) {
  if (!item || typeof item !== 'object') return false;
  const flag = item.pago_fora_caixa;
  if (flag !== undefined && flag !== null && flag !== '') {
    if (typeof flag === 'boolean') return flag;
    if (typeof flag === 'number') return flag === 1;
    const normalized = String(flag).trim().toLowerCase();
    if (normalized === 'true' || normalized === '1') return true;
    if (normalized === 'false' || normalized === '0') return false;
  }
  return Boolean(String(item.pago_por || '').trim());
}

export function getExternalPayer(item) {
  if (!isExternalPayment(item)) return '';
  const raw = String(item?.pago_por || '').trim();
  return raw || 'Externo';
}

export function parseExternalPaymentForm(item) {
  if (!isExternalPayment(item)) {
    return { externalChoice: '', externalCustom: '' };
  }
  const payer = String(item?.pago_por || '').trim();
  const preset = EXTERNAL_PAYER_PRESETS.find(
    (name) => name.toLowerCase() === payer.toLowerCase()
  );
  if (preset) {
    return { externalChoice: preset, externalCustom: '' };
  }
  return { externalChoice: 'Outro', externalCustom: payer };
}

export function resolveExternalPayment(externalChoice, externalCustom = '') {
  if (!externalChoice) {
    return { pago_fora_caixa: false, pago_por: '' };
  }
  if (externalChoice === 'Outro') {
    const custom = String(externalCustom || '').trim();
    return { pago_fora_caixa: Boolean(custom), pago_por: custom };
  }
  return { pago_fora_caixa: true, pago_por: String(externalChoice).trim() };
}

export function summarizeCashEntries(entries, { includeExternal = false } = {}) {
  let totalRec = 0;
  let totalDespCaixa = 0;
  let totalDespExterno = 0;

  for (const e of entries) {
    if (e.type === 'receita') {
      totalRec += e.value;
    } else if (e.type === 'despesa') {
      const absVal = Math.abs(e.value);
      if (e.external) {
        totalDespExterno += absVal;
      } else {
        totalDespCaixa += absVal;
      }
    }
  }

  const totalDesp = includeExternal
    ? totalDespCaixa + totalDespExterno
    : totalDespCaixa;

  return {
    totalRec,
    totalDesp,
    totalDespCaixa,
    totalDespExterno,
    saldo: totalRec - totalDesp,
  };
}

export function normalizePedidoStatus(st) {
  const s = (st || '').trim().toUpperCase();
  if (s === 'FINALIZADO') return 'FINALIZADO';
  if (s === 'A FAZER' || s === 'AGUARDANDO' || s === 'NÃO IMPRESSO' || s === 'A MODELAR' || !s) {
    return 'A MODELAR';
  }
  if (s === 'IMPRIMINDO' || s === 'A IMPRIMIR') return 'A IMPRIMIR';
  if (
    s === 'EM PRODUÇÃO' ||
    s === 'IMPRESSO EM PRODUÇÃO' ||
    s === 'IMPRESSO' ||
    s === 'PINTANDO' ||
    s === 'IMPRESSO/PINTANDO'
  ) {
    return 'IMPRESSO/PINTANDO';
  }
  if (
    s === 'ENCAMINHADO' ||
    s === 'ENTREGUE' ||
    s === 'CONCLUÍDO' ||
    s === 'CONCLUIDO' ||
    s === 'ENVIANDO/CONCLUIDO' ||
    s === 'ENVIADO/FINALIZADO'
  ) {
    return 'CONCLUIDO';
  }
  return 'A MODELAR';
}

export function parsePeso(val) {
  if (val === null || val === undefined) return 0;
  return parseFloat(String(val).replace(',', '.')) || 0;
}

export function parseDuracao(val) {
  if (!val) return { h: 1, m: 0 };
  const str = String(val).trim();
  if (str.includes(':')) {
    const parts = str.split(':');
    const h = parseInt(parts[0], 10);
    const m = parseInt(parts[1], 10);
    return {
      h: Number.isNaN(h) ? 1 : Math.max(0, h),
      m: Number.isNaN(m) ? 0 : Math.max(0, Math.min(59, m)),
    };
  }
  const num = parseFloat(str.replace(',', '.'));
  if (!Number.isNaN(num)) {
    const h = Math.floor(num);
    const m = Math.round((num - h) * 60);
    return { h: Math.max(0, h), m: Math.max(0, Math.min(59, m)) };
  }
  return { h: 1, m: 0 };
}

export function formatDuracao(hVal, mVal) {
  let hours = parseInt(hVal, 10);
  let mins = parseInt(mVal, 10);
  if (Number.isNaN(hours)) hours = 0;
  if (Number.isNaN(mins)) mins = 0;
  if (mins >= 60) {
    hours += Math.floor(mins / 60);
    mins = mins % 60;
  }
  if (hours < 0) hours = 0;
  if (mins < 0) mins = 0;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

export function getCanonicalColor(colorStr) {
  if (!colorStr) return { name: 'Outros', hex: '#64748b' };
  const raw = String(colorStr).trim();
  const c = raw.toLowerCase();

  if (c.includes('cinza') || c.includes('grafite') || c.includes('gray') || c.includes('grey')) {
    return { name: 'Cinza / Grafite', hex: '#6e7681' };
  }
  if (c.includes('preto') || c.includes('black')) return { name: 'Preto', hex: '#374151' };
  if (c.includes('branco') || c.includes('white')) return { name: 'Branco', hex: '#e2e8f0' };
  if (c.includes('vermelho') || c.includes('red') || c.includes('carmim')) return { name: 'Vermelho', hex: '#ef4444' };
  if (c.includes('azul') || c.includes('blue')) return { name: 'Azul', hex: '#3b82f6' };
  if (c.includes('amarelo') || c.includes('yellow')) return { name: 'Amarelo', hex: '#eab308' };
  if (c.includes('verde') || c.includes('green')) return { name: 'Verde', hex: '#22c55e' };
  if (c.includes('laranja') || c.includes('orange')) return { name: 'Laranja', hex: '#f97316' };
  if (c.includes('roxo') || c.includes('purple') || c.includes('violeta')) return { name: 'Roxo', hex: '#a855f7' };
  if (c.includes('rosa') || c.includes('pink')) return { name: 'Rosa', hex: '#ec4899' };
  if (c.includes('marrom') || c.includes('brown')) return { name: 'Marrom', hex: '#854d0e' };
  if (c.includes('dourado') || c.includes('ouro') || c.includes('gold')) return { name: 'Dourado', hex: '#d97706' };
  if (c.includes('prata') || c.includes('silver')) return { name: 'Prata', hex: '#94a3b8' };
  if (c.includes('transparente') || c.includes('natural') || c.includes('clear')) {
    return { name: 'Transparente / Natural', hex: '#38bdf8' };
  }

  return { name: raw.charAt(0).toUpperCase() + raw.slice(1), hex: '#64748b' };
}

export function financialDate(record, preferredFields = []) {
  const fields = [...preferredFields, 'criado_em', 'created_at', 'added_at'];
  for (const field of fields) {
    if (record?.[field]) return record[field];
  }
  const numericId = Number(record?.id);
  if (Number.isFinite(numericId) && numericId >= Date.UTC(2000, 0, 1)) {
    return new Date(numericId).toISOString();
  }
  return null;
}

export function normalizeMediaKey(storedPath, subfolder = '') {
  if (!storedPath) return null;
  let cleaned = String(storedPath).trim().replace(/\\/g, '/');
  // Se vier caminho absoluto legado contendo src_media/, extrai a parte relativa
  const srcMediaIdx = cleaned.toLowerCase().lastIndexOf('src_media/');
  if (srcMediaIdx !== -1) {
    cleaned = cleaned.slice(srcMediaIdx + 'src_media/'.length);
  }
  cleaned = cleaned.replace(/^\/+/, '');
  if (!cleaned) return null;
  if (subfolder && !cleaned.includes('/')) {
    return `${subfolder.replace(/^\/+|\/+$/g, '')}/${cleaned}`;
  }
  return cleaned;
}

export function sanitizeMediaKey(storedPath, subfolder = '') {
  const normalized = normalizeMediaKey(storedPath, subfolder);
  if (!normalized) return null;
  const parts = normalized
    .split('/')
    .filter((seg) => seg && seg !== '.' && seg !== '..')
    .map((seg) =>
      seg
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z0-9._-]+/g, '_')
        .replace(/_+/g, '_')
        .replace(/_+\./g, '.')
        .replace(/^_+|_+$/g, '') || 'arquivo'
    );
  return parts.length ? parts.join('/') : null;
}

export function guessMimeType(path) {
  const lower = String(path || '').toLowerCase();
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg') || lower.endsWith('.jfif') || lower.endsWith('.jpe')) {
    return 'image/jpeg';
  }
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.bmp')) return 'image/bmp';
  if (lower.endsWith('.avif')) return 'image/avif';
  return 'image/jpeg';
}

export function compressImage(file, maxWidth = 800, quality = 0.8) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = (event) => {
      const img = new Image();
      img.src = event.target.result;
      img.onload = () => {
        let { width, height } = img;
        if (width > maxWidth) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob(
          (blob) => (blob ? resolve(blob) : reject(new Error('Falha ao converter imagem para WebP.'))),
          'image/webp',
          quality
        );
      };
      img.onerror = (err) => reject(err);
    };
    reader.onerror = (err) => reject(err);
  });
}
