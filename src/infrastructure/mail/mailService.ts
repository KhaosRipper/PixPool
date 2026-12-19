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
  isExtension?: boolean;
  hasExistingPassword?: boolean;
}

export interface PasswordResetMailPayload {
  to: string;
  name?: string;
  resetUrl: string;
  expiresMinutes: number;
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
  public readonly sentResetMails: PasswordResetMailPayload[] = [];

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
    const planLineParts = payload.isExtension
      ? [
          payload.planName
            ? `Erweiterung: +${payload.planName}${
                payload.priceFormatted || payload.durationMonths
                  ? ` (${[
                      payload.priceFormatted,
                      payload.durationMonths ? `+${payload.durationMonths} Monate` : null,
                    ]
                      .filter(Boolean)
                      .join(', ')})`
                  : ''
              }`
            : null,
          `Gesamt aktiv bis ${expiryDate}`,
          photoLimitText || payload.maxVideoMinutes !== undefined
            ? `Gesamt-Kontingent: ${[
                photoLimitText,
                payload.maxVideoMinutes !== undefined ? `${payload.maxVideoMinutes} Min.` : null,
              ]
                .filter(Boolean)
                .join(' · ')}`
            : null,
        ].filter((part): part is string => Boolean(part))
      : [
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

    const isExistingLogin = Boolean(payload.hasExistingPassword);
    const subject = isExistingLogin
      ? 'Dein PixPool-Account wurde erweitert – jetzt anmelden'
      : 'Dein PixPool-Account ist bereit – Passwort jetzt einrichten';
    const heading = isExistingLogin
      ? 'Dein PixPool-Account wurde erweitert'
      : 'Dein PixPool-Account ist bereit';
    const introText = payload.isExtension
      ? `Dein bestehender PixPool-Account und dein Event „${payload.eventName}“ wurden automatisch erweitert (Hosting aktiv bis ${expiryDate}).`
      : `Dein Event „${payload.eventName}“ wurde automatisch vorbereitet (Hosting aktiv bis ${expiryDate}).`;
    const introHtml = payload.isExtension
      ? `vielen Dank für deine Buchung bei <strong>PixPool</strong>! Dein bestehender PixPool-Account und dein Event <strong>„${escapeHtml(payload.eventName)}“</strong> wurden automatisch erweitert (Hosting aktiv bis <strong>${escapeHtml(expiryDate)}</strong>).`
      : `vielen Dank für deine Buchung bei <strong>PixPool</strong>! Dein Event <strong>„${escapeHtml(payload.eventName)}“</strong> wurde automatisch vorbereitet (Hosting aktiv bis <strong>${escapeHtml(expiryDate)}</strong>).`;
    const ctaLabel = isExistingLogin ? 'Zum Kundenbereich anmelden' : 'Passwort jetzt einrichten';
    const step1Text = isExistingLogin
      ? '1. Über den Link oben mit deinem bestehenden Kunden-Passwort anmelden.'
      : '1. Über den Link oben dein Kunden-Passwort festlegen (gültig für 7 Tage).';
    const step1Html = isExistingLogin
      ? 'Über den Button oben mit deinem bestehenden Kunden-Passwort anmelden.'
      : 'Über den Button oben dein persönliches Kunden-Passwort festlegen (Link 7 Tage gültig).';

    const text = [
      greeting,
      '',
      'vielen Dank für deine Buchung bei PixPool!',
      introText,
      ...(planSummaryText ? [planSummaryText] : []),
      ...(payload.guestPassword ? [`Vorläufiges Gäste-Passwort: ${payload.guestPassword}`] : []),
      '',
      isExistingLogin
        ? 'Melde dich direkt im Kundenbereich an:'
        : 'Richte jetzt dein persönliches Passwort ein, um dich im Kundenbereich anzumelden:',
      payload.setupUrl,
      '',
      'Nächste Schritte:',
      step1Text,
      '2. Im Adminbereich Design-Template wählen, Event-Namen anpassen und QR-Tischkarten drucken bzw. NFC-Tag beschreiben.',
      '3. Gäste-Uploads moderieren und nach der Feier alle Medien in Originalqualität als ZIP herunterladen.',
    ].join('\n');

    const html = `
      <div style="font-family:system-ui,-apple-system,sans-serif;max-width:560px;margin:0 auto;color:#1f2937;line-height:1.5;">
        <h2 style="margin-bottom:12px;">${escapeHtml(heading)}</h2>
        <p>${escapeHtml(greeting)}</p>
        <p>${introHtml}</p>
        ${planSummaryText ? `<p style="padding:12px 14px;background:#f3f4f6;border-radius:8px;font-size:14px;">${escapeHtml(planSummaryText)}</p>` : ''}
        ${payload.guestPassword ? `<p style="font-size:14px;">Vorläufiges Gäste-Passwort für dein Event: <code style="background:#f3f4f6;padding:2px 6px;border-radius:4px;font-weight:600;">${escapeHtml(payload.guestPassword)}</code></p>` : ''}
        <p style="margin:24px 0;">
          <a href="${escapeHtml(payload.setupUrl)}" style="display:inline-block;padding:12px 20px;background:#0f766e;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:600;">
            ${escapeHtml(ctaLabel)}
          </a>
        </p>
        <div style="font-size:14px;margin-bottom:16px;">
          <strong>Nächste Schritte:</strong>
          <ol style="margin:8px 0 0 18px;padding:0;">
            <li>${escapeHtml(step1Html)}</li>
            <li>Im Adminbereich Design-Template wählen und QR-Tischkarten drucken oder NFC-Tag erstellen.</li>
            <li>Fotos &amp; Videos moderieren und gesammelt als ZIP-Archiv herunterladen.</li>
          </ol>
        </div>
        <p style="font-size:13px;color:#6b7280;word-break:break-all;">
          Falls der Button nicht funktioniert, kopiere diesen Link in deinen Browser:<br>
          ${escapeHtml(payload.setupUrl)}
        </p>
      </div>
    `.trim();

    await this.deliver({
      to: payload.to,
      subject,
      text,
      html,
      warnContext: { to: payload.to, eventName: payload.eventName },
      warnMessage: 'SMTP nicht konfiguriert – Setup-E-Mail wurde nicht physisch versendet',
    });
  }

  async sendPasswordResetEmail(payload: PasswordResetMailPayload): Promise<void> {
    this.sentResetMails.push(payload);
    if (this.sentResetMails.length > 100) {
      this.sentResetMails.shift();
    }

    const greeting = payload.name ? `Hallo ${payload.name},` : 'Hallo,';
    const subject = 'PixPool – Passwort zurücksetzen';

    const text = [
      greeting,
      '',
      'du hast angefordert, das Passwort für deinen PixPool-Kundenaccount zurückzusetzen.',
      `Über folgenden Link kannst du innerhalb von ${payload.expiresMinutes} Minuten ein neues Passwort vergeben:`,
      payload.resetUrl,
      '',
      'Hinweis: Der Link ist einmalig gültig. Wenn du diese Anfrage nicht gestellt hast, kannst du diese E-Mail ignorieren – dein aktuelles Passwort bleibt unverändert.',
    ].join('\n');

    const html = `
      <div style="font-family:system-ui,-apple-system,sans-serif;max-width:560px;margin:0 auto;color:#1f2937;line-height:1.5;">
        <h2 style="margin-bottom:12px;">Passwort zurücksetzen</h2>
        <p>${escapeHtml(greeting)}</p>
        <p>du hast angefordert, das Passwort für deinen <strong>PixPool</strong>-Kundenaccount zurückzusetzen.</p>
        <p style="margin:24px 0;">
          <a href="${escapeHtml(payload.resetUrl)}" style="display:inline-block;padding:12px 20px;background:#0f766e;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:600;">
            Neues Passwort festlegen
          </a>
        </p>
        <p style="font-size:14px;">Dieser Link ist <strong>${payload.expiresMinutes} Minuten</strong> lang einmalig gültig.</p>
        <p style="font-size:13px;color:#6b7280;">Wenn du diese Anfrage nicht selbst gestellt hast, kannst du diese E-Mail ignorieren. Dein bisheriges Passwort bleibt unverändert.</p>
        <p style="font-size:13px;color:#6b7280;word-break:break-all;">
          Falls der Button nicht funktioniert, kopiere diesen Link in deinen Browser:<br>
          ${escapeHtml(payload.resetUrl)}
        </p>
      </div>
    `.trim();

    await this.deliver({
      to: payload.to,
      subject,
      text,
      html,
      warnContext: { to: payload.to },
      warnMessage: 'SMTP nicht konfiguriert – Passwort-Reset-E-Mail wurde nicht physisch versendet',
    });
  }

  private async deliver(opts: {
    to: string;
    subject: string;
    text: string;
    html: string;
    warnContext: Record<string, unknown>;
    warnMessage: string;
  }): Promise<void> {
    if (!this.transporter) {
      this.logger.warn(opts.warnContext, opts.warnMessage);
      return;
    }

    await this.transporter.sendMail({
      from: this.cfg.SMTP_FROM || this.cfg.SMTP_USER || 'noreply@pixpool.local',
      to: opts.to,
      subject: opts.subject,
      text: opts.text,
      html: opts.html,
    });
  }
}
