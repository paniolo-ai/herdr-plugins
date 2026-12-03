import assert from 'node:assert/strict';
import test from 'node:test';
import { panioloLine, panioloQuota } from './paniolo-stats.mjs';

test('status line keeps producer failures and active indexing visible', () => {
  const line = panioloLine({
    repo: { domains: {
      stale: { availability: 'outdated', reason: 'source-generation-changed', data: { states: { 'confirmed-stale': 2 } } },
      wiki: { availability: 'never-run', reason: 'no-check-recorded' },
      storage: { availability: 'available', reason: 'current', data: {
        roots: [{ role: 'modelCache', availability: 'unavailable', reason: 'root-missing', volumeKey: null }],
        volumes: [],
      } },
    } },
    workspace: { domains: {
      'qmd.health': { availability: 'degraded', reason: 'vector-backlog' },
      'qmd.maintenance': { availability: 'available', reason: 'current', data: { phase: 'embedding', indexingActive: true } },
      'qmd.retrieval': { availability: 'unavailable', reason: 'telemetry-disabled' },
      'git.workingTree': { availability: 'never-run', reason: 'projection-not-built' },
      storage: { availability: 'available', reason: 'current' },
      operations: { availability: 'never-run', reason: 'queue-not-created' },
    } },
  });
  assert.match(line, /^Paniolo: index embedding/);
  assert.match(line, /stale outdated \(source-generation-changed\)/);
  assert.match(line, /modelCache unavailable \(root-missing\)/);
  assert.match(line, /hooks unavailable \(telemetry-disabled\)/);
});

test('a missing stats response stays unknown', () => {
  assert.equal(panioloLine({ workspace: null, repo: null }), 'Paniolo: stats unavailable');
  assert.equal(panioloQuota({ workspace: null, repo: null }, 'claude'), null);
});

test('panioloQuota renders model-grouped windows, marks expired windows unknown, and keeps failed last good', () => {
  const now = Date.parse('2026-12-02T18:00:00Z');
  const entry = {
    workspace: {
      domains: {
        quota: {
          availability: 'available',
          data: {
            agents: [
              {
                agent: 'claude',
                availability: 'failed',
                error: 'timed out',
                reading: {
                  observedAt: '2026-12-02T17:50:00Z',
                  windows: [
                    { name: '5h', usedPercent: 97, resetsAt: '2026-12-02T17:55:00Z', expired: true },
                    { name: 'week', group: 'sonnet', usedPercent: 31, resetsAt: '2026-12-04T03:59:00Z', expired: false },
                  ],
                },
              },
              {
                agent: 'devin',
                availability: 'available',
                error: null,
                reading: {
                  observedAt: '2026-12-02T17:59:00Z',
                  windows: [
                    { name: 'day', usedPercent: 0, resetsAt: '2026-12-02T21:59:00Z', expired: false },
                    { name: 'week', usedPercent: 50, resetsAt: '2026-12-05T22:00:00Z', expired: false },
                  ],
                },
              },
            ],
          },
        },
      },
    },
  };

  const claude = panioloQuota(entry, 'claude', now);
  assert.equal(claude.availability, 'failed');
  assert.equal(claude.error, 'timed out');
  assert.equal(claude.ageMs, 600_000);
  assert.equal(claude.windows[0].label, '5h');
  assert.equal(claude.windows[0].pct, null);
  assert.equal(claude.windows[1].label, 'W sonnet');
  assert.equal(claude.windows[1].pct, 31);

  const devin = panioloQuota(entry, 'devin', now);
  assert.equal(devin.windows[0].label, 'daily');
  assert.equal(devin.windows[0].pct, 0);
  assert.equal(devin.windows[1].label, 'W');
  assert.equal(devin.windows[1].pct, 50);
});
