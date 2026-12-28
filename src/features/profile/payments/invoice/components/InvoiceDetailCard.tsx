/**
 * Payments → Invoice detail card + invoice PDF actions.
 * PDF from admins/{adminId}/invoices/{invoiceId}.invoicePdfUrl (not sale.confirmationDoc).
 */
import Feather from '@expo/vector-icons/Feather';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { GodwitAlert as Alert } from '@/ui/feedback/feedbackStore';

import { paymentsTypeScaleForWidth } from '@/features/profile/payments/paymentsTypeScale';
import type { ClientInvoiceDetail } from '@/lib/firebase/payments';
import { downloadInvoicePdf, openInvoicePdf } from '@/lib/firebase/payments';
import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

type InvoiceDetailCardProps = {
  invoice: ClientInvoiceDetail;
  /** True while React Query is refetching a missing PDF. */
  isRefreshingPdf?: boolean;
  onRefreshPdf?: () => void;
};

type FieldValueWeight = 'regular' | 'medium' | 'semibold';

function layoutForWidth(width: number) {
  const narrow = width < 360;
  return {
    padH: narrow ? 18 : 22,
    padV: narrow ? 20 : 24,
    radius: narrow ? 18 : 20,
  };
}

function valueFont(weight: FieldValueWeight) {
  if (weight === 'semibold') return fontFamily.manrope.semibold;
  if (weight === 'medium') return fontFamily.manrope.medium;
  return fontFamily.manrope.regular;
}

function Field({
  label,
  value,
  labelSize,
  valueSize,
  valueWeight,
}: {
  label: string;
  value: string;
  labelSize: number;
  valueSize: number;
  valueWeight: FieldValueWeight;
}) {
  return (
    <View style={styles.field}>
      <Text style={[styles.fieldLabel, { fontSize: labelSize }]}>{label}</Text>
      <Text
        style={[
          styles.fieldValue,
          {
            fontFamily: valueFont(valueWeight),
            fontSize: valueSize,
            lineHeight: valueSize + 5,
          },
        ]}
        selectable
      >
        {value}
      </Text>
    </View>
  );
}

export function InvoiceDetailCard({
  invoice,
  isRefreshingPdf = false,
  onRefreshPdf,
}: InvoiceDetailCardProps) {
  const { width } = useWindowDimensions();
  const layout = useMemo(() => layoutForWidth(width), [width]);
  const type = useMemo(() => paymentsTypeScaleForWidth(width), [width]);
  const [busy, setBusy] = useState<'view' | 'share' | 'download' | null>(null);

  const pdfUrl = invoice.pdfUrl?.trim() || null;
  const preparing = Boolean(invoice.invoiceId) && !pdfUrl;
  const fileLabel =
    invoice.invoicePdfFileName?.replace(/\.pdf$/i, '') || invoice.invoiceNumber || 'invoice';

  const ensurePdf = (): string | null => {
    if (pdfUrl) return pdfUrl;
    if (preparing) {
      Alert.alert(
        'Preparing invoice',
        'Your invoice PDF is being generated. Please try again in a moment.',
      );
      onRefreshPdf?.();
      return null;
    }
    Alert.alert(
      'Invoice PDF',
      'This invoice PDF isn’t available yet. Please contact your travel director.',
    );
    return null;
  };

  const onView = async () => {
    const url = ensurePdf();
    if (!url) return;
    setBusy('view');
    try {
      await openInvoicePdf(url, fileLabel);
    } finally {
      setBusy(null);
    }
  };

  const onShareOrDownload = async (mode: 'share' | 'download') => {
    const url = ensurePdf();
    if (!url) return;
    setBusy(mode);
    try {
      await downloadInvoicePdf(url, fileLabel);
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={styles.wrap}>
      <View
        style={[
          styles.card,
          {
            borderRadius: layout.radius,
            paddingHorizontal: layout.padH,
            paddingVertical: layout.padV,
          },
        ]}
      >
        <View style={styles.brandBlock}>
          <Text style={[styles.brand, { fontSize: type.invoiceBrand }]}>G O D W I T</Text>
          <Text
            style={[
              styles.tagline,
              { fontSize: type.invoiceTagline, lineHeight: type.invoiceTaglineLine },
            ]}
          >
            Private travel management
          </Text>
        </View>

        <View style={styles.rule} />

        <View style={styles.fields}>
          <Field
            label="INVOICE NUMBER"
            value={invoice.invoiceNumber}
            labelSize={type.invoiceFieldLabel}
            valueSize={type.invoiceValueStrong}
            valueWeight="semibold"
          />
          {invoice.clientName.trim() ? (
            <Field
              label="CLIENT"
              value={invoice.clientName}
              labelSize={type.invoiceFieldLabel}
              valueSize={type.invoiceValue}
              valueWeight="medium"
            />
          ) : null}
          {invoice.issueDateLabel ? (
            <Field
              label="ISSUE DATE"
              value={invoice.issueDateLabel}
              labelSize={type.invoiceFieldLabel}
              valueSize={type.invoiceValue}
              valueWeight="regular"
            />
          ) : null}
          {invoice.tripReference ? (
            <Field
              label="TRIP REFERENCE"
              value={invoice.tripReference}
              labelSize={type.invoiceFieldLabel}
              valueSize={type.invoiceValue}
              valueWeight="regular"
            />
          ) : null}
          {invoice.currency.trim() ? (
            <Field
              label="CURRENCY"
              value={invoice.currency}
              labelSize={type.invoiceFieldLabel}
              valueSize={type.invoiceValue}
              valueWeight="regular"
            />
          ) : null}
        </View>

        {invoice.lineItems.length > 0 ? (
          <>
            <View style={styles.rule} />

            <View style={styles.lineHeader}>
              <Text style={[styles.colHeader, { fontSize: type.invoiceColHeader }]}>
                ITEM / SERVICE
              </Text>
              <Text style={[styles.colHeader, { fontSize: type.invoiceColHeader }]}>AMOUNT</Text>
            </View>

            <View style={styles.lines}>
              {invoice.lineItems.map((line, index) => (
                <View key={`${line.description}-${index}`} style={styles.lineRow}>
                  <Text
                    style={[
                      styles.lineDesc,
                      {
                        fontSize: type.invoiceLineDesc,
                        lineHeight: type.invoiceLineDescLine,
                      },
                    ]}
                    numberOfLines={3}
                    ellipsizeMode="tail"
                  >
                    {line.description}
                  </Text>
                  <Text
                    style={[
                      styles.lineAmount,
                      {
                        fontSize: type.invoiceLineAmount,
                        lineHeight: type.invoiceLineAmount + 4,
                      },
                    ]}
                    numberOfLines={1}
                  >
                    {line.amountLabel}
                  </Text>
                </View>
              ))}
            </View>
          </>
        ) : null}
      </View>

      {preparing ? (
        <View style={styles.preparingBanner}>
          <Feather name="clock" size={15} color={colors.forest} />
          <Text style={styles.preparingText}>
            {isRefreshingPdf ? 'Checking for invoice PDF…' : 'Preparing invoice…'}
          </Text>
          {onRefreshPdf ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Refresh invoice PDF"
              onPress={onRefreshPdf}
              hitSlop={8}
            >
              <Text style={styles.preparingRefresh}>Refresh</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      <View style={styles.actions}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="View Invoice PDF"
          disabled={busy !== null}
          onPress={() => {
            void onView();
          }}
          style={({ pressed }) => [
            styles.primaryBtn,
            (pressed || busy === 'view') && styles.pressed,
            preparing && styles.btnMuted,
          ]}
        >
          <Feather name="file-text" size={17} color={colors.primaryForeground} />
          <Text
            style={[
              styles.primaryLabel,
              {
                fontSize: type.invoicePrimaryBtn,
                lineHeight: type.invoicePrimaryBtnLine,
              },
            ]}
          >
            {busy === 'view' ? 'Opening…' : preparing ? 'Preparing Invoice…' : 'View Invoice PDF'}
          </Text>
        </Pressable>

        <View style={styles.secondaryRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Share Invoice"
            disabled={busy !== null}
            onPress={() => {
              void onShareOrDownload('share');
            }}
            style={({ pressed }) => [
              styles.secondaryBtn,
              (pressed || busy === 'share') && styles.pressed,
              preparing && styles.btnMuted,
            ]}
          >
            <Feather name="share" size={15} color={colors.forest} />
            <Text
              style={[
                styles.secondaryLabel,
                {
                  fontSize: type.invoiceSecondaryBtn,
                  lineHeight: type.invoiceSecondaryBtnLine,
                },
              ]}
            >
              {busy === 'share' ? 'Sharing…' : 'Share'}
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Download Invoice"
            disabled={busy !== null}
            onPress={() => {
              void onShareOrDownload('download');
            }}
            style={({ pressed }) => [
              styles.secondaryBtn,
              (pressed || busy === 'download') && styles.pressed,
              preparing && styles.btnMuted,
            ]}
          >
            <Feather name="download" size={15} color={colors.forest} />
            <Text
              style={[
                styles.secondaryLabel,
                {
                  fontSize: type.invoiceSecondaryBtn,
                  lineHeight: type.invoiceSecondaryBtnLine,
                },
              ]}
            >
              {busy === 'download' ? 'Saving…' : 'Download'}
            </Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    width: '100%',
    gap: 18,
  },
  card: {
    width: '100%',
    backgroundColor: '#FFFFFF',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  brandBlock: {
    gap: 4,
    marginBottom: 2,
  },
  brand: {
    fontFamily: fontFamily.cormorant.medium,
    letterSpacing: 3.2,
    color: colors.forest,
  },
  tagline: {
    fontFamily: fontFamily.manrope.regular,
    color: colors.muted,
  },
  rule: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
    marginVertical: 16,
  },
  fields: {
    width: '100%',
    gap: 16,
  },
  field: {
    gap: 4,
  },
  fieldLabel: {
    fontFamily: fontFamily.manrope.medium,
    letterSpacing: 1,
    color: colors.muted,
    textTransform: 'uppercase',
  },
  fieldValue: {
    color: colors.forest,
  },
  lineHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  colHeader: {
    fontFamily: fontFamily.manrope.semibold,
    letterSpacing: 0.9,
    color: colors.muted,
    textTransform: 'uppercase',
  },
  lines: {
    width: '100%',
    gap: 12,
  },
  lineRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 14,
  },
  lineDesc: {
    flex: 1,
    minWidth: 0,
    fontFamily: fontFamily.manrope.regular,
    color: colors.forest,
  },
  lineAmount: {
    flexShrink: 0,
    fontFamily: fontFamily.manrope.medium,
    color: colors.forest,
    textAlign: 'right',
  },
  preparingBanner: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#EAE3D5',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  preparingText: {
    flex: 1,
    fontFamily: fontFamily.manrope.medium,
    fontSize: 13,
    color: colors.forest,
  },
  preparingRefresh: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 13,
    color: colors.forest,
    textDecorationLine: 'underline',
  },
  actions: {
    width: '100%',
    gap: 12,
  },
  primaryBtn: {
    width: '100%',
    minHeight: 54,
    borderRadius: 14,
    backgroundColor: colors.forest,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: 18,
    paddingVertical: 14,
  },
  primaryLabel: {
    fontFamily: fontFamily.manrope.medium,
    color: colors.primaryForeground,
  },
  secondaryRow: {
    flexDirection: 'row',
    gap: 12,
  },
  secondaryBtn: {
    flex: 1,
    minHeight: 50,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.forest,
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  secondaryLabel: {
    fontFamily: fontFamily.manrope.medium,
    color: colors.forest,
  },
  btnMuted: {
    opacity: 0.72,
  },
  pressed: {
    opacity: 0.75,
  },
});
