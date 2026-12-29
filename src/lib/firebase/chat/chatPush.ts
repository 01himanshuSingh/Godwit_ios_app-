import AsyncStorage from '@react-native-async-storage/async-storage';
import { doc, runTransaction } from 'firebase/firestore';
import { Platform, TurboModuleRegistry } from 'react-native';

import {
  assertChatSession,
  clientRef,
  isChatSessionActive,
  isSameChatSession,
  isValidChatPathSegment,
} from '@/lib/firebase/chat/chatPaths';
import { logChatError } from '@/lib/firebase/chat/chatRepository';
import type { ChatSession } from '@/lib/firebase/chat/chatTypes';
import { getFirebaseAuth } from '@/lib/firebase/firebaseAuth';
import { db } from '@/lib/firebase/firestore';
import { withFirestoreTimeout } from '@/lib/firebase/withFirestoreTimeout';

type AppSdk = typeof import('@react-native-firebase/app');
type MessagingSdk = typeof import('@react-native-firebase/messaging');
type Notifications = typeof import('expo-notifications');
type RemoteMessage = import('@react-native-firebase/messaging').RemoteMessage;

type Native = {
  sdk: MessagingSdk;
  messaging: ReturnType<MessagingSdk['getMessaging']>;
  notifications: Notifications;
};

export type ChatPushEvent = { id: string; adminId: string; clientId: string };

type Registration = ChatSession & { token: string };

const REGISTRATION_KEY = 'chat-push-registration';
const PROMPTED_KEY = 'chat-push-prompted';
/** Must match messaging_android_notification_channel_id in firebase.json. */
const ANDROID_CHANNEL = 'chat';
const CLEAR_TIMEOUT_MS = 3000;
const TOKEN_TIMEOUT_MS = 20_000;

let native: Native | null | undefined;

/**
 * Load React Native Firebase only when this binary contains it and was built with
 * Firebase config. Expo Go and unconfigured builds run without push.
 */
function loadNative(): Native | null {
  if (native !== undefined) return native;
  native = null;
  try {
    if (
      (Platform.OS !== 'ios' && Platform.OS !== 'android') ||
      !TurboModuleRegistry.get('NativeRNFBTurboApp') ||
      !TurboModuleRegistry.get('NativeRNFBTurboMessaging')
    ) {
      return null;
    }
    /* eslint-disable @typescript-eslint/no-require-imports */
    const appSdk = require('@react-native-firebase/app') as AppSdk;
    if (!appSdk.getApps().length) return null;
    const app = appSdk.getApp();
    // A token from another Firebase project would never receive this project's pushes.
    const projectId = process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID?.trim();
    if (projectId && app.options.projectId !== projectId) return null;

    const sdk = require('@react-native-firebase/messaging') as MessagingSdk;
    const notifications = require('expo-notifications') as Notifications;
    /* eslint-enable @typescript-eslint/no-require-imports */
    native = { sdk, messaging: sdk.getMessaging(app), notifications };
  } catch {
    native = null;
  }
  return native;
}

/** Called from the root entry file, before React mounts. */
export function registerChatBackgroundHandler(): void {
  const n = loadNative();
  if (!n) return;
  try {
    // The system shows these notifications itself. The handler must still exist.
    n.sdk.setBackgroundMessageHandler(n.messaging, async () => undefined);
  } catch (error) {
    logChatError('push-background', error);
  }
}

export function parseChatPush(message: Pick<RemoteMessage, 'messageId' | 'data' | 'sentTime'>) {
  const data = message.data;
  if (!data || data.type !== 'client_message') return null;
  const { adminId, clientId } = data;
  if (typeof adminId !== 'string' || !adminId || typeof clientId !== 'string' || !clientId) {
    return null;
  }
  const id = message.messageId || `${adminId}:${clientId}:${message.sentTime ?? Date.now()}`;
  return { id, adminId, clientId } satisfies ChatPushEvent;
}

export function isChatPushFor(event: ChatPushEvent, s: ChatSession): boolean {
  return event.adminId === s.adminId && event.clientId === s.clientId;
}

const handledTaps = new Set<string>();
let initialTapRead = false;

/** Report each notification tap once, including the tap that launched the app. */
export function listenChatPushTaps(onTap: (event: ChatPushEvent) => void): () => void {
  const n = loadNative();
  if (!n) return () => undefined;

  let active = true;
  const handle = (message: RemoteMessage | null) => {
    const event = message && parseChatPush(message);
    if (!active || !event || handledTaps.has(event.id)) return;
    handledTaps.add(event.id);
    onTap(event);
  };

  const unsubscribe = n.sdk.onNotificationOpenedApp(n.messaging, handle);
  if (!initialTapRead) {
    n.sdk
      .getInitialNotification(n.messaging)
      .then((message) => {
        if (!active) return;
        initialTapRead = true;
        handle(message);
      })
      .catch((error: unknown) => logChatError('push-initial', error));
  }
  return () => {
    active = false;
    unsubscribe();
  };
}

async function readRegistration(): Promise<Registration | null> {
  try {
    const raw = await AsyncStorage.getItem(REGISTRATION_KEY);
    if (!raw) return null;
    const r = JSON.parse(raw) as Partial<Registration>;
    const valid = (v: unknown): v is string => typeof v === 'string' && isValidChatPathSegment(v);
    return valid(r.uid) && valid(r.adminId) && valid(r.clientId) && typeof r.token === 'string'
      ? { uid: r.uid, adminId: r.adminId, clientId: r.clientId, token: r.token }
      : null;
  } catch {
    return null;
  }
}

let queue: Promise<unknown> = Promise.resolve();
/** Bumped on cleanup so work started earlier cannot save a token afterwards. */
let epoch = 0;

function serial<T>(task: () => Promise<T>): Promise<T> {
  const next = queue.then(task, task);
  queue = next.catch(() => undefined);
  return next;
}

async function ensureChannel(n: Native): Promise<void> {
  if (Platform.OS !== 'android') return;
  await n.notifications.setNotificationChannelAsync(ANDROID_CHANNEL, {
    name: 'Messages',
    importance: n.notifications.AndroidImportance.HIGH,
  });
}

async function hasPermission(n: Native, explain?: () => Promise<boolean>): Promise<boolean> {
  const api = n.notifications;
  const granted = (p: Awaited<ReturnType<Notifications['getPermissionsAsync']>>) =>
    p.granted ||
    p.ios?.status === api.IosAuthorizationStatus.PROVISIONAL ||
    p.ios?.status === api.IosAuthorizationStatus.EPHEMERAL;

  // Android 13 shows the permission prompt only after a channel exists.
  await ensureChannel(n);
  const current = await api.getPermissionsAsync();
  if (granted(current)) return true;
  if (!explain || !current.canAskAgain) return false;
  if (await AsyncStorage.getItem(PROMPTED_KEY)) return false;

  const accepted = await explain();
  await AsyncStorage.setItem(PROMPTED_KEY, '1').catch(() => undefined);
  if (!accepted) return false;
  return granted(
    await api.requestPermissionsAsync({
      ios: { allowAlert: true, allowBadge: true, allowSound: true },
    }),
  );
}

function saveToken(s: ChatSession, token: string, started: number): Promise<void> {
  return serial(async () => {
    if (!token || started !== epoch || !isChatSessionActive(s)) return;
    const ref = clientRef(s);
    const record: Registration = { uid: s.uid, adminId: s.adminId, clientId: s.clientId, token };
    // Remember first, so logout can clear a write whose result is unknown.
    await AsyncStorage.setItem(REGISTRATION_KEY, JSON.stringify(record));
    await withFirestoreTimeout('chat-push-save', () =>
      runTransaction(db, async (tx) => {
        const snap = await tx.get(ref);
        assertChatSession(s);
        if (started !== epoch || !snap.exists() || snap.data().fcmToken === token) return;
        tx.update(ref, { fcmToken: token });
      }),
    );
  });
}

export type ChatPushRegistration = {
  /** Try again after a failure, or after the client enabled notifications in Settings. */
  retry: () => void;
  stop: () => void;
};

/** Save this device's token for the session and follow refreshes and foreground pushes. */
export function startChatPush(
  s: ChatSession,
  handlers: { explain: () => Promise<boolean>; onForeground: () => void },
): ChatPushRegistration {
  const n = loadNative();
  if (!n) return { retry: () => undefined, stop: () => undefined };

  const started = epoch;
  let active = true;
  let running = false;
  let registered = false;
  let asked = false;
  const live = () => active && started === epoch && isChatSessionActive(s);

  const register = async () => {
    if (!live() || running || registered) return;
    running = true;
    try {
      const explain = asked ? undefined : handlers.explain;
      asked = true;
      if (!(await hasPermission(n, explain)) || !live()) return;
      const token = await withFirestoreTimeout(
        'chat-push-token',
        () => n.sdk.getToken(n.messaging),
        TOKEN_TIMEOUT_MS,
      );
      if (!live()) return;
      await saveToken(s, token, started);
      registered = true;
    } catch (error) {
      if (live()) logChatError('push-register', error);
    } finally {
      running = false;
    }
  };

  n.notifications.setNotificationHandler({
    // Foreground pushes are shown in the app instead of as a system banner.
    handleNotification: async () => ({
      shouldShowBanner: false,
      shouldShowList: false,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });

  const stopRefresh = n.sdk.onTokenRefresh(n.messaging, (token) => {
    if (!live() || !registered) return;
    saveToken(s, token, started).catch((error: unknown) => {
      registered = false;
      if (live()) logChatError('push-refresh', error);
    });
  });
  const stopMessages = n.sdk.onMessage(n.messaging, (message) => {
    const event = parseChatPush(message);
    if (live() && event && isChatPushFor(event, s)) handlers.onForeground();
  });

  void register();

  return {
    retry: () => void register(),
    stop: () => {
      active = false;
      stopRefresh();
      stopMessages();
    },
  };
}

async function bounded(
  label: string,
  task: () => Promise<unknown>,
  timeoutMs = CLEAR_TIMEOUT_MS,
): Promise<void> {
  try {
    await withFirestoreTimeout(label, task, timeoutMs);
  } catch (error) {
    logChatError(label, error);
  }
}

/**
 * Unregister this device. Runs after the chat session is revoked, so it relies on the
 * stored registration and only touches Firestore while the same user is signed in.
 * Pass `keep` to leave the current account's registration in place.
 */
export async function clearChatPush(keep: ChatSession | null = null): Promise<void> {
  const known = await readRegistration();
  if (keep && (!known || isSameChatSession(known, keep))) return;
  epoch += 1;

  const n = loadNative();
  const cleanup = serial(async () => {
    const registration = await readRegistration();
    if (!registration) return;

    if (getFirebaseAuth().currentUser?.uid === registration.uid) {
      const ref = doc(db, 'admins', registration.adminId, 'clients', registration.clientId);
      await bounded('push-clear', () =>
        runTransaction(db, async (tx) => {
          const snap = await tx.get(ref);
          // Leave alone a token that another device has saved since.
          if (snap.data()?.fcmToken === registration.token) tx.update(ref, { fcmToken: null });
        }),
      );
    }
    if (n) {
      // Invalidating the token also stops delivery if the Firestore write failed.
      await bounded('push-delete', () => n.sdk.deleteToken(n.messaging));
      await bounded('push-dismiss', () => n.notifications.dismissAllNotificationsAsync());
    }
    await AsyncStorage.removeItem(REGISTRATION_KEY).catch(() => undefined);
  });
  // An in-flight save must not hold up sign-out.
  await bounded('push-cleanup', () => cleanup, CLEAR_TIMEOUT_MS * 1.5);
}

/** Remove delivered chat notifications once the conversation is on screen. */
export function dismissChatNotifications(): void {
  const n = loadNative();
  if (n) void n.notifications.dismissAllNotificationsAsync().catch(() => undefined);
}
