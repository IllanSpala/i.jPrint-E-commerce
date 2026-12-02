import { loadJSZip } from './vendor.js';

const COLOR_PALETTE = [
  { name: 'preto', rgb: [24, 24, 28], aliases: ['preto', 'black', 'negro'] },
  { name: 'branco', rgb: [242, 242, 242], aliases: ['branco', 'white', 'neve'] },
  { name: 'cinza', rgb: [128, 132, 140], aliases: ['cinza', 'grafite', 'gray', 'grey', 'prata', 'silver'] },
  { name: 'vermelho', rgb: [220, 38, 38], aliases: ['vermelho', 'red', 'carmim', 'vinho', 'bordo'] },
  { name: 'azul', rgb: [37, 99, 235], aliases: ['azul', 'blue', 'ciano', 'turquesa', 'marinho'] },
  { name: 'verde', rgb: [34, 197, 94], aliases: ['verde', 'green', 'menta', 'oliva', 'esmeralda'] },
  { name: 'amarelo', rgb: [234, 179, 8], aliases: ['amarelo', 'yellow', 'dourado', 'ouro', 'gold'] },
  { name: 'laranja', rgb: [249, 115, 22], aliases: ['laranja', 'orange', 'pessego', 'coral'] },
  { name: 'roxo', rgb: [147, 51, 234], aliases: ['roxo', 'purple', 'violeta', 'lilas'] },
  { name: 'rosa', rgb: [236, 72, 153], aliases: ['rosa', 'pink', 'magenta'] },
  { name: 'marrom', rgb: [133, 77, 14], aliases: ['marrom', 'brown', 'bege', 'areia', 'madeira', 'cafe', 'caramelo'] },
];

function stripAccents(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function hexToRgb(hex) {
  const clean = String(hex || '').trim().replace(/^#/, '');
  if (!/^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(clean)) return null;
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

export function hexToColorName(hex) {
  const rgb = hexToRgb(hex);
  if (!rgb) return '';
  let best = COLOR_PALETTE[0];
  let bestDist = Infinity;
  for (const entry of COLOR_PALETTE) {
    const dr = rgb[0] - entry.rgb[0];
    const dg = rgb[1] - entry.rgb[1];
    const db = rgb[2] - entry.rgb[2];
    const dist = dr * dr + dg * dg + db * db;
    if (dist < bestDist) {
      bestDist = dist;
      best = entry;
    }
  }
  return best.name;
}

export function cleanModelName(filename) {
  let name = String(filename || '')
    .replace(/^.*[\\/]/, '')
    .replace(/\.gcode\.3mf$/i, '')
    .replace(/\.(gcode|gco|3mf)$/i, '');
  // Remove prefixo de data/hora gerado pelo script (YYYY-MM-DD_HH-MM-SS_)
  name = name.replace(/^\d{4}-\d{2}-\d{2}[_-]\d{2}-\d{2}-\d{2}[_-]?/, '');
  name = name.replace(/[_-]+/g, ' ').trim();
  return name || 'Impressão Bambu';
}

export function parseTimeTextToSeconds(text) {
  if (!text) return 0;
  const str = String(text);
  let total = 0;
  const d = str.match(/(\d+)\s*d/i);
  const h = str.match(/(\d+)\s*h/i);
  const m = str.match(/(\d+)\s*m(?!s)/i);
  const s = str.match(/(\d+)\s*s/i);
  if (d) total += Number(d[1]) * 86400;
  if (h) total += Number(h[1]) * 3600;
  if (m) total += Number(m[1]) * 60;
  if (s) total += Number(s[1]);
  return total;
}

export function secondsToHoursMinutes(seconds) {
  const safe = Math.max(0, Math.round(Number(seconds) || 0));
  const totalMinutes = Math.ceil(safe / 60);
  return {
    hours: Math.floor(totalMinutes / 60),
    minutes: totalMinutes % 60,
  };
}

function parseNumberList(raw) {
  if (!raw) return [];
  return String(raw)
    .split(/[;,]/)
    .map((part) => parseFloat(part.trim().replace(',', '.')))
    .filter((n) => Number.isFinite(n));
}

function parseStringList(raw) {
  if (!raw) return [];
  return String(raw)
    .split(/[;,]/)
    .map((part) => part.trim().replace(/^"|"$/g, ''))
    .filter(Boolean);
}

/**
 * Faz parse do texto (cabeçalho + rodapé) de um arquivo .gcode do Bambu Studio / OrcaSlicer.
 */
export function parseBambuGcodeText(text, filename = '') {
  const content = String(text || '');
  let seconds = 0;

  // Preferir "total estimated time" (inclui preparação/trocas AMS) sobre "model printing time"
  const totalTimeMatch = content.match(/total\s+estimated\s+time\s*[:=]\s*([^\r\n;]+)/i);
  if (totalTimeMatch) {
    seconds = parseTimeTextToSeconds(totalTimeMatch[1]);
  }
  if (!seconds) {
    const estMatch = content.match(/estimated\s+printing\s+time(?:\s*\([^)]*\))?\s*[:=]\s*([^\r\n;]+)/i);
    if (estMatch) seconds = parseTimeTextToSeconds(estMatch[1]);
  }
  if (!seconds) {
    const modelTimeMatch = content.match(/model\s+printing\s+time\s*[:=]\s*([^\r\n;]+)/i);
    if (modelTimeMatch) seconds = parseTimeTextToSeconds(modelTimeMatch[1]);
  }

  // Peso por filamento (gramas)
  const perFilGramsMatch =
    content.match(/;\s*filament\s+used\s*\[g\]\s*[:=]\s*([^\r\n]+)/i) ||
    content.match(/;\s*total\s+filament\s+weight\s*\[g\]\s*[:=]\s*([^\r\n]+)/i);
  const perFilGrams = perFilGramsMatch ? parseNumberList(perFilGramsMatch[1]) : [];

  const totalWeightMatch =
    content.match(/;\s*total\s+filament\s+used\s*\[g\]\s*[:=]\s*([0-9.,]+)/i) ||
    content.match(/;\s*total\s+filament\s+weight\s*\[g\]\s*[:=]\s*([0-9.,]+)/i);
  const totalWeightFromHeader = totalWeightMatch
    ? parseFloat(totalWeightMatch[1].replace(',', '.'))
    : 0;

  // Separação opcional de purga (flush) e torre (wipe tower)
  const flushMatch = content.match(/;\s*(?:flushed\s+filament|flush\s+filament)\s*\[g\]\s*[:=]\s*([^\r\n]+)/i);
  const towerMatch = content.match(/;\s*(?:wipe\s+tower\s+filament|tower\s+filament)\s*\[g\]\s*[:=]\s*([^\r\n]+)/i);
  const flushGrams = flushMatch ? parseNumberList(flushMatch[1]) : [];
  const towerGrams = towerMatch ? parseNumberList(towerMatch[1]) : [];

  // Tipos e cores dos filamentos configurados
  const typesMatch = content.match(/;\s*filament_type\s*=\s*([^\r\n]+)/i);
  const colorsMatch =
    content.match(/;\s*filament_colour\s*=\s*([^\r\n]+)/i) ||
    content.match(/;\s*filament_color\s*=\s*([^\r\n]+)/i);

  const types = typesMatch ? parseStringList(typesMatch[1]) : [];
  const colors = colorsMatch ? parseStringList(colorsMatch[1]) : [];

  const filaments = [];
  if (perFilGrams.length > 0) {
    perFilGrams.forEach((grams, idx) => {
      const purga = flushGrams[idx] || 0;
      const torre = towerGrams[idx] || 0;
      const totalSlot = grams + purga + torre;
      if (totalSlot <= 0) return;
      const hex = colors[idx] && /^#[0-9a-f]{6}/i.test(colors[idx]) ? colors[idx].slice(0, 7) : '';
      filaments.push({
        slot: idx + 1,
        material: types[idx] || 'PLA',
        hex,
        colorHint: hex ? hexToColorName(hex) : '',
        modelGrams: Number(grams.toFixed(2)),
        flushGrams: Number(purga.toFixed(2)),
        towerGrams: Number(torre.toFixed(2)),
        totalGrams: Number(totalSlot.toFixed(2)),
      });
    });
  } else if (totalWeightFromHeader > 0) {
    const hex = colors[0] && /^#[0-9a-f]{6}/i.test(colors[0]) ? colors[0].slice(0, 7) : '';
    filaments.push({
      slot: 1,
      material: types[0] || 'PLA',
      hex,
      colorHint: hex ? hexToColorName(hex) : '',
      modelGrams: Number(totalWeightFromHeader.toFixed(2)),
      flushGrams: 0,
      towerGrams: 0,
      totalGrams: Number(totalWeightFromHeader.toFixed(2)),
    });
  }

  const totalGrams =
    filaments.reduce((sum, f) => sum + f.totalGrams, 0) || totalWeightFromHeader || 0;
  const { hours, minutes } = secondsToHoursMinutes(seconds);

  const printerMatch = content.match(/;\s*printer_model\s*=\s*([^\r\n]+)/i);

  return {
    source: 'gcode',
    name: cleanModelName(filename),
    printer: printerMatch ? printerMatch[1].trim() : '',
    seconds,
    hours,
    minutes,
    totalGrams: Number(totalGrams.toFixed(2)),
    filaments,
    thumbnailUrl: null,
  };
}

/**
 * Faz parse do XML Metadata/slice_info.config presente dentro de .gcode.3mf do Bambu Studio.
 */
export function parseBambuSliceInfoXml(xmlText, filename = '') {
  const xml = String(xmlText || '');

  function readMeta(key) {
    const re = new RegExp(`<metadata[^>]*key=["']${key}["'][^>]*value=["']([^"']*)["']`, 'i');
    const m = xml.match(re);
    if (m) return m[1];
    const reAlt = new RegExp(`<metadata[^>]*value=["']([^"']*)["'][^>]*key=["']${key}["']`, 'i');
    const m2 = xml.match(reAlt);
    return m2 ? m2[1] : '';
  }

  const predictionSec = parseFloat(readMeta('prediction')) || 0;
  const weightTotal = parseFloat(readMeta('weight')) || 0;
  const printer = readMeta('printer_model_id') || '';

  // Extrai nomes dos objetos na placa
  const objectNames = [];
  const objRegex = /<object\b[^>]*name=["']([^"']+)["']/gi;
  let objMatch;
  while ((objMatch = objRegex.exec(xml)) !== null) {
    const clean = objMatch[1].replace(/\.(stl|3mf|obj|step)$/i, '').trim();
    if (clean && !objectNames.includes(clean)) objectNames.push(clean);
  }

  // Extrai cada <filament ... />
  const filaments = [];
  const filRegex = /<filament\b([^>]*)\/?>/gi;
  let filMatch;
  while ((filMatch = filRegex.exec(xml)) !== null) {
    const attrs = filMatch[1];
    const getAttr = (k) => {
      const am = attrs.match(new RegExp(`${k}=["']([^"']*)["']`, 'i'));
      return am ? am[1] : '';
    };
    const usedG = parseFloat(getAttr('used_g')) || 0;
    if (usedG <= 0) continue;
    const rawHex = getAttr('color');
    const hex = /^#[0-9a-f]{6}/i.test(rawHex) ? rawHex.slice(0, 7) : '';
    const slot = parseInt(getAttr('id'), 10) || filaments.length + 1;
    filaments.push({
      slot,
      material: getAttr('type') || 'PLA',
      hex,
      colorHint: hex ? hexToColorName(hex) : '',
      modelGrams: Number(usedG.toFixed(2)),
      flushGrams: 0,
      towerGrams: 0,
      totalGrams: Number(usedG.toFixed(2)),
    });
  }

  const totalGrams =
    filaments.reduce((sum, f) => sum + f.totalGrams, 0) || weightTotal || 0;
  const { hours, minutes } = secondsToHoursMinutes(predictionSec);

  return {
    source: 'gcode.3mf',
    name: objectNames.length ? objectNames.slice(0, 2).join(' + ') : cleanModelName(filename),
    printer,
    seconds: predictionSec,
    hours,
    minutes,
    totalGrams: Number(totalGrams.toFixed(2)),
    filaments,
    thumbnailUrl: null,
  };
}

/**
 * Lê um arquivo .gcode.3mf ou .gcode selecionado no navegador.
 * Para .gcode grandes, lê apenas os primeiros e últimos 96 KB (onde ficam os metadados).
 */
export async function parseBambuFile(file) {
  if (!file) throw new Error('Nenhum arquivo selecionado.');
  const lowerName = String(file.name || '').toLowerCase();

  if (lowerName.endsWith('.3mf') || lowerName.endsWith('.zip')) {
    const JSZip = await loadJSZip();
    const zip = await JSZip.loadAsync(file);

    const sliceInfoEntry =
      zip.file('Metadata/slice_info.config') ||
      zip.file(/^Metadata\/slice_info\.config$/i)[0];

    let parsed = null;
    if (sliceInfoEntry) {
      const xmlText = await sliceInfoEntry.async('text');
      parsed = parseBambuSliceInfoXml(xmlText, file.name);
    }

    // Tenta enriquecer (ou usar como fallback) com o cabeçalho/rodapé do gcode interno
    const gcodeEntries = zip.file(/^Metadata\/plate_\d+\.gcode$/i);
    if (gcodeEntries.length > 0) {
      const gcodeText = await gcodeEntries[0].async('text');
      const snippet =
        gcodeText.length > 180_000
          ? `${gcodeText.slice(0, 90_000)}\n${gcodeText.slice(-90_000)}`
          : gcodeText;
      const fromGcode = parseBambuGcodeText(snippet, file.name);

      if (!parsed) {
        parsed = { ...fromGcode, source: 'gcode.3mf' };
      } else {
        if (!parsed.seconds && fromGcode.seconds) {
          parsed.seconds = fromGcode.seconds;
          parsed.hours = fromGcode.hours;
          parsed.minutes = fromGcode.minutes;
        }
        if (parsed.filaments.length === 0 && fromGcode.filaments.length > 0) {
          parsed.filaments = fromGcode.filaments;
          parsed.totalGrams = fromGcode.totalGrams;
        }
        if (!parsed.printer && fromGcode.printer) parsed.printer = fromGcode.printer;
      }
    }

    if (!parsed || (parsed.seconds === 0 && parsed.totalGrams === 0)) {
      throw new Error(
        'Este arquivo .3mf não contém dados de fatiamento. Exporte como ".gcode.3mf" (Exportar arquivo fatiado) no Bambu Studio.'
      );
    }

    const thumbEntries = zip.file(/^Metadata\/plate_\d+\.png$/i);
    if (thumbEntries.length > 0) {
      const blob = await thumbEntries[0].async('blob');
      parsed.thumbnailUrl = URL.createObjectURL(blob);
    }

    return parsed;
  }

  if (lowerName.endsWith('.gcode') || lowerName.endsWith('.gco') || lowerName.endsWith('.txt')) {
    const CHUNK = 96 * 1024;
    let snippet;
    if (file.size > CHUNK * 2) {
      const head = await file.slice(0, CHUNK).text();
      const tail = await file.slice(file.size - CHUNK).text();
      snippet = `${head}\n${tail}`;
    } else {
      snippet = await file.text();
    }
    const parsed = parseBambuGcodeText(snippet, file.name);
    if (parsed.seconds === 0 && parsed.totalGrams === 0) {
      throw new Error(
        'Não foi possível encontrar tempo ou peso de filamento neste G-code. Verifique se o arquivo foi gerado pelo Bambu Studio / OrcaSlicer.'
      );
    }
    return parsed;
  }

  throw new Error('Formato não suportado. Selecione um arquivo .gcode.3mf ou .gcode do Bambu Studio.');
}

/**
 * Casa cada filamento detectado no arquivo Bambu com o filamento mais provável do catálogo CRE.
 */
export function matchBambuFilaments(parsedFilaments, catalogFilaments) {
  const catalog = Array.isArray(catalogFilaments) ? catalogFilaments : [];
  return (parsedFilaments || []).map((pf) => {
    const targetMat = stripAccents(pf.material || 'pla');
    const targetColor = stripAccents(pf.colorHint || '');
    const paletteEntry = COLOR_PALETTE.find((p) => p.name === targetColor);
    const aliases = paletteEntry ? paletteEntry.aliases : targetColor ? [targetColor] : [];

    let best = null;
    let bestScore = -1;

    for (const fil of catalog) {
      let score = 0;
      const filMat = stripAccents(fil.material || '');
      const filCor = stripAccents(fil.cor || '');
      const filHex = String(fil.hex || '').trim().toLowerCase();

      if (filMat && targetMat && (filMat === targetMat || filMat.includes(targetMat) || targetMat.includes(filMat))) {
        score += 4;
      }
      if (pf.hex && filHex && pf.hex.toLowerCase() === filHex) {
        score += 10;
      } else if (aliases.some((alias) => filCor.includes(alias))) {
        score += 6;
      }
      if ((fil.status || 'Ativo') === 'Ativo') {
        score += 1;
      }

      if (score > bestScore) {
        bestScore = score;
        best = fil;
      }
    }

    return {
      ...pf,
      matchedFilamentId: best ? String(best.id) : '',
      matchedLabel: best ? `${best.marca || ''} ${best.material || ''} (${best.cor || ''})`.trim() : '',
      matchConfidence: bestScore >= 10 ? 'high' : bestScore >= 5 ? 'medium' : 'low',
    };
  });
}
