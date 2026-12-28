/** Match CRM: clientIds is authoritative when present; clientId supports legacy records. */
export function isTravellerLinkedToClient(
  data: Record<string, unknown>,
  clientId: string,
): boolean {
  if (Array.isArray(data.clientIds)) {
    return data.clientIds.some((id) => String(id ?? '').trim() === clientId);
  }
  return String(data.clientId ?? '').trim() === clientId;
}
