import { describe, expect, it } from '@jest/globals';

import { saleChatContext } from '@/features/messages/data/saleChatContext';

const trip = {
  saleId: 'sale-1',
  confirmationNo: 'MO-1',
  displayTitle: 'Le Meurice',
  serviceTypeLabel: 'Hotel',
  travelDateKey: '2026-10-31',
  destinationCity: 'Paris',
};

describe('saleChatContext', () => {
  it('uses the sale id, confirmation, title, date, and city', () => {
    expect(saleChatContext(trip)).toEqual({
      domain: 'sale',
      entityId: 'sale-1',
      referenceCode: 'MO-1',
      title: 'Le Meurice',
      subtitle: 'SAT 31 OCT · Paris',
    });
  });

  it('leaves subtitle out when the sale has no date or city', () => {
    expect(
      saleChatContext({
        ...trip,
        travelDateKey: null,
        destinationCity: null,
        confirmationNo: null,
      }),
    ).toEqual({
      domain: 'sale',
      entityId: 'sale-1',
      referenceCode: '',
      title: 'Le Meurice',
    });
  });
});
