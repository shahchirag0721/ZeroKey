declare const __ZEROKEY_DOCS_PREVIEW__: boolean;

export function isDocsPreviewEnabled(): boolean {
  if (typeof __ZEROKEY_DOCS_PREVIEW__ === 'undefined' || !__ZEROKEY_DOCS_PREVIEW__ || typeof window === 'undefined') {
    return false;
  }
  const hostname = window.location.hostname;
  if (hostname !== 'localhost' && hostname !== '127.0.0.1' && hostname !== '[::1]') {
    return false;
  }
  return new URLSearchParams(window.location.search).get('docsPreview') === '1';
}
