import test from 'node:test';
import assert from 'node:assert/strict';
import { CATEGORIAS, normalizarCategoria, categoriasVisiveis } from './categorias.js';
import { produtos } from '../data/produtos.js';
import { normalizarProduto } from './normalizarProduto.js';

test('normalizarCategoria reconhece a categoria Especial', () => {
  assert.ok(CATEGORIAS.includes('Especial'));
  assert.equal(normalizarCategoria('Especial'), 'Especial');
});

test('categoria Especial é ocultada quando não há itens ativos', () => {
  assert.ok(!categoriasVisiveis([]).includes('Especial'));
  assert.ok(!categoriasVisiveis([
    { id: 901, ativo: false, categoria: 'Especial' },
    { id: 902, ativo: true, ativo_admin: false, categoria: 'Especial' },
    { id: 903, ativo: true, categoria: 'Miniaturas' },
  ]).includes('Especial'));
  // Demais categorias padrão continuam visíveis mesmo sem itens na lista.
  assert.ok(categoriasVisiveis([]).includes('Miniaturas'));
  assert.ok(categoriasVisiveis([]).includes('Acessórios'));
});

test('categoria Especial aparece quando há pelo menos 1 item ativo', () => {
  const visiveis = categoriasVisiveis([
    { id: 901, ativo: false, categoria: 'Especial' },
    { id: 902, ativo: true, categoria: 'Especial' },
  ]);
  assert.ok(visiveis.includes('Especial'));

  const visiveisSecundaria = categoriasVisiveis([
    { id: 904, ativo: true, categoria: 'Acessórios', categorias: ['Acessórios', 'Especial'] },
  ]);
  assert.ok(visiveisSecundaria.includes('Especial'));
});

test('os itens natalinos pertencem à categoria Especial e mantêm opções após normalização', () => {
  const ids = [83, 84, 85, 86, 87, 88, 90];
  const itens = ids.map(id => produtos.find(p => p.id === id));
  assert.equal(itens.filter(Boolean).length, 7);

  for (const item of itens) {
    assert.equal(item.ativo, true, `Item ${item.id} deve estar ativo`);
    assert.equal(item.categoria, 'Especial', `Item ${item.id} deve ter categoria Especial`);
    const norm = normalizarProduto({ id: item.id, preco: item.preco, categoria: item.categoria, opcoes: item.opcoes });
    assert.equal(norm.categoria, 'Especial');
    assert.ok(norm.categorias.includes('Especial'));
  }

  // Ornamentos decorativos + enfeite editável possuem opções de cor.
  for (const id of [83, 84, 85, 86, 88]) {
    const item = produtos.find(p => p.id === id);
    assert.ok(Array.isArray(item.opcoes) && item.opcoes.length >= 4, `Item ${id} deve ter opções de cor`);
  }

  // Enfeite editável permite múltiplos nomes por unidade.
  const enfeite = normalizarProduto({ id: 88, preco: 14.9 });
  assert.equal(enfeite.multiplaPersonalizacao, true);

  // Com todos os itens Especiais desativados, a categoria some.
  const todosDesativados = itens.map(i => ({ ...i, ativo_admin: false }));
  assert.ok(!categoriasVisiveis(todosDesativados).includes('Especial'));
  // Com apenas 1 item Especial ativo, a categoria aparece.
  const umAtivo = itens.map((i, idx) => ({ ...i, ativo_admin: idx === 0 }));
  assert.ok(categoriasVisiveis(umAtivo).includes('Especial'));
});
