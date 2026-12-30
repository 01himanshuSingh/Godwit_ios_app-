import { useEffect, useState } from 'react';
import { Dimensions, Keyboard, Platform, type KeyboardEvent } from 'react-native';
import { useAnimatedKeyboard, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';

function keyboardOverlap(event: KeyboardEvent): number {
  const windowHeight = Dimensions.get('window').height;
  const fromKeyboardTop = Math.max(0, windowHeight - event.endCoordinates.screenY);
  return fromKeyboardTop > 0 ? fromKeyboardTop : Math.max(0, event.endCoordinates.height);
}

/**
 * Tracks the keypad as it opens so the conversation can stay docked on top of it.
 * Reanimated follows the live keyboard frame. Android falls back to the shown
 * keyboard height if that frame is not reported.
 */
export function useChatKeyboardInset() {
  const keyboard = useAnimatedKeyboard();
  const fallbackInset = useSharedValue(0);
  const [keyboardOpen, setKeyboardOpen] = useState(false);

  const keyboardPadStyle = useAnimatedStyle(() => ({
    paddingBottom: Math.max(0, keyboard.height.value, fallbackInset.value),
  }));

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, (event) => {
      setKeyboardOpen(true);
      if (Platform.OS !== 'android') return;
      const overlap = keyboardOverlap(event);
      // If the live frame is missing or short of the keypad, dock to the measured overlap.
      if (overlap > keyboard.height.value + 4) fallbackInset.value = overlap;
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      fallbackInset.value = 0;
      setKeyboardOpen(false);
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, [fallbackInset, keyboard.height]);

  return { keyboardOpen, keyboardPadStyle };
}
