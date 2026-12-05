import { schedule } from 'node-cron';
import type { EmailSender } from '../email/types';
import type { WhatsAppAdapter, WhatsAppStatus } from './whatsapp';

const reconnectDelaysMinutes = [1, 2, 5, 10] as const;
const maximumReconnectAttempts = reconnectDelaysMinutes.length + 1;
const QR_SCAN_DETAIL = 'OpenWA session requires a QR scan; reconnect is paused until ready.';
const RECONNECT_LIMIT_DETAIL =
  'OpenWA reconnect stopped after the retry limit; manual intervention is required.';

export type ConnectionRecord = {
  service: 'whatsapp' | 'email';
  state: string;
  checkedAt: Date;
  detail: string | null;
};

export type ConnectionRepository = {
  list(): Promise<ConnectionRecord[]>;
  save(record: ConnectionRecord): Promise<void>;
};

export class ConnectionMonitor {
  private reconnectAttempts = 0;
  private nextReconnectAt = 0;
  private reconnectStopped = false;
  private qrScanRequired = false;
  private watchdogRunning = false;

  constructor(
    private readonly repository: ConnectionRepository,
    private readonly email: EmailSender,
    private readonly whatsapp: WhatsAppAdapter,
    private readonly now: () => Date,
  ) {}

  async check(): Promise<ConnectionRecord[]> {
    const [email, whatsapp] = await Promise.all([this.checkEmail(), this.checkWhatsApp()]);
    await Promise.all([this.repository.save(email), this.repository.save(whatsapp)]);
    return [whatsapp, email];
  }

  async checkAndReconnect(log: (message: string) => void): Promise<void> {
    if (this.watchdogRunning) return;
    this.watchdogRunning = true;
    try {
      await this.check();
      let status: WhatsAppStatus;
      try {
        status = await this.whatsapp.getStatus();
      } catch {
        log(`openwa_status_check_failed attempt=${this.reconnectAttempts + 1} delayMinutes=0`);
        return;
      }

      if (status.connected) {
        this.reconnectAttempts = 0;
        this.nextReconnectAt = 0;
        this.reconnectStopped = false;
        this.qrScanRequired = false;
        return;
      }
      if (status.requiresQrScan) this.qrScanRequired = true;
      if (this.qrScanRequired || this.reconnectStopped) {
        await this.saveWatchdogDetail(
          this.qrScanRequired ? QR_SCAN_DETAIL : RECONNECT_LIMIT_DETAIL,
        );
        return;
      }

      const now = this.now().getTime();
      if (now < this.nextReconnectAt) return;
      const attempt = this.reconnectAttempts + 1;
      const delayMinutes = attempt === 1 ? 0 : reconnectDelaysMinutes[attempt - 2]!;
      this.reconnectAttempts = attempt;
      log(`openwa_session_start_requested attempt=${attempt} delayMinutes=${delayMinutes}`);
      try {
        await this.whatsapp.startSession();
      } catch {
        log(`openwa_session_start_failed attempt=${attempt} delayMinutes=${delayMinutes}`);
      }

      if (attempt >= maximumReconnectAttempts) {
        this.reconnectStopped = true;
        await this.saveWatchdogDetail(RECONNECT_LIMIT_DETAIL);
        return;
      }

      const nextDelayMinutes = reconnectDelaysMinutes[attempt - 1]!;
      this.nextReconnectAt = now + nextDelayMinutes * 60_000;
      let updatedStatus: WhatsAppStatus | undefined;
      try {
        updatedStatus = await this.whatsapp.getStatus();
      } catch {
        log(`openwa_status_check_failed attempt=${attempt} delayMinutes=${nextDelayMinutes}`);
      }
      if (updatedStatus?.requiresQrScan) {
        this.qrScanRequired = true;
        await this.saveWatchdogDetail(QR_SCAN_DETAIL);
      } else if (updatedStatus?.connected) {
        this.reconnectAttempts = 0;
        this.nextReconnectAt = 0;
        this.reconnectStopped = false;
        this.qrScanRequired = false;
      }
    } finally {
      this.watchdogRunning = false;
    }
  }

  private async checkEmail(): Promise<ConnectionRecord> {
    try {
      const status = await this.email.verify();
      return {
        service: 'email',
        state: status.ok ? 'working' : 'disconnected',
        checkedAt: this.now(),
        detail: status.detail ?? null,
      };
    } catch (error) {
      return {
        service: 'email',
        state: 'disconnected',
        checkedAt: this.now(),
        detail:
          error instanceof Error && error.message
            ? error.message
            : 'Email connection check failed.',
      };
    }
  }

  private async checkWhatsApp(): Promise<ConnectionRecord> {
    try {
      const status = await this.whatsapp.getStatus();
      return {
        service: 'whatsapp',
        state: status.connected ? 'connected' : 'disconnected',
        checkedAt: this.now(),
        detail: status.connected
          ? (status.detail ?? null)
          : status.requiresQrScan || this.qrScanRequired
            ? QR_SCAN_DETAIL
            : this.reconnectStopped
              ? RECONNECT_LIMIT_DETAIL
              : (status.detail ?? null),
      };
    } catch (error) {
      return {
        service: 'whatsapp',
        state: 'disconnected',
        checkedAt: this.now(),
        detail:
          error instanceof Error && error.message
            ? error.message
            : 'WhatsApp connection check failed.',
      };
    }
  }

  private async saveWatchdogDetail(detail: string): Promise<void> {
    await this.repository.save({
      service: 'whatsapp',
      state: 'disconnected',
      checkedAt: this.now(),
      detail,
    });
  }
}

export function startConnectionMonitor(
  monitor: ConnectionMonitor,
  log: (message: string) => void = (message) => console.error(message),
): () => void {
  const run = (): void => {
    void monitor.checkAndReconnect(log).catch(() => {
      log('connection_monitor_check_failed attempt=0 delayMinutes=0');
    });
  };
  run();
  const task = schedule('* * * * *', run);
  return () => task.stop();
}
