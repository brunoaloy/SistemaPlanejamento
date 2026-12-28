import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

// Carrega TS/TSX sem abrir uma porta, iniciar o backend ou usar o proxy do aplicativo.
const vite = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
  esbuild: { jsx: 'automatic' },
});
after(() => vite.close());
const { profileSectionAllowed, accountAbilities } = await vite.ssrLoadModule('/src/accounts/permissions.ts');
const { calendarServiceTotal, calendarExecutionGoal } = await vite.ssrLoadModule('/src/planning/calendarSummary.ts');
const { programNeedsShutdown, needsSchedule } = await vite.ssrLoadModule('/src/planning/intervention.ts');
const { bulkReady } = await vite.ssrLoadModule('/src/planning/models.ts');
const { baseVisibleHeaders } = await vite.ssrLoadModule('/src/database/columns.ts');
const { RecordsPagination } = await vite.ssrLoadModule('/src/shared/Pagination.tsx');

test('menu distingue administração, supervisão e visualização financeira', () => {
  const supervisor = { role: 'user', profile: 'supervisor', can_view_values: true };
  assert.equal(profileSectionAllowed(supervisor, 'Relatórios'), true);
  assert.equal(profileSectionAllowed(supervisor, 'Atualizar sistema'), false);
  assert.equal(profileSectionAllowed({ ...supervisor, can_view_values: false }, 'Relatórios'), false);
  assert.equal(profileSectionAllowed({ role: 'admin' }, 'Atualizar sistema'), true);
});

test('perfil mostra só o que o cargo permite, mesmo com módulos marcados', () => {
  const all = ['planning', 'returns', 'unavailability', 'extra_demands'];
  const active = (user) => accountAbilities({ role: 'user', write_modules: all, ...user }).filter((item) => item.on).length;
  assert.equal(active({ profile: 'viewer' }), 0);
  assert.equal(active({ profile: 'finance', can_view_values: true, can_export: true }), 3);
  assert.equal(active({ profile: 'planner' }), 3);
  assert.equal(active({ profile: 'supervisor', can_view_values: true, can_export: true }), 6);
  assert.equal(active({ profile: 'supervisor', write_modules: ['planning'] }), 1);
  assert.equal(active({ role: 'admin' }), 8);
});

test('meta considera o valor executado, mesmo com outras ordens programadas', () => {
  const total = calendarServiceTotal([
    { status: 'Executado', service_price: { program_cents: 1500 } },
    { status: 'Não executado', service_price: { program_cents: 2500 } },
  ]);
  assert.equal(total.cents, 4000);
  assert.equal(total.executedCents, 1500);
  assert.equal(calendarExecutionGoal(2000, total).tone, 'below');
  assert.equal(calendarExecutionGoal(1500, total).tone, 'met');
});

test('execução sem preço mantém a contagem e sinaliza valor parcial', () => {
  const total = calendarServiceTotal([{ status: 'Executado' }]);
  assert.equal(total.executed, 1);
  assert.equal(total.executedExcluded, 1);
  assert.equal(calendarExecutionGoal(2000, total).tone, 'partial');
});

test('escolha explícita de desligamento prevalece sobre a descrição', () => {
  const ordem = { authorization: 'DESLIGAMENTO SI 123' };
  assert.equal(programNeedsShutdown(ordem), true);
  assert.equal(programNeedsShutdown({ ...ordem, shutdown_mode: 'without_shutdown' }), false);
  assert.equal(programNeedsShutdown({ shutdown_mode: 'with_shutdown' }), true);
});

test('demanda pendente precisa de equipe e data', () => {
  const extra = { status: 'Pendente', scheduled_date: '2027-01-04' };
  assert.equal(needsSchedule(extra), true);
  assert.equal(needsSchedule({ ...extra, team_code: 'TESTE' }), false);
  assert.equal(needsSchedule({ status: 'Reprogramada', team_code: 'TESTE' }), true);
});

test('lançamento com pendência anterior exige permissão e motivo', () => {
  const item = { found: true, eligible: false, open_past: { can_return: true } };
  assert.equal(bulkReady(item), false);
  assert.equal(bulkReady({ ...item, previousReason: 'Chuva' }), true);
  assert.equal(bulkReady({ ...item, previousReason: 'Chuva', open_past: { can_return: false } }), false);
});

test('base mantém origem no início e omite colunas internas e repetidas', () => {
  assert.deepEqual(baseVisibleHeaders(['AL', 'Executado', 'ORIGEM', 'AL']), ['ORIGEM', 'AL']);
});

test('última página indica o intervalo de registros visíveis', () => {
  const html = renderToStaticMarkup(createElement(RecordsPagination, {
    label: 'Teste', page: 1, pageSize: 25, total: 28, visibleCount: 3,
    onPage() {}, onPageSize() {},
  }));
  assert.match(html, /26–28 de 28/);
  for (const size of [10, 25, 50, 100]) assert.ok(html.includes('value="' + size + '"'));
});
