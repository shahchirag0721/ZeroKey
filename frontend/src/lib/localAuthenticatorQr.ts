import qrcode from 'qrcode-generator';

// Never place an authenticator secret in a remote image URL.
export function createLocalAuthenticatorQr(uri: string): string {
  if (!uri || uri.length > 4096) return '';
  try {
    const parsed = new URL(uri);
    if (parsed.protocol !== 'otpauth:' || parsed.hostname !== 'totp' || !parsed.searchParams.get('secret')) return '';
    const qr = qrcode(0, 'M');
    qr.addData(parsed.href);
    qr.make();
    return qr.createDataURL(4, 16);
  } catch { return ''; }
}
