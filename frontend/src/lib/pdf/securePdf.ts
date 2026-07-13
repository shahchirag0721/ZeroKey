import { jsPDF } from 'jspdf';

type CreateLockedPdfOptions = {
  userPassword: string;
  ownerPassword?: string;
  title?: string;
  subject?: string;
  keywords?: string;
  author?: string;
  creator?: string;
};

function deriveOwnerPassword(userPassword: string) {
  let hash = 0;
  for (let i = 0; i < userPassword.length; i += 1) {
    hash = (hash * 31 + userPassword.charCodeAt(i)) >>> 0;
  }
  return `zerokey-owner-${hash.toString(16).padStart(8, '0')}`;
}

export function createLockedPdf(options: CreateLockedPdfOptions) {
  const safeUserPassword = options.userPassword.trim();
  if (!safeUserPassword) {
    throw new Error('PDF password is required.');
  }

  const safeOwnerPassword = (options.ownerPassword || '').trim() || deriveOwnerPassword(safeUserPassword);
  const ctorOptions = {
    orientation: 'portrait',
    unit: 'pt',
    format: 'a4',
    compress: true,
    putOnlyUsedFonts: true,
    encryption: {
      userPassword: safeUserPassword,
      ownerPassword: safeOwnerPassword,
      userPermissions: ['print'],
    },
  };

  const doc = new jsPDF(ctorOptions as never);
  doc.setProperties({
    title: options.title || 'ZeroKey Report',
    subject: options.subject || 'ZeroKey secure report',
    keywords: options.keywords || 'zerokey,security,report',
    author: options.author || 'ZeroKey',
    creator: options.creator || 'ZeroKey Password Manager',
  });
  return doc;
}
