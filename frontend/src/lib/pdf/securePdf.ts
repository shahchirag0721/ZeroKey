type CreateLockedPdfOptions = {
  userPassword: string;
  ownerPassword?: string;
  title?: string;
  subject?: string;
  keywords?: string;
  author?: string;
  creator?: string;
  allowCopy?: boolean;
};

function generateOwnerPassword() {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...bytes));
}

export async function createLockedPdf(options: CreateLockedPdfOptions) {
  if (!options.userPassword.trim()) {
    throw new Error('PDF password is required.');
  }

  const safeOwnerPassword = options.ownerPassword?.trim() || generateOwnerPassword();
  const { jsPDF } = await import('jspdf');
  const ctorOptions = {
    orientation: 'portrait',
    unit: 'pt',
    format: 'a4',
    compress: true,
    putOnlyUsedFonts: true,
    encryption: {
      userPassword: options.userPassword,
      ownerPassword: safeOwnerPassword,
      userPermissions: options.allowCopy ? ['print', 'copy'] : ['print'],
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
