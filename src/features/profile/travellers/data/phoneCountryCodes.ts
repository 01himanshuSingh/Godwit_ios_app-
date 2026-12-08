/**
 * Dial codes for Add Traveller — aligned with CRM phone-country-code.util.
 */
import type { InventoryOption } from '@/features/requests/data/requestInventory';

export const DEFAULT_TRAVELLER_PHONE_COUNTRY_CODE = '+91';

export const TRAVELLER_PHONE_COUNTRY_OPTIONS: readonly InventoryOption[] = [
  { id: '+91', label: '+91 · India' },
  { id: '+1', label: '+1 · United States / Canada' },
  { id: '+44', label: '+44 · United Kingdom' },
  { id: '+971', label: '+971 · United Arab Emirates' },
  { id: '+966', label: '+966 · Saudi Arabia' },
  { id: '+65', label: '+65 · Singapore' },
  { id: '+61', label: '+61 · Australia' },
  { id: '+33', label: '+33 · France' },
  { id: '+49', label: '+49 · Germany' },
  { id: '+41', label: '+41 · Switzerland' },
  { id: '+852', label: '+852 · Hong Kong' },
  { id: '+977', label: '+977 · Nepal' },
] as const;
