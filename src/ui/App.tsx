import { useEffect, useState } from 'react';
import { fmtDayLong, fmtTime } from '../domain/dates';
import type { DateStr } from '../domain/types';
import { TEST_MODE, useStore } from '../store/StoreContext';
import { Calendar } from './Calendar';
import { Dashboard } from './Dashboard';
import { Logbook } from './Logbook';
import { Onboarding } from './Onboarding';
import { SettingsPage } from './Settings';
import { Today } from './Today';

type Tab = 'heute' | 'kalender' | 'uebersicht' | 'logbuch' | 'einstellungen';
const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'heute', label: 'Heute', icon: '☀' },
  { id: 'kalender', label: 'Kalender', icon: '▦' },
  { id: 'uebersicht', label: 'Übersicht', icon: '◔' },
  { id: 'logbuch', label: 'Logbuch', icon: '✎' },
  { id: 'einstellungen', label: 'Einstellungen', icon: '⚙' },
];

function tabFromHash(): Tab {
  const h = window.location.hash.replace('#', '') as Tab;
  return TABS.some((t) => t.id === h) ? h : 'heute';
}

export function App() {
  const { state, clock, notice, clearNotice } = useStore();
  const [tab, setTabState] = useState<Tab>(tabFromHash);
  const firstDay = clock.today < state.settings.planStart ? state.settings.planStart : clock.today;
  const [date, setDate] = useState<DateStr>(firstDay);

  useEffect(() => {
    const onHash = () => setTabState(tabFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(clearNotice, 7000);
    return () => window.clearTimeout(t);
  }, [notice, clearNotice]);

  const setTab = (t: Tab) => {
    window.location.hash = t;
    setTabState(t);
    window.scrollTo(0, 0);
  };
  const openDay = (d: DateStr) => {
    setDate(d);
    setTab('heute');
  };

  return (
    <div className="app">
      {TEST_MODE && (
        <div className="test-banner">
          Testmodus: simuliert {fmtDayLong(clock.today)}, {fmtTime(clock.nowMin)} · eigener Speicher
        </div>
      )}
      {!state.onboarded ? (
        <main className="main">
          <Onboarding />
        </main>
      ) : (
        <>
          <nav className="nav" aria-label="Hauptnavigation">
            <div className="brand">Lernplan HSG</div>
            {TABS.map((t) => (
              <button
                key={t.id}
                className={tab === t.id ? 'on' : ''}
                aria-label={t.label}
                aria-current={tab === t.id ? 'page' : undefined}
                onClick={() => setTab(t.id)}
              >
                <span className="nav-icon" aria-hidden>
                  {t.icon}
                </span>
                <span className="nav-label">{t.label}</span>
              </button>
            ))}
          </nav>
          <main className="main">
            {tab === 'heute' && <Today date={date} setDate={setDate} />}
            {tab === 'kalender' && <Calendar date={date} openDay={openDay} />}
            {tab === 'uebersicht' && <Dashboard openDay={openDay} />}
            {tab === 'logbuch' && <Logbook />}
            {tab === 'einstellungen' && <SettingsPage />}
          </main>
        </>
      )}
      {notice && (
        <div className="toast" role="status" onClick={clearNotice}>
          <strong>{notice.title}</strong>
          <ul>
            {notice.lines.slice(0, 6).map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
          <span className="toast-hint">Tippen zum Schließen</span>
        </div>
      )}
    </div>
  );
}
