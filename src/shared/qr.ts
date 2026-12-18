import QRCode from 'qrcode';

export function eventUrl(baseUrl: string, eventId: string, password: string): string {
  const url = new URL(`/e/${eventId}`, baseUrl);
  url.searchParams.set('pwd', password);
  return url.toString();
}

export function guestbookUrl(baseUrl: string, eventId: string, password: string): string {
  const url = new URL(`/e/${eventId}/gaestebuch`, baseUrl);
  url.searchParams.set('pwd', password);
  return url.toString();
}

export async function eventQrDataUrl(
  baseUrl: string,
  eventId: string,
  password: string,
  width = 320
): Promise<string> {
  return QRCode.toDataURL(eventUrl(baseUrl, eventId, password), { margin: 1, width });
}

export async function guestbookQrDataUrl(
  baseUrl: string,
  eventId: string,
  password: string,
  width = 320
): Promise<string> {
  return QRCode.toDataURL(guestbookUrl(baseUrl, eventId, password), { margin: 1, width });
}
