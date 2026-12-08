/**
 * Travellers empty success state — no linked customers for this client.
 */
import Feather from '@expo/vector-icons/Feather';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

type TravellersEmptyCardProps = {
  onAddTraveller?: () => void;
};

export function TravellersEmptyCard({ onAddTraveller }: TravellersEmptyCardProps) {
  return (
    <View style={styles.card} accessibilityRole="summary">
      <View style={styles.iconWell}>
        <Feather name="users" size={22} color={colors.forest} />
      </View>
      <Text style={styles.title}>No travellers linked to this client yet.</Text>
      <Text style={styles.body}>
        Add family members or companions so they appear here and in your Godwit profile.
      </Text>
      {onAddTraveller ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Add traveller"
          onPress={onAddTraveller}
          style={styles.ctaPressable}
        >
          <View style={styles.cta}>
            <Feather name="plus" size={16} color={colors.sand} />
            <Text style={styles.ctaLabel}>Add traveller</Text>
          </View>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    width: '100%',
    alignItems: 'center',
    borderRadius: 20,
    backgroundColor: colors.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: 22,
    paddingTop: 32,
    paddingBottom: 28,
    gap: 12,
  },
  iconWell: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.sand,
    marginBottom: 4,
  },
  title: {
    fontFamily: fontFamily.cormorant.medium,
    fontSize: 20,
    lineHeight: 26,
    color: colors.forest,
    textAlign: 'center',
  },
  body: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12,
    lineHeight: 17,
    color: colors.muted,
    textAlign: 'center',
    maxWidth: 280,
  },
  ctaPressable: {
    marginTop: 8,
    width: '100%',
    maxWidth: 240,
  },
  cta: {
    minHeight: 44,
    borderRadius: 999,
    backgroundColor: colors.forest,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 18,
    paddingVertical: 12,
  },
  ctaLabel: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 14,
    lineHeight: 18,
    color: colors.sand,
  },
});
