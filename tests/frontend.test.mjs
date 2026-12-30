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
const { calendarDay, allowedLoadMetric, loadValue, loadLabel } = await vite.ssrLoadModule('/src/planning/calendarDay.ts');
const { default: WeekBoard } = await vite.ssrLoadModule('/src/planning/WeekBoard.tsx');
const { RecordsPagination } = await vite.ssrLoadModule('/src/shared/Pagination.tsx');
const { meetingSlides, allSections } = await vite.ssrLoadModule('/src/reports/meeting.ts');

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

const fixture = (overrides = {}) => calendarDay({
  team: 'TESTE', day: '2026-12-28', today: '2026-12-28', target: 20000,
  programs: [], extras: [], unavailable: [], shutdowns: [], ...overrides,
});
const order = (id, cents, status = '') => ({
  id, execution_order: String(id), status, service_price: { program_cents: cents },
});

test('mapa distingue a carga programada da execução e da produção', () => {
  const cell = fixture({ programs: [order(1, 12000, 'Executado'), order(2, 15000, 'Não executado')] });
  assert.equal(loadValue(cell, 'services'), 2);
  assert.equal(loadValue(cell, 'executed'), 1);
  assert.equal(loadValue(cell, 'planned'), 27000);
  assert.equal(loadValue(cell, 'produced'), 12000);
  assert.equal(loadLabel(cell, 'ratio'), '135%');
});

test('valores parciais ficam sinalizados e ausência de meta não vira zero', () => {
  const cell = fixture({ programs: [order(1, 12000), order(2, null, 'Executado')] });
  assert.match(loadLabel(cell, 'planned'), /120\*$/);
  assert.equal(loadLabel(cell, 'ratio'), '60%*');
  assert.equal(loadValue(cell, 'produced'), null);
  assert.equal(loadValue({ ...cell, target: undefined }, 'ratio'), null);
  assert.equal(loadValue({ ...cell, target: 0 }, 'ratio'), null);
  assert.equal(loadValue(fixture({ programs: [order(1, 0)] }), 'planned'), 0);
  assert.equal(loadValue(fixture({ programs: [order(1, null)] }), 'planned'), null);
});

test('dia futuro sem retorno não informa produção zero', () => {
  const cell = fixture({ programs: [order(1, 300)], day: '2027-01-01' });
  assert.equal(loadValue(cell, 'executed'), null);
  assert.equal(loadValue(cell, 'produced'), null);
  assert.equal(loadValue({ ...cell, today: cell.day }, 'produced'), 0);
});

test('apoio e demanda extra aparecem sem criar serviço ou faturamento', () => {
  const cell = fixture({
    extras: [{ id: 1 }], shutdowns: [{ teams: ['TESTE', 'APOIO'] }], unavailable: [{ type: 'Folga' }],
  });
  assert.equal(cell.filled, true);
  assert.equal(cell.conflict, true);
  assert.equal(cell.shutdownTeams, 2);
  assert.equal(cell.total.programmed, 0);
  assert.equal(loadValue(cell, 'planned'), null);
  assert.equal(fixture().filled, false);
});

test('alertas de capacidade e retorno podem coexistir', () => {
  const cell = fixture({ programs: [order(1, 100), order(2, 200)], today: '2026-12-29', limit: 1 });
  assert.equal(cell.overCapacity, true);
  assert.equal(cell.overdue, true);
  assert.equal(cell.alerts.length, 2);
});

test('aviso de meta só vale de hoje em diante, com preços completos e sem desligamento', () => {
  const low = { programs: [order(1, 12000)], goalFloor: 80 };
  assert.deepEqual(fixture(low).alerts, ['Programado: 60% da meta']);
  assert.equal(fixture({ ...low, programs: [order(1, 16000)] }).belowGoal, false);
  assert.equal(fixture({ ...low, today: '2026-12-29' }).belowGoal, false);
  assert.equal(fixture({ ...low, programs: [order(1, 12000), order(2, null)] }).belowGoal, false);
  assert.equal(fixture({ ...low, shutdowns: [{ teams: ['TESTE'] }] }).belowGoal, false);
  assert.equal(fixture({ ...low, target: undefined }).belowGoal, false);
  assert.equal(fixture({ programs: low.programs }).belowGoal, false);
});

test('sem acesso financeiro, as grades semanais omitem preços e metas inclusive nos rótulos', () => {
  for (const metric of ['planned', 'produced', 'ratio']) assert.equal(allowedLoadMetric(metric, false), 'services');
  assert.equal(allowedLoadMetric('executed', false), 'executed');
  const dates = ['2026-12-28','2026-12-29','2026-12-30','2026-12-31','2027-01-01','2027-01-02','2027-01-03'];
  for (const view of ['coast', 'lines', 'heat']) {
    const html = renderToStaticMarkup(createElement(WeekBoard, {
      view, dates, today: dates[0], teams: ['TESTE'], pinned: [], matches: new Set([1]),
      search: '', selected: null, compact: false, canViewValues: false,
      readDay: (team, day) => fixture({ team, day, goalFloor: 80, target: 200000, programs: day === dates[0] ? [order(1, 97537)] : [] }),
    }));
    assert.doesNotMatch(html, /R\$|97537|% da meta|meta diária|Programado \/ meta|Produzido/i);
    assert.match(html, /03\/01\/2027/);
    assert.equal((html.match(/class="wb-cell"/g) || []).length, 7);
  }
});

test('Faixas do Litoral une dias de serviço e distingue folga e apoio na virada de ano', () => {
  const dates = ['2026-12-28','2026-12-29','2026-12-30','2026-12-31','2027-01-01','2027-01-02','2027-01-03'];
  const team = 'RS-OSO-P001M';
  const html = renderToStaticMarkup(createElement(WeekBoard, {
    view: 'coast', dates, today: dates[0], teams: [team], pinned: [team], matches: new Set([1]),
    search: '', selected: null, compact: false, canViewValues: true,
    readDay: (team, day) => fixture({
      team, day, programs: day <= dates[1] ? [order(1, 11000, 'Executado')] : [],
      goalFloor: 80, unavailable: day === dates[2] ? [{ type: 'Folga' }] : [],
      shutdowns: day === dates[4] ? [{ teams: [team, 'APOIO'] }] : [],
    }),
  }));
  assert.match(html, /Semana 53/);
  assert.match(html, /Equipes de poda/);
  assert.match(html, /Desafixar RS-OSO-P001M/);
  assert.match(html, /2 serviços na semana/);
  assert.match(html, /data-band="work" data-left="false" data-right="true"/);
  assert.match(html, /data-band="work" data-left="true" data-right="false"/);
  assert.match(html, /data-band="off" data-left="false" data-right="false"/);
  assert.match(html, /data-band="event"/);
  assert.match(html, /Desligamento · 2 equipes/);
  assert.match(html, /55% da meta/);
  assert.match(html, /R\$\s*110/);
  assert.match(html, /Meta diária/);
});

test('mapa de extras separa os defeitos e conta cada ocorrência uma vez no mesmo lugar', async () => {
  const { defect, repeated } = await vite.ssrLoadModule('/src/extraPlaces.ts');
  assert.equal(defect('SUBSTITUIÇÃO DE CHAVE NO POSTE'), 'Chave');
  assert.equal(defect('Substituicao de poste BT'), 'Poste');
  assert.equal(defect(''), 'Sem descrição');
  const at = (id, occurrence, place = 'sheet', lat = -29.9) => ({ id, occurrence, place, lat, lng: -50.1, anomaly_description: '' });
  assert.equal(repeated([at(1, 'A'), at(2, 'A')]).length, 0);
  assert.equal(repeated([at(1, 'A'), at(2, 'B'), at(3, 'B')])[0].events, 2);
  assert.equal(repeated([at(1, 'A'), at(2, 'B', 'near')]).length, 0);
  assert.equal(repeated([at(1, 'A'), at(2, 'B', 'sheet', null)]).length, 0);
});

test('filtro mostra e pesquisa datas como dia/mês/ano', async () => {
  const { optionText, optionMatches } = await vite.ssrLoadModule('/src/shared/Filters.tsx');
  assert.equal(optionText('2026-05-29'), '29/05/2026');
  assert.equal(optionText('RS-OSO-P001M'), 'RS-OSO-P001M');
  assert.equal(optionText('__blank__'), 'Sem data / sem status');
  assert.equal(optionMatches('2026-05-29', '29/05'), true);
  assert.equal(optionMatches('2026-05-29', '05/2026'), true);
  assert.equal(optionMatches('2026-05-29', '30/05'), false);
});


function reportFixture() {
  const totals = {
    scheduled: 9, executed: 5, no_return: 3, reschedule: 0, not_executed: 1, executed_ups: 2,
    ups: 5, price_cents: 10000, executed_price_cents: 7500, executed_without_total: 0,
    extra: 3, extra_executed: 1, extra_pending: 1,
  };
  return {
    totals, start: '2026-12-28', end: '2027-01-03', week: 53,
    plan: { as_of: '2026-12-29', total: 50, executed: 25, period_total: 8, period_executed: 5,
      period_no_return: 2, period_reschedule: 0, period_not_executed: 1 },
    teams: Array.from({length: 9}, (_, i) => ({
      ...totals, team: 'T' + i, scheduled: 1, executed: +(i < 5), extra: i ? 0 : 3,
    })),
    reasons: [{label: 'Chuva', count: 1}],
    extra_items: ['Pendente', 'Executado', 'Reprogramada'].map(status => ({
      team: 'T0', status, occurrence: 'Evento', description: 'Substituir poste',
    })),
  };
}

test('roteiro pagina equipes e omite valores e motivos a pedido', () => {
  const d = reportFixture();
  const deck = meetingSlides(d, allSections.filter(k => !['finance', 'reasons'].includes(k)));
  assert.deepEqual(deck.filter(s => s.group === 'teams').map(s => s.rows.length), [7, 2]);
  assert.doesNotMatch(JSON.stringify(deck), /Chuva|R\$|Valor produzido/);
  assert.match(JSON.stringify(meetingSlides(d, ['finance'])), /R\$/);
  assert.deepEqual(meetingSlides(d, []), []);
});

test('roteiro distingue OS do plano, programações e ocorrências extras concluídas', () => {
  const [plan, overview, extra, attended] = meetingSlides(reportFixture(), ['plan', 'overview', 'extras']);
  assert.deepEqual(plan.bars.map(b => b.ratio), [0.5, 0.625]);
  assert.deepEqual(overview.facts[0], ['Programadas', '9']);
  assert.deepEqual(extra.rows, [['T0', '3', '1', '1', '1']]);
  assert.equal(attended.bars[0].value, '1');
  assert.equal(attended.bars[0].name, 'Evento');
});

test('roteiro de dia sem atividade não cria resultados nem percentuais fictícios', () => {
  const d = reportFixture();
  d.end = d.start;
  d.teams = d.reasons = d.extra_items = [];
  for (const key in d.totals) d.totals[key] = 0;
  for (const key in d.plan) if (key !== 'as_of') d.plan[key] = 0;
  const pages = meetingSlides(d, allSections);
  assert.equal(pages[0].title, 'Fechamento diário');
  assert.ok(pages[1].bars.every(x => x.ratio === 0 && x.value.endsWith('—')));
  assert.doesNotMatch(JSON.stringify(pages), /NaN|Infinity|undefined/);
  assert.deepEqual(pages.find(s => s.group === 'extras').rows, []);
});

test('filtro de pacote aparece no período e tira as extras do roteiro', () => {
  const pages = meetingSlides({ ...reportFixture(), packs: ['PLANO_OUTUBRO'] }, allSections);
  assert.match(pages[0].note, /\nPLANO OUTUBRO$/);
  assert.ok(pages.every(page => page.group !== 'extras'));
  assert.match(meetingSlides({ ...reportFixture(), packs: ['A', 'B', 'C'] }, allSections)[0].note, /3 pacotes$/);
});

test('qualquer cor principal mantém os textos legíveis', async () => {
  const { palette, contrast, readLook, lookCss, DEFAULT_LOOK, PRESETS } = await vite.ssrLoadModule('/src/theme/look.ts');
  const accents = ['#000000', '#ffffff', '#ffff00', '#00ff00', '#ff0000', '#0000ff', '#ff00ff', '#7f7f7f', ...PRESETS.map((p) => p.look.accent)];
  const choices = accents.flatMap((accent) => ['dark', 'light', 'color'].flatMap((side) => ['neutral', 'soft', 'strong'].flatMap((tint) =>
    [true, false].map((contrast) => ({ accent, side, tint, contrast })))));
  for (const look of choices) for (const dark of [true, false]) {
    const { main, side, scene } = palette(look, dark), where = JSON.stringify({ ...look, dark });
    for (const [colors, extra] of [[main, ['--page-background', '--row-stripe']], [side, []]])
      for (const ground of ['--surface', '--surface-muted', '--surface-hover', '--info-bg', ...extra])
        for (const ink of ['--text', '--muted', '--accent-text', '--info-text'])
          assert.ok(contrast(colors[ink], colors[ground]) >= 4.5, `${ink} em ${ground}: ${contrast(colors[ink], colors[ground]).toFixed(2)} ${where}`);
    for (const key of ['--brand', '--brand-strong']) assert.ok(contrast('#ffffff', main[key]) >= 4.5, `${key} ${where}`);
    assert.ok(contrast('#ffffff', scene) >= 7, where);
  }
  assert.equal(lookCss(DEFAULT_LOOK, false), '');
  assert.match(lookCss({ ...DEFAULT_LOOK, size: 'small' }, false), /--fs:0\.93/);
  assert.deepEqual(readLook({ accent: 'red;}', side: 'x', font: 3, contrast: 'sim' }), DEFAULT_LOOK);
});

test('chat da ajuda acha a tarefa certa por palavras comuns', async () => {
  const { findTopics, topics } = await vite.ssrLoadModule('/src/helpTopics.ts');
  const first = (question) => findTopics(question, topics)[0]?.id;
  for (const [question, id] of [['Como lanço uma folga?', 'indisponibilidade'], ['como colocar férias da equipe P002M', 'indisponibilidade'], ['Como programo várias ordens?', 'massa'],
    ['como excluir um serviço do dia', 'remover'], ['Como registro um retorno?', 'retorno'], ['como reprogramar uma ordem', 'editar'], ['como mando no whatsapp', 'whatsapp'],
    ['como troco minha senha', 'senha'], ['Como fecho uma ordem?', 'fechar'], ['Como acho uma ordem?', 'buscar'], ['como mudo a cor do sistema', 'aparencia'], ['como lançar demanda extra', 'extra'], ['como programar um desligamento', 'desligamento'], ['como programar uma ordem', 'programar'], ['como programar', 'programar']])
    assert.equal(first(question), id, question);
  for (const question of ['', 'como faço isso', 'qual o sentido da vida', 'banana']) assert.equal(first(question), undefined, question);
});

test('avisos do chat juntam por pessoa e por chamado', async () => {
  const { chatGroups } = await vite.ssrLoadModule('/src/chatGroups.ts');
  const item = (id, user_id, text, more = {}) => ({ id, user_id, author: user_id ? 'Gilmar da Costa' : 'Bot do Sistema', text, channel: 'talk', created_at: '2026-12-30T10:05:00', feedback_id: null, ticket: '', avatar: 0, ...more });
  const groups = chatGroups([item(1, 2, 'Bom dia'), item(2, 0, 'Novo relato #23\nTriagem: urgente', { channel: 'tickets', feedback_id: 23, ticket: 'Não salva' }), item(3, 2, 'Viu o\nchamado?', { avatar: 7 })]);
  assert.deepEqual(groups.map((group) => [group.place, group.title, group.text, group.count, group.last, group.urgent]), [['Chamado nº 23', 'Não salva', 'Novo relato #23', 1, 2, true], ['Conversa', 'Gilmar da Costa', 'Viu o chamado?', 2, 3, false]]);
  assert.deepEqual([groups[1].initials, groups[1].avatar, groups[1].time, groups[0].bot], ['GD', '/api/avatars/2?v=7', '10:05', true]);
  assert.equal(chatGroups([item(4, 2, '#23 já vi', { channel: 'tickets', feedback_id: 23, ticket: 'Não salva' })])[0].text, 'já vi');
});

test('figurinhas e emojis do chat', async () => {
  const { STICKERS, chatText, onlyEmoji, stickerOf, stickerText } = await vite.ssrLoadModule('/src/chatGroups.ts');
  assert.deepEqual(Object.keys(STICKERS).map((id) => stickerOf(stickerText(id))), Object.keys(STICKERS));
  assert.deepEqual(['[figurinha:nada]', '[figurinha:constructor]', 'oi [figurinha:valeu]'].map(stickerOf), [null, null, null]);
  assert.deepEqual([chatText('[figurinha:valeu]'), chatText('Bom dia')], ['Figurinha: Valeu!', 'Bom dia']);
  assert.deepEqual(['👍', '👍🏽 ❤️', '😂😂😂', '😂😂😂😂', '123', 'ok 👍', ''].map(onlyEmoji), [true, true, true, false, false, false, false]);
});
