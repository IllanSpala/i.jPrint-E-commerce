import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  cashDate,
  formatBRL,
  formatDuracao,
  getCanonicalColor,
  getExternalPayer,
  isAccountItem,
  isExternalPayment,
  migrateFilamentPurchase,
  normalizeMediaKey,
  normalizePedidoStatus,
  parseDuracao,
  parseExternalPaymentForm,
  parsePeso,
  resolveExternalPayment,
  sanitizeMediaKey,
  summarizeCashEntries,
  validCashDate,
} from '../src/lib/cre/utils.js';
import {
  createCreDb,
  filamentToRow,
  rowToFilament,
} from '../src/lib/cre/client.js';

test('CRE utils formatam valores, datas, durações e status corretamente', () => {
  assert.equal(formatBRL(12.5), 'R$ 12,50');
  assert.equal(formatBRL(null), 'R$ 0,00');
  assert.equal(cashDate('25/12/2025'), '2025-12-25');
  assert.equal(validCashDate('2025-12-25'), true);
  assert.equal(validCashDate('2099-01-01'), false);
  assert.equal(parsePeso('12,5'), 12.5);
  assert.deepEqual(parseDuracao('02:45'), { h: 2, m: 45 });
  assert.equal(formatDuracao(1, 90), '02:30');
  assert.equal(normalizePedidoStatus('ENVIADO/FINALIZADO'), 'CONCLUIDO');
  assert.equal(normalizePedidoStatus('FINALIZADO'), 'FINALIZADO');
  assert.equal(normalizePedidoStatus('IMPRIMINDO'), 'A IMPRIMIR');
  assert.equal(getCanonicalColor('Cinza Grafite').name, 'Cinza / Grafite');
  assert.equal(isAccountItem({ categoria: 'Contas Mensais' }), true);
  assert.equal(isAccountItem({ categoria: 'Ferramentas', e_conta: false }), false);
  assert.equal(normalizeMediaKey('src_media/filamentos/foto.webp'), 'filamentos/foto.webp');
  assert.equal(normalizeMediaKey('foto.webp', 'filamentos'), 'filamentos/foto.webp');
});

test('filamentToRow e rowToFilament preservam colunas estruturadas e campos extras legados', () => {
  const legacy = {
    id: 1700000000000,
    marca: 'Voolt',
    material: 'PLA',
    cor: 'Preto',
    preco_rolo: 95.5,
    quantidade_rolos: 3,
    rolos_reserva: 1,
    observacao_legada: 'lote antigo',
  };
  const migrated = migrateFilamentPurchase(legacy);
  assert.equal(migrated.compra_versao, 1);
  assert.equal(migrated.quantidade_comprada, 3);

  const row = filamentToRow(legacy);
  assert.equal(row.id, '1700000000000');
  assert.equal(row.marca, 'Voolt');
  assert.equal(row.extra.observacao_legada, 'lote antigo');

  const restored = rowToFilament(row);
  assert.equal(restored.id, 1700000000000);
  assert.equal(restored.preco_rolo, 95.5);
  assert.equal(restored.observacao_legada, 'lote antigo');
});

test('createCreDb executa CRUD pontual, limpa vínculos ao excluir filamento e detecta migração ausente', async () => {
  const filamentos = new Map();
  const records = new Map();

  function makeMockClient({ missingTable = false } = {}) {
    return {
      from(table) {
        const state = { filters: [], isDelete: false };
        const q = {
          select() { return q; },
          order() { return q; },
          limit() {
            if (missingTable) return Promise.resolve({ error: { code: '42P01', message: 'relation does not exist' } });
            return Promise.resolve({ data: [], error: null });
          },
          range(from, to) {
            if (table === 'cre_filamentos') {
              const list = Array.from(filamentos.values()).slice(from, to + 1);
              return Promise.resolve({ data: list, error: null });
            }
            const storeFilter = state.filters.find((f) => f.col === 'store')?.val;
            const list = Array.from(records.values())
              .filter((r) => !storeFilter || r.store === storeFilter)
              .slice(from, to + 1);
            return Promise.resolve({ data: list, error: null });
          },
          delete() { state.isDelete = true; return q; },
          eq(col, val) {
            state.filters.push({ col, val });
            if (state.isDelete && table === 'cre_filamentos' && col === 'id') {
              filamentos.delete(String(val));
              return Promise.resolve({ error: null });
            }
            if (state.isDelete && table === 'cre_records' && state.filters.length === 2) {
              const st = state.filters.find((f) => f.col === 'store')?.val;
              const id = state.filters.find((f) => f.col === 'id')?.val;
              records.delete(`${st}:${id}`);
              return Promise.resolve({ error: null });
            }
            return q;
          },
          in(col, vals) {
            if (state.isDelete && table === 'cre_records' && col === 'id') {
              const st = state.filters.find((f) => f.col === 'store')?.val;
              for (const v of vals) records.delete(`${st}:${v}`);
              return Promise.resolve({ error: null });
            }
            return Promise.resolve({ error: null });
          },
          upsert(payload) {
            const list = Array.isArray(payload) ? payload : [payload];
            for (const row of list) {
              if (table === 'cre_filamentos') filamentos.set(String(row.id), row);
              else records.set(`${row.store}:${row.id}`, row);
            }
            return Promise.resolve({ error: null });
          },
        };
        return q;
      },
      storage: { from: () => ({}) },
    };
  }

  const missingCheck = await createCreDb(makeMockClient({ missingTable: true })).checkSchema();
  assert.equal(missingCheck.ready, false);
  assert.equal(missingCheck.missingTable, true);

  const db = createCreDb(makeMockClient());
  assert.equal((await db.checkSchema()).ready, true);

  await db.put('filamentos', { id: 101, marca: '3D Lab', material: 'PLA', cor: 'Branco', preco_rolo: 80, quantidade_rolos: 2 });
  await db.put('hist_filamentos', { id: 9001, hist_id: 50, filamento_id: 101, peso_modelo_g: 42 });
  await db.put('hist_filamentos', { id: 9002, hist_id: 50, filamento_id: 202, peso_modelo_g: 15 });

  assert.equal((await db.getAll('filamentos')).length, 1);
  await db.deleteFilament(101);
  assert.equal((await db.getAll('filamentos')).length, 0);
  const remainingHistFils = await db.getAll('hist_filamentos');
  assert.deepEqual(remainingHistFils.map((r) => r.id), [9002]);
});

test('migração SQL do CRE protege todas as tabelas e o bucket cre-media apenas para admins', async () => {
  const sql = await readFile(
    new URL('../supabase/migrations/20261202_cre_gerencial.up.sql', import.meta.url),
    'utf8'
  );
  assert.match(sql, /alter table public\.cre_filamentos enable row level security/i);
  assert.match(sql, /alter table public\.cre_records enable row level security/i);
  assert.match(sql, /revoke all on public\.cre_filamentos from public, anon/i);
  assert.match(sql, /revoke all on public\.cre_records from public, anon/i);
  assert.match(sql, /public\.sou_admin\(\)/i);
  assert.match(sql, /'cre-media'/i);
  assert.match(sql, /public\s*=\s*false/i);
});

test('resolução de mídia encontra fotos na raiz, em subpastas, com acentos, maiúsculas ou caminhos legados', async () => {
  assert.equal(
    normalizeMediaKey('C:\\Users\\Jojo\\IJ3D_Data\\src_media\\almoxarifado\\Cola 3D.png'),
    'almoxarifado/Cola 3D.png'
  );
  assert.equal(
    sanitizeMediaKey('src_media/filamentos/1700_Pêssego (1).webp'),
    'filamentos/1700_Pessego_1.webp'
  );

  const bucketTree = {
    '': [
      { name: 'legado_raiz.jpg', id: 'f1' },
      { name: 'filamentos', id: null },
      { name: 'almoxarifado', id: null },
    ],
    filamentos: [
      { name: '1700_Pessego_1.webp', id: 'f2' },
      { name: 'azul_fosco.JPG', id: 'f3' },
    ],
    almoxarifado: [{ name: 'espatula.webp', id: 'f4' }],
  };

  const mockClient = {
    from: () => ({}),
    storage: {
      from: () => ({
        async list(prefix = '') {
          return { data: bucketTree[prefix] || [], error: null };
        },
        async createSignedUrl(key) {
          return { data: { signedUrl: `https://signed.example/${key}` }, error: null };
        },
      }),
    },
  };

  const db = createCreDb(mockClient);

  // Foto antiga na raiz mesmo passando subfolder="filamentos"
  assert.equal(
    await db.resolveMediaUrl('legado_raiz.jpg', 'filamentos'),
    'https://signed.example/legado_raiz.jpg'
  );
  // Foto com acento/espaço no BD encontrando versão sanitizada no bucket
  assert.equal(
    await db.resolveMediaUrl('filamentos/1700_Pêssego (1).webp', 'filamentos'),
    'https://signed.example/filamentos/1700_Pessego_1.webp'
  );
  // Diferença de maiúsculas/minúsculas (Windows -> Linux/Storage)
  assert.equal(
    await db.resolveMediaUrl('filamentos/AZUL_FOSCO.jpg', 'filamentos'),
    'https://signed.example/filamentos/azul_fosco.JPG'
  );
  // Caminho absoluto Windows legado com subpasta
  assert.equal(
    await db.resolveMediaUrl('C:\\Docs\\src_media\\almoxarifado\\espatula.webp', 'almoxarifado'),
    'https://signed.example/almoxarifado/espatula.webp'
  );
});

test('pagamento externo (fora do caixa) normaliza Illan, Jheimmys, Outro, legado SQLite e reversão para caixa', () => {
  assert.equal(isExternalPayment({}), false);
  assert.equal(isExternalPayment({ pago_fora_caixa: false, pago_por: '' }), false);
  assert.equal(isExternalPayment({ pago_fora_caixa: 'false', pago_por: 'Illan' }), false);
  assert.equal(isExternalPayment({ pago_fora_caixa: true, pago_por: 'Illan' }), true);
  assert.equal(isExternalPayment({ pago_fora_caixa: 'true', pago_por: 'Jheimmys' }), true);
  assert.equal(isExternalPayment({ pago_fora_caixa: 1, pago_por: 'Carlos' }), true);
  assert.equal(getExternalPayer({ pago_fora_caixa: true, pago_por: 'Illan' }), 'Illan');
  assert.equal(getExternalPayer({ pago_fora_caixa: false, pago_por: '' }), '');

  assert.deepEqual(parseExternalPaymentForm({ pago_fora_caixa: true, pago_por: 'illan' }), {
    externalChoice: 'Illan',
    externalCustom: '',
  });
  assert.deepEqual(parseExternalPaymentForm({ pago_fora_caixa: true, pago_por: 'Jheimmys' }), {
    externalChoice: 'Jheimmys',
    externalCustom: '',
  });
  assert.deepEqual(parseExternalPaymentForm({ pago_fora_caixa: true, pago_por: 'Maria' }), {
    externalChoice: 'Outro',
    externalCustom: 'Maria',
  });
  assert.deepEqual(parseExternalPaymentForm({ pago_fora_caixa: false, pago_por: '' }), {
    externalChoice: '',
    externalCustom: '',
  });

  assert.deepEqual(resolveExternalPayment('Illan'), { pago_fora_caixa: true, pago_por: 'Illan' });
  assert.deepEqual(resolveExternalPayment('Outro', '  Sócio  '), {
    pago_fora_caixa: true,
    pago_por: 'Sócio',
  });
  assert.deepEqual(resolveExternalPayment('Outro', '   '), {
    pago_fora_caixa: false,
    pago_por: '',
  });
  assert.deepEqual(resolveExternalPayment(''), { pago_fora_caixa: false, pago_por: '' });

  // Persistência em cre_filamentos via extra JSONB (adicionar e remover modificador em item antigo)
  const markedRow = filamentToRow({
    id: 1700000000001,
    marca: '3D Lab',
    material: 'PLA',
    cor: 'Azul',
    preco_rolo: 90,
    quantidade_rolos: 1,
    pago_fora_caixa: true,
    pago_por: 'Jheimmys',
  });
  const restoredMarked = rowToFilament(markedRow);
  assert.equal(isExternalPayment(restoredMarked), true);
  assert.equal(getExternalPayer(restoredMarked), 'Jheimmys');

  const clearedRow = filamentToRow({
    ...restoredMarked,
    pago_fora_caixa: false,
    pago_por: '',
  });
  const restoredCleared = rowToFilament(clearedRow);
  assert.equal(isExternalPayment(restoredCleared), false);
  assert.equal(getExternalPayer(restoredCleared), '');
});

test('summarizeCashEntries exclui gastos pagos por fora por padrão e inclui no modo absoluto', () => {
  const entries = [
    { type: 'receita', value: 500, external: false },
    { type: 'despesa', value: -120, external: false },
    { type: 'despesa', value: -80, external: true, payer: 'Illan' },
    { type: 'despesa', value: -50, external: true, payer: 'Jheimmys' },
  ];

  const defaultSummary = summarizeCashEntries(entries, { includeExternal: false });
  assert.equal(defaultSummary.totalRec, 500);
  assert.equal(defaultSummary.totalDesp, 120);
  assert.equal(defaultSummary.totalDespCaixa, 120);
  assert.equal(defaultSummary.totalDespExterno, 130);
  assert.equal(defaultSummary.saldo, 380);

  const absoluteSummary = summarizeCashEntries(entries, { includeExternal: true });
  assert.equal(absoluteSummary.totalRec, 500);
  assert.equal(absoluteSummary.totalDesp, 250);
  assert.equal(absoluteSummary.totalDespCaixa, 120);
  assert.equal(absoluteSummary.totalDespExterno, 130);
  assert.equal(absoluteSummary.saldo, 250);
});
