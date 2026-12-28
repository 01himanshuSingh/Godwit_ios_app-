type ChatLifecycleHandler = {
  prepareSignOut: () => Promise<boolean>;
};

let handler: ChatLifecycleHandler | null = null;

/** Bridge between AuthProvider and ChatProvider without a circular import. */
export function registerChatLifecycleHandler(next: ChatLifecycleHandler): () => void {
  handler = next;
  return () => {
    if (handler === next) handler = null;
  };
}

export async function prepareChatSignOut(): Promise<boolean> {
  return handler ? handler.prepareSignOut() : true;
}
