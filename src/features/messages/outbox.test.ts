import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';

import {
  activateChatOutbox,
  chatRetryDelay,
  clearChatOutbox,
  enqueueChatText,
  flushChatOutbox,
  purgeOtherChatOutboxes,
  readChatOutbox,
  removeFailedChatMessage,
  retryChatMessage,
} from '@/features/messages/outbox';
import {
  registerOfflineChatSession,
  registerVerifiedChatSession,
  revokeChatSession,
} from '@/lib/firebase/chat/chatPaths';
import { sendChatMessage } from '@/lib/firebase/chat/chatRepository';
import type { ChatSession } from '@/lib/firebase/chat/chatTypes';
import {
  deleteStagedChatFiles,
  pruneStagedChatFiles,
  uploadChatFiles,
} from '@/lib/firebase/chat/chatUpload';

jest.mock('@react-native-async-storage/async-storage', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('@react-native-community/netinfo', () => ({
  __esModule: true,
  default: { fetch: jest.fn() },
}));
jest.mock('firebase/firestore', () => ({}));
jest.mock('@/lib/firebase/firestore', () => ({ db: {} }));
jest.mock('@/lib/firebase/firebaseAuth', () => ({
  getFirebaseAuth: () => ({ currentUser: { uid: 'u1' } }),
}));
jest.mock('@/lib/session/activeClientProfile', () => ({
  getActiveClientProfileSync: () => ({ adminId: 'a1', clientId: 'c1' }),
}));
jest.mock('@/lib/firebase/chat/chatRepository', () => {
  let next = 0;
  return {
    createOutgoingChatText: (_s: unknown, text: string, o: { linkedContext?: unknown }) => ({
      messageId: `m${++next}`,
      text,
      ...(o.linkedContext ? { linkedContext: o.linkedContext } : {}),
    }),
    sendChatMessage: jest.fn(),
    getChatErrorMessage: () => 'Failed',
    isRetryableChatError: (error: { code?: string }) => error.code === 'unavailable',
    logChatError: jest.fn(),
  };
});

jest.mock('@/lib/firebase/chat/chatUpload', () => ({
  cancelChatUploads: jest.fn(),
  deleteStagedChatFiles: jest.fn(async () => undefined),
  pruneStagedChatFiles: jest.fn(async () => undefined),
  isChatUploadFile: () => true,
  stageChatFiles: async (_s: unknown, id: string, files: object[]) =>
    files.map((file, i) => ({ ...file, id: `${id}_${i}`, localName: `${i}`, storagePath: 'p' })),
  uploadChatFiles: jest.fn(),
}));

const ids = { uid: 'u1', adminId: 'a1', clientId: 'c1' };
const send = jest.mocked(sendChatMessage);
const upload = jest.mocked(uploadChatFiles);
const file = { uri: 'file:///a.jpg', name: 'a.jpg', mimeType: 'image/jpeg' as const, sizeBytes: 9 };
const context = { domain: 'sale' as const, entityId: 's1', referenceCode: '', title: 'Paris' };
const fetchNet = NetInfo.fetch as unknown as jest.Mock<() => Promise<unknown>>;

function failure(code: string) {
  return Object.assign(new Error(code), { code });
}

function sentTexts() {
  return send.mock.calls.map(([, item]) => item.text);
}

let session: ChatSession;

beforeEach(async () => {
  await AsyncStorage.clear();
  send.mockReset();
  jest.mocked(deleteStagedChatFiles).mockClear();
  upload.mockReset();
  upload.mockImplementation(async (_s, _id, files, cb) => {
    for (const f of files) if (!f.url) await cb?.onUploaded?.(f.id, 'https://x/a.jpg');
    return files.map((f) => ({ ...f, url: 'https://x/a.jpg' }));
  });
  send.mockImplementation(async (_s, item) => item.messageId);
  fetchNet.mockResolvedValue({ isConnected: true, isInternetReachable: true });
  session = registerVerifiedChatSession(ids);
  activateChatOutbox(session);
});

describe('chat outbox', () => {
  it('sends in order and empties the queue', async () => {
    await enqueueChatText(session, 'one');
    await enqueueChatText(session, 'two');
    const result = await flushChatOutbox(session);
    expect(result.status).toBe('idle');
    expect(sentTexts()).toEqual(['one', 'two']);
    expect(await readChatOutbox(session)).toEqual([]);
  });

  it('keeps a linked sale on the stored queue entry', async () => {
    const item = await enqueueChatText(session, 'Is breakfast included?', {
      linkedContext: context,
    });
    expect(await readChatOutbox(session)).toEqual([
      expect.objectContaining({ messageId: item.messageId, linkedContext: context }),
    ]);
  });

  it('keeps messages while the device is offline', async () => {
    fetchNet.mockResolvedValue({ isConnected: false });
    await enqueueChatText(session, 'one');
    expect((await flushChatOutbox(session)).status).toBe('offline');
    expect(send).not.toHaveBeenCalled();
    expect(await readChatOutbox(session)).toHaveLength(1);
  });

  it('queues with a cached session but sends only after verification', async () => {
    const cached = registerOfflineChatSession(ids);
    activateChatOutbox(cached);
    await enqueueChatText(cached, 'later');
    expect((await flushChatOutbox(cached)).status).toBe('offline');
    expect(send).not.toHaveBeenCalled();

    revokeChatSession(cached);
    await flushChatOutbox(session);
    expect(sentTexts()).toEqual(['later']);
  });

  it('retries transient errors with the same id', async () => {
    const item = await enqueueChatText(session, 'one');
    send.mockRejectedValueOnce(failure('unavailable'));
    const result = await flushChatOutbox(session);
    expect(result.status).toBe('retry');
    expect(result.retryAfterMs).toBeGreaterThanOrEqual(500);
    await flushChatOutbox(session);
    expect(send.mock.calls[1][1].messageId).toBe(item.messageId);
  });

  it('pauses behind a failed message until it is retried or removed', async () => {
    const first = await enqueueChatText(session, 'one');
    await enqueueChatText(session, 'two');
    send.mockRejectedValueOnce(failure('permission-denied'));
    expect((await flushChatOutbox(session)).status).toBe('blocked');
    expect((await flushChatOutbox(session)).status).toBe('blocked');
    expect(send).toHaveBeenCalledTimes(1);

    await retryChatMessage(session, first.messageId);
    send.mockRejectedValueOnce(failure('permission-denied'));
    await flushChatOutbox(session);
    await removeFailedChatMessage(session, first.messageId);
    await flushChatOutbox(session);
    expect(sentTexts()).toEqual(['one', 'one', 'two']);
  });

  it('stays empty after logout, even with a send in flight', async () => {
    await enqueueChatText(session, 'one');
    await enqueueChatText(session, 'two');
    send.mockImplementationOnce(async (_s, item) => {
      await clearChatOutbox(session);
      return item.messageId;
    });
    expect((await flushChatOutbox(session)).status).toBe('stopped');
    expect(send).toHaveBeenCalledTimes(1);
    expect(await AsyncStorage.getAllKeys()).toEqual([]);
  });

  it('still sends queues saved by older builds', async () => {
    await AsyncStorage.setItem(
      'chat-outbox:u1:a1:c1',
      JSON.stringify([
        { messageId: 'old', text: 'hi', localCreatedAtMs: 1, state: 'sending', attempts: 0 },
      ]),
    );
    await flushChatOutbox(session);
    expect(send.mock.calls[0][1]).toEqual({ messageId: 'old', text: 'hi' });
  });

  it('keeps files, uploads, and context across a retry and cleans up after sending', async () => {
    const item = await enqueueChatText(session, '', { files: [file], linkedContext: context });
    await purgeOtherChatOutboxes(session);
    expect(pruneStagedChatFiles).toHaveBeenLastCalledWith([item.messageId]);

    send.mockRejectedValueOnce(failure('permission-denied'));
    expect((await flushChatOutbox(session)).status).toBe('blocked');
    expect(deleteStagedChatFiles).not.toHaveBeenCalled();

    await retryChatMessage(session, item.messageId);
    const result = await flushChatOutbox(session);
    expect(upload.mock.calls[1][2][0].url).toBe('https://x/a.jpg');
    expect(send.mock.calls[1][1]).toMatchObject({
      messageId: item.messageId,
      linkedContext: context,
      attachments: [{ url: 'https://x/a.jpg' }],
    });
    expect(result.sentMedia?.[0].files?.[0].url).toBe('https://x/a.jpg');
    expect(deleteStagedChatFiles).toHaveBeenCalledWith(item.messageId);
  });

  it('does not send when an upload fails, and deletes files on removal', async () => {
    const item = await enqueueChatText(session, '', { files: [file] });
    upload.mockRejectedValueOnce(failure('storage/unauthorized'));
    expect((await flushChatOutbox(session)).status).toBe('blocked');
    expect(send).not.toHaveBeenCalled();
    await removeFailedChatMessage(session, item.messageId);
    expect(deleteStagedChatFiles).toHaveBeenCalledWith(item.messageId);
  });

  it('adds jitter within a capped backoff', () => {
    expect(chatRetryDelay(1, 0)).toBe(500);
    expect(chatRetryDelay(1, 1)).toBe(1000);
    expect(chatRetryDelay(3, 1)).toBe(4000);
    expect(chatRetryDelay(50, 1)).toBe(60_000);
  });
});
