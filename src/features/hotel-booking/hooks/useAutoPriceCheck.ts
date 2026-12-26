import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import {
  computeQuoteSecondsLeft,
  friendlyPriceCheckError,
  isRateUnavailableError,
  isTokenExpiredError,
  priceCheckHotel,
  setActiveBookingQuote,
  type HotelPriceCheckResponse,
} from '@/features/hotel-booking/api/hotelPriceCheck';

type AutoPriceCheckCallbacks = {
  onPriceChanged: (newTotal: string, currency: string) => void;
  onRateUnavailable: () => void;
};

export function useAutoPriceCheck(initialRateToken: string, callbacks: AutoPriceCheckCallbacks) {
  const [quote, setQuote] = useState<HotelPriceCheckResponse | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(0);
  const [loading, setLoading] = useState(Boolean(initialRateToken));
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorInfo, setErrorInfo] = useState<{ title: string; subtitle: string } | null>(null);
  const [rateUnavailable, setRateUnavailable] = useState(false);
  const [tokenExpired, setTokenExpired] = useState(false);

  // Always keep the availability rateToken from getHotelAvailability for /price-check refreshes.
  // Never overwrite it with data.rateToken (the booking token returned by priceCheckHotel).
  const availabilityTokenRef = useRef(initialRateToken);
  const receivedAtMsRef = useRef<number>(0);
  const refreshingRef = useRef(false);
  const callbacksRef = useRef(callbacks);

  useEffect(() => {
    callbacksRef.current = callbacks;
  }, [callbacks]);

  const applyQuote = useCallback((data: HotelPriceCheckResponse) => {
    const receivedAt = Date.now();
    receivedAtMsRef.current = receivedAt;
    setActiveBookingQuote(data, receivedAt);
    setQuote(data);
    setErrorInfo(null);
    setRateUnavailable(false);
    setTokenExpired(false);
    setSecondsLeft(computeQuoteSecondsLeft(data, receivedAt, receivedAt));

    if (data.hasPriceChanged) {
      callbacksRef.current.onPriceChanged(data.total, data.currency);
    }
  }, []);

  const executePriceCheck = useCallback(
    async (isInitial: boolean) => {
      if (!availabilityTokenRef.current || refreshingRef.current) return;
      refreshingRef.current = true;
      if (!isInitial) {
        setIsRefreshing(true);
      }

      try {
        const data = await priceCheckHotel(availabilityTokenRef.current);
        applyQuote(data);
      } catch (err: unknown) {
        if (isRateUnavailableError(err)) {
          setRateUnavailable(true);
          callbacksRef.current.onRateUnavailable();
        } else if (isTokenExpiredError(err)) {
          setTokenExpired(true);
        } else {
          setErrorInfo(friendlyPriceCheckError(err));
        }
      } finally {
        refreshingRef.current = false;
        setLoading(false);
        setIsRefreshing(false);
      }
    },
    [applyQuote],
  );

  // 1. Initial price-check on mount
  useEffect(() => {
    if (!initialRateToken) return;
    availabilityTokenRef.current = initialRateToken;
    let cancelled = false;

    const runInitial = async () => {
      refreshingRef.current = true;
      try {
        const data = await priceCheckHotel(initialRateToken);
        if (cancelled) return;
        applyQuote(data);
      } catch (err: unknown) {
        if (cancelled) return;
        if (isRateUnavailableError(err)) {
          setRateUnavailable(true);
          callbacksRef.current.onRateUnavailable();
        } else if (isTokenExpiredError(err)) {
          setTokenExpired(true);
        } else {
          setErrorInfo(friendlyPriceCheckError(err));
        }
      } finally {
        refreshingRef.current = false;
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    void runInitial();
    return () => {
      cancelled = true;
    };
  }, [initialRateToken, applyQuote]);

  // 2. Countdown timer derived from `expiresInSeconds` + `refreshPolicy` (not device clock vs expiresAt)
  useEffect(() => {
    if (!quote || rateUnavailable || tokenExpired) return;
    const buffer = quote.refreshPolicy?.autoRefreshBeforeExpirySeconds ?? 30;
    const interval = setInterval(() => {
      const remaining = computeQuoteSecondsLeft(quote, receivedAtMsRef.current);
      setSecondsLeft((prev) => {
        if (prev > buffer && remaining <= buffer) {
          void executePriceCheck(false);
        }
        return remaining;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [quote, rateUnavailable, tokenExpired, executePriceCheck]);

  // 3. Auto-refresh on app resume using elapsed time against `expiresInSeconds`
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && quote && !rateUnavailable && !tokenExpired) {
        const remaining = computeQuoteSecondsLeft(quote, receivedAtMsRef.current);
        const buffer = quote.refreshPolicy?.autoRefreshBeforeExpirySeconds ?? 30;
        if (remaining <= buffer) {
          void executePriceCheck(false);
        } else {
          setSecondsLeft(remaining);
        }
      }
    });
    return () => sub.remove();
  }, [quote, rateUnavailable, tokenExpired, executePriceCheck]);

  return {
    quote,
    secondsLeft,
    loading,
    isRefreshing,
    errorInfo,
    rateUnavailable,
    tokenExpired,
    refreshNow: () => void executePriceCheck(false),
  };
}
