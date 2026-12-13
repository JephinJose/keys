import type { Bytes } from '../protocol/bytes';
import { BleMidiDecoder, DEFAULT_PACKET_SIZE, encodeBleMidi } from '../protocol/bleMidi';
import { delay, withTimeout } from '../util/time';
import { localStore, type KeyValueStore } from '../util/storage';
import { BaseTransport } from './base';
import { TransportError, type ConnectOptions } from './types';

export const MIDI_SERVICE = '03b80e5a-ede8-4b33-a751-6ce34ec4c700';
export const MIDI_CHARACTERISTIC = '7772e5db-3868-4112-a1a9-f2669d106bf3';
const DEVICE_KEY = 'keys.bleDevice';

export interface BleOptions {
  packetSize: number;
  /**
   * Pause between the packets of one SysEx. Writes without response have no flow
   * control, and fp30remote needed 50 ms. To be tuned on the real piano in Lab.
   */
  packetGapMs: number;
  connectTimeoutMs: number;
}

const DEFAULTS: BleOptions = { packetSize: DEFAULT_PACKET_SIZE, packetGapMs: 20, connectTimeoutMs: 10_000 };

const browserBluetooth = (): Bluetooth | null =>
  typeof navigator !== 'undefined' && 'bluetooth' in navigator ? navigator.bluetooth : null;

/** Bluefy on iOS, and Chrome. Speaks BLE-MIDI to the piano directly. */
export class WebBluetoothMidiTransport extends BaseTransport {
  readonly kind = 'web-bluetooth';
  readonly options: BleOptions;
  private device: BluetoothDevice | null = null;
  private characteristic: BluetoothRemoteGATTCharacteristic | null = null;
  private attempt = 0;
  private readonly decoder = new BleMidiDecoder(this.receive);

  constructor(
    options: Partial<BleOptions> = {},
    private readonly bluetooth: Bluetooth | null = browserBluetooth(),
    private readonly store: KeyValueStore = localStore,
  ) {
    super();
    this.options = { ...DEFAULTS, ...options };
  }

  get packetGapMs(): number {
    return this.options.packetGapMs;
  }

  set packetGapMs(ms: number) {
    this.options.packetGapMs = ms;
  }

  static get supported(): boolean {
    return browserBluetooth() !== null;
  }

  get name(): string | null {
    return this.device?.name ?? null;
  }

  async connect({ interactive }: ConnectOptions): Promise<void> {
    if (this.state === 'connected') return;
    const attempt = ++this.attempt;
    this.setState('connecting');
    try {
      const device = this.device ?? (await this.knownDevice()) ?? (await this.chooseDevice(interactive));
      this.assertCurrent(attempt);
      this.device = device;
      device.addEventListener('gattserverdisconnected', this.onDropped);
      const characteristic = await withTimeout(this.openCharacteristic(device, attempt), this.options.connectTimeoutMs);
      this.assertCurrent(attempt);
      this.characteristic = characteristic;
      this.store.set(DEVICE_KEY, device.id);
      this.setState('connected');
    } catch (error) {
      // A newer attempt owns the device now; leave it alone.
      if (attempt === this.attempt) {
        this.attempt++;
        this.release();
      }
      throw error instanceof TransportError
        ? error
        : new TransportError('link-failed', 'Could not connect to the piano over Bluetooth.', { cause: error });
    }
  }

  async disconnect(): Promise<void> {
    this.attempt++;
    this.release();
  }

  /** Show the chooser again on the next interactive connect. */
  async forgetDevice(): Promise<void> {
    await this.disconnect();
    this.device = null;
    this.store.set(DEVICE_KEY, '');
  }

  async send(bytes: Bytes): Promise<void> {
    const { characteristic } = this;
    if (!characteristic) throw new TransportError('link-failed', 'Not connected.');
    const packets = encodeBleMidi(bytes, performance.now(), this.options.packetSize);
    for (let i = 0; i < packets.length; i++) {
      if (i > 0 && this.options.packetGapMs > 0) await delay(this.options.packetGapMs);
      // The link may have been replaced while we waited.
      if (this.characteristic !== characteristic) throw new TransportError('link-failed', 'Connection lost.');
      const packet = packets[i] as Uint8Array<ArrayBuffer>;
      if (characteristic.writeValueWithoutResponse) await characteristic.writeValueWithoutResponse(packet);
      else await characteristic.writeValue(packet);
    }
  }

  private async knownDevice(): Promise<BluetoothDevice | null> {
    const id = this.store.get(DEVICE_KEY);
    if (!id || !this.bluetooth?.getDevices) return null;
    try {
      return (await this.bluetooth.getDevices()).find((d) => d.id === id) ?? null;
    } catch {
      return null;
    }
  }

  private async chooseDevice(interactive: boolean): Promise<BluetoothDevice> {
    if (!this.bluetooth) throw new TransportError('unsupported', 'This browser has no Bluetooth support.');
    if (!interactive) throw new TransportError('not-found', 'Tap Connect to choose the piano.');
    try {
      return await this.bluetooth.requestDevice({ filters: [{ services: [MIDI_SERVICE] }] });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'NotFoundError') {
        throw new TransportError('cancelled', 'No piano was chosen.', { cause: error });
      }
      throw new TransportError('permission-denied', 'Bluetooth access was refused.', { cause: error });
    }
  }

  private async openCharacteristic(
    device: BluetoothDevice,
    attempt: number,
  ): Promise<BluetoothRemoteGATTCharacteristic> {
    if (!device.gatt) throw new TransportError('link-failed', 'The piano refused the Bluetooth connection.');
    const server = await device.gatt.connect();
    const service = await server.getPrimaryService(MIDI_SERVICE);
    const characteristic = await service.getCharacteristic(MIDI_CHARACTERISTIC);
    this.assertCurrent(attempt); // we may have timed out or been cancelled meanwhile
    this.decoder.reset();
    characteristic.addEventListener('characteristicvaluechanged', this.onNotification);
    await characteristic.startNotifications();
    return characteristic;
  }

  private assertCurrent(attempt: number): void {
    if (attempt !== this.attempt) throw new TransportError('cancelled', 'Connection cancelled.');
  }

  private readonly onNotification = (event: Event): void => {
    const value = (event.target as BluetoothRemoteGATTCharacteristic).value;
    // Copy: the browser may reuse the buffer.
    if (value) this.decoder.push(new Uint8Array(value.buffer, value.byteOffset, value.byteLength).slice());
  };

  private readonly onDropped = (): void => {
    if (this.state === 'connected') this.release();
  };

  private release(): void {
    this.characteristic?.removeEventListener('characteristicvaluechanged', this.onNotification);
    this.characteristic = null;
    this.device?.removeEventListener('gattserverdisconnected', this.onDropped);
    try {
      // Also cancels a connect that is still pending.
      this.device?.gatt?.disconnect();
    } catch {
      // Already gone.
    }
    this.setState('disconnected');
  }
}
