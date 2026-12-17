/**
 * Invoice PDF from CRM invoice collection (Phase 3 worker stamps URL).
 * Path: admins/{adminId}/invoices/{invoiceId}
 *
 * Fields:
 *   invoicePdfUrl
 *   invoicePdfFileName
 *   invoicePdfUploadedAt
 */

import { doc, getDoc } from 'firebase/firestore';

import { downloadDocumentFile, openDocumentInApp } from '@/lib/documents/documentFileActions';
import { db } from '@/lib/firebase/firestore';
import { withFirestoreRetry } from '@/lib/firebase/withFirestoreRetry';

export type InvoicePdfDoc = {
  invoiceId: string;
  invoicePdfUrl: string | null;
  invoicePdfFileName: string | null;
};

function readString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const t = value.trim();
  return t.length ? t : null;
}

/** Load invoice PDF metadata for one invoiceId. */
export async function getInvoicePdf(
  adminId: string,
  invoiceId: string,
): Promise<InvoicePdfDoc | null> {
  const aid = adminId.trim();
  const iid = invoiceId.trim();
  if (!aid || !iid) return null;

  return withFirestoreRetry('getInvoicePdf', async () => {
    const snap = await getDoc(doc(db, 'admins', aid, 'invoices', iid));
    if (!snap.exists()) {
      return {
        invoiceId: iid,
        invoicePdfUrl: null,
        invoicePdfFileName: null,
      };
    }

    const data = snap.data();
    return {
      invoiceId: iid,
      invoicePdfUrl: readString(data.invoicePdfUrl),
      invoicePdfFileName: readString(data.invoicePdfFileName),
    };
  });
}

export async function openInvoicePdf(url: string, title = 'Invoice'): Promise<void> {
  await openDocumentInApp(url, title);
}

export async function downloadInvoicePdf(url: string, fileLabel = 'invoice'): Promise<void> {
  await downloadDocumentFile(url, fileLabel);
}
