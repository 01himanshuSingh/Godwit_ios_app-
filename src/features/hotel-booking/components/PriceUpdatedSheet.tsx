import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

type PriceUpdatedSheetProps = {
  visible: boolean;
  newTotalFormatted: string;
  onContinue: () => void;
  onGoBack: () => void;
};

export function PriceUpdatedSheet({
  visible,
  newTotalFormatted,
  onContinue,
  onGoBack,
}: PriceUpdatedSheetProps) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onGoBack}>
      <View style={styles.backdrop}>
        <View style={styles.dialogCard}>
          <Text style={styles.title}>Price updated to {newTotalFormatted}</Text>
          <Text style={styles.subtitle}>The rate changed since you searched.</Text>

          <View style={styles.actions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Continue"
              onPress={onContinue}
            >
              <View style={styles.continueButton}>
                <Text style={styles.continueText}>Continue</Text>
              </View>
            </Pressable>

            <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onGoBack}>
              <View style={styles.backButton}>
                <Text style={styles.backText}>Back</Text>
              </View>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(27, 41, 21, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  dialogCard: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    paddingHorizontal: 24,
    paddingTop: 26,
    paddingBottom: 24,
  },
  title: {
    fontFamily: fontFamily.cormorant.medium,
    fontSize: 26,
    lineHeight: 32,
    color: colors.forest,
  },
  subtitle: {
    marginTop: 8,
    fontFamily: fontFamily.manrope.regular,
    fontSize: 14,
    lineHeight: 20,
    color: colors.muted,
  },
  actions: {
    marginTop: 22,
    gap: 12,
  },
  continueButton: {
    backgroundColor: colors.forest,
    borderRadius: 999,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  continueText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 15,
    color: colors.sand,
  },
  backButton: {
    backgroundColor: '#FFFFFF',
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: colors.forest,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  backText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 15,
    color: colors.forest,
  },
});
