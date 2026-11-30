import { prioridadeCatalogo } from '../lib/prioridadeCatalogo.js';
import { carregarProntaEntrega } from '../lib/estadoProntaEntrega.js';
import { useState, useRef, useEffect } from "react";
import { Search, X, MoreVertical } from "lucide-react";
import { supabase } from "../lib/supabase";
import CardProduto from "../components/CardProduto";
import PromoCarousel from "../components/PromoCarousel";
import { produtoAtivo } from '../lib/produtoAtivo.js';
import { categoriasVisiveis } from '../lib/categorias.js';
import { produtos as produtosLocais } from "../data/produtos";
import { normalizarProduto } from "../lib/normalizarProduto";

import { prontaEntrega as pecasProntas } from "../data/prontaEntrega";
import { Link, useSearchParams } from "react-router-dom";

export default function Home() {
  const [params, setParams] = useSearchParams();
  const prontaEntrega = params.get("secao") !== "catalogo";
  const categoriaParam = params.get("categoria");
  const [produtos, setProdutos] = useState([]);
  const [prontas, setProntas] = useState([]);
  const [carregandoProntas, setCarregandoProntas] = useState(true);
  const [erroProntas, setErroProntas] = useState(false);
  const categoriasCatalogo = categoriasVisiveis(produtos);
  const temEspecial = categoriasCatalogo.includes('Especial');
  const categorias = ['Todos', ...(prontaEntrega ? [...new Set(prontas.map(p => p.categoria))] : categoriasCatalogo)];
  const categoriasAssinatura = categorias.join('|');
  const [isLoading, setIsLoading] = useState(true);

  const [categoriaAtiva, setCategoriaAtiva] = useState(() => categoriaParam || "Todos");
  const [ordenacao, setOrdenacao] = useState("Padrao");
  const [buscaAberta, setBuscaAberta] = useState(false);
  const [termoBusca, setTermoBusca] = useState("");
  const [menuCategoriasAberto, setMenuCategoriasAberto] = useState(false);
  const inputRef = useRef(null);

  useEffect(() => {
    async function carregarProdutos() {
      const { data, error } = await supabase.from('produtos').select('*').order('id');
      // Uma falha de leitura não pode reativar produtos desativados no banco.
      if (error) { setProdutos([]); setIsLoading(false); return; }
      const dbProducts = data ? data.map(normalizarProduto) : [];

      const dbIds = new Set(dbProducts.map(p => p.id));
      const novosLocais = produtosLocais.filter(p => !dbIds.has(p.id));
      const todosProdutos = [...dbProducts, ...novosLocais].filter(produtoAtivo).sort((a, b) => a.id - b.id);

      setProdutos(todosProdutos);

      setIsLoading(false);
    }
    carregarProdutos();
  }, []);

  useEffect(() => {
    let montado = true;
    async function atualizar() {
      try {
        const resultado = await carregarProntaEntrega(supabase);
        if (!montado) return;
        setProntas((resultado.data || []).filter(produtoAtivo));
        setErroProntas(Boolean(resultado.error));
      } catch {
        if (montado) { setProntas([]); setErroProntas(true); }
      } finally { if (montado) setCarregandoProntas(false); }
    }
    atualizar();
    window.addEventListener('focus', atualizar);
    return () => { montado = false; window.removeEventListener('focus', atualizar); };
  }, [prontaEntrega]);

  const carregandoSecao = prontaEntrega ? carregandoProntas : isLoading;

  useEffect(() => {
    if (!categoriaParam) return;
    setCategoriaAtiva(categoriaParam);
    setTermoBusca("");
    const secaoCatalogo = document.getElementById("catalogo");
    if (secaoCatalogo) {
      secaoCatalogo.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [categoriaParam, prontaEntrega]);

  useEffect(() => {
    if (!carregandoSecao && categoriaAtiva !== "Todos" && !categorias.includes(categoriaAtiva)) {
      setCategoriaAtiva("Todos");
      if (params.get("categoria")) {
        const proximos = new URLSearchParams(params);
        proximos.delete("categoria");
        setParams(proximos, { replace: true });
      }
    }
  }, [carregandoSecao, categoriasAssinatura, categoriaAtiva]);

  useEffect(() => {
    if (buscaAberta) inputRef.current?.focus();
  }, [buscaAberta]);

  useEffect(() => {
    function onKey(e) {
      if (e.key === "Escape") fecharBusca();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function fecharBusca() {
    setBuscaAberta(false);
    setTermoBusca("");
  }

  useEffect(() => {
    document.documentElement.dataset.vitrineTema = prontaEntrega ? 'salvia' : 'areia';
    return () => { delete document.documentElement.dataset.vitrineTema; };
  }, [prontaEntrega]);

  function selecionarCategoria(cat) {
    setCategoriaAtiva(cat);
    const proximos = new URLSearchParams(params);
    if (cat === "Todos") proximos.delete("categoria");
    else proximos.set("categoria", cat);
    setParams(proximos, { replace: true });
  }

  function mudarSecao(pronta) {
    setCategoriaAtiva('Todos');
    setTermoBusca('');
    setOrdenacao('Padrao');
    setParams({ secao: pronta ? 'pronta-entrega' : 'catalogo' });
  }

  const filtrados = (prontaEntrega ? prontas : produtos).filter((p) => {
    const passaCategoria = categoriaAtiva === "Todos" 
      ? true 
      : (p.categorias || [p.categoria]).includes(categoriaAtiva);
    const passaBusca =
      termoBusca.trim() === "" ||
      p.nome.toLowerCase().includes(termoBusca.toLowerCase()) ||
      p.descricao.toLowerCase().includes(termoBusca.toLowerCase()) ||
      p.categoria.toLowerCase().includes(termoBusca.toLowerCase());
    return passaCategoria && passaBusca;
  });

  const permiteOrdenarPreco = !prontaEntrega || pecasProntas.some(p => Number.isFinite(p.precoPromocional ?? p.preco));

  const filtradosOrdenados = (() => {
    return [...filtrados].sort((a, b) => {
      if (!prontaEntrega) {
        const prioridade = prioridadeCatalogo(a) - prioridadeCatalogo(b);
        if (prioridade) return prioridade;
      }
      if (Boolean(a.esgotado) !== Boolean(b.esgotado)) return a.esgotado ? 1 : -1;
      if (ordenacao === "NomeAZ") return a.nome.localeCompare(b.nome, 'pt-BR');
      if (ordenacao === "NomeZA") return b.nome.localeCompare(a.nome, 'pt-BR');
      if (ordenacao === "MenorMaior" || ordenacao === "MaiorMenor") {
        const precoA = a.precoPromocional ?? a.preco;
        const precoB = b.precoPromocional ?? b.preco;
        // Valores ainda sob consulta ficam no fim em ambos os sentidos.
        if (!Number.isFinite(precoA)) return Number.isFinite(precoB) ? 1 : 0;
        if (!Number.isFinite(precoB)) return -1;
        return ordenacao === "MenorMaior" ? precoA - precoB : precoB - precoA;
      }

      return 0;
    });

  })();

  return (
    <main className={`pt-24 pb-16 px-4 max-w-7xl mx-auto ${prontaEntrega ? "catalogo-salvia" : ""}`}>

      <div className="mb-6 md:mb-8">
        <PromoCarousel prontaEntrega={prontaEntrega} temEspecial={temEspecial} />
      </div>

      <div className="catalogo-controles">
      <nav className="loja-navegacao" aria-label="Navegação da loja">
        <Link to="/pedido-personalizado" className="pedido-atalho">Pedido personalizado ↗</Link>
      </nav>
      <h1 className="sr-only">Catálogo de produtos</h1>
      <div className="catalogo-abas" aria-label="Tipo de produto">
        <button type="button" aria-pressed={prontaEntrega} className="aba-pronta" onClick={() => mudarSecao(true)}>PRONTA ENTREGA</button>
        <button type="button" aria-pressed={!prontaEntrega} onClick={() => mudarSecao(false)}>SOB ENCOMENDA</button>
      </div>
      </div>
      <section id="catalogo" aria-label={prontaEntrega ? "Produtos de pronta entrega" : "Produtos sob encomenda"}>
      {/* Filtros + Busca */}
      <div className="flex items-center gap-3 mb-8 flex-wrap justify-between md:justify-start">

        {/* Ícone 3 pontinhos (Mobile) */}
        <button 
          onClick={() => setMenuCategoriasAberto(true)}
          className="md:hidden p-2 text-zinc-400 hover:text-white transition-colors flex items-center justify-center rounded-full bg-zinc-800/50 border border-zinc-700/50"
          aria-label="Menu de categorias"
        >
          <MoreVertical size={16} />
        </button>

        {/* Tags de categoria (Desktop) */}
        <div className="hidden md:flex flex-wrap gap-2 flex-1">
          {categorias.map((cat) => (
            <button
              key={cat}
              onClick={() => selecionarCategoria(cat)}
              className={`px-4 py-1.5 rounded text-xs font-medium uppercase tracking-wider border transition-all duration-200 ${
                categoriaAtiva === cat
                  ? "bg-sand-400 border-sand-400 text-zinc-950"
                  : "bg-transparent border-zinc-700 text-zinc-400 hover:border-zinc-500 hover:text-zinc-200"
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {/* Ordenação + Ícone de busca */}
        <div className="relative flex items-center gap-2">
          
          <select
            aria-label="Ordenar catálogo"
            value={ordenacao}
            onChange={(e) => setOrdenacao(e.target.value)}
            className="appearance-none bg-transparent text-zinc-400 hover:text-sand-400 text-xs font-bold uppercase tracking-widest text-center cursor-pointer transition-colors outline-none pr-2 focus:outline-none"
            style={{ textAlignLast: 'center' }}
          >
            <option value="Padrao" className="bg-zinc-950 text-zinc-300">ORDEM PADRÃO</option>
            <option disabled={!permiteOrdenarPreco} value="MenorMaior" className="bg-zinc-950 text-zinc-300">{permiteOrdenarPreco ? 'MENOR PREÇO' : 'MENOR PREÇO (SEM VALORES)'}</option>
            <option disabled={!permiteOrdenarPreco} value="MaiorMenor" className="bg-zinc-950 text-zinc-300">{permiteOrdenarPreco ? 'MAIOR PREÇO' : 'MAIOR PREÇO (SEM VALORES)'}</option>
            <option value="NomeAZ" className="bg-zinc-950 text-zinc-300">NOME: A–Z</option>
            <option value="NomeZA" className="bg-zinc-950 text-zinc-300">NOME: Z–A</option>
          </select>

          <div
            className="flex items-center overflow-hidden transition-all duration-300 ease-in-out rounded-full"
            style={{
              maxWidth: buscaAberta ? "220px" : "0px",
              opacity: buscaAberta ? 1 : 0,
              background: buscaAberta ? "rgba(255,255,255,0.04)" : "transparent",
              backdropFilter: buscaAberta ? "blur(8px)" : "none",
              border: buscaAberta ? "1px solid rgba(255,255,255,0.08)" : "1px solid transparent",
              marginRight: buscaAberta ? "6px" : "0px",
            }}
          >
            <input
              ref={inputRef}
              type="text"
              value={termoBusca}
              onChange={(e) => setTermoBusca(e.target.value)}
              aria-label="Buscar produtos"
              tabIndex={buscaAberta ? 0 : -1}
              placeholder="Buscar produtos..."
              className="bg-transparent text-zinc-200 text-xs placeholder-zinc-500 outline-none px-3 py-1.5 w-full"
              style={{ minWidth: "180px" }}
            />
            {termoBusca && (
              <button
                onClick={() => setTermoBusca("")}
                className="pr-2 text-zinc-500 hover:text-zinc-300 transition-colors flex-shrink-0"
                aria-label="Limpar busca"
              >
                <X size={12} />
              </button>
            )}
          </div>

          <button
            onClick={() => (buscaAberta ? fecharBusca() : setBuscaAberta(true))}
            aria-label={buscaAberta ? "Fechar busca" : "Abrir busca"}
            className={`p-2 rounded-full transition-all duration-200 ${
              buscaAberta
                ? "text-sand-400 bg-sand-400/10"
                : "text-zinc-500 hover:text-zinc-300 hover:bg-zinc-800"
            }`}
          >
            <Search size={15} />
          </button>
        </div>
      </div>

      {/* Indicador de busca ativa */}
      {termoBusca && (
        <p className="text-xs text-zinc-500 mb-4">
          {filtrados.length === 0 ? "Nenhum resultado para" : `${filtrados.length} resultado${filtrados.length !== 1 ? "s" : ""} para`}{" "}
          <span className="text-sand-400/80">"{termoBusca}"</span>
        </p>
      )}

      {/* Grid de produtos */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
        {(prontaEntrega ? carregandoProntas : isLoading) ? (
          <p className="col-span-full text-center text-zinc-500 py-16">Carregando catálogo...</p>
        ) : filtradosOrdenados.map((produto) => (
          <CardProduto key={produto.id} produto={produto} />
        ))}
      </div>

      {(prontaEntrega ? !carregandoProntas : !isLoading) && filtrados.length === 0 && (
        <p className="text-center text-zinc-500 py-16">
          {prontaEntrega && erroProntas ? "Não foi possível carregar a pronta entrega. Tente novamente em instantes." : termoBusca ? `Nenhum produto encontrado para "${termoBusca}".` : "Nenhum produto nesta categoria."}
        </p>
      )}

      </section>


      {/* Menu Lateral Mobile de Categorias */}
      <div 
        className={`fixed inset-0 bg-black/60 backdrop-blur-sm z-40 transition-opacity duration-300 md:hidden ${menuCategoriasAberto ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'}`}
        onClick={() => setMenuCategoriasAberto(false)}
      />
      <div 
        className={`fixed top-0 left-0 h-full w-72 bg-zinc-950 border-r border-zinc-800 p-6 z-50 transition-transform duration-300 ease-in-out md:hidden flex flex-col ${menuCategoriasAberto ? 'translate-x-0' : '-translate-x-full'}`}
      >
        <div className="flex justify-between items-center mb-8">
          <h2 className="text-sand-400 font-bold uppercase tracking-wider text-sm">Categorias</h2>
          <button 
            onClick={() => setMenuCategoriasAberto(false)} 
            className="text-zinc-500 hover:text-white p-2 rounded-full hover:bg-zinc-800 transition-colors"
          >
            <X size={18} />
          </button>
        </div>
        <div className="flex flex-col gap-3 overflow-y-auto pb-6">
          {categorias.map((cat) => (
            <button
              key={cat}
              onClick={() => { 
                selecionarCategoria(cat); 
                setMenuCategoriasAberto(false); 
              }}
              className={`text-left px-4 py-3 rounded-lg text-xs font-bold uppercase tracking-wider border transition-all duration-200 ${
                categoriaAtiva === cat
                  ? "bg-sand-400 border-sand-400 text-zinc-950 shadow-[0_0_15px_rgba(255,255,255,0.1)]"
                  : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:border-zinc-600 hover:text-zinc-200 hover:bg-zinc-800"
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>
    </main>
  );
}
