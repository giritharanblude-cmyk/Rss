import { describe, expect, it, vi } from 'vitest';
import type { EmailSender } from '../email/types';
import { ConnectionMonitor, type ConnectionRecord, type ConnectionRepository } from './connections';
import { MockWhatsAppAdapter } from './whatsapp';

function createMonitor() {
  let timestamp = Date.parse('2026-12-05T00:00:00.000Z');
  const records = new Map<string, ConnectionRecord>();
  const repository: ConnectionRepository = {
    list: async () => [...records.values()],
    save: async (record) => {
      records.set(record.service, record);
    },
  };
  const email: EmailSender = {
    send: async () => undefined,
    verify: async () => ({ ok: true }),
  };
  const whatsapp = new MockWhatsAppAdapter();
  const monitor = new ConnectionMonitor(repository, email, whatsapp, () => new Date(timestamp));
  return {
    monitor,
    records,
    whatsapp,
    advance(minutes: number) {
      timestamp += minutes * 60_000;
    },
  };
}

describe('WhatsApp connection watchdog', () => {
  it('requests reconnect with 1, 2, 5, and 10 minute backoff, then stops', async () => {
    const { monitor, records, whatsapp, advance } = createMonitor();
    const log = vi.fn();
    const startSession = vi
      .spyOn(whatsapp, 'startSession')
      .mockRejectedValue(new Error('key=secret +14155550123 session=private'));
    const waits = [0, 1, 2, 5, 10];

    for (const [index, wait] of waits.entries()) {
      if (wait) advance(wait);
      await monitor.checkAndReconnect(log);
      expect(startSession).toHaveBeenCalledTimes(index + 1);
    }
    await monitor.checkAndReconnect(log);

    expect(startSession).toHaveBeenCalledTimes(5);
    expect(records.get('whatsapp')).toMatchObject({
      state: 'disconnected',
      detail: 'OpenWA reconnect stopped after the retry limit; manual intervention is required.',
    });
    const messages = log.mock.calls.map(([message]) => message as string);
    expect(
      messages
        .filter((message) => message.includes('_requested'))
        .map((message) => Number(message.match(/delayMinutes=(\d+)/)?.[1])),
    ).toEqual(waits);
    expect(JSON.stringify(messages)).not.toMatch(/secret|14155550123|private/);
  });

  it('pauses reconnect requests for QR and resumes only after the session is ready', async () => {
    const { monitor, records, whatsapp } = createMonitor();
    const startSession = vi.spyOn(whatsapp, 'startSession').mockResolvedValue(undefined);
    const getStatus = vi.spyOn(whatsapp, 'getStatus');
    getStatus.mockResolvedValue({
      connected: false,
      requiresQrScan: true,
      detail: 'OpenWA session requires a QR scan.',
    });

    await monitor.checkAndReconnect(() => undefined);
    expect(startSession).not.toHaveBeenCalled();
    expect(records.get('whatsapp')?.detail).toBe(
      'OpenWA session requires a QR scan; reconnect is paused until ready.',
    );

    getStatus.mockResolvedValue({ connected: false });
    await monitor.checkAndReconnect(() => undefined);
    expect(startSession).not.toHaveBeenCalled();

    getStatus.mockResolvedValue({ connected: true });
    await monitor.checkAndReconnect(() => undefined);
    getStatus.mockResolvedValue({ connected: false });
    await monitor.checkAndReconnect(() => undefined);
    expect(startSession).toHaveBeenCalledTimes(1);
  });
});
