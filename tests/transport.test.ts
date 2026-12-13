import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PianoSession } from '../src/piano/session';
import { fromHex, toHex, type Bytes } from '../src/protocol/bytes';
import { BleMidiDecoder, encodeBleMidi } from '../src/protocol/bleMidi';
import { FakeFP30 } from '../src/sim/fakeFp30';
import { WebBluetoothMidiTransport } from '../src/transport/webBluetooth';
import { WebMidiTransport } from '../src/transport/webMidi';
import type { KeyValueStore } from '../src/util/storage';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());
const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms);

const memoryStore = (): KeyValueStore & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, get: (k) => data.get(k) ?? null, set: (k, v) => void data.set(k, v) };
};

// --- Web MIDI ---------------------------------------------------------------

class MidiStub {
  inputs = new Map<string, any>();
  outputs = new Map<string, any>();
  sysexEnabled: boolean | undefined = true;
  onstatechange: (() => void) | null = null;
  add(name: string, onSend: (b: Bytes) => void = () => {}, id = name) {
    this.inputs.set(id, { id, name, state: 'connected', onmidimessage: null });
    this.outputs.set(id, { id, name, state: 'connected', send: onSend });
  }
  remove(id: string) {
    this.inputs.delete(id);
    this.outputs.delete(id);
    this.onstatechange?.();
  }
  deliver(id: string, bytes: Bytes) {
    this.inputs.get(id)?.onmidimessage?.({ data: bytes });
  }
}
const midiTransport = (stub: MidiStub, store = memoryStore()) =>
  new WebMidiTransport(async () => stub as unknown as MIDIAccess, store);

describe('Web MIDI transport', () => {
  it('picks the FP-30 among other ports and remembers it', async () => {
    const stub = new MidiStub();
    stub.add('Network Session 1');
    stub.add('Roland Digital Piano');
    stub.add('FP-30 Bluetooth');
    const store = memoryStore();
    const t = midiTransport(stub, store);
    await t.connect();
    expect(t.name).toBe('FP-30 Bluetooth');
    expect([...store.data.values()]).toEqual(['FP-30 Bluetooth']);
  });

  it('a port chosen by hand wins', async () => {
    const stub = new MidiStub();
    stub.add('FP-30');
    stub.add('USB MIDI Interface');
    const t = midiTransport(stub);
    t.choosePort('USB MIDI Interface');
    await t.connect();
    expect(t.name).toBe('USB MIDI Interface');
  });

  it('reports each kind of failure', async () => {
    const stub = new MidiStub();
    stub.add('Some Synth');
    await expect(midiTransport(stub).connect()).rejects.toMatchObject({ code: 'not-found' });
    stub.sysexEnabled = false;
    await expect(midiTransport(stub).connect()).rejects.toMatchObject({ code: 'sysex-unavailable' });
    await expect(new WebMidiTransport(null).connect()).rejects.toMatchObject({ code: 'unsupported' });
    const denied = new WebMidiTransport(() => Promise.reject(new Error('no')), memoryStore());
    await expect(denied.connect()).rejects.toMatchObject({ code: 'permission-denied' });
    expect(denied.state).toBe('disconnected');
  });

  it('joins SysEx that arrives in pieces', async () => {
    const stub = new MidiStub();
    stub.add('FP-30');
    const t = midiTransport(stub);
    const got: string[] = [];
    t.onMessage((m) => got.push(toHex(m)));
    await t.connect();
    stub.deliver('FP-30', fromHex('F0 41 10'));
    stub.deliver('FP-30', fromHex('01 F7'));
    expect(got).toEqual(['F0 41 10 01 F7']);
  });

  it('a session survives unplugging and replugging under a new port id', async () => {
    const piano = new FakeFP30();
    const stub = new MidiStub();
    const plug = (id: string) => {
      stub.add('FP-30', (b) => piano.receive(b), id);
      piano.onSend = (b) => stub.deliver(id, b);
    };
    plug('a');
    const session = new PianoSession(midiTransport(stub));
    const connecting = session.connect();
    await tick(1000);
    expect(await connecting).toBe(true);
    stub.remove('a');
    await tick(5000);
    expect(session.snapshot.status).toBe('reconnecting');
    plug('b');
    await tick(4000);
    expect(session.snapshot.status).toBe('ready');
  });
});

// --- Web Bluetooth ----------------------------------------------------------

/** A GATT device in front of the simulated piano, speaking real BLE-MIDI packets. */
class BleStub extends EventTarget {
  id = 'dev1';
  name = 'FP-30';
  packets: Bytes[] = [];
  connects = 0;
  hang = false;
  private busy = false;
  private characteristic: any = null;

  constructor(readonly piano = new FakeFP30()) {
    super();
    const decoder = new BleMidiDecoder((m) => piano.receive(m));
    const characteristic: any = Object.assign(new EventTarget(), {
      value: undefined as DataView | undefined,
      startNotifications: async () => characteristic,
      writeValueWithoutResponse: async (data: Uint8Array) => {
        // Chrome fails overlapping operations in the same way.
        if (this.busy) throw new Error('GATT operation already in progress.');
        this.busy = true;
        await new Promise((r) => setTimeout(r, 5));
        this.busy = false;
        this.packets.push(data.slice());
        decoder.push(data);
      },
    });
    this.characteristic = characteristic;
    piano.onSend = (b) => {
      if (!this.gatt.connected) return;
      for (const p of encodeBleMidi(b, performance.now())) {
        characteristic.value = new DataView(p.buffer);
        characteristic.dispatchEvent(new Event('characteristicvaluechanged'));
      }
    };
  }

  gatt = {
    connected: false,
    connect: async () => {
      this.connects++;
      if (this.hang) await new Promise(() => {});
      this.gatt.connected = true;
      return { getPrimaryService: async () => ({ getCharacteristic: async () => this.characteristic }) };
    },
    disconnect: () => this.drop(),
  };

  drop() {
    if (!this.gatt.connected) return;
    this.gatt.connected = false;
    this.dispatchEvent(new Event('gattserverdisconnected'));
  }
}
const bluetooth = (device: BleStub, extra = {}) =>
  ({ requestDevice: vi.fn(async () => device), ...extra }) as unknown as Bluetooth & { requestDevice: any };

describe('Web Bluetooth transport', () => {
  it('runs a full session over 20-byte packets and reconnects without the chooser', async () => {
    const device = new BleStub();
    const bt = bluetooth(device);
    const session = new PianoSession(new WebBluetoothMidiTransport({}, bt, memoryStore()));
    const connecting = session.connect();
    await tick(3000);
    expect(await connecting).toBe(true);
    expect(session.state.values.masterVolume).toBe(50);
    expect(device.packets.every((p) => p.length <= 20)).toBe(true);

    device.drop();
    await tick(3000);
    expect(session.snapshot.status).toBe('ready');
    expect(bt.requestDevice).toHaveBeenCalledTimes(1);
    expect(device.connects).toBe(2);
    expect(device.piano.violations).toEqual([]);
  });

  it('uses a remembered device after a reload, with no chooser', async () => {
    const device = new BleStub();
    const bt = bluetooth(device, { getDevices: async () => [device] });
    const store = memoryStore();
    store.set('keys.bleDevice', 'dev1');
    await new WebBluetoothMidiTransport({}, bt, store).connect({ interactive: false });
    expect(bt.requestDevice).not.toHaveBeenCalled();
  });

  it('never opens the chooser outside a tap', async () => {
    const bt = bluetooth(new BleStub());
    const t = new WebBluetoothMidiTransport({}, bt, memoryStore());
    await expect(t.connect({ interactive: false })).rejects.toMatchObject({ code: 'not-found' });
    expect(bt.requestDevice).not.toHaveBeenCalled();
  });

  it('a closed chooser is a cancel, not a crash', async () => {
    const bt = { requestDevice: async () => { throw new DOMException('', 'NotFoundError'); } } as unknown as Bluetooth;
    const t = new WebBluetoothMidiTransport({}, bt, memoryStore());
    await expect(t.connect({ interactive: true })).rejects.toMatchObject({ code: 'cancelled' });
    expect(t.state).toBe('disconnected');
  });

  it('times out when the piano is out of range, then works on the next try', async () => {
    const device = new BleStub();
    device.hang = true;
    const t = new WebBluetoothMidiTransport({}, bluetooth(device), memoryStore());
    const failed = expect(t.connect({ interactive: true })).rejects.toMatchObject({ code: 'link-failed' });
    await tick(10_000);
    await failed;
    device.hang = false;
    await t.connect({ interactive: true });
    expect(t.state).toBe('connected');
  });

  it('disconnect during connect wins', async () => {
    const device = new BleStub();
    const t = new WebBluetoothMidiTransport({}, bluetooth(device), memoryStore());
    const result = expect(t.connect({ interactive: true })).rejects.toMatchObject({ code: 'cancelled' });
    await t.disconnect();
    await result;
    expect(t.state).toBe('disconnected');
    expect(device.gatt.connected).toBe(false);
  });
});

// --- The "one sender" rule --------------------------------------------------

it('only the send queue writes to a transport', () => {
  const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f));
  const hits = files.flatMap((f) =>
    readFileSync(join('src', f), 'utf8').split('\n').filter((l) => /transport\.send\(/.test(l)).map((l) => `${f}: ${l.trim()}`),
  );
  expect(hits).toEqual(['piano/session.ts: this.queue = new SendQueue((bytes) => transport.send(bytes), {']);
});
