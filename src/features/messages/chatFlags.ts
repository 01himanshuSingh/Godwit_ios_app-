/** The single place chat reads its on/off switch. Chat is on unless explicitly disabled. */
export function parseChatFlag(value: string | undefined): boolean {
  const normalized = value?.trim().toLowerCase();
  return normalized !== 'false' && normalized !== '0' && normalized !== 'off';
}

export const isChatEnabled = parseChatFlag(process.env.EXPO_PUBLIC_CHAT_ENABLED);
