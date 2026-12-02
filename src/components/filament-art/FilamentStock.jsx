import { useState } from 'react';
import { Palette, Plus, Trash2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { apiAutenticada } from '../../lib/apiAutenticada';
import AdminModal from '../AdminModal.jsx';

const empty = () => ({
  id: '',
  name: '',
  hex: '#ffffff',
  inStock: true,
  material: 'PLA',
  effect: 'solid',
});

function swatchBackground(hex, effect) {
  const base = hex || '#ffffff';
  if (effect === 'silk') {
    return `linear-gradient(135deg, rgba(255,255,255,0.34) 0%, transparent 45%, rgba(0,0,0,0.28) 100%), ${base}`;
  }
  if (effect === 'marble') {
    return `radial-gradient(circle at 22% 28%, rgba(20,20,20,0.22) 0 1.5px, transparent 2px), radial-gradient(circle at 70% 62%, rgba(20,20,20,0.2) 0 1.5px, transparent 2px), radial-gradient(circle at 46% 78%, rgba(20,20,20,0.18) 0 1px, transparent 1.5px), ${base}`;
  }
  if (effect === 'multicolor') {
    return `linear-gradient(135deg, ${base} 0%, #c9a227 50%, #5b6ee1 100%)`;
  }
  return base;
}

export default function FilamentStock() {
  const [open, setOpen] = useState(false);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [rows, setRows] = useState([]);
  const [color, setColor] = useState(empty);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState(null);

  async function load() {
    setLoading(true);
    setError('');
    try {
      const result = await supabase
        .from('filament_art_profiles')
        .select('id,profile,in_stock')
        .order('id');
      if (result.error) {
        setError('Não foi possível carregar os filamentos.');
      } else {
        setRows(result.data || []);
      }
    } finally {
      setLoading(false);
    }
  }

  function handleOpen() {
    setOpen(true);
    setShowCreateForm(false);
    load();
  }

  async function handleCreate(e) {
    e.preventDefault();
    setBusyId('create');
    setError('');
    try {
      const response = await apiAutenticada('/api/filament-art', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save-stock-color',
          color: { ...color, id: color.id || crypto.randomUUID() },
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Falha ao salvar cor.');
      setColor(empty());
      setShowCreateForm(false);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggle(row) {
    setBusyId(row.id);
    setError('');
    try {
      const nextStock = !row.in_stock;
      const response = await apiAutenticada('/api/filament-art', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save-stock-color',
          color: {
            id: row.id,
            name: row.profile?.name || 'Sem nome',
            hex: row.profile?.hex || '#ffffff',
            inStock: nextStock,
            material: row.profile?.material || 'PLA',
            effect: row.profile?.effect || 'solid',
          },
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Falha ao alterar disponibilidade.');
      setRows((prev) =>
        prev.map((item) =>
          item.id === row.id
            ? { ...item, in_stock: data.in_stock, profile: data.profile }
            : item
        )
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  async function handleRemove(row) {
    const label = row.profile?.name || row.id;
    if (!window.confirm(`Remover a cor "${label}"?`)) return;
    setBusyId(row.id);
    setError('');
    try {
      const response = await apiAutenticada('/api/filament-art', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'delete-stock-color', id: row.id }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Falha ao remover cor.');
      setRows((prev) => prev.filter((item) => item.id !== row.id));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={handleOpen}
        aria-haspopup="dialog"
        aria-expanded={open}
        className="group flex items-center gap-3 rounded-xl border border-zinc-800 bg-zinc-900/90 px-4 py-3.5 text-left transition-all hover:border-sand-400/50 hover:bg-zinc-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sand-400"
      >
        <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 text-sand-400 transition-colors group-hover:border-sand-400/30">
          <Palette size={19} />
        </div>
        <div className="min-w-0">
          <div className="text-sm font-semibold text-zinc-100">Cores e filamentos disponíveis</div>
          <div className="text-xs text-zinc-400">Disponibilidade de cores dos personalizados</div>
        </div>
      </button>

      <AdminModal
        open={open}
        onClose={() => {
          setOpen(false);
          setShowCreateForm(false);
        }}
        title="Cores e filamentos disponíveis"
        subtitle="Cadastre seus filamentos e marque os disponíveis para itens personalizados. As amostras na tela são aproximadas."
        icon={<Palette size={18} />}
        headerActions={
          <button
            type="button"
            onClick={() => {
              setColor(empty());
              setShowCreateForm((v) => !v);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sand-400 px-3 py-2 text-xs font-bold uppercase tracking-wider text-zinc-950 transition-colors hover:bg-sand-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sand-400"
          >
            <Plus size={15} />
            Nova cor
          </button>
        }
      >
        {error && (
          <p
            role="alert"
            className="mb-4 rounded-lg border border-red-900/60 bg-red-950/40 px-3 py-2 text-sm text-red-300"
          >
            {error}
          </p>
        )}

        {showCreateForm && (
          <form
            onSubmit={handleCreate}
            className="mb-5 rounded-xl border border-sand-400/30 bg-zinc-950/90 p-4"
          >
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold uppercase tracking-widest text-sand-300">
                Cadastrar nova cor
              </h3>
              <button
                type="button"
                onClick={() => setShowCreateForm(false)}
                className="text-xs text-zinc-400 hover:text-zinc-200"
              >
                Cancelar
              </button>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <label className="text-xs text-zinc-300 lg:col-span-2">
                Nome da cor
                <input
                  required
                  maxLength={120}
                  placeholder="Ex.: Preto Fosco"
                  value={color.name}
                  onChange={(e) => setColor((c) => ({ ...c, name: e.target.value }))}
                  className="mt-1 block w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 focus:border-sand-400 focus:outline-none"
                />
              </label>

              <label className="text-xs text-zinc-300">
                Cor
                <div className="mt-1 flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5">
                  <input
                    aria-label="Cor do filamento"
                    type="color"
                    value={color.hex}
                    onChange={(e) => setColor((c) => ({ ...c, hex: e.target.value }))}
                    className="h-7 w-9 cursor-pointer rounded border-0 bg-transparent p-0"
                  />
                  <span className="font-mono text-xs uppercase text-zinc-300">{color.hex}</span>
                </div>
              </label>

              <label className="text-xs text-zinc-300">
                Material
                <select
                  value={color.material}
                  onChange={(e) => setColor((c) => ({ ...c, material: e.target.value }))}
                  className="mt-1 block w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 focus:border-sand-400 focus:outline-none"
                >
                  <option value="PLA">PLA</option>
                  <option value="PETG">PETG</option>
                </select>
              </label>

              <label className="text-xs text-zinc-300">
                Acabamento
                <select
                  value={color.effect}
                  onChange={(e) => setColor((c) => ({ ...c, effect: e.target.value }))}
                  className="mt-1 block w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 focus:border-sand-400 focus:outline-none"
                >
                  <option value="solid">Sólido</option>
                  <option value="silk">Silk</option>
                  <option value="marble">Mármore</option>
                  <option value="multicolor">Tricolor</option>
                </select>
              </label>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-zinc-800/80 pt-3">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-zinc-300">
                <input
                  type="checkbox"
                  checked={color.inStock}
                  onChange={(e) => setColor((c) => ({ ...c, inStock: e.target.checked }))}
                  className="h-4 w-4 accent-sand-400"
                />
                Já iniciar como disponível
              </label>
              <button
                type="submit"
                disabled={busyId === 'create'}
                className="rounded-lg bg-sand-400 px-4 py-2 text-xs font-bold uppercase tracking-wider text-zinc-950 transition-colors hover:bg-sand-300 disabled:opacity-40"
              >
                {busyId === 'create' ? 'Salvando…' : 'Salvar cor'}
              </button>
            </div>
          </form>
        )}

        {loading && (
          <p role="status" className="py-10 text-center text-sm text-zinc-400">
            Carregando cores…
          </p>
        )}

        {!loading && rows.length === 0 && (
          <p className="py-10 text-center text-sm text-zinc-500">
            Nenhuma cor cadastrada. Clique em &ldquo;Nova cor&rdquo; no topo para adicionar.
          </p>
        )}

        {!loading && rows.length > 0 && (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {rows.map((row) => {
              const disponivel = Boolean(row.in_stock);
              const ocupado = busyId === row.id;
              const hex = row.profile?.hex || '#ffffff';
              const material = row.profile?.material || 'PLA';
              const nome = row.profile?.name || 'Sem nome';

              return (
                <li
                  key={row.id}
                  className="flex min-h-52 flex-col overflow-hidden rounded border border-zinc-800 bg-zinc-900"
                >
                  {/* Mesma proporção aspect-square do card de produtos */}
                  <div
                    className="relative aspect-square bg-zinc-950"
                    style={{ background: swatchBackground(hex, row.profile?.effect) }}
                  >
                    <span
                      className={`absolute left-2 top-2 rounded px-1.5 py-1 text-[9px] font-bold uppercase tracking-wider ${
                        disponivel
                          ? 'bg-emerald-950/90 text-emerald-300'
                          : 'bg-zinc-950/90 text-zinc-400'
                      }`}
                    >
                      {disponivel ? 'Disponível' : 'Indisponível'}
                    </span>
                  </div>

                  {/* Nome da cor, nome do material, toggle on/off e botão remover */}
                  <div className="flex flex-1 flex-col gap-2 p-3">
                    <div className="text-xs font-semibold leading-snug text-zinc-200">{nome}</div>
                    <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">
                      {material}
                    </div>

                    <div className="mt-auto flex items-center justify-between gap-2 pt-2 border-t border-zinc-800/80">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={disponivel}
                        aria-label={`${disponivel ? 'Desativar' : 'Ativar'} ${nome}`}
                        disabled={ocupado}
                        onClick={() => handleToggle(row)}
                        className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer items-center rounded-full border transition-colors disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sand-400 ${
                          disponivel
                            ? 'border-emerald-500/60 bg-emerald-500/80'
                            : 'border-zinc-700 bg-zinc-800'
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                            disponivel ? 'translate-x-5' : 'translate-x-1'
                          }`}
                        />
                      </button>

                      <button
                        type="button"
                        disabled={ocupado}
                        onClick={() => handleRemove(row)}
                        className="inline-flex items-center gap-1 rounded border border-zinc-700 px-2 py-1.5 text-[10px] font-bold uppercase tracking-wider text-red-400 transition-colors hover:border-red-500/70 hover:bg-red-950/40 disabled:opacity-40 focus-visible:outline focus-visible:outline-2"
                      >
                        <Trash2 size={12} />
                        Remover
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </AdminModal>
    </>
  );
}
