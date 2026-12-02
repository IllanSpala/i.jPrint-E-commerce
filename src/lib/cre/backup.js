import { creDb, TABLE_STORES } from './db.js';
import { guessMimeType, normalizeMediaKey } from './utils.js';
import { loadJSZip, loadSqlJs } from './vendor.js';

export async function importCreBackup(file, onProgress = () => {}, db = creDb) {
  onProgress(2, 'Carregando bibliotecas de backup…');
  const [JSZip, SQL] = await Promise.all([loadJSZip(), loadSqlJs()]);

  onProgress(8, 'Descompactando arquivo .zip…');
  const zip = await JSZip.loadAsync(file);

  const dbEntry = zip.file('print_manager_v2.db');
  if (!dbEntry) {
    throw new Error(
      'Backup inválido: "print_manager_v2.db" não foi encontrado dentro do arquivo .zip.'
    );
  }

  onProgress(15, 'Lendo banco SQLite…');
  const dbBuffer = await dbEntry.async('arraybuffer');
  const sqlDb = new SQL.Database(new Uint8Array(dbBuffer));

  const tableResult = sqlDb.exec(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"
  );
  const tableNames = tableResult.length > 0 ? tableResult[0].values.map((r) => r[0]) : [];

  let tablesProcessed = 0;
  const extracted = new Map();

  for (const tableName of tableNames) {
    const pct = 18 + Math.round((tablesProcessed / Math.max(tableNames.length, 1)) * 32);
    onProgress(pct, `Enviando tabela: ${tableName}…`);
    try {
      const result = sqlDb.exec(`SELECT * FROM "${tableName}"`);
      const rows =
        result.length > 0
          ? result[0].values.map((row) => {
              const obj = {};
              result[0].columns.forEach((col, i) => {
                obj[col] = row[i];
              });
              return obj;
            })
          : [];
      extracted.set(tableName, rows);
      if (TABLE_STORES.includes(tableName)) {
        await db.replaceStore(tableName, rows);
      }
    } catch (err) {
      console.warn(`[cre-backup] Pulando tabela "${tableName}":`, err.message);
    }
    tablesProcessed++;
  }

  sqlDb.close();

  // Migração automática de pedidos legados ('pedidos' -> 'pedidos_v2' + 'pedidos_itens')
  try {
    const p2 = [...(extracted.get('pedidos_v2') || (await db.getAll('pedidos_v2')))];
    const p1 = extracted.get('pedidos') || [];
    const pItens = [...(extracted.get('pedidos_itens') || (await db.getAll('pedidos_itens')))];
    const existingIds = new Set(p2.map((x) => String(x.id)));
    let migrated = 0;

    for (const oldP of p1) {
      if (!existingIds.has(String(oldP.id))) {
        const newEntry = {
          id: oldP.id || Date.now() + Math.floor(Math.random() * 1000),
          nome_cliente: oldP.nome_cliente || oldP.cliente || 'Cliente Desconhecido',
          data_entrega: oldP.data_entrega || oldP.data || '',
          valor_cobrado: parseFloat(oldP.valor_cobrado || oldP.valor || 0),
          status: (oldP.status || 'A MODELAR').toUpperCase(),
          plataforma_venda: oldP.plataforma_venda || 'Direto',
        };
        p2.push(newEntry);
        existingIds.add(String(newEntry.id));
        migrated++;

        if (oldP.peca || oldP.nome_peca) {
          pItens.push({
            id: Date.now() + Math.floor(Math.random() * 10000),
            pedido_id: newEntry.id,
            tipo: 'avulso',
            nome_avulso: oldP.peca || oldP.nome_peca,
            custo_est: 0,
          });
        }
      }
    }

    if (migrated > 0) {
      await db.replaceStore('pedidos_v2', p2);
      await db.replaceStore('pedidos_itens', pItens);
    }
  } catch (migErr) {
    console.warn('[cre-backup] Aviso na migração de pedidos legados:', migErr.message);
  }

  // Upload das mídias com concorrência controlada (4 por vez)
  const mediaFiles = Object.keys(zip.files).filter(
    (path) => path.startsWith('src_media/') && !zip.files[path].dir
  );
  const totalMedia = mediaFiles.length;
  let mediaProcessed = 0;
  let mediaFailed = 0;

  onProgress(55, `Enviando ${totalMedia} imagem(ns) para a nuvem…`);

  const CONCURRENCY = 4;
  let cursor = 0;

  async function worker() {
    while (cursor < mediaFiles.length) {
      const path = mediaFiles[cursor++];
      try {
        const rawBytes = await zip.file(path).async('uint8array');
        const mime = guessMimeType(path);
        const blob = new Blob([rawBytes], { type: mime });
        await db.putMedia(path, blob);
      } catch (err) {
        mediaFailed++;
        console.warn(`[cre-backup] Falha ao subir mídia "${path}":`, err.message);
      }
      mediaProcessed++;
      const pct = 55 + Math.round((mediaProcessed / Math.max(totalMedia, 1)) * 40);
      onProgress(pct, `Enviando imagem ${mediaProcessed}/${totalMedia}…`);
    }
  }

  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, Math.max(totalMedia, 1)) }, worker));

  onProgress(97, 'Salvando metadados…');
  await db.setMeta('data_loaded', true);
  await db.setMeta('loaded_at', new Date().toISOString());
  await db.setMeta('backup_name', file.name);

  onProgress(100, 'Importação concluída!');
  return {
    tables: tablesProcessed,
    media: mediaProcessed - mediaFailed,
    mediaFailed,
  };
}

export async function exportCreBackup(onProgress = () => {}, db = creDb) {
  onProgress(5, 'Carregando gerador de backup…');
  const [JSZip, SQL] = await Promise.all([loadJSZip(), loadSqlJs()]);

  const sqlDb = new SQL.Database();
  let processed = 0;

  for (const store of TABLE_STORES) {
    const pct = 10 + Math.round((processed / TABLE_STORES.length) * 45);
    onProgress(pct, `Exportando tabela: ${store}…`);
    const items = await db.getAll(store);

    if (items.length > 0) {
      const keys = new Set();
      items.forEach((item) => Object.keys(item).forEach((k) => keys.add(k)));
      const colDefs = Array.from(keys)
        .map((k) => (k === 'id' ? '"id" TEXT PRIMARY KEY' : `"${k}" TEXT`))
        .join(', ');

      try {
        sqlDb.exec(`CREATE TABLE "${store}" (${colDefs})`);
      } catch (err) {
        console.warn(`[cre-export] Erro ao criar tabela ${store}:`, err);
      }

      for (const obj of items) {
        try {
          const cols = Object.keys(obj)
            .map((k) => `"${k}"`)
            .join(', ');
          const vals = Object.values(obj)
            .map((v) => {
              if (v === null || v === undefined) return 'NULL';
              const serialized = typeof v === 'object' ? JSON.stringify(v) : String(v);
              return `'${serialized.replace(/'/g, "''")}'`;
            })
            .join(', ');
          sqlDb.exec(`INSERT OR REPLACE INTO "${store}" (${cols}) VALUES (${vals})`);
        } catch (rowErr) {
          console.warn(`[cre-export] Erro ao inserir linha em ${store}:`, rowErr);
        }
      }
    }
    processed++;
  }

  onProgress(60, 'Gerando print_manager_v2.db…');
  const dbData = sqlDb.export();
  sqlDb.close();

  const zip = new JSZip();
  zip.file('print_manager_v2.db', dbData);
  const mediaFolder = zip.folder('src_media');

  onProgress(68, 'Listando mídias na nuvem…');
  const mediaPaths = await db.listAllMediaPaths();

  let downloaded = 0;
  for (const mediaPath of mediaPaths) {
    const blob = await db.downloadMediaBlob(mediaPath);
    if (blob) {
      const relative = normalizeMediaKey(mediaPath);
      if (relative) mediaFolder.file(relative, blob);
    }
    downloaded++;
    const pct = 70 + Math.round((downloaded / Math.max(mediaPaths.length, 1)) * 22);
    onProgress(pct, `Baixando imagem ${downloaded}/${mediaPaths.length}…`);
  }

  onProgress(95, 'Compactando arquivo .zip…');
  const zipBlob = await zip.generateAsync({ type: 'blob' });

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const url = URL.createObjectURL(zipBlob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `backup_ij3d_${timestamp}.zip`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);

  onProgress(100, 'Backup baixado!');
  return { tables: TABLE_STORES.length, media: downloaded };
}
