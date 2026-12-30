import { StyleSheet, Text, View } from 'react-native';

import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

const STEPS = ['Email', 'Verify', 'Details'] as const;

type AuthFlowStepsProps = {
  active: 0 | 1 | 2;
};

/** Compact 3-step marker for passwordless signup. */
export function AuthFlowSteps({ active }: AuthFlowStepsProps) {
  return (
    <View style={styles.row} accessibilityRole="progressbar">
      {STEPS.map((label, index) => {
        const done = index < active;
        const current = index === active;
        return (
          <View key={label} style={styles.step}>
            <View
              style={[styles.dot, (done || current) && styles.dotOn, current && styles.dotNow]}
            />
            <Text style={[styles.label, (done || current) && styles.labelOn]}>{label}</Text>
            {index < STEPS.length - 1 ? <View style={styles.line} /> : null}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 18,
  },
  step: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 0,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: colors.border,
  },
  dotOn: {
    backgroundColor: colors.forest,
  },
  dotNow: {
    width: 9,
    height: 9,
    borderRadius: 5,
  },
  label: {
    marginLeft: 6,
    fontFamily: fontFamily.manrope.medium,
    fontSize: 11,
    letterSpacing: 0.4,
    color: colors.muted,
  },
  labelOn: {
    color: colors.forest,
  },
  line: {
    width: 18,
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
    marginHorizontal: 8,
  },
});
