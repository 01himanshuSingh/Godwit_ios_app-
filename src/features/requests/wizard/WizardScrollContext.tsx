/**
 * Shared scroll & input-focus helpers for focused inputs and validation errors inside RequestWizardShell.
 */
import { createContext, useContext } from 'react';

export type WizardScrollContextValue = {
  /** Scroll to a vertical offset inside the wizard ScrollView (clamped >= 0). */
  scrollToY: (y: number, animated?: boolean) => void;
  /** Scroll smoothly to keep a focused TextInput comfortably above the fixed footer & keyboard. */
  scrollFocusedInputIntoView: (targetY?: number) => void;
  /** Notify the wizard shell immediately when any TextInput focuses or blurs (even with hardware KB). */
  setInputFocused: (focused: boolean) => void;
};

const NOOP_SCROLL: WizardScrollContextValue = {
  scrollToY: () => undefined,
  scrollFocusedInputIntoView: () => undefined,
  setInputFocused: () => undefined,
};

export const WizardScrollContext = createContext<WizardScrollContextValue>(NOOP_SCROLL);

export function useWizardScroll(): WizardScrollContextValue {
  return useContext(WizardScrollContext);
}
