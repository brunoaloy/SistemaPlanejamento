import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createServer } from 'vite';

const vite = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
});
after(() => vite.close());
const { matchesUnavailability, noUnavailabilityFilter } = await vite.ssrLoadModule(
  '/src/planning/unavailabilityFilter.ts',
);

test('filtros das indisponibilidades', () => {
  const row = (team_code, start_date, end_date, type = 'Folga', observation = '') => ({
    team_code, start_date, end_date, type, observation, description: 'Turno Inteiro', created_by: 'Gilmar',
  });
  const past = [row('P001M', '2026-12-20', '2026-12-21')];
  const now = [row('P001M', '2026-12-28', '2027-01-02', 'Férias', 'Recesso'), row('T001M', '2026-12-28', '2027-01-02', 'Férias', 'Recesso')];
  const next = [row('V002M', '2027-01-10', '2027-01-10')];
  const shown = change =>
    [past, now, next].filter(group => matchesUnavailability(group, { ...noUnavailabilityFilter, ...change }, '2026-12-29'));
  assert.equal(shown({}).length, 3);
  assert.deepEqual(shown({ when: 'today' }), [now]);
  assert.deepEqual(shown({ when: 'next' }), [next]);
  assert.deepEqual(shown({ when: 'past' }), [past]);
  // qualquer equipe do lançamento serve, e ele continua inteiro
  assert.deepEqual(shown({ team: 'T001M' }), [now]);
  assert.deepEqual(shown({ team: 'P001M', type: 'Folga' }), [past]);
  // o período pega quem tem qualquer dia dentro dele
  assert.deepEqual(shown({ start: '2027-01-01', end: '2027-01-05' }), [now]);
  assert.deepEqual(shown({ end: '2026-12-21' }), [past]);
  // sem acento, maiúscula ou ordem das palavras
  assert.deepEqual(shown({ search: ' RECESSO ferias ' }), [now]);
  assert.equal(shown({ search: 'inexistente' }).length, 0);
});
