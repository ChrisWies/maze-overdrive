# MazeOverdrive — Vollständige Spiel- & Technik-Spezifikation (v2.0)

**Projekt-Typ:** Modularer 3D-Voxel-Labyrinth-Shooter (Browser / WebGL)  
**Technologie-Stack:** Vite + Vanilla JavaScript (ES-Module) + Three.js + Web Audio API + IndexedDB  
**Ziel-Hardware:** Läuft flüssig (60 FPS) auf Standard-Notebooks (z. B. Intel i7 + Onboard-Grafik) durch `InstancedMesh` + `16×16`-Chunking **und** skaliert per Grafik-Preset (`Hoch` / `Ultra`) auf Gaming-PCs  
**Windows-Setup:** 1-Klick-Installation via `Install.bat` (lädt portables Node.js LTS ohne Python & ohne Admin-Rechte in `.node\`) + `start.bat`  
**Repository:** `ChrisWies/maze-overdrive`

---

## 1. Spielkonzept & Kern-Loop

Der Spieler startet in einem prozedural erzeugten (oder selbst gebauten) 3D-Voxel-Labyrinth mit begrenzter Munition, Laserkeule und Start-Pistole.

1. **Erkunden & Überleben:** Gänge, Hallen, Etagen (`E1–E3`), Fallen und geheime Wand-Verstecke durchsuchen, während Bots unterschiedlicher Intelligenz patrouillieren, aus Bot-Zentralen nachrücken und um Items konkurrieren.
2. **8 Reaktorkerne sammeln:** Ein 8-Segmente-Ring im HUD zeigt den Fortschritt. Ein **3D-BFS-Pfad-Kompass** (mit Etagen-Anzeige `▲` / `▼` und gepunkteten Pfadkrümeln im erkundeten Bereich der Minimap) weist den kürzesten begehbaren Weg zum nächsten Kern.
3. **Flucht-Countdown (Finale):** Sobald Kern #8 eingesammelt ist, aktiviert sich der Ausgang auf der obersten Etage (auf Karte + Radar markiert). Alle überlebenden Bots schalten in den Jagd-Modus, und ein Countdown (`+10 s` je Etagendifferenz) startet. Der Spieler muss das Labyrinth verlassen, bevor es explodiert.
4. **XP & Charakter-Entwicklung:** Besiegte Bots, zerstörte Spawner-Zentralen und optionale Bonus-Relikte geben Erfahrungspunkte (XP), multipliziert mit der gewählten Spielgeschwindigkeit. Zwischen den Leveln werden Skillpunkte verteilt.

---

## 2. Spielmodi, 10-Welten-Kampagne & Speichern

### 2.1 Die 3 Spielmodi
| Modus | Beschreibung | Vergleichbarkeit |
| :--- | :--- | :--- |
| **1. Zufalls-Run** | Generiert jedes Mal ein frisches Labyrinth per Zufalls-Seed. | Seed-Code (z. B. `#A7F29`) teilbar |
| **2. Kampagne (10 Welten × 100 Level)** | 10 frei wählbare Welten mit je 100 festen Seed-Leveln (`W01-L001` bis `W10-L100`). | 100 % reproduzierbar für Highscores |
| **3. Eigene Levels (Team-Modus)** | Selbst gebaute oder per `.maze.json` importierte Levels spielen, testen und bearbeiten. | Datei-Austausch im Team |

### 2.2 Die 10 Kampagnen-Welten
Jede Welt besitzt eine eigene Grund-Komplexität und ein eigenes Licht-/Farbthema:
- **Welt 1 (Trainings-Sektor):** Start `20×20` (+5 je Level bis `65×65`), L1 = 1 Etage, L2 = 2 Etagen, L3+ = 3 Etagen; einfache Gänge & Hallen, fairer Einstieg (L1: 3 Scouts + 1 Hunter).
- **Welt 2–3 (Industrie-Komplex):** Start `25×25` (+5 je Level) mit Timing-Lasern, Fallgittern, ersten Magnet-Steinen; 2–3 Etagen.
- **Welt 4–6 (Tiefbunker):** Start `30–35` (+5 je Level) mit 2–3 Etagen, aktiven Bot-Zentralen, Säure-Gittern, Minen und vielen Hunter/Elite-Bots.
- **Welt 7–10 (Overdrive-Zitadelle):** Start `35–45` (+5 je Level bis `90×90`) auf 3 stark verknüpften Etagen, dichte Magnet-Cluster, viele Elite-Bots, knappes Munitions-Budget, hohe XP.

### 2.3 Schwierigkeit, Profi-Tempo & Versuche
- **Schwierigkeitsgrade:** `Leicht`, `Mittel`, `Schwer` (steuert Bot-Werte, Fallen-Dichte, **Spawner-Frequenz, Bot-Typ-Mix & Spawner-Limits**, Munitions-Puffer).
- **Profi-Geschwindigkeit (`globalSpeedScale`):** Frei wählbar ab `1.0×` (Standard-Minimum, nicht unterschreitbar) bis `3.0×+`. Höheres Tempo erhöht direkt den **XP- und Highscore-Multiplikator**.
- **3 Level-Wiederholungen:** Über das Pause-Menü kann man ein Level aufgeben und bis zu **3× neu starten** (mit dem Skill-Stand vom Level-Beginn). Beim 4. Scheitern endet der Run.
- **Pause & Save/Resume (`IndexedDB`):** Automatisches & manuelles Speichern mitten im Level (inkl. zerstörter Wände, Fog-of-War, Bots, Items, Inventar, Rest-Timer), sodass lange Level am nächsten Tag exakt fortgesetzt werden können.
- **Highscore-Liste (`localStorage` / `IndexedDB`):** Speichert Spielername (gemerkt), Punkte, Level/Welt, Gesamtzeit und Speed-Faktor.

---

## 3. Weltaufbau, 3D-Etagen & Farborientierung

### 3.1 Architektur & Größen
- **Startgröße:** `20 × 20` Blöcke (400 Felder/Etage), steigend in **`+5`-Schritten je Level** (`20 → 25 → 30 → ...`) bis max. `90×90` in späten Welten/Leveln.
- **Raum-Mix:** Enge Schleichgänge (1 Block), breite Hauptkorridore (2–3 Blöcke zum Ausweichen/Strafen) und offene Hallen (4×4 bis 10×10) mit Säulen, halbhohen Deckungen und Tresor-Kammern.
- **Unterschiedliche Etagengrößen:** Jede Etage nutzt dasselbe Backing-Grid, aber eigene `activeBounds` (z. B. E1 mittel → E2 groß → E3 kompakt), sodass vertikale Schächte exakt ausgerichtet bleiben.
- **Etagen-Progression:** Welt 1: L1 = 1 Etage, L2 = 2 Etagen, L3+ = 3 Etagen; höhere Welten starten direkt mehrstöckig.

### 3.2 Farborientierung in 3D
- **Etage 1 (`E1`):** Kühles Stahl-Blaugrau
- **Etage 2 (`E2`):** Warmes Sand-/Bronze-Ocker
- **Etage 3 (`E3`):** Dunkles Schiefer-/Violett-Grau
- Die Minimap-Tabs und die anklickbaren Umschalter der `Tab`-Übersichtskarte (`E1`, `E2`, `E3`) tragen exakt dieselbe Farbe wie der jeweilige Etagen-Boden.

### 3.3 Etagen-Verbindungen & Mechaniken
- **Leitern:** Schadensfreies Hoch- und Runterklettern (`E1 ↔ E2 ↔ E3`, Status `KLETTERT`).
- **Falllöcher:** Schneller Abstieg nach unten mit Fallschaden (Standard `14`, außer mit *Feder-Stiefeln* oder *Jetpack*). Bots meiden Falllöcher automatisch.
- **Schalter-Podeste mit 6-Stufen-Treppen:** Schalter (`E` oder Anschießen aus der Ferne / per Querschläger) öffnet die Bodenluke und fährt eine statische, begehbare 6-Stufen-Treppe (hoch & runter) ein.
- **Schlüssel-Türen:** Verschlossene Durchgänge zu höheren Etagen oder Waffenkammern.
- **Teleporter-Paare (ab 3 Etagen):** Farb- und Zahlencodiert (z. B. `Blau-1 ↔ Blau-1`), bleiben nach Entdeckung fix auf der Karte.

---

## 4. Wand-Materialien, Fenster, Accessoires, Boden-Zonen & Fallen

### 4.1 Wand-Materialien (mit sichtbarem Schaden & Riss-Feedback)
| Material | Standard-HP | Verhalten |
| :--- | :--- | :--- |
| **Stahlbeton** | Unzerstörbar | Außenwände, Rahmen, Tresore. **3× Querschläger (Ricochet)** für Kugeln! |
| **Weich / Sandstein** | 25 HP | 2–3 MG-Schüsse oder kurzer Laser; bricht schnell. |
| **Roter Ziegel** | 60 HP | 5–6 MG-Schüsse; dunkelt ab und zeigt Risse vor Bruch. |
| **Panzer-Basalt** | 150 HP | Schützt oft epische Verstecke; ideal für Laser, Railgun oder Dynamit. |
| **Magnet-Stein** | 80 HP | Zieht Spieler & noch stärker metallische Bots an. **Cluster-Sog:** Mehr Steine = stärkerer Sog; wegschießbar! |
| **Halbhohe Deckung** | 40 HP (1–1,5 hoch) | Stehend drüberschießen, **geduckt (`C`/`Strg`)** für Bots unsichtbar. |
| **Vorrats-Kiste** | 30 HP (Spezial) | Nur mit **Laserkeule** aufschlagbar (spart Munition). |
| **Fenster-Wand (`TILE.WINDOW`)** *(neu)* | 35 HP (Glas) / Rahmen fest | Brüstung unten + Sturz oben + halbtransparentes Glas zum Durchschauen. Bots erkennen Spieler durchs Glas; erster Treffer zersplittert die Scheibe mit **18–26 flachen Glasscherben-Splittern** (über den bestehenden 1-Draw-Call-Partikelpool, 0 extra Draw Calls) + `window_break`-Sound, danach durchschießbar (Brüstung bleibt als halbhohe Deckung). |

### 4.2 Wand-Accessoires & Atmosphäre (Minimal-Performance-Budget)
- **Flache Wand-Decals (1 Textur-Atlas + 1 `InstancedMesh`, nur +1 Draw Call):** Prozedural nach Seed platzierte Industrie-/Bunker-Details an Innenwänden — herunterhängende Kabel, Lüftungsgitter, Warnschilder, Rohre, Poster/Bilder, Kratzer & Betriebsnummern.
- **Flackernde Lampen & Notlichter:** Leuchtende Decken-/Wandlampen im Glow-Pool (+1 Draw Call, auf Standard-Notebooks nahezu 0 % Zusatzlast). In den Grafik-Stufen `Hoch` / `Ultra` speisen nahe Lampen zusätzlich 2–4 gepoolte dynamische `PointLight`s mit sanftem Flacker-Timer.

### 4.3 Boden-Zonen & Fallen
- **Schlamm:** Verlangsamt Bewegung (Tempo × 0,5, konfigurierbar).
- **Richtungs-Pfeile:** Mit Pfeil = Boost (× 1,8), gegen Pfeil = Bremse (× 0,6).
- **Flackerlicht / Dunkelheit:** Lokaler Kamera-Nebel + Flackern (0 extra GPU-Last).
- **Eis / Öl:** Rutschige Trägheit beim Bremsen/Lenken.
- **Säure-Gitter:** Leichter Dauerschaden beim Betreten (überspringbar).
- **Alarm-Boden:** Klappernde Platten locken nahe Bots an (außer beim Ducken).
- **Ladestation-Feld:** Regeneriert langsam Schild oder Laser-Energie.
- **Timing-Laser:** Schalten im Takt an/aus oder hängen auf Kopfhöhe (drunter durchducken!).
- **Fallgitter:** Zeitgesteuert oder dauerhaft schließend (Generator verhindert Softlocks).
- **Fallen-Minen:** Rot blinkend, leises Ticken, 0,4s Warnpiep beim Auslösen, Radial-Falloff-Schaden.

---

## 5. Grafik-Qualitätsstufen (Notebook bis Gaming-PC)

Im Haupt- und Pause-Menü ist ein **Grafik-Preset** wählbar (gespeichert in `localStorage`), damit schwächere Notebooks bei 60 FPS bleiben und starke Gaming-PCs (RTX/RX) deutlich mehr Tiefe und Lichtstimmung erhalten:

| Stufe | Ziel-Hardware | Features |
| :--- | :--- | :--- |
| **Niedrig** | Ältere Laptops / Onboard | `MeshLambertMaterial`, `128×128`-Texturen, Sichtweite `40 m`, `pixelRatio <= 1.0`, reduzierte Partikel, keine Schatten |
| **Standard** *(Default)* | Intel i7 + Onboard-GPU | `MeshLambertMaterial`, `128×128`-Texturen, Sichtweite `54 m`, `pixelRatio <= 1.5`, Wand-Decals & Lampen-Glow (gebatcht) |
| **Hoch** | Mittelklasse-GPU | `MeshStandardMaterial` (PBR mit prozeduralen **Normal- & Roughness-Maps**), `256×256`-Texturen + Anisotropie, Sichtweite `75 m`, gepoolte dynamische Punktlichter (Mündungsfeuer, Laser, Kerne, flackernde Lampen), mehr Trümmer/Funken |
| **Ultra** | Gaming-PC (dedizierte GPU) | `512×512`-PBR-Texturen, weiche Echtzeit-Schatten (`PCFSoftShadowMap`), dezenter **Bloom/Glow** (Post-Processing für Laser, Reaktorkerne & Notlichter), `pixelRatio <= 2.0`, Sichtweite `95 m` |

---

## 6. Waffen, Querschläger & Schulter-Module

Alle Waffen sind datengetrieben in `weaponsRegistry.js` definiert (leicht erweiterbar ohne Engine-Umbau):

| Waffe | Freischaltung | Wand-Schaden | Besonderheit |
| :--- | :--- | :--- | :--- |
| **Laserkeule** | Start (Nahkampf) | Kisten | Knockback gegen Blockieren in Gängen; finisht schwache Bots; aktiviert Schalter. |
| **Pistole** | Start | 0 (kein Loch) | Gelber Tracer, **3× Abpraller** an Stahlbeton; aktiviert Schalter. |
| **Maschinengewehr** | Level 1+ (Findbar) | Hoch | Schnellfeuer, oranger Tracer, **3× Abpraller** an Stahlbeton. |
| **Laser** | Ab Level 3 | Hoch (Dauer) | Kontinuierlicher Cyan-Strahl, kein Abpraller. |
| **Railgun** | Ab Level 8 | Durchschlägt Weich | Durchschlägt **mehrere Bots in Reihe**; hohe Ladezeit. |

- **Querschläger (Ricochet) & Vorschau:** Kugeln prallen bis zu **3×** an Stahlbeton ab und können ab Abpraller #1 auch den Spieler selbst treffen. Beim Zielen auf Beton zeigt eine gestrichelte **Vorschau-Linie** den Abprall-Winkel.
- **Schulter-Slots (ab Level 5–7, per Skillpunkte ausbaubar):**
  - **Links – Schulter-Automatikwaffe:** Greift selbstständig den stärksten Bot in Sichtweite an.
  - **Rechts – Schulter-Scanner:** Vergrößert Fog-of-War-Aufdeckradius und Sensor-Reichweite.
- **Munitions-Ökonomie:** Begrenzte Kisten + Bot-Drops + 1–2 seltene **Munitions-Dispenser** (alle 60–90s), damit Level nie unlösbar werden. Der **Rucksack** verdoppelt das Munitionslimit und bietet **2 Notfall-Slots** (`F`/`G`).

---

## 7. Bots, Bot-Zentralen (Drohnenfabriken) & Anti-Stau-KI

### 7.1 Die 3 Bot-Typen (3–5 Blöcke Aufbau + Waffenmodell)
1. **Typ 1 – Scout (Grün/Gelb, 1 Auge):** Klein, schmal, zufällige Patrouille, hohe Streuung, schnelle helle Schritte.
2. **Typ 2 – Hunter (Orange, 2 Augen):** Mittelgroß, verfolgt bei Sichtkontakt, flankiert, 3er-Salven mit Pause, mittlere Schritte.
3. **Typ 3 – Elite (Rot/Violett, Schulterpanzer + Brustkern):** Groß, trägt oft Schild/MG/Laser, Warn-Laser vor Schuss, schwere Stampf-Schritte.

### 7.2 KI- & Fairness-Regeln
- **Kein Horten:** Bots tragen max. 1 aktives Item und sammeln Munition nur bei < 30 % Rest.
- **Zustand sichtbar:** Unter 30 % HP sprühen Bots Funken; die getragene Waffe ist deutlich erkennbar.
- **Körper-Kollision & Anti-Stau:** Feste Kollision (kein Durchlaufen). Im Gang gilt Rang-Vorfahrt (`Elite > Hunter > Scout`), ein `0,8s` Stuck-Timer löst Blockaden auf, und Separation verhindert Bot-Knubbel.
- **Erstkontakt-Schutz:** Bei neuem Sichtkontakt gibt es immer `0,6–0,9s` Anlege-Verzögerung (Stereo-Lade-Piep + roter Warn-Laser).
- **Einfaches Springen & Fallloch-Schutz:** Bots hüpfen über 1-Block-hohe Deckungen/Säure-Gitter und meiden Falllöcher.

### 7.3 Erweiterte Bot-Zentralen / Drohnenfabriken *(v2.0 Upgrade)*
Damit das Labyrinth beim Suchen der letzten 3–4 Reaktorkerne nicht leerläuft:
- **Mindestanzahl pro Etage & Mindestabstand:** Ab Level 2 (bzw. je nach Schwierigkeit/Einstellung) mindestens **2 Zentralen pro Etage** (`minSpawnersPerFloor`, einstellbar `0–6`). Zwischen zwei Zentralen sowie zum Spieler-Spawn gilt ein garantierter Mindestabstand (`minSpawnerDist >= 10` Zellen), sodass Zentralen nie geballt nebeneinander stehen.
- **Gemischte Bot-Produktion:** Zentralen erzeugen nicht nur Scouts, sondern ein konfigurierbares Verhältnis aus **einfachen (Scout)** und **mittelschweren Bots (Hunter)** (auf *Schwer* optional geringer Elite-Anteil), z. B.:
  - *Leicht:* `85 % Scout / 15 % Hunter`
  - *Mittel:* `65 % Scout / 35 % Hunter`
  - *Schwer:* `50 % Scout / 40 % Hunter / 10 % Elite`
- **Konfigurierbare Spawn-Frequenz & Nachproduktion:** Sowohl über den **Schwierigkeitsgrad** als auch live im **`F2`-Dev-/Cheat-Menü** einstellbar (`spawnInterval`, `maxActivePerSpawner`, optional `unendliche Nachproduktion bis Zentrale zerstört`).
- **Live-Steuerung im Spiel (`F2`/Cheat):**
  - Button **„Neue Bots spawnen“**: löst sofort eine Welle an allen aktiven Zentralen aus.
  - Button/Regler **„Zentralen erhöhen“**: platziert zusätzliche Zentralen dynamisch im Labyrinth — **bevorzugt auf den anderen Etagen** (nicht auf der Etage, auf der sich der Spieler gerade befindet; bei 1-Etagen-Level außerhalb der Sichtweite mit großem Sicherheitsabstand).

---

## 8. Items, Zeit-Manipulation, Drohnen & Progression

- **Pflichtziel:** 8 Reaktorkerne (8-Segmente-Ring, verteilt über `E1–E3`).
- **Heilung & Schilde:** Medikits (Klein/Mittel/Groß), Schwacher Schild, Starker Schild, **3s-Phasenschild** (komplette Abprall-Immunität für Krisen).
- **Stiefel:** Feder-Stiefel (Wand-Sprung, kein Fallschaden), Anti-Schlamm-Stiefel, Turbo-Stiefel, Magnet-Stiefel.
- **Gadgets & Fallen:** Jetpack, Mega-Dynamit (3×3), Röntgen-Brille, Köder-Hologramm, Schleim-Falle, Schrumpf-Trank, **Druckmine & Fernzünder-Mine (C4)**.
- **2 Drohnen:** *Aufklärungs-Drohne* (deckt Flugbahn auf / freie Kamera-Erkundung) & *Ecken-Späher-Drohne* (scannt Bots hinter Ecken live auf Minimap).
- **3 Zeit-Items:**
  - *Time-Slow:* Blau-Shift, tiefer Ton, Welt auf 25 % Tempo (Schüsse fliegen langsam).
  - *Time-Stop:* Tiefblau, Welt auf 0 % Tempo (Schüsse schweben gefährlich in der Luft!).
  - *Zeitbeschleuniger:* Rot-Shift, weiter FOV, hoher Ton, Spieler extrem schnell (2–3s), Schussrate bleibt normal.
- **Geheime Wand-Verstecke:** Dauerhafte Skill-Upgrades hinter Panzer-Basalt mit großem Radar-Suchkreis.
- **5 Bonus-Relikte:** Bronze (+25 XP), Silber (+60 XP), Gold (+120 XP), Lila (+250 XP), Cyan (+500 XP).
- **5 Skill-Kategorien:** *Attack*, *Healing/Vitalität*, *Mobility*, *Tech/Schild*, *Radar/Schulter-Systeme*.

### 8.1 Vorrats-Kisten-Loot-System (Gewichtung & Qualität)
Wird eine Vorrats-Kiste (`TILE.CRATE`) mit der Laserkeule aufgebrochen, ploppt ein **sichtbares, leuchtendes 3D-Item** mit kleinem Hüpf-Bogen am Kistenplatz heraus und muss aktiv eingesammelt werden. Alle Gewichte liegen in `balanceConfig.js` (`CRATE_LOOT_CONFIG`) und sind live über `F2` einstellbar (Standard-Drop-Chance: **100 %**, konfigurierbar `70–100 %`):

1. **Item-Kategorie (Basis-Gewichte + dynamischer Bedarfs-Bonus):**
   - **Munition:** Basis **45 %** (`× 2,0`, wenn Munition `< 25 %`)
   - **Medikit (HP):** Basis **25 %** (`× 2,0`, wenn HP `< 35 %`)
   - **Schild:** Basis **15 %** (`× 1,5`, wenn Schild `= 0`)
   - **Bonus-Relikt / Spezial-Item** *(ab P4.3; davor Kombi-Pack Munition + Schild)*: Basis **15 %**
   - *Berechnung:* Jedes aktive Gewicht wird durch die Gesamtsumme aller Gewichte geteilt und deterministisch über den Level-Seed (`mulberry32`) gezogen.
2. **Qualitätsstufe / Seltenheit (zweiter Wurf, skaliert mit Welt, Level & Schwierigkeit):**
   - **Gewöhnlich (65 %):** Kleines Medikit (`+20 HP`), Standard-Munition, Bronze-Relikt (`+25 XP`)
   - **Selten (25 %):** Mittleres Medikit (`+45 HP`), großes Munitions-Pack, Schwacher Schild, Silber-Relikt (`+60 XP`)
   - **Episch (8 %):** Großes Medikit (`+80 HP`), Starker Schild, Gold-/Lila-Relikt (`+120/+250 XP`), steigt ca. `+1 %` pro Welt
   - **Legendär (2 %):** 3s-Phasenschild, Zeit-Item, Cyan-Relikt (`+500 XP`), steigt in späten Welten bis ~`6 %`
   - *Schwierigkeits-Einfluss:* Auf *Leicht* verschieben sich Munitions-/Qualitäts-Chancen leicht nach oben (`ammoBuffer: 1.35`), auf *Schwer* etwas knapper.

---

## 9. Radar, Statistik, Hybrid-Audio (MP3-Drop-In) & Treffer-Feedback

- **Minimap & Gesamtkarte (`Tab`):** Fog of War, gepunkteter Cyan-Pfad-Kompass (nur im erkundeten Bereich), Leiter-/Fallloch-/Schalter-Symbole, farbcodierte `E1–E3`-Tabs, anklickbare Etagen-Umschalter in der `Tab`-Übersichtskarte, akustische Bot-Pings, Item-Tracker-Ping.
- **Hybrid-Audio-Engine (`src/audio/audio.js`):**
  - Eingebaute **Bunker-Hall-Synthese** (`ConvolverNode` + `DynamicsCompressorNode` + `StereoPannerNode`, `0,45×`-Dämpfung über Etagen hinweg) für alle Spielereignisse inkl. Herzschlag (< 25 % HP) & dynamische Ambient-Musik.
  - **Null-Konfig MP3/OGG/WAV-Drop-In (`public/sounds/`):** Eigene lizenzfreie Samples (z. B. CC0 von *Kenney.nl*, *Pixabay*, *Mixkit*, *Freesound*, *OpenGameArt*) einfach als `<schluessel>.mp3` in `public/sounds/` ablegen und `start.bat` neu starten — automatische Erkennung durch Vite inkl. Stereo-Ortung, Etagen-Muffling & Hall.
  - **Komfort-Features für lange MP3s *(v2.0)*:**
    - **Auto-Trim am Anfang:** Überspringt beim Dekodieren automatisch stille Einleitungen (`abs(sample) > 0.02`) für 0 ms Verzögerung.
    - **Clip-Steuerung über `public/sounds/manifest.json`:** Optional pro Schlüssel `{ "file": "...", "start": 0.45, "duration": 0.25, "volume": 0.85, "loop": false }` — lange MP3s müssen nicht zwingend extern zugeschnitten werden.
    - **Voice-Limit fürs Schnellfeuer (MG):** Max. 4 parallele Stimmen (älteste wird sanft ausgeblendet), damit kein Soundbrei entsteht.
    - **Fallback-Kette:** Spezifischer Schlüssel → allgemeiner Fallback (z. B. `pickup_medkit` → `pickup_item`) → eingebaute Synthese.
  - **Dynamische Gefahren-Untergrundmusik (`threatLevel` `0.0 → 1.0`):** Berechnet laufend die Bedrohung aus Bots im eigenen Quadranten/Umkreis (`<= 16 m`, gleiche Etage), aktiven `HUNT`/Sichtkontakt-Bots, niedrigen HP und Flucht-Countdown — blendet stufenlos von tiefem Bunker-Ambient über Industrial-Bass/Percussion bis zu vollem Kampf-Puls/Synth-Arp hoch (und nach Gefahr in ~3 s weich zurück). Optional per MP3-Crossfade zwischen `ambient_music.mp3` und `combat_music.mp3`.
  - **Vollständiger Sound-Trigger-Katalog (40 Schlüssel — jeder mit prozeduralem Standard-Sound als Fallback):**
    - *Waffen & Kampf:* `club`, `pistol`, `mg`, `laser`, `railgun`, `ricochet`, `weapon_switch`, `empty_click`
    - *Umgebung & Zerstörung:* `brick_hit`, `brick_break`, `crate_break`, `window_break` (zersplitterndes Glas), `switch_activate` (Treppenschalter), `stair_move` (Ausfahren der 6 Stufen), `door_open`, `teleporter`
    - *Bewegung & Etagen:* `step_player`, `step_scout`, `step_hunter`, `step_elite`, `jump`, `ladder_step`, `fall_land`
    - *Bots & Zentralen:* `bot_alert`, `bot_hit`, `bot_destroy`, `spawner_spawn`, `spawner_destroy`
    - *Items & Pickups:* `pickup_core`, `pickup_item`, `pickup_medkit`, `pickup_ammo`, `pickup_shield`, `pickup_dispenser`, `pickup_relic`
    - *Level-Ablauf, Alarm & Musik:* `level_start`, `all_cores_collected` (alle 8 Kerne / Ausgang aktiv), `escape_alarm` (Flucht-Alarm-Loop), `countdown_tick` (letzte 10 s), `level_end` / `victory`, `player_hit`, `shield_hit`, `player_death`, `ambient_music` (ruhiger Loop), `combat_music` (Gefahren-Loop)
- **Treffer-Feedback:** Kräftiger roter Vollbild- & Kanten-Treffer-Flash (`0,52 s` mit nichtlinearer Kurve) + Screen-Shake.
- **Statistik-Seite:** Zählt Schüsse, Trefferquote, Kills nach Typ & Keule, Treffer, zerstörte Blöcke, Items, Spielzeit, Tode.

---

## 10. Entwicklermodus (`F2`), erweiterte Cheats & Hybrid-Editor

### 10.1 Entwicklermodus (`F2`) & Cheat-System *(v2.0 Upgrade)*
- **Linke Regler-Leiste (`F2`):** Live-Schieberegler für Bots, Spieler, Waffen, Wände, Vertikal-Physik, **Spawner-Frequenz, Bot-Typ-Mix & Zentralen-Anzahl**, Magnete, Zeit-Items, Audio, Countdown + exakte Munitions-Zahlenfelder + JSON-Export.
- **Live-Bot-Monitor:** Zeigt Status (`PATROL`, `HUNT`, `SEEK_ITEM`), HP und Sichtlinie pro Bot.
- **Reversibler Cheat-Modus (`Strg+Alt+C`):** Schaltet *Unverwundbar*, *Unendlich Munition* und *Alle Skills max* ein — und beim Ausschalten sauber zurück auf die echten Werte.
- **Neue Cheat- & Test-Werkzeuge *(v2.0)*:**
  1. **Sofort-Exit (`Strg+Alt+X` / Button):** Beendet das aktuelle Level sofort als bestanden (optional auch Button „Alle Kerne einsammeln“).
  2. **Durch Mauern laufen (`Noclip`):** Schaltet horizontale Wandkollision ab (Außenrand bleibt dicht), inkl. `Space`/`C`-Etagenwechsel.
  3. **Taktische Drohnen-Draufsicht (`V` / Toggle):** Kamera fährt 14–18 m über den Spieler, blendet die Decke der aktiven Etage aus, markiert den Spieler deutlich und erlaubt normales Weiterlaufen mit `WASD` von oben.
  4. **Spawner-Buttons:** *„Neue Bots an Zentralen spawnen“* und *„+ Zentrale auf anderer Etage hinzufügen“*.

### 10.2 Hybrid-Editor (2D + 3D)
1. **2D-Grundriss:** Etagen (`E1–E3`) mit eigener Größe, Linien- (`Shift`) & Rechteck-Tool, Pinsel `1–3`, `Strg+Z`, *„Basis generieren“*, *„+ Ebene hinzufügen“* (mit durchscheinender Nachbar-Etage), *„Auto-Befüllen“*.
2. **3D-Gesamtansicht:** Drehbare Vogelperspektive über alle Etagen.
3. **3D-Durchlauf:** Direkt durchlaufen und per Raycast-Mausklick Laserhöhen, Minen, Schalter, Fenster oder Blöcke exakt an Wänden setzen.
4. **Team-Austausch:** Export & Import als `.maze.json` (inkl. Autor, Name, Version).

---

## 11. Modulare Architektur (Isolierte Erweiterbarkeit)

Jedes Modul kapselt seinen Bereich mit `init()`, `update(dt, ctx)`, `exportState()` und `importState(s)` — Änderungen betreffen immer nur 1–3 gezielte Dateien:

1. `src/config/balanceConfig.js` — Alle Zahlen, Presets (Welt 1–10, Schwierigkeit, Grafik-Presets, `VERTICAL_CONFIG`, Spawner-Mix, `DEV_OVERRIDES`)
2. `src/config/weaponsRegistry.js` — Datengetriebene Waffendefinitionen
3. `src/world/mazeGenerator.js` — Seeded PRNG (`Mulberry32`), Räume, Etagen `E1–E3`, Fenster, Wand-Decals, Zonen, Verstecke
4. `src/world/worldRenderer.js` — Three.js-Szene, `16×16`-Chunked `InstancedMesh`, Grafik-Presets (`Niedrig`–`Ultra`), Decals, Lampen, Fenster + Glasscherben, Taktik-Draufsicht-Kamera
5. `src/gameplay/playerController.js` — Bewegung, Ducken, Sprung, Leitern, Falllöcher, Treppen, `Noclip`, Magnete, Schilde, Rucksack, XP/Skills
6. `src/gameplay/weapons.js` — Raycasts, Tracer, 3× Ricochet + Vorschau, Schalter-Treffer, Fenster-Bruch, Laserkeule, Schulter-Waffe
7. `src/gameplay/botManager.js` — 3 Bot-Typen, Anti-Stau-KI, gemischte Bot-Zentralen (≥ 2/Etage, Mindestabstand, Live-Nachspawn)
8. `src/gameplay/items.js` — 8 Kerne, 3D-BFS-Pfad-Kompass, Relikte, Zeit-Items, Minen, Drohnen, Stiefel, Fallen
9. `src/audio/audio.js` — Web Audio API Bunker-Hall-Synthese, dynamische Gefahren-Musik (`threatLevel`), Null-Konfig MP3/OGG/WAV-Drop-In (`public/sounds/`)
10. `src/ui/minimap.js` & `src/ui/ui.js` — HUD, 8er-Ring, Multi-Floor-Minimap, `Tab`-Umschalter, Grafik- & Schwierigkeits-Menüs, Statistik
11. `src/storage/saveManager.js` — `IndexedDB` Save/Resume & Highscores
12. `src/tools/devMode.js` — `F2`-Regler-Leiste, Bot-Monitor, Cheats (`Strg+Alt+C`, Exit, `Noclip`, Draufsicht, Spawner-Buttons), JSON-Export
13. `src/tools/editor.js` — Hybrid 2D/3D Editor & `.maze.json` Export/Import

---

## 12. Aktueller Stand & Weiterer Ausbauplan (Etappen)

Fortschritt, Unit-Tests, Builds und Browser-Abnahmen werden laufend in `BUILD_STATUS.md` dokumentiert.

| Etappe | Umfang | Status |
| :--- | :--- | :--- |
| **P1–P3.2** | Grundgerüst, Waffen/Ricochet, 3 Bot-Typen, Stereo-Bunker-Audio + MP3-Loader, 8-Kern-Loop, `F2`-Dev-Mode, `Install.bat` & `start.bat` | **Abgeschlossen** |
| **P4.1** | 3D-Etagen (`E1–E3`), Leitern, Falllöcher, Schalter-Podeste + 6-Stufen-Treppen, 3D-BFS-Pfad-Kompass, Multi-Floor-Minimap/`Tab`-Tabs, Etagen-Audio, starker roter Treffer-Flash | **Abgeschlossen** |
| **P4.1b (Paket A)** | **Spawner-Upgrade** (Frequenz, Scout+Hunter-Mix, ≥ 2/Etage, Mindestabstand, Nachspawn-/Anzahl-Buttons) + **Cheat-Upgrades** (Sofort-Exit, `Noclip`, Taktik-Draufsicht `V`) + **Sichtbare Kisten-Loot-Drops** (`CRATE_LOOT_CONFIG`) + **Audio v2.0** (Auto-Trim, `manifest.json`-Ausschnitte, MG-Voice-Limit, 40 Sound-Trigger mit Standard-Synthese-Fallbacks inkl. `stair_move`, `window_break`, `level_start`, `all_cores_collected`, `escape_alarm`, `level_end` + **dynamische Gefahren-Untergrundmusik** mit `ambient_music`/`combat_music`-Crossfade) | **Nächster Schritt (S–M)** |
| **P4.1c (Paket B)** | **Grafik-Presets** (`Niedrig`/`Standard`/`Hoch`/`Ultra` inkl. PBR/Lichter/Schatten/Bloom) + **Atmosphäre** (Wand-Decals-Atlas, flackernde Lampen, Fenster `TILE.WINDOW` inkl. Glasscherben-Partikelpool) | **Geplant (M)** |
| **P4.2** | Fallen (Timing-Laser, Fallgitter, Minen), Magnet-Cluster, Boden-Zonen (Schlamm, Pfeile, Eis, Säure, Alarm, Ladepad), 3 Zeit-Items & 3s-Phasenschild | **Geplant (M–L)** |
| **P4.3** | Railgun, 2 Drohnen (Aufklärung & Ecken-Späher), Schulter-Slots (Auto-Turret & Scanner), Rucksack, Stiefel, Bonus-Relikte, XP & 5 Skill-Bäume | **Geplant (M–L)** |
| **P5** | `IndexedDB` Save/Resume mitten im Level, 10 Kampagnen-Welten, Statistik-Seite, Highscores & Hybrid-2D/3D-Editor (`.maze.json`) | **Geplant (L)** |

---

## Anhang A — Vollständige Sound-Dateiliste (`public/sounds/`)

Alle eigenen Sounddateien werden direkt im Ordner **`public/sounds/`** abgelegt (unterstützt werden **`.mp3`**, **`.ogg`** und **`.wav`**). Nach dem Ablegen einfach `start.bat` neu starten — das Spiel erkennt alle Dateien automatisch. Fehlt eine Datei, übernimmt nahtlos der eingebaute Standard-Sound.

*Tipp für lange MP3s:* Ab **Audio v2.0 (`P4.1b`)** werden stille Einleitungen automatisch übersprungen, und über `public/sounds/manifest.json` lässt sich pro Sound ein Ausschnitt (`start`, `duration`, `volume`, `loop`) festlegen.

### Waffen & Kampf
| Dateiname (in `public/sounds/`) | Sound / Auslöser im Spiel | Hinweis |
| :--- | :--- | :--- |
| `club.mp3` | Laserkeule — Nahkampf-Schwung / Schlag | Kurz (~0,2–0,4 s) |
| `pistol.mp3` | Pistole — Einzelschuss | Knackig (~0,2–0,4 s) |
| `mg.mp3` | Maschinengewehr — einzelner Schuss (wird bei Dauerfeuer schnell hintereinander mit leichter Pitch-Variation gespielt) | **Einzelschuss**, kurz (~0,15–0,3 s) |
| `laser.mp3` | Laser-Waffe — Energie-Impuls / Strahl | Kurz bis mittel (~0,2–0,5 s) |
| `railgun.mp3` | Railgun — schwerer Durchschlag-Schuss | Kräftig (~0,5–1,0 s) |
| `ricochet.mp3` | Querschläger — Kugel prallt an Stahlbeton ab | Metallisches Zischen (~0,2–0,4 s) |
| `weapon_switch.mp3` | Waffenwechsel (`1–5` / Mausrad) | Trockener Klick (~0,1–0,2 s) |
| `empty_click.mp3` | Abdrücken bei leerem Magazin | Kurzer Klick (~0,1 s) |

### Umgebung, Wände, Fenster & Schalter
| Dateiname (in `public/sounds/`) | Sound / Auslöser im Spiel | Hinweis |
| :--- | :--- | :--- |
| `brick_hit.mp3` | Treffer auf zerstörbare Wand (Sandstein, Ziegel, Basalt) | Dumpfer Einschlag (~0,15–0,3 s) |
| `brick_break.mp3` | Wand bricht zusammen & zerfällt in Würfel | Krachen / Einsturz (~0,4–0,8 s) |
| `crate_break.mp3` | Vorrats-Kiste wird mit Laserkeule zerschlagen | Holz-/Kistenbruch (Fallback: `brick_break`) |
| `window_break.mp3` | Fenster (`TILE.WINDOW`) wird zerschossen & zersplittert in Glasscherben | Klirren / Splittern (~0,4–0,8 s) |
| `switch_activate.mp3` | Schalter-Podest wird per `E` oder Schuss aktiviert | Schalt-Klick / Bestätigung (~0,2–0,4 s) |
| `stair_move.mp3` | 6-Stufen-Treppe fährt mechanisch aus dem Boden hoch | Hydraulik / Einrasten (~0,5–1,0 s) |
| `door_open.mp3` | Schlüssel-Tür oder Fallgitter öffnet/schließt sich | Schweres Metall-Tor (~0,4–0,8 s) |
| `teleporter.mp3` | Sprung durch ein Teleporter-Paar | Sci-Fi-Warp (~0,4–0,8 s) |

### Bewegung & Etagen
| Dateiname (in `public/sounds/`) | Sound / Auslöser im Spiel | Hinweis |
| :--- | :--- | :--- |
| `step_player.mp3` | Einzelner Schritt des Spielers auf Bunker-Boden | Sehr kurz (~0,1–0,2 s) |
| `step_scout.mp3` | Schneller, heller Schritt eines Scout-Bots (Stereo-Ortung) | Sehr kurz (~0,1–0,2 s) |
| `step_hunter.mp3` | Mittlerer Metall-Schritt eines Hunter-Bots (Stereo-Ortung) | Sehr kurz (~0,1–0,2 s) |
| `step_elite.mp3` | Schweres Stampfen eines Elite-Bots (Stereo-Ortung) | Kurz, bassig (~0,15–0,3 s) |
| `jump.mp3` | Absprung des Spielers (`Space`) | Kurz (~0,15–0,25 s) |
| `ladder_step.mp3` | Sprosse beim Leiter-Klettern zwischen `E1–E3` | Metall-Klack (~0,1–0,2 s) |
| `fall_land.mp3` | Harter Aufprall nach Sturz durch ein Fallloch | Dumpfer Aufschlag (~0,2–0,5 s) |

### Bots & Bot-Zentralen
| Dateiname (in `public/sounds/`) | Sound / Auslöser im Spiel | Hinweis |
| :--- | :--- | :--- |
| `bot_alert.mp3` | Ziel-Warnung kurz vor dem ersten Schuss eines Bots | Kurzer Lade-Piep (~0,2–0,4 s) |
| `bot_hit.mp3` | Treffer auf einen Bot (Rüstung / Funken) | Metall-Treffer (~0,15–0,25 s) |
| `bot_destroy.mp3` | Bot explodiert / wird zerstört | Kräftige Explosion (~0,6–1,5 s) |
| `spawner_spawn.mp3` | Bot-Zentrale produziert einen neuen Bot (Stereo-Ortung) | Teleporter-/Fabrik-Ton (~0,4–0,8 s) |
| `spawner_destroy.mp3` | Bot-Zentrale wird komplett zerstört | Große Explosion (Fallback: `bot_destroy`) |

### Items & Pickups
| Dateiname (in `public/sounds/`) | Sound / Auslöser im Spiel | Hinweis |
| :--- | :--- | :--- |
| `pickup_core.mp3` | Reaktorkern eingesammelt (1–7) | Positiver Sci-Fi-Chime (~0,4–0,8 s) |
| `pickup_item.mp3` | Allgemeiner Item-Pickup (auch Fallback für spezifische Pickups) | Kurz (~0,2–0,4 s) |
| `pickup_medkit.mp3` | Medikit / Heilung aufgenommen | Heil-Ton (Fallback: `pickup_item`) |
| `pickup_ammo.mp3` | Munition aufgenommen | Nachlade-Klick (Fallback: `pickup_item`) |
| `pickup_shield.mp3` | Schild oder 3s-Phasenschild aufgenommen | Energie-Aufladung (Fallback: `pickup_item`) |
| `pickup_dispenser.mp3` | Munitions-Dispenser genutzt | Mechanische Ausgabe (Fallback: `pickup_ammo`) |
| `pickup_relic.mp3` | Bonus-Relikt (Bronze bis Cyan) gefunden | Belohnungs-Ton (Fallback: `pickup_core`) |

### Level-Ablauf, Alarm, Schaden & Musik
| Dateiname (in `public/sounds/`) | Sound / Auslöser im Spiel | Hinweis |
| :--- | :--- | :--- |
| `level_start.mp3` | Startsound beim Betreten eines Levels | Einschalt-/Start-Signal (~0,5–1,5 s) |
| `all_cores_collected.mp3` | Alle 8 Reaktorkerne gesammelt — Ausgang aktiviert sich! | Markante Fanfare / Durchsage (~1–2 s) |
| `escape_alarm.mp3` | Alarmsound während der Flucht zum Ausgang | **Loop-fähig** (Sirene / Bunker-Alarm) |
| `countdown_tick.mp3` | Dringlicher Takt-Tick in den letzten 10 Sekunden | Sehr kurz (~0,1 s) |
| `level_end.mp3` *(oder `victory.mp3`)* | Endsound — Level erfolgreich abgeschlossen! | Sieges-Jingle (~1–3 s) |
| `player_hit.mp3` | Spieler erleidet HP-Schaden | Dumpfer Treffer (~0,2–0,4 s) |
| `shield_hit.mp3` | Aktiver Schild fängt Treffer ab | Energie-Abpraller (Fallback: `player_hit`) |
| `player_death.mp3` | Spieler stirbt oder Flucht-Countdown läuft ab (Explosion) | Dramatischer Abbruch (~1–2,5 s) |
| `ambient_music.mp3` | Ruhige Untergrund-Hintergrundmusik (geringe Gefahr) | **Loop-fähig** (optional, ersetzt Synth-Ambient) |
| `combat_music.mp3` | Dramatische Kampf-Musik bei vielen Bots im Quadranten / Flucht | **Loop-fähig** (Crossfade mit `ambient_music`) |

