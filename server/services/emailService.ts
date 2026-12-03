import nodemailer from 'nodemailer';
import { AppConfig } from '../config';

export interface BookingEmailContext {
  bookingId: string;
  userEmail: string;
  userName: string;
  eventName: string;
  eventVenue: string;
  eventDate: string;
  seats: number;
  status: 'CONFIRMED' | 'CANCELLED';
  seatLabels?: string[];
  ticketCode?: string | null;
  totalPaidInr?: number;
}

export interface EmailDispatchResult {
  sent: boolean;
  skipped?: boolean;
  reason?: string;
}

const dispatchedEmailKeys = new Set<string>();

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatEventDate(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return isoDate;
  return `${date.toLocaleString('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'UTC',
  })} UTC`;
}

function buildBookingEmailContent(ctx: BookingEmailContext): {
  subject: string;
  text: string;
  html: string;
} {
  const isConfirmed = ctx.status === 'CONFIRMED';
  const statusLabel = isConfirmed ? 'CONFIRMED' : 'CANCELLED';
  const badgeBg = isConfirmed ? '#E6FBF5' : '#FFF0F2';
  const badgeColor = isConfirmed ? '#047857' : '#BE123C';
  const venueDisplay = ctx.eventVenue.trim() || 'Venue TBA';
  const dateDisplay = formatEventDate(ctx.eventDate);
  const seatsSummary =
    ctx.seatLabels && ctx.seatLabels.length > 0
      ? `${ctx.seats} (${ctx.seatLabels.join(', ')})`
      : `${ctx.seats}`;
  const paidSummary =
    typeof ctx.totalPaidInr === 'number'
      ? ctx.totalPaidInr === 0
        ? 'Free'
        : `₹${ctx.totalPaidInr}`
      : null;

  const subject = isConfirmed
    ? `EVENTRA Booking Confirmed — ${ctx.eventName}`
    : `EVENTRA Booking Cancelled — ${ctx.eventName}`;

  const headline = isConfirmed ? 'Your Seats Are Confirmed!' : 'Booking Cancellation Receipt';
  const intro = isConfirmed
    ? `Hi ${ctx.userName}, your seat reservation on EVENTRA has been confirmed.`
    : `Hi ${ctx.userName}, your EVENTRA booking has been cancelled and the reserved seats have been released back to event inventory.`;

  const text = [
    `EVENTRA — Find Events. Book Moments.`,
    ``,
    headline,
    intro,
    ``,
    `Event Name:     ${ctx.eventName}`,
    `Booking ID:     ${ctx.bookingId}`,
    ...(ctx.ticketCode ? [`Ticket Code:    ${ctx.ticketCode}`] : []),
    `Seats:          ${seatsSummary}`,
    ...(paidSummary ? [`Amount Paid:    ${paidSummary}`] : []),
    `Event Date:     ${dateDisplay}`,
    `Venue:          ${venueDisplay}`,
    `Booking Status: ${statusLabel}`,
    ``,
    `Thank you for using EVENTRA.`,
  ].join('\n');

  const html = `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:24px;background:#F6F4FF;font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#20243A;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:580px;margin:0 auto;background:#FFFFFF;border:1px solid #E6E1F4;border-radius:18px;overflow:hidden;">
      <tr>
        <td style="padding:24px 26px;background:linear-gradient(135deg,#20243A 0%,#6C3BDF 60%,#FF5B6E 120%);color:#FFFFFF;">
          <div style="font-size:18px;font-weight:800;letter-spacing:0.03em;">EVEN<span style="color:#FFB547;">TRA</span></div>
          <div style="font-size:12px;opacity:0.86;margin-top:2px;">Find Events. Book Moments.</div>
          <h1 style="margin:14px 0 0;font-size:22px;line-height:1.25;color:#FFFFFF;">${escapeHtml(headline)}</h1>
        </td>
      </tr>
      <tr>
        <td style="padding:24px 26px;">
          <p style="margin:0 0 16px;font-size:15px;line-height:1.55;color:#20243A;">${escapeHtml(intro)}</p>
          <div style="margin-bottom:16px;">
            <span style="display:inline-block;padding:5px 12px;border-radius:999px;font-size:12px;font-weight:700;background:${badgeBg};color:${badgeColor};">
              ${statusLabel}
            </span>
          </div>
          <table role="presentation" width="100%" cellspacing="0" cellpadding="8" style="border-collapse:collapse;background:#FAF9FF;border:1px solid #E6E1F4;border-radius:12px;font-size:14px;">
            <tr>
              <td style="color:#646982;font-weight:600;border-bottom:1px solid #E6E1F4;width:36%;">Event Name</td>
              <td style="color:#20243A;font-weight:700;border-bottom:1px solid #E6E1F4;">${escapeHtml(ctx.eventName)}</td>
            </tr>
            <tr>
              <td style="color:#646982;font-weight:600;border-bottom:1px solid #E6E1F4;">Booking ID</td>
              <td style="color:#20243A;font-family:monospace;font-size:13px;border-bottom:1px solid #E6E1F4;">${escapeHtml(ctx.bookingId)}</td>
            </tr>
            <tr>
              <td style="color:#646982;font-weight:600;border-bottom:1px solid #E6E1F4;">Number of Seats</td>
              <td style="color:#20243A;font-weight:700;border-bottom:1px solid #E6E1F4;">${ctx.seats}</td>
            </tr>
            <tr>
              <td style="color:#646982;font-weight:600;border-bottom:1px solid #E6E1F4;">Event Date</td>
              <td style="color:#20243A;border-bottom:1px solid #E6E1F4;">${escapeHtml(dateDisplay)}</td>
            </tr>
            <tr>
              <td style="color:#646982;font-weight:600;border-bottom:1px solid #E6E1F4;">Venue</td>
              <td style="color:#20243A;border-bottom:1px solid #E6E1F4;">${escapeHtml(venueDisplay)}</td>
            </tr>
            <tr>
              <td style="color:#646982;font-weight:600;">Booking Status</td>
              <td style="color:${badgeColor};font-weight:700;">${statusLabel}</td>
            </tr>
          </table>
        </td>
      </tr>
      <tr>
        <td style="padding:16px 26px;border-top:1px solid #E6E1F4;background:#FAF9FF;font-size:12px;color:#646982;">
          EVENTRA • Real-Time Row-Locked Ticketing
        </td>
      </tr>
    </table>
  </body>
</html>`;

  return { subject, text, html };
}

async function sendViaResend(
  config: AppConfig,
  to: string,
  content: { subject: string; text: string; html: string }
): Promise<void> {
  if (!config.resendApiKey || !config.emailFrom) {
    throw new Error('Resend requires RESEND_API_KEY and EMAIL_FROM');
  }

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.resendApiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: config.emailFrom,
      to: [to],
      subject: content.subject,
      html: content.html,
      text: content.text,
    }),
    signal: AbortSignal.timeout(8000),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Resend API error ${res.status}: ${body}`);
  }
}

async function sendViaSmtp(
  config: AppConfig,
  to: string,
  content: { subject: string; text: string; html: string }
): Promise<void> {
  if (!config.smtpHost || !config.emailFrom) {
    throw new Error('SMTP requires SMTP_HOST and EMAIL_FROM (or SMTP_USER)');
  }

  const transporter = nodemailer.createTransport({
    host: config.smtpHost,
    port: config.smtpPort,
    secure: config.smtpSecure,
    auth:
      config.smtpUser && config.smtpPass
        ? { user: config.smtpUser, pass: config.smtpPass }
        : undefined,
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 10000,
  });

  await transporter.sendMail({
    from: config.emailFrom,
    to,
    subject: content.subject,
    text: content.text,
    html: content.html,
  });
}

/**
 * Dispatches a booking confirmation or cancellation email without throwing.
 * Duplicate notifications for the same (kind, bookingId) are suppressed.
 */
export async function sendBookingEmailNotification(
  config: AppConfig,
  ctx: BookingEmailContext
): Promise<EmailDispatchResult> {
  const dedupKey = `${ctx.status}:${ctx.bookingId}`;
  if (dispatchedEmailKeys.has(dedupKey)) {
    return { sent: false, skipped: true, reason: 'duplicate_suppressed' };
  }

  if (!config.emailProvider) {
    return { sent: false, skipped: true, reason: 'email_provider_not_configured' };
  }

  dispatchedEmailKeys.add(dedupKey);
  const content = buildBookingEmailContent(ctx);

  try {
    if (config.emailProvider === 'resend') {
      await sendViaResend(config, ctx.userEmail, content);
    } else {
      await sendViaSmtp(config, ctx.userEmail, content);
    }
    return { sent: true };
  } catch (err) {
    dispatchedEmailKeys.delete(dedupKey);
    console.error(
      `Failed to send ${ctx.status.toLowerCase()} email for booking ${ctx.bookingId}:`,
      err
    );
    return {
      sent: false,
      reason: err instanceof Error ? err.message : 'email_dispatch_failed',
    };
  }
}
