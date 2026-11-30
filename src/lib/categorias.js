import { produtoAtivo } from './produtoAtivo.js';

export const CATEGORIAS = ['Especial', 'Acessórios', 'Bustos', 'Chaveiros', 'Miniaturas', 'Personalizados', 'Tabacaria'];
export const CATEGORIAS_CONDICIONAIS = ['Especial'];

export function normalizarCategoria(categoria) {
  const antigas = { 'Hot Toys': 'Miniaturas', 'Coleções': 'Miniaturas', 'Sensoriais': 'Acessórios', 'Pagamento': 'Personalizados' };
  const atual = antigas[categoria] || categoria;
  return CATEGORIAS.includes(atual) ? atual : 'Acessórios';
}

export function produtoEspecial(produto) {
  if (!produto) return false;
  const lista = produto.categorias || (produto.categoria ? [produto.categoria] : []);
  return lista.map(normalizarCategoria).includes('Especial');
}

export function categoriasVisiveis(itens = [], categoriasBase = CATEGORIAS) {
  const ativos = Array.isArray(itens) ? itens.filter(produtoAtivo) : [];
  return categoriasBase.filter((cat) => {
    if (!CATEGORIAS_CONDICIONAIS.includes(cat)) return true;
    return ativos.some((p) => (p.categorias || [p.categoria]).map(normalizarCategoria).includes(cat));
  });
}
