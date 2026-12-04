'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { META } from '@/lib/data';

export type Currency = 'CNY' | 'USD';

interface CurrencyContextValue {
  currency: Currency;
  setCurrency: (c: Currency) => void;
  /** 1 USD 折合多少 CNY（来自 seed 的 fx_rates，缺省 7.1） */
  fx: number;
}

const CurrencyContext = createContext<CurrencyContextValue>({ currency: 'CNY', setCurrency: () => {}, fx: 7.1 });

export function useCurrency() {
  return useContext(CurrencyContext);
}

/** 全局币种切换：优先地址栏 ?cc=，其次 localStorage；切换后两处同步，便于分享 */
export function CurrencyProvider({ children }: { children: ReactNode }) {
  const [currency, setCurrencyState] = useState<Currency>('CNY');

  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get('cc');
    let saved: string | null = null;
    try {
      saved = window.localStorage.getItem('maas-currency');
    } catch {
      /* 隐私模式下 localStorage 不可用，忽略 */
    }
    const next = q === 'USD' || q === 'CNY' ? q : saved === 'USD' ? 'USD' : 'CNY';
    setCurrencyState(next);
  }, []);

  const setCurrency = useCallback((c: Currency) => {
    setCurrencyState(c);
    try {
      window.localStorage.setItem('maas-currency', c);
    } catch {
      /* ignore */
    }
    const url = new URL(window.location.href);
    if (c === 'USD') url.searchParams.set('cc', 'USD');
    else url.searchParams.delete('cc');
    window.history.replaceState(null, '', url);
  }, []);

  const fx = (META.fx_rates as Record<string, number> | undefined)?.USD ?? 7.1;
  const value = useMemo(() => ({ currency, setCurrency, fx }), [currency, setCurrency, fx]);
  return <CurrencyContext.Provider value={value}>{children}</CurrencyContext.Provider>;
}
