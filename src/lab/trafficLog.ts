import type { PianoSession, TrafficEvent } from '../piano/session';
import { toHex } from '../protocol/bytes';
import { Listeners } from '../util/listeners';

const LIMIT = 3000;

/** The last few thousand messages. Active sensing and clock are counted, not listed. */
export class TrafficLog {
  private readonly changes = new Listeners<void>();
  readonly onChange = this.changes.add;
  entries: TrafficEvent[] = [];
  realtimeCount = 0;

  attach(session: PianoSession): () => void {
    return session.onTraffic((event) => {
      if (event.bytes[0] >= 0xf8) {
        this.realtimeCount++;
        return;
      }
      this.entries.push(event);
      if (this.entries.length > LIMIT) this.entries.splice(0, this.entries.length - LIMIT);
      this.changes.emit();
    });
  }

  clear(): void {
    this.entries = [];
    this.realtimeCount = 0;
    this.changes.emit();
  }

  toText(): string {
    return this.entries.map(formatEntry).join('\n');
  }
}

export const formatEntry = ({ direction, bytes, time }: TrafficEvent): string =>
  `${new Date(performance.timeOrigin + time).toISOString().slice(11, 23)} ${direction === 'in' ? 'IN ' : 'OUT'} ${toHex(bytes)}`;
