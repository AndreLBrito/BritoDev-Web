import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  metadata,
  scheduleInstant,
  shift,
  measures,
  summarize,
  differences,
  sampleHistory,
  windows,
} from '../src/app/features/tools/creator/manager/youtube-data.ts';
const hour = 3600000;
test('janelas locais distinguem ausência, zero e queda de inscritos', () => {
  const current = { at: 800 * hour, views: 100, subs: 99 };
  const samples = windows.map((h) => ({ at: current.at - h * hour, views: 100, subs: 100 }));
  for (const d of differences(samples, current)) {
    assert.equal(d.views, 0);
    assert.equal(d.subs, -1);
  }
  assert.equal(differences([], current)[0].views, undefined);
  assert.equal(
    differences([{ at: current.at - 9 * hour, views: 50 }], current)[0].views,
    undefined,
  );
  assert.equal(differences(samples, { ...current, subs: undefined })[1].subs, undefined);
});
test('histórico compacto mantém as cinco referências e limita retenção', () => {
  let rows = [];
  for (let i = 0; i <= 3000; i++) rows = sampleHistory(rows, { at: (i * hour) / 4, views: i });
  assert.ok(rows.length < 500);
  assert.ok(rows[0].at >= 30 * hour);
  for (const d of differences(rows, rows.at(-1))) assert.ok(d.at != null);
});
test('períodos usam dias de calendário e não preenchem lacunas', () => {
  const row = Object.fromEntries(measures.map((k) => [k, 0]));
  const rows = [0, 1, 7].map((i) => ({
    ...row,
    day: shift('2024-02-28', i),
    views: 10,
    estimatedMinutesWatched: 60,
    subscribersGained: 5,
    subscribersLost: 2,
  }));
  const s = summarize(rows, 7);
  assert.equal(s.start, '2024-02-29');
  assert.equal(s.views, 20);
  assert.equal(s.net, 6);
  assert.equal(s.hours, 2);
  assert.equal(summarize([], 30), undefined);
});
test('agendamento só futuro, privado e ISO; data bloqueia publicação imediata', () => {
  const future = '2031-03-01T10:00:00-03:00';
  assert.equal(
    metadata('X', '', 'schedule', 'no', future, 0).status.publishAt,
    '2031-03-01T13:00:00.000Z',
  );
  assert.equal(metadata('X', '', 'schedule', 'no', future, 0).status.privacyStatus, 'private');
  assert.throws(() => metadata('X', '', 'public', 'yes', future), /date/);
  assert.equal(metadata('X', '', 'public', 'yes', '').status.publishAt, undefined);
  assert.throws(() => metadata('X', '', 'schedule', 'yes', future, Date.parse(future)));
  assert.throws(() => metadata('X', '', 'public', '', ''));
  assert.throws(() => metadata('X', 'á'.repeat(2501), 'public', 'no', ''));
});

test('agenda respeita o fuso do perfil e rejeita horários ambíguos ou inexistentes', () => {
  assert.equal(
    scheduleInstant('2031-03-01T10:00', 'America/Sao_Paulo'),
    Date.parse('2031-03-01T13:00Z'),
  );
  assert.equal(scheduleInstant('2031-03-01T10:00', 'UTC'), Date.parse('2031-03-01T10:00Z'));
  assert.ok(Number.isNaN(scheduleInstant('2026-03-08T02:30', 'America/New_York')));
  assert.ok(Number.isNaN(scheduleInstant('2026-11-01T01:30', 'America/New_York')));
});
