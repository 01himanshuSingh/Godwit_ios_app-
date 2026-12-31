/**
 * Profile hub footer — sign out, legal chrome, portal version.
 * Visual styles on View; Pressable is a plain touch wrapper.
 */
import Feather from '@expo/vector-icons/Feather';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

type ProfileHubFooterProps = {
  isSigningOut?: boolean;
  isDeletingAccount?: boolean;
  onSignOut?: () => void;
  onDeleteAccount?: () => void;
  onTermsPress?: () => void;
  onPrivacyPress?: () => void;
  onJurisdictionPress?: () => void;
};

export function ProfileHubFooter({
  isSigningOut,
  isDeletingAccount,
  onSignOut,
  onDeleteAccount,
  onTermsPress,
  onPrivacyPress,
  onJurisdictionPress,
}: ProfileHubFooterProps) {
  const busy = Boolean(isSigningOut || isDeletingAccount);

  return (
    <View style={styles.root}>
      <View style={styles.actions}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Sign Out"
          disabled={busy}
          onPress={onSignOut}
          style={styles.actionPressable}
        >
          <View style={[styles.actionButton, styles.signOutButton, busy && styles.actionDisabled]}>
            {isSigningOut ? (
              <ActivityIndicator size="small" color={colors.forest} />
            ) : (
              <>
                <Feather name="log-out" size={15} color={colors.forest} />
                <Text style={styles.signOutLabel}>Sign Out</Text>
              </>
            )}
          </View>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Delete Account"
          disabled={busy}
          onPress={onDeleteAccount}
          style={styles.actionPressable}
        >
          <View style={[styles.actionButton, styles.deleteButton, busy && styles.actionDisabled]}>
            {isDeletingAccount ? (
              <ActivityIndicator size="small" color="#8B3A3A" />
            ) : (
              <>
                <Feather name="slash" size={15} color="#8B3A3A" />
                <Text style={styles.deleteLabel}>Delete Account</Text>
              </>
            )}
          </View>
        </Pressable>
      </View>

      <View style={styles.legalRow}>
        <Pressable onPress={onTermsPress} hitSlop={6}>
          <Text style={styles.legalLink}>TERMS OF SERVICE</Text>
        </Pressable>
        <Text style={styles.legalDot}>·</Text>
        <Pressable onPress={onPrivacyPress} hitSlop={6}>
          <Text style={styles.legalLink}>PRIVACY CHARTER</Text>
        </Pressable>
        <Text style={styles.legalDot}>·</Text>
        <Pressable onPress={onJurisdictionPress} hitSlop={6}>
          <Text style={styles.legalLink}>JURISDICTION (CH)</Text>
        </Pressable>
      </View>

      <Text style={styles.version}>GODWIT CLIENT PORTAL V4.12 — GENÈVE</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    width: '100%',
    alignItems: 'center',
    gap: 16,
    paddingTop: 8,
    paddingBottom: 8,
  },
  actions: {
    width: '100%',
    gap: 10,
  },
  actionPressable: {
    width: '100%',
  },
  actionButton: {
    minHeight: 48,
    borderRadius: 999,
    borderWidth: 1,
    backgroundColor: colors.card,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
  },
  signOutButton: {
    borderColor: colors.forest,
  },
  deleteButton: {
    borderColor: '#8B3A3A',
  },
  actionDisabled: {
    opacity: 0.55,
  },
  signOutLabel: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 14,
    lineHeight: 18,
    color: colors.forest,
  },
  deleteLabel: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 14,
    lineHeight: 18,
    color: '#8B3A3A',
  },
  legalRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 8,
  },
  legalLink: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 9,
    lineHeight: 12,
    letterSpacing: 0.6,
    color: colors.muted,
  },
  legalDot: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 9,
    color: colors.border,
  },
  version: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 10,
    lineHeight: 13,
    letterSpacing: 0.8,
    color: 'rgba(92, 102, 88, 0.55)',
    textAlign: 'center',
  },
});
