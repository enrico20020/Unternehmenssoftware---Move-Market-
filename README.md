# 🎮 MOVE MARKET – Die Börse der Bewegungen

Ein strategisches 2D-Wirtschafts- und Wettrennspiel für den Browser, entwickelt im Rahmen eines Wirtschaftsinformatik-Projekts.

Zwei Spieler starten jeweils mit **100 €** auf unterschiedlichen, fair ausbalancierten Spielfeldern und müssen möglichst schnell ihr Ziel **🏁** erreichen. Jede Bewegung (**⬆️ Oben, ⬇️ Unten, ⬅️ Links, ➡️ Rechts**) wird an einer **gemeinsamen dynamischen Börse** gehandelt!

---

## ✨ Enthaltene Features

- **Dynamische Börse (AMM-Preismodell)**
  - Angebot & Nachfrage steuern alle Kurse in Echtzeit
  - **Gegenrichtungs-Prinzip:** Jeder ausgeführte Schritt zerstört den genutzten Token und erzeugt **+1 Token der Gegenrichtung** (`↑↔↓`, `←↔→`) auf dem Markt
  - **Bid-Ask-Spread** & echte **Slippage** (Mehrstück-Orders berechnen steigende/fallende Einzelpreise)
  - **Marktereignisse & Schocks** (Nachfrage-Rallye, Überangebot-Welle, Angebotsschock, EZB-Leitzinsentscheid, Markt-Dividende)
  - **Insolvenzprüfung & optionaler Notkredit** (25 € Kreditlinie mit 20 % Gebühr)
- **4 Spielmodi**
  - 🤖 **Vs. KI (Rundenbasiert)** mit 4 Persönlichkeiten: *Azubi*, *Broker*, *Market Maker (Hai)* & *Spekulant*
  - 👥 **2 Spieler (Lokal / Hotseat)**
  - ⚡ **Echtzeit-Duell** (`WASD` vs. `Pfeiltasten` / KI)
  - 🍿 **Demo-Modus (KI vs. KI)** – perfekt für Präsentationen!
- **5 Spielfelder**
  - *Handelsplatz* (7×7), *Labyrinth der Kurse* (9×9), *Offenes Parkett* (8×8), *Insel-Börse* (9×9) sowie ein **fairness-geprüfter Zufallsgenerator**
  - Spezielle Felder: **Münzbonus** (`+10 €`), **Gratis-Ticket** (`🎟️`), **Mautfeld** (`-5 €`)
- **Live-Charts & Analyse**
  - Interaktives **Kursdiagramm** mit Hover-Fadenkreuz & Event-Markern
  - **Angebots-Balkendiagramm** mit Gleichgewichtslinie (`S₀`)
  - **Vermögens-Rennen** (Spieler 1 vs. Spieler 2)
  - **Live-Handelsbuch** (Käufe, Verkäufe & Gegenrichtungs-Rücklauf)
  - **CSV- & JSON-Export** für Excel / Python / Auswertungen
- **Präsentations-Extras**
  - **Dunkel- & Hell-Modus** (*Beamer/Hörsaal-optimiert*)
  - **Pfad-Tipp (Dijkstra-Algorithmus)**: zeigt den aktuell günstigsten Weg in Euro
  - Dezente **Web-Audio-Sounds** (abschaltbar) ohne externe Audiodateien
  - Läuft komplett **offline** – auch direkt durch Doppelklick auf `index.html`!

---

## 🚀 Starten

### Option A – Direkt öffnen (kein Server nötig)
Öffne einfach `index.html` im Browser.

### Option B – Lokaler Server
```bash
npm start
# danach http://localhost:8080 öffnen
```

### Automatisierte Tests ausführen
```bash
npm test
```

---

## 👥 Aufgabenverteilung & Modulstruktur (3 Personen)

```text
.
├── index.html                  # App-Shell & Layout
├── styles.css                  # Design-System (Dark/Light Themes, Responsive)
├── src/
│   ├── core/
│   │   ├── constants.js        # Richtungen, Presets, KI-Profile, Defaults
│   │   └── utils.js            # PRNG, EUR/%-Formatierung, Hilfsfunktionen
│   ├── game/                   # 👤 Person 1 – Spielfeld, Bewegung & Logik
│   │   ├── boards.js           # 4 Karten + fairer Zufallsgenerator
│   │   ├── pathfinding.js      # BFS & preisgewichteter Dijkstra + Liquiditäts-Check
│   │   ├── ai.js               # 4 KI-Strategien inkl. Cornering & Entscheidungs-Text
│   │   └── engine.js           # GameController (Runden/Echtzeit, Events, Spielende)
│   ├── market/                 # 👤 Person 2 – Börse, Preisalgorithmus & Wirtschaft
│   │   ├── economy.js          # AMM-Börse, Slippage, Gegenrichtung, Events, CSV/JSON
│   │   └── portfolio.js        # Bargeld, Depot, Ø-Einstandspreis, P&L, Bailout
│   └── ui/                     # 👤 Person 3 – Design, UI & Kursdiagramme
│       ├── audio.js            # Web-Audio-Mikrosounds
│       ├── charts.js           # HiDPI Canvas-Diagramme & Sparklines
│       ├── boardView.js        # Interaktiver 2D-Spielfeld-Renderer
│       └── app.js              # UI-Steuerung, Ticker, Modals, Hotkeys
└── tests/
    └── simulation.test.js      # Automatisierte Testsuite (12 Tests)
```

---

## 🧮 Mathematisches Preismodell

$$P_{\text{mid}}(d) = \text{clamp}\!\left(P_0 \cdot \left(\frac{S_0}{\max(0{,}85,\ S_d)}\right)^{\varepsilon} \cdot \text{DemandBias}_d \cdot \text{Event}_d,\ P_{\min},\ P_{\max}\right)$$

- $P_0$: Basispreis der Richtung
- $S_0$: Gleichgewichtsbestand im Marktpool
- $S_d$: aktuell verfügbare Stückzahl der Richtung $d$
- $\varepsilon$: Preiselastizität (`0.65` Ruhig / `0.98` Normal / `1.38` Extrem)
- **Briefkurs (Ask):** $P_{\text{mid}} \cdot (1 + \text{Spread}/2)$
- **Geldkurs (Bid):** $P_{\text{mid}} \cdot (1 - \text{Spread}/2)$

---

## ⌨️ Steuerung

| Taste | Aktion |
| --- | --- |
| `Klick auf Nachbarfeld` | Direkt laufen (nutzt Depot oder kauft sofort) |
| `W` `A` `S` `D` | Bewegen (Spieler 1) |
| `↑` `←` `↓` `→` | Bewegen (Spieler 2 / Lokal / Echtzeit) |
| `1` – `4` | 1× Bewegung ins Depot kaufen (↑ ↓ ← →) |
| `Shift` + `1` – `4` | 1× Bewegung aus dem Depot verkaufen |
| `Leertaste` | Zug beenden (Rundenmodus) |
| `T` | Günstigsten Dijkstra-Pfad ein-/ausblenden |
| `P` | Pause / Fortsetzen |

---

## 💡 Tipps für die Präsentation (05.01. / 19.01.)

1. **Hell-Modus (☀️)** im Header aktivieren, falls der Hörsaal-Beamer hell ist.
2. Im Setup **„KI vs. KI (Demo)“** mit Elastizität **„Extrem“** starten, um in wenigen Sekunden dynamische Kursbewegungen, Cornering und das Gegenrichtungs-Prinzip live vorzuführen.
3. Im **„Regeln“**-Dialog (📘) direkt die Preisformel zeigen.
4. Den Dozenten im Modus **„Vs. KI (Azubi/Broker)“** mit aktiviertem **Pfad-Tipp (T)** selbst spielen lassen!
5. Nach der Partie die **CSV-Daten** exportieren und optional in Excel / Python auswerten.

---

## 📝 Ursprüngliche Projektidee

Die Idee wäre ein strategisches 2D-Multiplayerspiel, das Wirtschaft und Gaming miteinander verbindet.

Zwei Spieler müssen auf unterschiedlichen Spielfeldern möglichst schnell ihr Ziel erreichen. Beide starten mit 100 € und müssen jede Bewegung an einer gemeinsamen Börse kaufen.

Beispielsweise kostet aktuell:

- ⬆️ Oben – 2 €
- ⬇️ Unten – 3 €
- ⬅️ Links – 1 €
- ➡️ Rechts – 5 €

Was macht das Spiel besonders?

Die Preise verändern sich dynamisch durch Angebot und Nachfrage. Wenn ein Spieler häufig nach rechts läuft, wird diese Bewegung für beide Spieler teurer. Gleichzeitig erzeugt jede ausgeführte Bewegung eine neue Bewegung der Gegenrichtung, die wieder auf den Markt gelangt.

Man könnte also:
- Bewegungen günstig auf Vorrat kaufen
- Bewegungen gewinnbringend weiterverkaufen
- Den Markt gezielt manipulieren
- Dem Gegner benötigte Bewegungen wegkaufen
- Durch geschickte Umwege Geld sparen
- Im schlimmsten Fall insolvent gehen

Dadurch entsteht eine Mischung aus Strategiespiel, Wettrennen und Wirtschaftssimulation.

Warum wir das Projekt gut finden:

- ✅ Direkter Bezug zur Wirtschaftsinformatik
- ✅ Originelle Spielmechanik
- ✅ Technisch relativ überschaubar
- ✅ Gute Aufgabenverteilung für drei Personen
- ✅ Keine aufwendige Grafik notwendig
- ✅ Viele Erweiterungsmöglichkeiten
- ✅ Interaktive Präsentation, bei der der Dozent selbst spielen könnte

Aufgabenverteilung:

- 👤 Person 1 – Spielfeld, Bewegung und Spiellogik
- 👤 Person 2 – Börse, Preisalgorithmus und Wirtschaftssystem
- 👤 Person 3 – Design, Benutzeroberfläche und Kursdiagramme
