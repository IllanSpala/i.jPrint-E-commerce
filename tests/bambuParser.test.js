import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanModelName,
  hexToColorName,
  matchBambuFilaments,
  parseBambuGcodeText,
  parseBambuSliceInfoXml,
  parseTimeTextToSeconds,
} from '../src/lib/cre/bambuParser.js';

test('parseBambuGcodeText lê tempo total, multi-filamentos, purga, torre e cores do Bambu Studio', () => {
  const sampleGcode = `
; HEADER_BLOCK_START
; BambuStudio 01.10.01.50
; model printing time: 1h 45m 10s; total estimated time: 2h 05m 30s
; total filament used [g] = 58.60
; filament used [g] = 42.30, 10.20, 0.00
; flushed filament [g] = 3.10, 1.50, 0.00
; wipe tower filament [g] = 1.00, 0.50, 0.00
; filament_type = PLA;PETG;PLA
; filament_colour = #111111;#F5F5F5;#FF0000
; printer_model = Bambu Lab A1
; HEADER_BLOCK_END
`;

  const res = parseBambuGcodeText(sampleGcode, '2026-12-02_18-40-12_vaso_espiral.gcode');
  assert.equal(res.name, 'vaso espiral');
  assert.equal(res.printer, 'Bambu Lab A1');
  assert.equal(res.hours, 2);
  assert.equal(res.minutes, 6); // 2h 05m 30s arredonda para cima em minutos -> 2h 06min
  assert.equal(res.filaments.length, 2);
  assert.equal(res.filaments[0].material, 'PLA');
  assert.equal(res.filaments[0].colorHint, 'preto');
  assert.equal(res.filaments[0].modelGrams, 42.3);
  assert.equal(res.filaments[0].flushGrams, 3.1);
  assert.equal(res.filaments[0].towerGrams, 1);
  assert.equal(res.filaments[1].material, 'PETG');
  assert.equal(res.filaments[1].colorHint, 'branco');
  assert.equal(res.totalGrams, 58.6);
});

test('parseBambuSliceInfoXml extrai tempo, objetos e filamentos de Metadata/slice_info.config', () => {
  const sampleXml = `
<?xml version="1.0" encoding="UTF-8"?>
<config>
  <plate>
    <metadata key="prediction" value="5400"/>
    <metadata key="weight" value="31.4"/>
    <metadata key="printer_model_id" value="N2S"/>
    <object identify_id="1" name="Suporte_Headset.stl" skipped="false"/>
    <filament id="1" type="PLA" color="#E62222" used_m="7.1" used_g="21.4"/>
    <filament id="2" type="PLA" color="#1B1B1B" used_m="3.3" used_g="10.0"/>
    <filament id="3" type="PLA" color="#FFFFFF" used_m="0" used_g="0"/>
  </plate>
</config>
`;

  const res = parseBambuSliceInfoXml(sampleXml, 'placa1.gcode.3mf');
  assert.equal(res.name, 'Suporte_Headset');
  assert.equal(res.hours, 1);
  assert.equal(res.minutes, 30);
  assert.equal(res.totalGrams, 31.4);
  assert.equal(res.filaments.length, 2);
  assert.equal(res.filaments[0].colorHint, 'vermelho');
  assert.equal(res.filaments[1].colorHint, 'preto');
});

test('matchBambuFilaments casa automaticamente por material e cor aproximada', () => {
  const catalog = [
    { id: 1, marca: 'Voolt', material: 'PLA', cor: 'Preto Fosco', status: 'Ativo' },
    { id: 2, marca: '3D Lab', material: 'PETG', cor: 'Branco Neve', status: 'Ativo' },
    { id: 3, marca: '3D Lab', material: 'PLA', cor: 'Vermelho Carmim', status: 'Ativo' },
  ];

  const matched = matchBambuFilaments(
    [
      { slot: 1, material: 'PLA', hex: '#d92626', colorHint: hexToColorName('#d92626'), totalGrams: 25 },
      { slot: 2, material: 'PETG', hex: '#fafafa', colorHint: hexToColorName('#fafafa'), totalGrams: 12 },
    ],
    catalog
  );

  assert.equal(matched[0].matchedFilamentId, '3');
  assert.equal(matched[1].matchedFilamentId, '2');
  assert.equal(cleanModelName('2026-12-02_10-00-00_chaveiro_logo.gcode.3mf'), 'chaveiro logo');
  assert.equal(parseTimeTextToSeconds('1d 2h 3m 4s'), 86400 + 7200 + 180 + 4);
});
