import {
  guessMimeType,
  migrateFilamentPurchase,
  normalizeMediaKey,
  sanitizeMediaKey,
  withAutomaticDate,
} from './utils.js';

export const CRE_MEDIA_BUCKET = 'cre-media';

export const TABLE_STORES = [
  'configuracoes',
  'filamentos',
  'hist_impressoes',
  'hist_filamentos',
  'hist_fotos',
  'ferramentas_insumos',
  'pedidos',
  'pedidos_v2',
  'pedidos_itens',
  'manutencao',
  'historico_impressao',
  'producao_partes',
  'producao_pedidos',
  'historico_sprints',
  'vendas_manuais',
  'orcamentos_salvos',
];

const FILAMENT_COLUMNS = new Set([
  'id',
  'marca',
  'material',
  'cor',
  'hex',
  'preco_rolo',
  'quantidade_rolos',
  'quantidade_comprada',
  'peso_inicial',
  'status',
  'caminho_foto',
  'data_compra',
  'compra_versao',
  'criado_em',
]);

const SIGNED_URL_TTL_SEC = 3600;
const CACHE_TTL_MS = 50 * 60 * 1000;

export function filamentToRow(record) {
  const dated = withAutomaticDate(migrateFilamentPurchase({ ...record }));
  const extra = {};
  for (const [k, v] of Object.entries(dated)) {
    if (!FILAMENT_COLUMNS.has(k) && k !== 'extra' && k !== 'updated_at') {
      extra[k] = v;
    }
  }
  if (dated.extra && typeof dated.extra === 'object') {
    Object.assign(extra, dated.extra);
  }
  return {
    id: String(dated.id ?? Date.now()),
    marca: String(dated.marca ?? ''),
    material: String(dated.material || 'PLA'),
    cor: String(dated.cor ?? ''),
    hex: dated.hex ? String(dated.hex) : null,
    preco_rolo: Number(dated.preco_rolo) || 0,
    quantidade_rolos: Number.parseInt(dated.quantidade_rolos, 10) || 0,
    quantidade_comprada: Math.max(1, Number.parseInt(dated.quantidade_comprada, 10) || 1),
    peso_inicial: Number(dated.peso_inicial) || 1,
    status: String(dated.status || 'Ativo'),
    caminho_foto: dated.caminho_foto || null,
    data_compra: dated.data_compra || '',
    compra_versao: Number.parseInt(dated.compra_versao, 10) || 1,
    criado_em: dated.criado_em || new Date().toISOString(),
    extra,
    updated_at: new Date().toISOString(),
  };
}

export function rowToFilament(row) {
  if (!row) return null;
  const extra = row.extra && typeof row.extra === 'object' ? row.extra : {};
  const numericId = Number(row.id);
  return {
    ...extra,
    id: Number.isFinite(numericId) && String(numericId) === String(row.id) ? numericId : row.id,
    marca: row.marca ?? '',
    material: row.material || 'PLA',
    cor: row.cor ?? '',
    hex: row.hex || extra.hex || null,
    preco_rolo: Number(row.preco_rolo) || 0,
    quantidade_rolos: Number(row.quantidade_rolos) || 0,
    quantidade_comprada: Number(row.quantidade_comprada) || 1,
    peso_inicial: Number(row.peso_inicial) || 1,
    status: row.status || 'Ativo',
    caminho_foto: row.caminho_foto || null,
    data_compra: row.data_compra || '',
    compra_versao: Number(row.compra_versao) || 1,
    criado_em: row.criado_em || null,
  };
}

function normalizeRecordId(obj, fallbackIndex = 0) {
  if (obj && obj.id !== undefined && obj.id !== null && String(obj.id).trim() !== '') {
    return String(obj.id);
  }
  return `${Date.now()}_${fallbackIndex}_${Math.random().toString(36).slice(2, 7)}`;
}

async function fetchAllPaginated(buildQuery) {
  const PAGE = 1000;
  let from = 0;
  const all = [];
  while (true) {
    const { data, error } = await buildQuery(from, from + PAGE - 1);
    if (error) throw error;
    if (!data || data.length === 0) break;
    all.push(...data);
    if (data.length < PAGE) break;
    from += PAGE;
  }
  return all;
}

export function createCreDb(client) {
  const signedUrlCache = new Map();
  let mediaIndexPromise = null;

  function invalidateMediaIndex() {
    mediaIndexPromise = null;
  }

  function basename(path) {
    const idx = path.lastIndexOf('/');
    return idx === -1 ? path : path.slice(idx + 1);
  }

  async function getMediaIndex() {
    if (!mediaIndexPromise) {
      mediaIndexPromise = listAllMediaPaths()
        .then((paths) => {
          const exact = new Map();
          const lower = new Map();
          const sanitized = new Map();
          const byBase = new Map();
          const bySanitizedBase = new Map();

          for (const key of paths) {
            exact.set(key, key);
            lower.set(key.toLowerCase(), key);
            const san = sanitizeMediaKey(key);
            if (san) sanitized.set(san.toLowerCase(), key);
            const base = basename(key).toLowerCase();
            if (!byBase.has(base)) byBase.set(base, key);
            const sanBase = san ? basename(san).toLowerCase() : base;
            if (!bySanitizedBase.has(sanBase)) bySanitizedBase.set(sanBase, key);
          }
          return { exact, lower, sanitized, byBase, bySanitizedBase };
        })
        .catch(() => null);
    }
    return mediaIndexPromise;
  }

  function matchFromIndex(index, storedPath, subfolder) {
    if (!index) return null;
    const candidates = [];
    const direct = normalizeMediaKey(storedPath);
    const withSub = subfolder ? normalizeMediaKey(storedPath, subfolder) : null;
    if (direct) candidates.push(direct);
    if (withSub && withSub !== direct) candidates.push(withSub);

    for (const c of candidates) {
      if (index.exact.has(c)) return index.exact.get(c);
      if (index.lower.has(c.toLowerCase())) return index.lower.get(c.toLowerCase());
      const san = sanitizeMediaKey(c);
      if (san && index.sanitized.has(san.toLowerCase())) return index.sanitized.get(san.toLowerCase());
    }
    for (const c of candidates) {
      const base = basename(c).toLowerCase();
      if (index.byBase.has(base)) return index.byBase.get(base);
      const san = sanitizeMediaKey(c);
      const sanBase = san ? basename(san).toLowerCase() : base;
      if (index.bySanitizedBase.has(sanBase)) return index.bySanitizedBase.get(sanBase);
    }
    return null;
  }

  async function checkSchema() {
    const [filCheck, recCheck] = await Promise.all([
      client.from('cre_filamentos').select('id').limit(1),
      client.from('cre_records').select('id').limit(1),
    ]);
    const err = filCheck.error || recCheck.error;
    if (!err) return { ready: true, error: null };
    const msg = String(err.message || '');
    const missing =
      err.code === '42P01' ||
      err.code === 'PGRST205' ||
      msg.includes('does not exist') ||
      msg.includes('Could not find the table');
    return {
      ready: false,
      missingTable: missing,
      error: missing
        ? 'As tabelas do CRE ainda não foram aplicadas no Supabase. Execute supabase/migrations/20261202_cre_gerencial.up.sql no SQL Editor.'
        : msg || 'Não foi possível acessar as tabelas do CRE.',
    };
  }

  async function getAll(storeName) {
    if (storeName === 'filamentos') {
      const rows = await fetchAllPaginated((from, to) =>
        client.from('cre_filamentos').select('*').order('id').range(from, to)
      );
      return rows.map(rowToFilament);
    }
    const rows = await fetchAllPaginated((from, to) =>
      client
        .from('cre_records')
        .select('id, data')
        .eq('store', storeName)
        .order('id')
        .range(from, to)
    );
    return rows.map((r) => {
      const data = r.data && typeof r.data === 'object' ? r.data : {};
      return data.id !== undefined ? data : { ...data, id: r.id };
    });
  }

  async function put(storeName, obj) {
    const dated = withAutomaticDate(obj);
    if (storeName === 'filamentos') {
      const row = filamentToRow(dated);
      const { error } = await client.from('cre_filamentos').upsert(row, { onConflict: 'id' });
      if (error) throw error;
      return rowToFilament(row);
    }
    const id = normalizeRecordId(dated);
    const payload = { ...dated, id: dated.id !== undefined ? dated.id : id };
    const { error } = await client
      .from('cre_records')
      .upsert(
        { store: storeName, id, data: payload, updated_at: new Date().toISOString() },
        { onConflict: 'store,id' }
      );
    if (error) throw error;
    return payload;
  }

  async function putMany(storeName, rows) {
    if (!rows || rows.length === 0) return;
    const CHUNK = 200;
    if (storeName === 'filamentos') {
      const mapped = rows.map(filamentToRow);
      for (let i = 0; i < mapped.length; i += CHUNK) {
        const { error } = await client
          .from('cre_filamentos')
          .upsert(mapped.slice(i, i + CHUNK), { onConflict: 'id' });
        if (error) throw error;
      }
      return;
    }
    const now = new Date().toISOString();
    const mapped = rows.map((raw, idx) => {
      const dated = withAutomaticDate(raw);
      const id = normalizeRecordId(dated, idx);
      const data = { ...dated, id: dated.id !== undefined ? dated.id : id };
      return { store: storeName, id, data, updated_at: now };
    });
    for (let i = 0; i < mapped.length; i += CHUNK) {
      const { error } = await client
        .from('cre_records')
        .upsert(mapped.slice(i, i + CHUNK), { onConflict: 'store,id' });
      if (error) throw error;
    }
  }

  async function clearStore(storeName) {
    if (storeName === 'filamentos') {
      const { error } = await client.from('cre_filamentos').delete().neq('id', '');
      if (error) throw error;
      return;
    }
    const { error } = await client.from('cre_records').delete().eq('store', storeName);
    if (error) throw error;
  }

  async function replaceStore(storeName, rows) {
    await clearStore(storeName);
    if (rows && rows.length > 0) {
      await putMany(storeName, rows);
    }
  }

  async function deleteItem(storeName, id) {
    const strId = String(id);
    if (storeName === 'filamentos') {
      const { error } = await client.from('cre_filamentos').delete().eq('id', strId);
      if (error) throw error;
      return;
    }
    const { error } = await client
      .from('cre_records')
      .delete()
      .eq('store', storeName)
      .eq('id', strId);
    if (error) throw error;
  }

  async function deleteMany(storeName, ids) {
    if (!ids || ids.length === 0) return;
    const strIds = ids.map(String);
    if (storeName === 'filamentos') {
      const { error } = await client.from('cre_filamentos').delete().in('id', strIds);
      if (error) throw error;
      return;
    }
    const { error } = await client
      .from('cre_records')
      .delete()
      .eq('store', storeName)
      .in('id', strIds);
    if (error) throw error;
  }

  async function deleteFilament(id) {
    const strId = String(id);
    const histFils = await getAll('hist_filamentos');
    const orphanIds = histFils
      .filter((row) => String(row.filamento_id) === strId)
      .map((row) => String(row.id));
    if (orphanIds.length > 0) {
      await deleteMany('hist_filamentos', orphanIds);
    }
    await deleteItem('filamentos', strId);
  }

  async function setMeta(key, value) {
    await put('_meta', { id: String(key), value });
  }

  async function getMeta(key) {
    const { data, error } = await client
      .from('cre_records')
      .select('data')
      .eq('store', '_meta')
      .eq('id', String(key))
      .maybeSingle();
    if (error || !data) return undefined;
    return data.data?.value;
  }

  async function putMedia(path, blob) {
    const key = sanitizeMediaKey(path);
    if (!key) throw new Error('Caminho de mídia inválido.');
    const contentType =
      blob?.type && blob.type.startsWith('image/') ? blob.type : guessMimeType(key);
    const { error } = await client.storage.from(CRE_MEDIA_BUCKET).upload(key, blob, {
      upsert: true,
      contentType,
      cacheControl: '3600',
    });
    if (error) throw error;
    signedUrlCache.delete(key);
    invalidateMediaIndex();
    return key;
  }

  async function resolveMediaUrl(storedPath, subfolder = '') {
    if (!storedPath) return null;
    const direct = normalizeMediaKey(storedPath);
    if (!direct) return null;

    const index = await getMediaIndex();
    const matchedKey = matchFromIndex(index, storedPath, subfolder);

    const keysToTry = [];
    if (matchedKey) keysToTry.push(matchedKey);
    const withSub = subfolder ? normalizeMediaKey(storedPath, subfolder) : null;
    const directSan = sanitizeMediaKey(storedPath);
    const subSan = subfolder ? sanitizeMediaKey(storedPath, subfolder) : null;
    for (const k of [direct, withSub, directSan, subSan]) {
      if (k && !keysToTry.includes(k)) keysToTry.push(k);
    }

    for (const key of keysToTry) {
      const cached = signedUrlCache.get(key);
      if (cached && cached.expiresAt > Date.now()) {
        return cached.url;
      }
      // Se temos o índice populado do bucket e esta chave não existe nele, evita 404 desnecessário
      if (index && index.exact.size > 0 && !index.exact.has(key)) continue;

      const { data, error } = await client.storage
        .from(CRE_MEDIA_BUCKET)
        .createSignedUrl(key, SIGNED_URL_TTL_SEC);
      if (!error && data?.signedUrl) {
        signedUrlCache.set(key, {
          url: data.signedUrl,
          expiresAt: Date.now() + CACHE_TTL_MS,
        });
        return data.signedUrl;
      }
    }
    return null;
  }

  async function deleteMedia(path) {
    if (!path) return;
    const index = await getMediaIndex();
    const matched = matchFromIndex(index, path, '');
    const keys = [matched, normalizeMediaKey(path), sanitizeMediaKey(path)].filter(
      (k, i, arr) => Boolean(k) && arr.indexOf(k) === i
    );
    if (keys.length === 0) return;
    keys.forEach((k) => signedUrlCache.delete(k));
    invalidateMediaIndex();
    await client.storage.from(CRE_MEDIA_BUCKET).remove(keys);
  }

  async function listAllMediaPaths(prefix = '') {
    const paths = [];
    const LIMIT = 1000;
    let offset = 0;
    while (true) {
      const { data, error } = await client.storage.from(CRE_MEDIA_BUCKET).list(prefix, {
        limit: LIMIT,
        offset,
      });
      if (error || !data || data.length === 0) break;
      for (const entry of data) {
        const fullPath = prefix ? `${prefix}/${entry.name}` : entry.name;
        if (entry.id === null) {
          const nested = await listAllMediaPaths(fullPath);
          paths.push(...nested);
        } else {
          paths.push(fullPath);
        }
      }
      if (data.length < LIMIT) break;
      offset += LIMIT;
    }
    return paths;
  }

  async function downloadMediaBlob(path) {
    const key = normalizeMediaKey(path);
    if (!key) return null;
    const { data, error } = await client.storage.from(CRE_MEDIA_BUCKET).download(key);
    if (error || !data) return null;
    return data;
  }

  return {
    checkSchema,
    getAll,
    put,
    putMany,
    clearStore,
    replaceStore,
    deleteItem,
    deleteMany,
    deleteFilament,
    setMeta,
    getMeta,
    putMedia,
    resolveMediaUrl,
    deleteMedia,
    listAllMediaPaths,
    downloadMediaBlob,
  };
}
