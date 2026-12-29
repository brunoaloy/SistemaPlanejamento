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

test('UPS do dia somam o programado e o executado e avisam quando falta', async () => {
  const { calendarServiceTotal } = await vite.ssrLoadModule('/src/planning/calendarSummary.ts');
  const { allowedLoadMetric } = await vite.ssrLoadModule('/src/planning/calendarDay.ts');
  const p = (qtd_ups, status = '') => ({ status, lookup: { qtd_ups } });
  const total = calendarServiceTotal([p('2.64', 'Executado'), p('3'), p(null)]);
  assert.equal(total.upsLabel, '5,64*');
  assert.equal(total.executedUps, 2.64);
  assert.equal(calendarServiceTotal([p(null)]).upsLabel, '—');
  // UPS não é valor financeiro: aparece para todos os cargos
  assert.equal(allowedLoadMetric('ups', false), 'ups');
});

test('extras em aberto sem data ganham página própria e não entram na semana', async () => {
  const { meetingSlides } = await vite.ssrLoadModule('/src/reports/meeting.ts');
  const totals = { extra: 0, extra_executed: 0, extra_pending: 0, not_executed: 0 };
  const plan = { as_of: '2026-12-29' };
  const report = { start: '2027-01-04', end: '2027-01-10', week: 1, totals, plan, teams: [], reasons: [], extra_items: [],
    undated: { open: 140, executed: 56, months: { '2026-10': 39, '2026-11': 39, '2026-12': 62 } } };
  const pages = meetingSlides(report, ['extras']);
  assert.equal(pages.length, 1);
  assert.deepEqual(pages[0].bars.map(b => [b.name, b.value]), [
    ['Ocorrências de 12/2026', '62'], ['Ocorrências de 11/2026', '39'], ['Ocorrências de 10/2026', '39']]);
  assert.match(pages[0].note, /Nenhuma extra com data neste período\. 140 em aberto/);
  // Sem fila, continua a página vazia de sempre
  assert.deepEqual(meetingSlides({ ...report, undated: { open: 0, executed: 0 } }, ['extras'])[0].rows, []);
});

test('retorno de campo mostra motivo e observação, próprios ou do agendamento anterior', async () => {
  const { fieldReturn } = await vite.ssrLoadModule('/src/planning/FieldReturn.tsx');
  const own = fieldReturn({ status: 'Reprogramar', reason: 'Sem acesso', observation: ' Portão fechado ' });
  assert.deepEqual([own.label, own.reason, own.observation], ['Retorno de campo', 'Sem acesso', 'Portão fechado']);
  const last_return = { status: 'Não executado', reason: 'Fio 6', observation: '', scheduled_date: '2026-12-21' };
  const past = fieldReturn({ status: '', reason: '', observation: '', last_return });
  assert.deepEqual([past.label, past.status, past.reason], ['Retorno anterior de 21/12/2026', 'Não executado', 'Fio 6']);
  assert.equal(fieldReturn({ status: 'Executado', reason: 'Executado', observation: '' }), null);
  assert.equal(fieldReturn({ status: '', reason: '', observation: '' }), null);
});

test('equipes de fora entram nas extras e não criam linha no calendário', async () => {
  const { outsideTeams, calendarRows } = await vite.ssrLoadModule('/src/planning/ExtraTeams.tsx');
  const teams = [
    { code: 'RS-OSO-O001M', category: 'primaria' },
    { code: 'RS-OSO-V001M', category: 'retorno' },
    { code: 'Emergencial', category: 'especial' },
  ];
  const used = ['RS-POA-O026M', 'RS-OSO-V001M', '', 'DOUGLAS SOUZA', 'RS-OSO-O001M'];
  assert.deepEqual(outsideTeams(['RS-OSO-O001M'], teams, used), ['RS-OSO-V001M', 'RS-POA-O026M']);
  assert.deepEqual(calendarRows(['A', 'B'], ['B', 'RS-OSO-V001M']), ['A', 'B']);
  assert.deepEqual(calendarRows(['A'], ['', 'RS-OSO-V001M']), ['A', '']);
});
