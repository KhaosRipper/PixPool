import nodemailer, { type Transporter } from 'nodemailer';
import type { AppConfig } from '../../config/env.js';
import type { AppLogger } from '../logger.js';

export interface AccountSetupMailPayload {
  to: string;
  name?: string;
  setupUrl: string;
  eventName: string;
  guestPassword?: string;
  expiresAt: string;
  planName?: string;
  priceFormatted?: string;
  durationMonths?: number;
  maxPhotos?: number | null;
  maxVideoMinutes?: number;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export class MailService {
  private readonly transporter: Transporter | null;
  public readonly sentMails: AccountSetupMailPayload[] = [];

  constructor(
    private readonly cfg: AppConfig,
    private readonly logger: AppLogger,
    customTransporter?: Transporter
  ) {
    if (customTransporter) {
      this.transporter = customTransporter;
    } else if (cfg.SMTP_HOST) {
      this.transporter = nodemailer.createTransport({
        host: cfg.SMTP_HOST,
        port: cfg.SMTP_PORT,
        secure: cfg.SMTP_PORT === 465,
        ...(cfg.SMTP_USER
          ? {
              auth: {
                user: cfg.SMTP_USER,
                pass: cfg.SMTP_PASS ?? '',
              },
            }
          : {}),
      });
    } else {
      this.transporter = null;
    }
  }

  async sendAccountSetupEmail(payload: AccountSetupMailPayload): Promise<void> {
    this.sentMails.push(payload);
    if (this.sentMails.length > 100) {
      this.sentMails.shift();
    }

    const greeting = payload.name ? `Hallo ${payload.name},` : 'Hallo,';
    const expiryDate = new Date(payload.expiresAt).toLocaleDateString('de-DE');
    const photoLimitText =
      payload.maxPhotos === null
        ? 'Unbegrenzt'
        : payload.maxPhotos !== undefined
          ? `${payload.maxPhotos.toLocaleString('de-DE')} Fotos`
          : null;
    const planLineParts = [
      payload.planName
        ? `Paket: ${payload.planName}${payload.priceFormatted ? ` (${payload.priceFormatted})` : ''}`
        : null,
      payload.durationMonths
        ? `Laufzeit: ${payload.durationMonths} Monate (bis ${expiryDate})`
        : null,
      photoLimitText ? `Fotos: ${photoLimitText}` : null,
      payload.maxVideoMinutes !== undefined ? `Videos: ${payload.maxVideoMinutes} Min.` : null,
    ].filter((part): part is string => Boolean(part));
    const planSummaryText = planLineParts.join(' · ');

    const subject = 'Dein PixPool-Account ist bereit – Passwort jetzt einrichten';

    const text = [
      greeting,
      '',
      'vielen Dank für deine Buchung bei PixPool!',
      `Dein Event „${payload.eventName}“ wurde automatisch vorbereitet (Hosting aktiv bis ${expiryDate}).`,
      ...(planSummaryText ? [planSummaryText] : []),
      ...(payload.guestPassword ? [`Vorläufiges Gäste-Passwort: ${payload.guestPassword}`] : []),
      '',
      'Richte jetzt dein persönliches Passwort ein, um dich im Kundenbereich anzumelden:',
      payload.setupUrl,
      '',
      'Nächste Schritte:',
      '1. Über den Link oben dein Kunden-Passwort festlegen (gültig für 7 Tage).',
      '2. Im Adminbereich Design-Template wählen, Event-Namen anpassen und QR-Tischkarten drucken bzw. NFC-Tag beschreiben.',
      '3. Gäste-Uploads moderieren und nach der Feier alle Medien in Originalqualität als ZIP herunterladen.',
    ].join('\n');

    const html = `
      <div style="font-family:system-ui,-apple-system,sans-serif;max-width:560px;margin:0 auto;color:#1f2937;line-height:1.5;">
        <h2 style="margin-bottom:12px;">Dein PixPool-Account ist bereit</h2>
        <p>${escapeHtml(greeting)}</p>
        <p>vielen Dank für deine Buchung bei <strong>PixPool</strong>! Dein Event <strong>„${escapeHtml(payload.eventName)}“</strong> wurde automatisch vorbereitet (Hosting aktiv bis <strong>${escapeHtml(expiryDate)}</strong>).</p>
        ${planSummaryText ? `<p style="padding:12px 14px;background:#f3f4f6;border-radius:8px;font-size:14px;">${escapeHtml(planSummaryText)}</p>` : ''}
        ${payload.guestPassword ? `<p style="font-size:14px;">Vorläufiges Gäste-Passwort für dein Event: <code style="background:#f3f4f6;padding:2px 6px;border-radius:4px;font-weight:600;">${escapeHtml(payload.guestPassword)}</code></p>` : ''}
        <p style="margin:24px 0;">
          <a href="${escapeHtml(payload.setupUrl)}" style="display:inline-block;padding:12px 20px;background:#0f766e;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:600;">
            Passwort jetzt einrichten
          </a>
        </p>
        <div style="font-size:14px;margin-bottom:16px;">
          <strong>Nächste Schritte:</strong>
          <ol style="margin:8px 0 0 18px;padding:0;">
            <li>Über den Button oben dein persönliches Kunden-Passwort festlegen (Link 7 Tage gültig).</li>
            <li>Im Kundenbereich Design-Template wählen und QR-Tischkarten drucken oder NFC-Tag erstellen.</li>
            <li>Fotos &amp; Videos moderieren und gesammelt als ZIP-Archiv herunterladen.</li>
          </ol>
        </div>
        <p style="font-size:13px;color:#6b7280;word-break:break-all;">
          Falls der Button nicht funktioniert, kopiere diesen Link in deinen Browser:<br>
          ${escapeHtml(payload.setupUrl)}
        </p>
      </div>
    `.trim();

    if (!this.transporter) {
      this.logger.warn(
        { to: payload.to, eventName: payload.eventName },
        'SMTP nicht konfiguriert – Setup-E-Mail wurde nicht physisch versendet'
      );
      return;
    }

    await this.transporter.sendMail({
      from: this.cfg.SMTP_FROM || this.cfg.SMTP_USER || 'noreply@pixpool.local',
      to: payload.to,
      subject,
      text,
      html,
    });
  }
}
