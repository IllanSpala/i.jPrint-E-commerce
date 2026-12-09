import { ChevronDown, ChevronUp, UserRound, Wallet, X } from 'lucide-react';
import { EXTERNAL_PAYER_PRESETS } from '../../lib/cre/utils.js';

export default function ExternalPaymentSelector({
  choice,
  customName,
  onChangeChoice,
  onChangeCustomName,
}) {
  const isActive = Boolean(choice);
  const isOther = choice === 'Outro';

  function handleSelect(option) {
    if (choice === option) {
      onChangeChoice('');
      onChangeCustomName('');
      return;
    }
    onChangeChoice(option);
    if (option !== 'Outro') {
      onChangeCustomName('');
    }
  }

  function handleReset() {
    onChangeChoice('');
    onChangeCustomName('');
  }

  const activeLabel = isOther
    ? customName.trim() || 'Outro (informe abaixo)'
    : choice;

  return (
    <div
      className={`rounded-xl border p-3 transition-colors ${
        isActive
          ? 'border-blue-500/50 bg-blue-950/25'
          : 'border-zinc-800 bg-zinc-950/70'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div
            className={`flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg border ${
              isActive
                ? 'border-blue-400/40 bg-blue-500/20 text-blue-300'
                : 'border-zinc-800 bg-zinc-900 text-zinc-400'
            }`}
          >
            <Wallet size={14} />
          </div>
          <div className="min-w-0">
            <div
              className={`text-xs font-bold ${
                isActive ? 'text-blue-200' : 'text-zinc-200'
              }`}
            >
              Pagamento fora do caixa
            </div>
            <p className="text-[11px] text-zinc-400 truncate">
              {isActive
                ? `Externo · Pago por ${activeLabel}`
                : 'Opcional — se desmarcado, sai direto do caixa'}
            </p>
          </div>
        </div>

        {isActive && (
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex flex-shrink-0 items-center gap-1 rounded-md border border-blue-400/30 bg-blue-950/60 px-2 py-1 text-[10px] font-semibold text-blue-200 transition-colors hover:border-blue-300 hover:bg-blue-900/60"
          >
            <X size={11} />
            Usar caixa
          </button>
        )}
      </div>

      <div className="mt-2.5 grid grid-cols-3 gap-2">
        {EXTERNAL_PAYER_PRESETS.map((name) => {
          const selected = choice === name;
          return (
            <button
              key={name}
              type="button"
              aria-pressed={selected}
              onClick={() => handleSelect(name)}
              className={`flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-semibold transition-all ${
                selected
                  ? 'border-blue-400 bg-blue-500/25 text-blue-100 ring-1 ring-blue-400/40'
                  : 'border-zinc-800 bg-zinc-900/90 text-zinc-300 hover:border-blue-500/40 hover:text-blue-200'
              }`}
            >
              <UserRound size={13} className={selected ? 'text-blue-300' : 'text-zinc-500'} />
              <span className="truncate">{name}</span>
            </button>
          );
        })}

        <button
          type="button"
          aria-pressed={isOther}
          aria-expanded={isOther}
          onClick={() => handleSelect('Outro')}
          className={`flex items-center justify-center gap-1 rounded-lg border px-2.5 py-2 text-xs font-semibold transition-all ${
            isOther
              ? 'border-blue-400 bg-blue-500/25 text-blue-100 ring-1 ring-blue-400/40'
              : 'border-zinc-800 bg-zinc-900/90 text-zinc-300 hover:border-blue-500/40 hover:text-blue-200'
          }`}
        >
          <span>Outro</span>
          {isOther ? (
            <ChevronUp size={13} className="text-blue-300" />
          ) : (
            <ChevronDown size={13} className="text-zinc-500" />
          )}
        </button>
      </div>

      {isOther && (
        <label className="mt-2.5 block text-xs text-blue-200">
          Quem pagou? *
          <input
            type="text"
            required
            autoFocus
            value={customName}
            onChange={(e) => onChangeCustomName(e.target.value)}
            placeholder="Digite o nome de quem pagou…"
            className="mt-1 w-full rounded-lg border border-blue-500/40 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-blue-400 focus:outline-none"
          />
        </label>
      )}
    </div>
  );
}
