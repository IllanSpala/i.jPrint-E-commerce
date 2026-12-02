import { useEffect, useState } from 'react';
import { Image as ImageIcon } from 'lucide-react';
import { creDb } from '../../lib/cre/db.js';

export default function CreMediaImage({ path, subfolder = '', alt = '', className = '' }) {
  const [url, setUrl] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setFailed(false);
    if (!path) {
      setUrl(null);
      return () => {
        active = false;
      };
    }
    creDb.resolveMediaUrl(path, subfolder).then((resolved) => {
      if (active) setUrl(resolved);
    });
    return () => {
      active = false;
    };
  }, [path, subfolder]);

  if (!url || failed) {
    return (
      <div
        className={`flex items-center justify-center bg-zinc-950 text-zinc-700 ${className}`}
        aria-label={alt || 'Sem imagem'}
      >
        <ImageIcon size={24} />
      </div>
    );
  }

  return (
    <img
      src={url}
      alt={alt}
      loading="lazy"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
