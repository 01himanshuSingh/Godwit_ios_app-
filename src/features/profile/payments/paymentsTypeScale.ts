/**
 * Responsive type scale for Profile → Payments (list tabs + invoice detail).
 * Slightly larger on phones so rows stay readable; steps up on wider devices.
 */

export type PaymentsTypeScale = {
  /** Tab labels: Upcoming / Invoices / Received / Credits */
  tab: number;
  tabLine: number;
  /** Section headers: UPCOMING PAYMENTS, INVOICES, … */
  section: number;
  /** Pending / meta caps next to section headers */
  sectionMeta: number;
  /** Row primary title */
  title: number;
  titleLine: number;
  /** Row secondary / meta line */
  subtitle: number;
  subtitleLine: number;
  /** Amounts on the right */
  amount: number;
  amountLine: number;
  /** Status badges */
  badge: number;
  badgeLine: number;
  /** Date block day / month (upcoming) */
  dateDay: number;
  dateDayLine: number;
  dateMonth: number;
  dateMonthLine: number;
  /** Empty / load-more / statement pill */
  body: number;
  bodyLine: number;
  loadMore: number;
  loadMoreLine: number;
  statement: number;
  statementLine: number;
  /** Amount-due hero */
  heroLabel: number;
  heroTag: number;
  heroTagLine: number;
  heroAmount: number;
  heroAmountLine: number;
  heroBody: number;
  heroBodyLine: number;
  heroFooter: number;
  heroFooterLine: number;
  /** Invoice detail card */
  invoiceBrand: number;
  invoiceTagline: number;
  invoiceTaglineLine: number;
  invoiceFieldLabel: number;
  invoiceValue: number;
  invoiceValueStrong: number;
  invoiceColHeader: number;
  invoiceLineDesc: number;
  invoiceLineDescLine: number;
  invoiceLineAmount: number;
  invoicePrimaryBtn: number;
  invoicePrimaryBtnLine: number;
  invoiceSecondaryBtn: number;
  invoiceSecondaryBtnLine: number;
};

export function paymentsTypeScaleForWidth(width: number): PaymentsTypeScale {
  const narrow = width < 360;
  const wide = width >= 400;

  if (narrow) {
    return {
      tab: 12,
      tabLine: 16,
      section: 10,
      sectionMeta: 10,
      title: 13,
      titleLine: 18,
      subtitle: 11,
      subtitleLine: 15,
      amount: 13,
      amountLine: 18,
      badge: 10,
      badgeLine: 12,
      dateDay: 14,
      dateDayLine: 18,
      dateMonth: 10,
      dateMonthLine: 12,
      body: 12,
      bodyLine: 16,
      loadMore: 12,
      loadMoreLine: 16,
      statement: 11,
      statementLine: 14,
      heroLabel: 10,
      heroTag: 10,
      heroTagLine: 12,
      heroAmount: 24,
      heroAmountLine: 30,
      heroBody: 12,
      heroBodyLine: 17,
      heroFooter: 11,
      heroFooterLine: 15,
      invoiceBrand: 13,
      invoiceTagline: 10,
      invoiceTaglineLine: 13,
      invoiceFieldLabel: 10,
      invoiceValue: 13,
      invoiceValueStrong: 14,
      invoiceColHeader: 10,
      invoiceLineDesc: 12,
      invoiceLineDescLine: 16,
      invoiceLineAmount: 12,
      invoicePrimaryBtn: 13,
      invoicePrimaryBtnLine: 17,
      invoiceSecondaryBtn: 12,
      invoiceSecondaryBtnLine: 16,
    };
  }

  if (wide) {
    return {
      tab: 14,
      tabLine: 18,
      section: 11,
      sectionMeta: 11,
      title: 15,
      titleLine: 20,
      subtitle: 13,
      subtitleLine: 18,
      amount: 15,
      amountLine: 20,
      badge: 11,
      badgeLine: 14,
      dateDay: 15,
      dateDayLine: 19,
      dateMonth: 11,
      dateMonthLine: 13,
      body: 13,
      bodyLine: 18,
      loadMore: 13,
      loadMoreLine: 17,
      statement: 12,
      statementLine: 16,
      heroLabel: 11,
      heroTag: 11,
      heroTagLine: 13,
      heroAmount: 28,
      heroAmountLine: 34,
      heroBody: 13,
      heroBodyLine: 19,
      heroFooter: 12,
      heroFooterLine: 16,
      invoiceBrand: 14,
      invoiceTagline: 11,
      invoiceTaglineLine: 15,
      invoiceFieldLabel: 11,
      invoiceValue: 14,
      invoiceValueStrong: 15,
      invoiceColHeader: 11,
      invoiceLineDesc: 13,
      invoiceLineDescLine: 18,
      invoiceLineAmount: 13,
      invoicePrimaryBtn: 14,
      invoicePrimaryBtnLine: 18,
      invoiceSecondaryBtn: 13,
      invoiceSecondaryBtnLine: 17,
    };
  }

  // Default phone (~360–399)
  return {
    tab: 13,
    tabLine: 17,
    section: 11,
    sectionMeta: 10,
    title: 14,
    titleLine: 19,
    subtitle: 12,
    subtitleLine: 16,
    amount: 14,
    amountLine: 19,
    badge: 10,
    badgeLine: 13,
    dateDay: 14,
    dateDayLine: 18,
    dateMonth: 10,
    dateMonthLine: 12,
    body: 13,
    bodyLine: 17,
    loadMore: 13,
    loadMoreLine: 17,
    statement: 12,
    statementLine: 15,
    heroLabel: 10,
    heroTag: 10,
    heroTagLine: 12,
    heroAmount: 26,
    heroAmountLine: 32,
    heroBody: 13,
    heroBodyLine: 18,
    heroFooter: 12,
    heroFooterLine: 16,
    invoiceBrand: 13,
    invoiceTagline: 10,
    invoiceTaglineLine: 14,
    invoiceFieldLabel: 10,
    invoiceValue: 13,
    invoiceValueStrong: 14,
    invoiceColHeader: 10,
    invoiceLineDesc: 12,
    invoiceLineDescLine: 17,
    invoiceLineAmount: 12,
    invoicePrimaryBtn: 14,
    invoicePrimaryBtnLine: 18,
    invoiceSecondaryBtn: 13,
    invoiceSecondaryBtnLine: 17,
  };
}
