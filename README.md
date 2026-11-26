# Lernplan HSG Assessment

Adaptive Lernplan-App (Vite + React + TypeScript, PWA) für die Assessment-Prüfungen Januar/Februar 2027.

## Starten

```powershell
npm install
npm run dev      # http://localhost:5173
npm test         # Unit-Tests (Planer, Szenarien, ICS)
npm run build    # Produktions-Build in dist/
npm run plan-report  # kompletter Startplan als Text (zum Prüfen)
```

Testmodus: `?jetzt=2026-12-10T09:00` an die URL hängen simuliert Datum und Uhrzeit und nutzt einen
getrennten Speicher (die echten Daten bleiben unberührt).

## Aufbau

- `src/domain/` – Datenmodell (`types.ts`), Startdaten mit Vorlesungen und Prüfungen (`seed.ts`), Datumsfunktionen
- `src/planner/` – Planungslogik ohne Oberfläche, getestet:
  - `days.ts` – Tagesgerüst: Lernfenster, Termine, Mittagspause, Nachbereitung, Blöcke schneiden
  - `planner.ts` – Bedarf (Gewicht × (1 − Stand) × Dringlichkeit × Feedback), Endspurt, Lückenregel,
    Prioritätsregel, Kalibrierung auf den Zielstand, Begründungen
  - `readiness.ts` – Vorbereitungsstand aus den Bewertungen
  - `diff.ts` – „+2 h Mathe, −1 h Politik“
- `src/store/` – Aktionen (Bewerten, Feedback, neuer Tag …), Speicher (localStorage, Export/Import)
- `src/ics/` – ICS-Import (Serien, Zeitzonen, Fach-Erkennung)
- `src/ui/` – Screens: Heute, Kalender, Übersicht, Logbuch, Einstellungen

Daten liegen nur im Browser des jeweiligen Geräts. Backup: Einstellungen → Daten & Backup.
