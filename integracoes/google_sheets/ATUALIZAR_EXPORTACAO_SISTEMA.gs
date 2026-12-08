/**
 * Sistema de Planejamento - espelho de valores da planilha oficial.
 * Copia somente os valores exibidos das colunas usadas pelo sistema.
 * Nenhuma fórmula é copiada para EXPORT_SISTEMA.
 *
 * Origem: aba gid 0 (configurável em SOURCE_GID).
 * Destino: aba EXPORT_SISTEMA.
 */
const SOURCE_GID = 0;
const EXPORT_SHEET_NAME = 'EXPORT_SISTEMA';
const MAX_EXPORT_ROWS = 100000;
const SCAN_CHUNK_ROWS = 3000;
const COPY_CHUNK_ROWS = 1500;

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Sistema de Planejamento')
    .addItem('Atualizar espelho de valores', 'atualizarExportacaoSistema')
    .addToUi();
}

function atualizarExportacaoSistema() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const source = ss.getSheetById(SOURCE_GID);
  if (!source) {
    throw new Error('A aba de origem gid=' + SOURCE_GID + ' não foi encontrada.');
  }
  if (source.getName() === EXPORT_SHEET_NAME) {
    throw new Error('A aba de origem não pode ser EXPORT_SISTEMA.');
  }

  const physicalLastRow = source.getLastRow();
  if (physicalLastRow < 1) {
    throw new Error('A aba de origem está vazia.');
  }
  if (physicalLastRow > MAX_EXPORT_ROWS) {
    throw new Error('A aba possui ' + physicalLastRow + ' linhas com conteúdo/fórmulas. O limite desta rotina é ' + MAX_EXPORT_ROWS + '.');
  }

  const lastDataRow = localizarUltimaLinhaMapeada_(source, physicalLastRow);
  if (lastDataRow < 1) {
    throw new Error('Não foi encontrado cabeçalho na aba de origem.');
  }

  // Valida o cabeçalho obrigatório antes de limpar a aba-espelho.
  const header = montarLinhaExportada_(source, 1, 1)[0];
  const orderHeader = normalizarCabecalho_(header[2]);
  if (orderHeader.indexOf('ORDEM') < 0 || orderHeader.indexOf('EXECUCAO') < 0) {
    throw new Error('A coluna C da origem precisa conter o cabeçalho ORDEM DE EXECUÇÃO. Encontrado: ' + String(header[2] || '(vazio)'));
  }

  let target = ss.getSheetByName(EXPORT_SHEET_NAME);
  if (!target) target = ss.insertSheet(EXPORT_SHEET_NAME);
  if (target.getMaxRows() < lastDataRow) {
    target.insertRowsAfter(target.getMaxRows(), lastDataRow - target.getMaxRows());
  }
  if (target.getMaxColumns() < 26) {
    target.insertColumnsAfter(target.getMaxColumns(), 26 - target.getMaxColumns());
  }
  target.clearContents();

  for (let start = 1; start <= lastDataRow; start += COPY_CHUNK_ROWS) {
    const count = Math.min(COPY_CHUNK_ROWS, lastDataRow - start + 1);
    const values = montarLinhaExportada_(source, start, count);
    // setValues interpreta textos que começam com '=' como fórmula. O apóstrofo
    // inicial protege esses raros textos; o Sheets não o exibe ao usuário.
    for (let r = 0; r < values.length; r++) {
      for (let c = 0; c < values[r].length; c++) {
        if (typeof values[r][c] === 'string' && values[r][c].startsWith('=')) {
          values[r][c] = "'" + values[r][c];
        }
      }
    }
    target.getRange(start, 1, count, 26).setValues(values);
  }

  target.setFrozenRows(1);
  ss.setActiveSheet(target);
  SpreadsheetApp.getUi().alert(
    'Espelho atualizado com sucesso!\n\n' +
    'Aba: ' + EXPORT_SHEET_NAME + '\n' +
    'Linhas exportadas: ' + Math.max(0, lastDataRow - 1) + '\n\n' +
    'Os dados foram copiados como valores exibidos, sem fórmulas.\n' +
    'Use o gid desta aba no painel Integração Google Sheets do site.'
  );
}

function localizarUltimaLinhaMapeada_(sheet, physicalLastRow) {
  // Procura de baixo para cima, mas lê somente as colunas utilizadas pelo site:
  // A:R, T:X e Z. S e Y, que não são importadas, nem entram na varredura.
  for (let end = physicalLastRow; end >= 1; end -= SCAN_CHUNK_ROWS) {
    const start = Math.max(1, end - SCAN_CHUNK_ROWS + 1);
    const count = end - start + 1;
    const block = montarLinhaExportada_(sheet, start, count);
    for (let i = block.length - 1; i >= 0; i--) {
      if (block[i].some(value => String(value == null ? '' : value).trim() !== '')) {
        return start + i;
      }
    }
  }
  return 0;
}

function montarLinhaExportada_(sheet, startRow, numRows) {
  const aR = sheet.getRange(startRow, 1, numRows, 18).getDisplayValues(); // A:R
  const tX = sheet.getRange(startRow, 20, numRows, 5).getDisplayValues(); // T:X
  const z = sheet.getRange(startRow, 26, numRows, 1).getDisplayValues(); // Z
  const output = new Array(numRows);
  for (let i = 0; i < numRows; i++) {
    // Mantém as posições originais A:Z. S e Y ficam vazias deliberadamente.
    output[i] = aR[i].concat([''], tX[i], [''], z[i]);
  }
  return output;
}

function normalizarCabecalho_(value) {
  return String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}
