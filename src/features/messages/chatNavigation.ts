import { router } from 'expo-router';

import { requestMainTab } from '@/features/home/tabBar/mainTabSelection';

let visible = false;

/** Whether the conversation is currently on screen. */
export function isChatVisible(): boolean {
  return visible;
}

export function setChatVisible(next: boolean): void {
  visible = next;
}

/** Show Messages from any screen. */
export function openChat(): void {
  requestMainTab('messages');
  try {
    router.dismissTo('/');
  } catch {
    // Before the navigator mounts, the pending tab is enough.
  }
}

/** Same as openChat, for notification taps that may arrive during startup. */
export function openChatFromPush(): void {
  requestMainTab('messages');
  try {
    if (router.canDismiss()) router.dismissTo('/');
  } catch {
    // The navigator is not mounted yet and will open on the pending tab.
  }
}
