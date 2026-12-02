import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

export default function AdminModal({
  open,
  onClose,
  title,
  subtitle,
  icon,
  headerLeft,
  headerActions,
  size = 'default',
  bodyClassName = 'flex-1 overflow-y-auto p-4 sm:p-5',
  children,
}) {
  useEffect(() => {
    if (!open) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    function onKeyDown(event) {
      if (event.key === 'Escape') onClose?.();
    }

    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  const isNearFull = size === 'near-full';

  return createPortal(
    <div
      className="fixed inset-0 z-[80]"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      {/* Fundo com blur sobre a página anterior */}
      <div
        className="fixed inset-0 bg-zinc-950/75 backdrop-blur-md"
        onClick={onClose}
      />

      {/* Contêiner de posicionamento */}
      <div
        className={
          isNearFull
            ? 'fixed inset-0 flex items-center justify-center p-2 sm:p-3 pointer-events-none'
            : 'fixed inset-0 flex items-center justify-center p-3 sm:p-6 pointer-events-none'
        }
      >
        <div
          className={
            isNearFull
              ? 'pointer-events-auto relative flex h-full w-full flex-col overflow-hidden rounded-2xl border border-zinc-700/80 bg-zinc-900/95 shadow-2xl shadow-black/80 ring-1 ring-white/5'
              : 'pointer-events-auto relative flex max-h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-zinc-700/80 bg-zinc-900/95 shadow-2xl shadow-black/80 ring-1 ring-white/5'
          }
          onClick={(e) => e.stopPropagation()}
        >
          {/* Cabeçalho */}
          <header className="flex items-center justify-between gap-2 border-b border-zinc-800 bg-zinc-950/70 px-3 py-3 sm:gap-3 sm:px-5 sm:py-3.5">
            <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
              {headerLeft}
              {icon && (
                <div
                  className={`${
                    headerLeft ? 'hidden sm:flex' : 'flex'
                  } h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg border border-sand-400/25 bg-sand-400/10 text-sand-400`}
                >
                  {icon}
                </div>
              )}
              <div className="min-w-0">
                <h2 className="truncate font-display text-base font-bold uppercase tracking-wide text-zinc-100 sm:text-lg">
                  {title}
                </h2>
                {subtitle && (
                  <p className="truncate text-xs text-zinc-400">{subtitle}</p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2">
              {headerActions}
              <button
                type="button"
                onClick={onClose}
                aria-label="Fechar janela"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-400 transition-colors hover:border-zinc-600 hover:bg-zinc-800 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-sand-400"
              >
                <X size={18} />
              </button>
            </div>
          </header>

          {/* Conteúdo */}
          <div className={bodyClassName}>{children}</div>
        </div>
      </div>
    </div>,
    document.body
  );
}
