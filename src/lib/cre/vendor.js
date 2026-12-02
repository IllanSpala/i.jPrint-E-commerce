const loadedScripts = new Map();

function loadScript(src) {
  if (loadedScripts.has(src)) return loadedScripts.get(src);
  const promise = new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[data-cre-lib="${src}"]`);
    if (existing?.dataset.loaded === 'true') {
      resolve();
      return;
    }
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.dataset.creLib = src;
    script.onload = () => {
      script.dataset.loaded = 'true';
      resolve();
    };
    script.onerror = () => {
      loadedScripts.delete(src);
      reject(new Error(`Não foi possível carregar a biblioteca ${src}.`));
    };
    document.head.appendChild(script);
  });
  loadedScripts.set(src, promise);
  return promise;
}

export async function loadJSZip() {
  if (typeof window.JSZip === 'function') return window.JSZip;
  await loadScript('/cre-lib/jszip.min.js');
  if (typeof window.JSZip !== 'function') {
    throw new Error('JSZip indisponível após carregamento.');
  }
  return window.JSZip;
}

export async function loadSqlJs() {
  if (typeof window.initSqlJs !== 'function') {
    await loadScript('/cre-lib/sql-wasm.js');
  }
  if (typeof window.initSqlJs !== 'function') {
    throw new Error('SQL.js indisponível após carregamento.');
  }
  return window.initSqlJs({
    locateFile: (file) => `/cre-lib/${file}`,
  });
}

export async function loadHtml2Canvas() {
  if (typeof window.html2canvas === 'function') return window.html2canvas;
  await loadScript('/cre-lib/html2canvas.min.js');
  if (typeof window.html2canvas !== 'function') {
    throw new Error('html2canvas indisponível após carregamento.');
  }
  return window.html2canvas;
}
