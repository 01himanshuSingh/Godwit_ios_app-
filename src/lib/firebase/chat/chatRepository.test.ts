import { beforeEach, describe, expect, it, jest } from '@jest/globals';

import {
  assertChatSession,
  isOfflineChatSession,
  registerVerifiedChatSession,
} from '@/lib/firebase/chat/chatPaths';
import {
  loadOlderMessages,
  listenLatestMessages,
  sendChatText,
} from '@/lib/firebase/chat/chatRepository';
import { resolveChatSession, restoreCachedChatSession } from '@/lib/firebase/chat/chatSession';
import type { ChatMessagePage } from '@/lib/firebase/chat/chatTypes';

type Doc = Record<string, unknown>;
type Ref = { path: string };
const mockStore = new Map<string, Doc>();

jest.mock('@react-native-async-storage/async-storage', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('expo-crypto', () => ({ getRandomBytes: () => new Uint8Array(6) }));
jest.mock('@/lib/firebase/firestore', () => ({ db: { path: '' } }));
jest.mock('@/lib/firebase/firebaseAuth', () => ({
  getFirebaseAuth: () => ({ currentUser: { uid: 'u1' } }),
}));
jest.mock('@/lib/session/activeClientProfile', () => ({
  getActiveClientProfileSync: () => ({ adminId: 'a1', clientId: 'c1' }),
  hydrateActiveClientProfile: async () => null,
}));
jest.mock('firebase/firestore', () => {
  const ref = (base: Ref, ...parts: string[]) => ({
    path: [base.path, ...parts].filter(Boolean).join('/'),
  });
  const snap = (r: Ref) => ({
    id: r.path.split('/').pop(),
    exists: () => mockStore.has(r.path),
    data: () => mockStore.get(r.path),
    metadata: { hasPendingWrites: false, fromCache: false },
  });
  const list = (q: Ref) => ({
    docs: [...mockStore.keys()]
      .filter((k) => k.startsWith(`${q.path}/`))
      .map((path) => snap({ path })),
    metadata: { fromCache: false },
  });
  return {
    doc: ref,
    collection: ref,
    query: (r: Ref) => r,
    where: () => null,
    orderBy: () => null,
    limit: () => null,
    startAfter: () => null,
    serverTimestamp: () => 'now',
    getDocFromServer: async (r: Ref) => snap(r),
    getDocs: async (q: Ref) => list(q),
    onSnapshot: (q: Ref, _o: unknown, cb: (s: unknown) => void) => {
      cb(list(q));
      return () => undefined;
    },
    runTransaction: async (_db: unknown, fn: (tx: unknown) => Promise<void>) =>
      fn({
        get: async (r: Ref) => snap(r),
        set: (r: Ref, d: Doc) => mockStore.set(r.path, d),
        update: (r: Ref, d: Doc) => mockStore.set(r.path, { ...mockStore.get(r.path), ...d }),
      }),
  };
});

const CLIENT = 'admins/a1/clients/c1';
const CONV = 'admins/a1/conversations/c1';
const session = registerVerifiedChatSession({ uid: 'u1', adminId: 'a1', clientId: 'c1' });

beforeEach(() => {
  mockStore.clear();
  mockStore.set('app_users/u1', {
    role: 'client',
    status: 'active',
    adminId: 'a1',
    clientId: 'c1',
  });
});

describe('sendChatText', () => {
  it('uses the client name and copies the assigned team', async () => {
    const team = [{ staffId: 's1', role: 'rm', name: 'Asha', initials: 'A', title: 'RM' }];
    mockStore.set(CLIENT, {
      name: 'Ravi Shah',
      primaryRmStaffId: 's1',
      assignedStaffIds: ['s1'],
      assignedTeam: team,
    });
    await sendChatText(session, { messageId: 'm1', text: 'Hello' });
    expect(mockStore.get(`${CONV}/messages/m1`)?.sender).toMatchObject({
      name: 'Ravi Shah',
      initials: 'RS',
    });
    expect(mockStore.get(CONV)).toMatchObject({
      clientName: 'Ravi Shah',
      lastMessageSenderName: 'Ravi Shah',
      primaryRmStaffId: 's1',
      assignedStaffIds: ['s1'],
      team,
    });
  });

  it('leaves an existing team alone and falls back for a missing name', async () => {
    mockStore.set(CLIENT, { primaryRmStaffId: 's2' });
    mockStore.set(CONV, { primaryRmStaffId: 's1', status: 'active' });
    await sendChatText(session, { messageId: 'm1', text: 'Hello' });
    expect(mockStore.get(CONV)).toMatchObject({
      primaryRmStaffId: 's1',
      status: 'active',
      lastMessageSenderName: 'Client',
      lastMessageKind: 'text',
      lastMessageContextType: null,
    });
  });

  it('sends a linked question with the matching type', async () => {
    const linkedContext = {
      domain: 'invoice' as const,
      entityId: 'i1',
      referenceCode: '',
      title: 'Stay',
    };
    await sendChatText(session, { messageId: 'm1', text: 'Why?', linkedContext });
    expect(mockStore.get(`${CONV}/messages/m1`)).toMatchObject({
      type: 'invoice_query',
      linkedContext: { domain: 'invoice', entityId: 'i1', referenceCode: null, title: 'Stay' },
    });
    expect(mockStore.get(CONV)).toMatchObject({
      lastMessageKind: 'invoice_query',
      lastMessageContextType: 'invoice',
    });
    expect(mockStore.get(`${CONV}/messages/m1`)?.linkedContext).toEqual({
      domain: 'invoice',
      entityId: 'i1',
      referenceCode: null,
      title: 'Stay',
    });
    await expect(
      sendChatText(session, {
        messageId: 'm2',
        text: 'Hi',
        linkedContext: { ...linkedContext, domain: 'ledger' },
      }),
    ).rejects.toThrow();
  });

  it('sends a sale question without undefined subtitle', async () => {
    await sendChatText(session, {
      messageId: 'm-sale',
      text: 'Is the transfer included?',
      linkedContext: {
        domain: 'sale',
        entityId: 'sale-1',
        referenceCode: 'MO-1',
        title: 'Le Meurice',
      },
    });
    expect(mockStore.get(`${CONV}/messages/m-sale`)).toMatchObject({
      type: 'sale_query',
      linkedContext: {
        domain: 'sale',
        entityId: 'sale-1',
        referenceCode: 'MO-1',
        title: 'Le Meurice',
      },
    });
    expect(mockStore.get(`${CONV}/messages/m-sale`)?.linkedContext).not.toHaveProperty('subtitle');
    expect(mockStore.get(CONV)).toMatchObject({
      lastMessageKind: 'sale_query',
      lastMessageContextType: 'sale',
    });
  });

  it('sends media in the CRM shape and rejects foreign paths', async () => {
    const file = {
      id: 'm1_0',
      name: 'a.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 100,
      url: 'https://x/a.pdf',
      storagePath: 'chat-media/a1/c1/general/client-uploads/m1_0_a.pdf',
    };
    await sendChatText(session, { messageId: 'm1', text: '', attachments: [file] });
    expect(mockStore.get(`${CONV}/messages/m1`)).toMatchObject({
      type: 'media',
      text: '',
      attachments: [{ ...file, domain: 'general', linkedEntityId: null, docKind: 'other' }],
    });
    expect(mockStore.get(CONV)).toMatchObject({
      lastMessageText: 'a.pdf',
      lastMessageKind: 'media',
    });
    await expect(
      sendChatText(session, { messageId: 'm2', text: '', attachments: [file] }),
    ).rejects.toThrow();
  });
});

describe('reading messages', () => {
  it('reads the extra card fields', () => {
    const invoice = {
      billingKind: 'receipt',
      statusBadge: 'Paid',
      serviceDateLabel: 'Due 4 May',
      issuedDateLabel: 'Issued 1 May',
      billingNotes: 'Thanks',
      documentName: 'r.pdf',
    };
    mockStore.set(`${CONV}/messages/m1`, {
      visibility: 'client',
      invoiceDetailCard: { ...invoice, title: 'R' },
      tripDetailCard: { title: 'T', confirmationNo: 'C-1' },
    });
    let page: ChatMessagePage | undefined;
    listenLatestMessages(
      session,
      (p) => (page = p),
      () => undefined,
    );
    expect(page?.messages[0].invoiceDetailCard).toMatchObject(invoice);
    expect(page?.messages[0].tripDetailCard?.confirmationNo).toBe('C-1');
  });

  it('strips deleted content and treats unknown senders as Godwit', async () => {
    mockStore.set(`${CONV}/messages/m1`, {
      visibility: 'client',
      sender: { kind: 'godwit', name: 'Asha' },
      text: 'secret',
      invoiceDetailCard: { title: 'Invoice' },
      deletedAt: { seconds: 1 },
    });
    mockStore.set(`${CONV}/messages/m2`, { visibility: 'client', text: 'Hi' });
    mockStore.set(`${CONV}/messages/m3`, { visibility: 'internal', text: 'note' });

    let page: ChatMessagePage | undefined;
    listenLatestMessages(
      session,
      (p) => (page = p),
      () => undefined,
    );
    expect(page?.messages).toHaveLength(2);
    expect(page?.messages[0]).toMatchObject({ isDeleted: true, text: '', invoiceDetailCard: null });
    expect(page?.messages[1].sender.kind).toBe('godwit');
    expect((await loadOlderMessages(session, page!.nextCursor!)).messages).toHaveLength(2);
  });
});

describe('cached session', () => {
  it('restores offline without Firestore access and is cleared when access is denied', async () => {
    await resolveChatSession();
    const cached = await restoreCachedChatSession();
    expect(isOfflineChatSession(cached)).toBe(true);
    expect(() => assertChatSession(cached!)).toThrow();

    mockStore.set('app_users/u1', { role: 'client', status: 'disabled' });
    await expect(resolveChatSession()).rejects.toThrow();
    expect(await restoreCachedChatSession()).toBeNull();
  });
});
