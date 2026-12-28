import { type AlertButton, type AlertOptions } from 'react-native';

import { GodwitAlert as Alert } from '@/ui/feedback/feedbackStore';

export type FeedbackTone = 'success' | 'error' | 'warning' | 'info';

export type FeedbackToast = {
  id: number;
  title: string;
  message?: string;
  tone: FeedbackTone;
};

export type FeedbackDialog = {
  id: number;
  title: string;
  message?: string;
  tone: FeedbackTone;
  buttons: AlertButton[];
  options?: AlertOptions;
};

type FeedbackState = {
  toast: FeedbackToast | null;
  dialogs: FeedbackDialog[];
};

let state: FeedbackState = { toast: null, dialogs: [] };
let nextId = 1;
let hostCount = 0;
const listeners = new Set<() => void>();

function emit(next: FeedbackState) {
  state = next;
  listeners.forEach((listener) => listener());
}

export function subscribeFeedback(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getFeedbackState() {
  return state;
}

export function registerFeedbackHost() {
  hostCount += 1;
  return () => {
    hostCount -= 1;
  };
}

export function inferFeedbackTone(title: string, message?: string): FeedbackTone {
  const heading = title.toLowerCase();
  if (
    /couldn.t|could not|unable|failed|failure|error|unsupported|too large|missing/.test(heading)
  ) {
    return /missing/.test(heading) ? 'warning' : 'error';
  }
  if (/saved|added|sent|success|copied|confirmed|updated/.test(heading)) return 'success';
  if (/discard|sign in|access needed|account changed|cancel/.test(heading)) return 'warning';

  const body = (message ?? '').toLowerCase();
  if (/couldn.t|could not|unable|failed|isn.t available|not available/.test(body)) return 'error';
  if (/sign in again|still being prepared|being generated/.test(body)) return 'warning';
  return 'info';
}

export function showToast(input: { title: string; message?: string; tone?: FeedbackTone }) {
  const message = input.message?.trim() || undefined;
  emit({
    ...state,
    toast: {
      id: nextId++,
      title: input.title,
      message,
      tone: input.tone ?? inferFeedbackTone(input.title, message),
    },
  });
}

export function dismissToast(id?: number) {
  if (!state.toast || (id !== undefined && state.toast.id !== id)) return;
  emit({ ...state, toast: null });
}

export function removeDialog(id: number) {
  emit({ ...state, dialogs: state.dialogs.filter((dialog) => dialog.id !== id) });
}

/** Drop-in replacement for native alerts: passive messages become toasts; choices become dialogs. */
function alert(title: string, message?: string, buttons?: AlertButton[], options?: AlertOptions) {
  if (hostCount === 0) {
    Alert.alert(title, message, buttons, options);
    return;
  }

  if (!buttons || buttons.length === 0) {
    showToast({ title, message });
    return;
  }

  const dialog: FeedbackDialog = {
    id: nextId++,
    title,
    message,
    tone: inferFeedbackTone(title, message),
    buttons,
    options,
  };
  emit({ ...state, dialogs: [...state.dialogs, dialog] });
}

export const GodwitAlert = { alert };
