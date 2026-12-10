import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import {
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

function computeSecondsLeft(quote: HotelPriceCheckResponse): number {
  if (typeof quote.expiresInSeconds === 'number' && quote.expiresInSeconds > 0) {
    return Math.floor(quote.expiresInSeconds);
  }
  if (quote.expiresAt) {
    const parsed = Date.parse(quote.expiresAt);
    if (!Number.isNaN(parsed)) {
      return Math.max(0, Math.floor((parsed - Date.now()) / 1000));
    }
  }
  return 0;
}

export function useAutoPriceCheck(initialRateToken: string, callbacks: AutoPriceCheckCallbacks) {
  const [quote, setQuote] = useState<HotelPriceCheckResponse | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(0);
  const [loading, setLoading] = useState(Boolean(initialRateToken));
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorInfo, setErrorInfo] = useState<{ title: string; subtitle: string } | null>(null);
  const [rateUnavailable, setRateUnavailable] = useState(false);
  const [tokenExpired, setTokenExpired] = useState(false);

  const tokenRef = useRef(initialRateToken);
  const refreshingRef = useRef(false);
  const callbacksRef = useRef(callbacks);

  useEffect(() => {
    callbacksRef.current = callbacks;
  }, [callbacks]);

  const executePriceCheck = useCallback(async (isInitial: boolean) => {
    if (!tokenRef.current || refreshingRef.current) return;
    refreshingRef.current = true;
    if (!isInitial) {
      setIsRefreshing(true);
    }

    try {
      const data = await priceCheckHotel(tokenRef.current);
      tokenRef.current = data.rateToken;
      setActiveBookingQuote(data);
      setQuote(data);
      setErrorInfo(null);
      setRateUnavailable(false);
      setTokenExpired(false);
      setSecondsLeft(computeSecondsLeft(data));

      if (data.hasPriceChanged) {
        callbacksRef.current.onPriceChanged(data.total, data.currency);
      }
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
  }, []);

  // 1. Initial price-check on mount
  useEffect(() => {
    if (!initialRateToken) return;
    tokenRef.current = initialRateToken;
    let cancelled = false;

    const runInitial = async () => {
      refreshingRef.current = true;
      try {
        const data = await priceCheckHotel(initialRateToken);
        if (cancelled) return;
        tokenRef.current = data.rateToken;
        setActiveBookingQuote(data);
        setQuote(data);
        setErrorInfo(null);
        setRateUnavailable(false);
        setTokenExpired(false);
        setSecondsLeft(computeSecondsLeft(data));
        if (data.hasPriceChanged) {
          callbacksRef.current.onPriceChanged(data.total, data.currency);
        }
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
  }, [initialRateToken]);

  // 2. Countdown timer + auto-refresh once at T - buffer (default 30s)
  useEffect(() => {
    if (!quote || rateUnavailable || tokenExpired) return;
    const buffer = quote.refreshPolicy?.autoRefreshBeforeExpirySeconds ?? 30;
    const interval = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 0) return 0;
        const next = prev - 1;
        if (prev > buffer && next === buffer) {
          void executePriceCheck(false);
        }
        return next;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [quote, rateUnavailable, tokenExpired, executePriceCheck]);

  // 3. Auto-refresh on app resume if near/past expiry
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && quote?.expiresAt && !rateUnavailable && !tokenExpired) {
        const remaining = Math.max(
          0,
          Math.floor((Date.parse(quote.expiresAt) - Date.now()) / 1000),
        );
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
