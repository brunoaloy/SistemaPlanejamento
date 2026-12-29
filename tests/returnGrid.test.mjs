import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createServer } from 'vite';

const vite = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
});
after(() => vite.close());
const { insertObservation, joinObservation, pasteReturnGrid } = await vite.ssrLoadModule('/src/returnBulkGrid.ts');

test('colar na observação soma ao texto que já existe', () => {
  assert.equal(joinObservation('Chuva', 'Falta de material'), 'Chuva - Falta de material');
  assert.equal(joinObservation('', 'Nova'), 'Nova');
  assert.equal(joinObservation('Chuva', ''), 'Chuva');
  // colar duas vezes não repete
  assert.equal(joinObservation('Chuva - Falta de material', 'falta de material'), 'Chuva - Falta de material');
  assert.deepEqual(insertObservation('Chuva', 'forte\n', 5, 5), { value: 'Chuva forte', caret: 11 });
  assert.deepEqual(insertObservation('Chuva forte', 'muito ', 6, 6), { value: 'Chuva muito forte', caret: 12 });
  assert.equal(insertObservation('Chuva', 'Sol', 0, 5).value, 'Sol');
});

test('bloco do Excel troca status e motivo e preserva a observação', () => {
  const before = [['Executado', 'A', 'Antiga'], ['', '', '']];
  const { matrix, kept } = pasteReturnGrid(before, [['Reprogramar', 'B', 'Nova'], ['Executado', '', 'Outra']], 0, 0);
  assert.deepEqual(matrix, [['Reprogramar', 'B', 'Antiga - Nova'], ['Executado', '', 'Outra']]);
  assert.equal(kept, 1);
  assert.equal(before[0][2], 'Antiga');
});
