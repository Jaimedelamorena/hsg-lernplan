import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { localDateStr, localMinutes, parseTime } from '../domain/dates';
import type { AppState } from '../domain/types';
import { type ActionResult, type Clock, startupCheck } from './actions';
import { loadState, saveState, STORAGE_KEY, TEST_STORAGE_KEY } from './storage';

// Testmodus: ?jetzt=2026-12-03T09:30 simuliert Datum/Uhrzeit und nutzt einen getrennten Speicher.
const params = new URLSearchParams(window.location.search);
const override = params.get('jetzt');
export const TEST_MODE = !!override && /^\d{4}-\d{2}-\d{2}/.test(override);
const KEY = TEST_MODE ? TEST_STORAGE_KEY : STORAGE_KEY;

export function makeClock(): Clock {
  if (TEST_MODE) {
    const [d, t = '08:00'] = override!.split('T');
    const min = parseTime(t.slice(0, 5)) ?? 480;
    return { today: d, nowMin: min, iso: `${d}T${t.slice(0, 5)}:00.000` };
  }
  const now = new Date();
  return { today: localDateStr(now), nowMin: localMinutes(now), iso: now.toISOString() };
}

export type Notice = { title: string; lines: string[] };

interface Store {
  state: AppState;
  clock: Clock;
  run: (fn: (s: AppState, c: Clock) => ActionResult) => void;
  replace: (s: AppState, notice?: Notice) => void;
  notice: Notice | null;
  clearNotice: () => void;
}

const Ctx = createContext<Store | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppState>(() => loadState(KEY));
  const [clock, setClock] = useState<Clock>(() => makeClock());
  const [notice, setNotice] = useState<Notice | null>(null);
  const ref = useRef(state);

  const run = useCallback((fn: (s: AppState, c: Clock) => ActionResult) => {
    const c = makeClock();
    setClock(c);
    const res = fn(ref.current, c);
    if (res.state !== ref.current) {
      ref.current = res.state;
      setState(res.state);
    }
    if (res.notice) setNotice(res.notice);
  }, []);

  const replace = useCallback(
    (s: AppState, n?: Notice) => {
      ref.current = s;
      setState(s);
      if (n) setNotice(n);
      run(startupCheck); // z. B. importiertes Backup: neuer Tag / ausstehende Umstellung
    },
    [run],
  );

  useEffect(() => saveState(KEY, state), [state]);

  // Neuer Tag oder ausstehende Neuplanung? Beim Start, beim Zurückkehren in die App und alle 5 Minuten prüfen.
  useEffect(() => {
    const check = () => run(startupCheck);
    check();
    const onVis = () => document.visibilityState === 'visible' && check();
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('focus', check);
    const timer = window.setInterval(check, 5 * 60 * 1000);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('focus', check);
      window.clearInterval(timer);
    };
  }, [run]);

  return (
    <Ctx.Provider value={{ state, clock, run, replace, notice, clearNotice: () => setNotice(null) }}>
      {children}
    </Ctx.Provider>
  );
}

export function useStore(): Store {
  const s = useContext(Ctx);
  if (!s) throw new Error('StoreProvider fehlt');
  return s;
}
