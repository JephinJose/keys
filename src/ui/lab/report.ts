import type { KeysApp } from '../../app';
import { detectHost } from '../../host';
import type { LatencyStats } from '../../lab/timing';
import { toHex } from '../../protocol/bytes';
import { FP30_IDENTITY } from '../../protocol/identity';
import { WebMidiTransport } from '../../transport/webMidi';

export const ms = (value: number): string => (Number.isFinite(value) ? `${value.toFixed(1)}\u00a0ms` : '–');
export const statsLine = (s: LatencyStats): string =>
  `median ${ms(s.median)}, p95 ${ms(s.p95)}, worst ${ms(s.worst)}, lost ${s.lost} of ${s.count}`;

export function connectionInfo(app: KeysApp): [label: string, value: string][] {
  const { transport, session } = app.rig;
  const host = detectHost();
  const { identity, status, error } = session.snapshot;
  const sysex = transport instanceof WebMidiTransport ? transport.sysexEnabled : status === 'ready';
  return [
    ['Version', __VERSION__],
    ['Browser', host.label],
    ['Link', transport.kind],
    ['Port', transport.name ?? 'none'],
    ['Status', status + (error ? ` (${error.code})` : '')],
    ['SysEx', sysex === null ? 'unknown' : sysex ? 'on' : 'off'],
    ['Identity', identity ? `${toHex(identity)}${toHex(identity) === toHex(FP30_IDENTITY) ? ' (FP-30)' : ' (unexpected)'}` : 'none'],
    ['Message gap', `${session.queue.gapMs} ms`],
    ...(transport.packetGapMs !== undefined ? [['Packet gap', `${transport.packetGapMs} ms`] as [string, string]] : []),
  ];
}

/** Everything worth reporting back, as plain text. */
export function reportText(app: KeysApp): string {
  const { roundTrip, gap, recalls, notes } = app.findings;
  const lines = ['Keys Lab report', ...connectionInfo(app).map(([k, v]) => `${k}: ${v}`), `User agent: ${navigator.userAgent}`];
  if (roundTrip) {
    lines.push('', `Round trip over ${roundTrip.link}`, `  setting: ${statsLine(roundTrip.setting)}`,
      `  short:   ${statsLine(roundTrip.short)}`, `  ${roundTrip.verdict}`);
  }
  if (gap) {
    lines.push('', `Send gap over ${gap.link}`, ...gap.results.map((r) =>
      `  ${r.gapMs} ms: ${r.confirmed}/${r.written} confirmed, ${Math.round(r.ms)} ms per set${r.failed.length ? `, failed: ${r.failed.join(', ')}` : ''}`),
      `  restored: ${gap.restored ? 'yes' : 'NO'}`);
  }
  if (recalls.length) {
    lines.push('', 'Preset recalls, newest first', ...recalls.map((r) =>
      `  ${r.name} over ${r.link}: ${r.status}, ${r.count} settings, ${Math.round(r.ms)} ms${r.failed.length ? `, failed: ${r.failed.join(', ')}` : ''}`));
  }
  const { jump, measured } = app.songs;
  if (jump || measured.length) lines.push('', `Song jumps: ${jump ? `${Math.round(jump.on)} ms on, ${Math.round(jump.back)} ms back` : 'not measured'}`, ...measured.map((m) => `  ${m}`));
  if (notes.length) lines.push('', 'Notes', ...notes.map((n) => `  ${n}`));
  if (app.errors.length) lines.push('', 'Errors', ...app.errors.map((e) => `  ${e}`));
  return lines.join('\n');
}
