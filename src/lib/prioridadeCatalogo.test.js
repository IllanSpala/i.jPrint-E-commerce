import test from 'node:test';
import assert from 'node:assert/strict';
import { prioridadeCatalogo } from './prioridadeCatalogo.js';
import { produtos } from '../data/produtos.js';
import { produtoEspecial } from './categorias.js';

test('pagamento personalizado vem primeiro, seguido de promoções, paramétricos, especiais, personalizados e demais', () => {
 const itens = [
  {id:'comum',categoria:'Miniaturas'},
  {id:'multi',categoria:'Tabacaria',categorias:['Tabacaria','Personalizados']},
  {id:'especial',categoria:'Especial'},
  {id:'especial-editavel',categoria:'Especial',multiplaPersonalizacao:true},
  {id:'parametrico',parametrico:true},
  {id:'hueforge',categoria:'Personalizados',tipoPersonalizacao:'filament_art'},
  {id:'editor3d',personalizador3d:true},
  {id:'pagamento',isPagamentoPersonalizado:true},
  {id:'promo',precoPromocional:10},
  {id:'promo-personalizado',categoria:'Personalizados',precoPromocional:20},
 ];
 assert.deepEqual(
  [...itens].sort((a,b)=>prioridadeCatalogo(a)-prioridadeCatalogo(b)).map(p=>p.id),
  ['pagamento','promo','promo-personalizado','parametrico','hueforge','editor3d','especial','especial-editavel','multi','comum']
 );
 assert.equal(prioridadeCatalogo({personalizador3d:true}),1);
 assert.equal(prioridadeCatalogo({categoria:'Especial'}),2);
 assert.equal(prioridadeCatalogo({exigePersonalizacao:true}),3);
});

test('no catálogo real todos os itens Especiais ficam agrupados imediatamente após os paramétricos', () => {
 const ordenados = produtos
  .filter(p => p.ativo)
  .sort((a, b) => prioridadeCatalogo(a) - prioridadeCatalogo(b));
 const indicesParametricos = ordenados.map((p, i) => p.parametrico ? i : -1).filter(i => i >= 0);
 const indicesEspeciais = ordenados.map((p, i) => produtoEspecial(p) ? i : -1).filter(i => i >= 0);
 assert.equal(indicesEspeciais.length, 7);
 const ultimoParametrico = Math.max(...indicesParametricos);
 assert.equal(indicesEspeciais[0], ultimoParametrico + 1);
 assert.equal(indicesEspeciais[indicesEspeciais.length - 1] - indicesEspeciais[0] + 1, indicesEspeciais.length);
});
