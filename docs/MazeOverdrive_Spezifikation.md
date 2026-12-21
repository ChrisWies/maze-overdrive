# MazeOverdrive — Vollständige Spiel- & Technik-Spezifikation (v2.1)

**Projekt-Typ:** Modularer 3D-Voxel-Labyrinth-Shooter (Browser / WebGL)  
**Technologie-Stack:** Vite + Vanilla JavaScript (ES-Module) + Three.js + Web Audio API + IndexedDB  
**Ziel-Hardware:** Läuft flüssig (60 FPS) auf Standard-Notebooks (z. B. Intel i7 + Onboard-Grafik) durch `InstancedMesh` + `16×16`-Chunking **und** skaliert per Grafik-Preset (`Hoch` / `Ultra`) auf Gaming-PCs  
**Windows-Setup:** 1-Klick-Installation via `Install.bat` (lädt portables Node.js LTS ohne Python & ohne Admin-Rechte in `.node\`) + `start.bat`  
**Repository:** `ChrisWies/maze-overdrive`

---

## 1. Spielkonzept & Kern-Loop

Der Spieler startet in einem prozedural erzeugten (oder selbst gebauten) 3D-Voxel-Labyrinth mit begrenzter Munition, Laserkeule und Start-Pistole.

1. **Erkunden & Überleben:** Gänge, Hallen, Etagen (`E1–En`, die Etagenzahl wächst mit den Welten), Fallen und geheime Wand-Verstecke durchsuchen, während Bots unterschiedlicher Intelligenz patrouillieren, aus Bot-Zentralen nachrücken und um Items konkurrieren.
2. **8 Reaktorkerne sammeln:** Ein 8-Segmente-Ring im HUD zeigt den Fortschritt. Ein **3D-BFS-Pfad-Kompass** (mit Etagen-Anzeige `▲` / `▼` und gepunkteten Pfadkrümeln im erkundeten Bereich der Minimap) weist den kürzesten begehbaren Weg zum nächsten Kern.
3. **Flucht-Countdown (Finale):** Sobald Kern #8 eingesammelt ist, aktiviert sich der Ausgang auf der obersten Etage (auf Karte + Radar markiert). Alle überlebenden Bots schalten in den Jagd-Modus, und ein Countdown (`+10 s` je Etagendifferenz) startet. Der Spieler muss das Labyrinth verlassen, bevor es explodiert.
4. **XP & Charakter-Entwicklung:** Besiegte Bots, zerstörte Spawner-Zentralen und optionale Bonus-Relikte geben Erfahrungspunkte (XP), multipliziert mit der gewählten Spielgeschwindigkeit. Zwischen den Leveln werden Skillpunkte verteilt (Skill-Menü ab Etappe P4.3).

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
- **Welt 1 (Trainings-Sektor):** Start `20×20` (+5 je Level bis `65×65`), **1 Etage**; einfache Gänge & Hallen, fairer Einstieg (L1: 3 Scouts + 1 Hunter). Basis-KI (Abschnitt 7.2), keine Hunde, keine Spinnen.
- **Welt 2–3 (Industrie-Komplex):** Start `25×25` (+5 je Level) mit Timing-Lasern, Fallgittern, ersten Magnet-Steinen. **Roboterhunde ab Welt 2**, **Spinnen und verbesserte Bot-KI ab Welt 3** (Abschnitt 7.4–7.6).
- **Welt 4–6 (Tiefbunker):** Start `30–35` (+5 je Level) mit aktiven Bot-Zentralen, Säure-Gittern, Minen und vielen Hunter/Elite-Bots.
- **Welt 7–10 (Overdrive-Zitadelle):** Start `35–45` (+5 je Level bis `90×90`), dichte Magnet-Cluster, viele Elite-Bots, knappes Munitions-Budget, hohe XP.
- **Etagenzahl:** Siehe Abschnitt 3.1 (Etagen-Wachstum) — sie hängt nicht mehr fest an der Welt, sondern an der einstellbaren Regel `floorGrowthEvery`.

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
- **Etagen-Wachstum (`FLOOR_GROWTH` in `balanceConfig.js`, live in `F2` einstellbar):** Das Spiel beginnt mit **1 Etage**. Alle `floorGrowthEvery` Welten (Standard `2`) kommt **eine weitere Etage** hinzu, bis zum Maximum `maxFloors` (Standard `6`). Formel: `floors(welt) = min(maxFloors, 1 + floor((welt − 1) / floorGrowthEvery))`. Beispiel bei Standard: Welt 1–2 = 1 Etage, Welt 3–4 = 2, Welt 5–6 = 3, Welt 7–8 = 4, Welt 9–10 = 5. Kein Endlos-Modus: Das Spiel endet nach Welt 10.

### 3.2 Farborientierung in 3D
- **Etage 1 (`E1`):** Kühles Stahl-Blaugrau
- **Etage 2 (`E2`):** Warmes Sand-/Bronze-Ocker
- **Etage 3 (`E3`):** Dunkles Schiefer-/Violett-Grau
- **Etage 4–6 (`E4`–`E6`):** Moos-Grün (`E4`), Rost-Rot (`E5`), Petrol-Türkis (`E6`) — die Palette `FLOOR_COLORS` ist erweiterbar.
- Die Minimap-Tabs und die anklickbaren Umschalter der `Tab`-Übersichtskarte (`E1` … `En`) tragen exakt dieselbe Farbe wie der jeweilige Etagen-Boden.

### 3.3 Etagen-Verbindungen & Mechaniken
- **Leitern:** Schadensfreies Hoch- und Runterklettern (`E1 ↔ E2 ↔ E3`, Status `KLETTERT`).
- **Falllöcher:** Schneller Abstieg nach unten mit Fallschaden (Standard `14`, außer mit *Feder-Stiefeln* oder *Jetpack*). Bots meiden Falllöcher automatisch.
- **Schalter-Podeste mit 6-Stufen-Treppen:** Schalter (`E` oder Anschießen aus der Ferne / per Querschläger) öffnet die Bodenluke und fährt eine statische, begehbare 6-Stufen-Treppe (hoch & runter) ein.
- **Schlüssel-Türen:** Verschlossene Durchgänge zu höheren Etagen oder Waffenkammern.
- **Teleporter-Paare (ab 3 Etagen):** Farb- und Zahlencodiert (z. B. `Blau-1 ↔ Blau-1`), bleiben nach Entdeckung fix auf der Karte.
- **Teleporter-Aufzug (`elevatorPad`, ab 4 Etagen, `elevatorMinFloors` einstellbar):** Ein Bodenfeld mit **Pfeilen**: `▲` = 1 Etage hoch, `▲▲` = 2 Etagen hoch, `▲▲▲` = 3 Etagen hoch (analog `▼` nach unten). Die Zielfahrt **zirkuliert**: `zielEtage = ((aktuelleEtage + n − 1) mod Etagenzahl) + 1`. Auf jeder Etage steht ein Pad an derselben Zelle (reservierter Schacht, seed-deterministisch); bei sehr großen Levels gibt es **2 Aufzüge mit Mindestabstand**. Nach der Nutzung sind Start- **und** Zielpad für `elevatorCooldown` (Standard `4 s`) gesperrt (Anzeige als „geschlossene Tür“), danach 0,5 s Schutz vor Schaden beim Ankommen und kurzer Fade statt hartem Schnitt. **Bots nutzen den Aufzug nicht** (bewusst einfach gehalten); der Generator garantiert, dass die Zielzelle frei ist (keine Wand/Kiste/Zentrale). Minimap-Symbol mit Pfeilanzahl und Zielfarbe; Sounds `elevator_use`, `elevator_cooldown`.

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
| **Vorrats-Kiste** | 30 HP (Spezial) | **Ausschließlich** mit der **Laserkeule** aufschlagbar (spart Munition); lässt immer ein sichtbares 3D-Item fallen (Abschnitt 8.1). |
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

### 7.4 Bot-KI v2 — Ausweichen, Deckung & Flucht *(ab Welt 3)*
Welt 1–2 behalten die Basis-KI (Abschnitt 7.2). **Ab Welt 3** (`UNLOCK_SCHEDULE`) gilt zusätzlich; alle Werte stehen in `BOT_AI_CONFIG` und sind live in `F2` einstellbar (`strafeSpeed`, `strafeInterval`, `duckTime`, `popTime`, `fleeBelow`, `returnAbove`, `regenPerSec`, `fleeMaxTime`):

| Typ | Verhalten |
| :--- | :--- |
| **Scout (Stufe 1)** | Unverändert: läuft direkt auf den Spieler zu und schießt. |
| **Hunter (Stufe 2)** | **Strafet seitlich** (Ausweichen links/rechts), während er schießt; Richtungswechsel nach Zufallszeit `0,6–1,4 s`. Behält 3er-Salven. Die Zielzelle wird vorab geprüft (frei, keine Wand, kein Fallloch); bei Blockade wird der Schritt abgebrochen. |
| **Elite (Stufe 3)** | Zustandsautomat `ATTACK → STRAFE → DUCK → POP`: Bewegt sich seitlich (liefert ein bewegtes Ziel) und nutzt Deckung (Podest/Halbwand): **duckt sich ca. 1 s** (kleinere Hitbox, bleibt aber treffbar), taucht auf, schießt und geht wieder runter. **Unter `40 %` HP flieht** er (immer, zur erreichbaren Zelle mit größter Distanz ohne Sichtlinie) und **regeneriert `5 % HP/s`**; **über `60 %`** greift er wieder an (Hysterese gegen Flackern). |
- **Sicherungen gegen Bugs:** Flucht endet spätestens nach `fleeMaxTime` (Standard `8 s`), auch bei zu wenig HP; in Sackgassen wehrt sich der Elite aus der Deckung; Duck/Pop haben Timer + Notausstieg; die Seitwärtsbewegung kennt den Anti-Stau-Mechanismus (Abschnitt 7.2).
- **Architektur:** Alle Bot-Typen erben von einer Basisklasse in `botManager.js` mit Hooks (`onSpot`, `onHit`, `onDeath`, `move`); Verhalten ist als kleine Zustandsautomaten umgesetzt.

### 7.5 Roboterhunde & Hunde-Zwinger *(ab Welt 2)*
Kleine Klotz-Roboter (`dog`-Familie), die sich in der Bot-Logik wie Bots verhalten (BFS, Kollision, Pools). Sterben durch **alle Waffen** (auch die Keule). Startwerte (Vorschlag, alles in `DOG_CONFIG` + `F2` einstellbar):

| Typ | Verhalten | Startwerte |
| :--- | :--- | :--- |
| **Alarmhund (`alertDog`)** | Bellt bei Entdeckung; alle Bots im Umkreis von **`20 m`** (`alarmRadius`) erhalten sofort die Spielerposition und laufen hin. Schwach und flink, leicht auszuschalten. | HP 20, Tempo 1,3×, Alarmdauer 8 s |
| **Beißhund (`biteDog`)** | Läuft zum Spieler und beißt mit kleinem Schaden. | HP 35, Tempo 1,2×, Schaden 4 pro 0,8 s |
| **Sprenghund (`bombDog`)** | Läuft zum Spieler und **explodiert** bei Nähe oder Tod (Radial-Schaden mit Falloff). | HP 25, Radius 2,5 m, Schaden 30 |
- **Hunde-Zwinger (`dogKennel`, HP 60):** Kleine zerstörbare Spawner mit eigenem Limit und Intervall (nutzen das Spawner-System aus 7.3).
- **Elite-Zucht:** Ein Elite erzeugt alle `breedInterval` Sekunden `1–2` Hunde (`breedMaxAlive` begrenzt die Anzahl), bevorzugt Beißhunde (konfigurierbarer Typ-Mix), die dann durchs Labyrinth laufen.
- Einstellbar in `F2`: HP, Tempo, Schaden, Sichtweite, Alarmdauer/-radius, Explosionsradius, Beißrate, Zuchtintervall/-maximum, Typ-Mix, Zwinger-Anzahl; plus Button „Hund spawnen“.

### 7.6 Spinnen & Spinnennetze *(ab Welt 3, nur auf der eigenen Etage)*
- **Spinnennetze (`webNest`):** Flache Wand-Decals im Decal-Atlas (0 extra Draw Calls); aus ihnen krabbeln zufällig Spinnen (Intervall/Limit in `SPIDER_CONFIG`). Spinnen bleiben auf ihrer Etage.
- **Wandläufer (vereinfacht):** Spinnen laufen entlang der Wand auf einem Wandstreifen (Zellkante) mit zufälliger Höhe — keine freie 3D-Kletter-Wegfindung.
- **Netzspinne (`webSpider`):** Schießt ein Netz ins Gesicht: Sicht für `3–4 s` beeinträchtigt (UI-Overlay) und **Schießen gesperrt**; auf die **Keule** kann trotzdem umgeschaltet werden, und mit Keulenschlägen (Standard 3) wird das Netz schneller entfernt. Die Spinne selbst stirbt durch jeden Schuss.
- **Säurespinne (`acidSpider`):** Explodiert beim Abschuss und hinterlässt eine kleine Säurelache (nutzt die `acid`-Zone: Standard `3 Schaden/s` für `5 s`).
- Einstellbar in `F2`: Netzdauer, Netz-Cooldown, Reinigungsschläge, Nester pro Etage, Spawn-Intervall, Säuredauer, Säureschaden, HP/Tempo; plus Button „Spinne spawnen“.
- **Nicht umgesetzt (bewusst gestrichen):** Decken-Spinnen.

### 7.7 Weitere Gegner *(Etappe P4.3; Freischaltung per `UNLOCK_SCHEDULE`, Vorschlag: Welt 4/5/6)*
- **Scanner-Drohne (`spotterDrone`):** Fliegt auf Kopfhöhe, patrouilliert ruhig und projiziert einen sichtbaren Lichtkegel (Glow-Pool; Treffer = Winkel-/Distanz-/Sichtlinien-Test, kein echtes Licht). Trifft der Kegel den Spieler: Alarm (`threatLevel = 1.0`, lockt nahe Bots an) und/oder kurze **weiche Weißblende** (`~1,5 s`, kein Stroboskop).
- **Schildkröte (`aegisWalker`):** Langsamer Bot mit abgeschrägtem Frontschild; Schüsse prallen wie an Stahlbeton ab (nutzt die vorhandene 3×-Ricochet-Logik). Besiegbar über Bandenschüsse von hinten oder mit Durchschlag (Railgun/Piercing).
- **Magnet-Zecke (`leechBot`):** Kleine flache Bodeneinheit, heftet sich an den Spieler, kaum Schaden; solange sie dranhängt, kehrt sie Magnet-Stiefel um oder saugt langsam Ladefeld-Energie/Munition ab. Mit der **Keule** immer abschüttelbar (auch bei Netz-Waffensperre).
- Alle drei erben von der Bot-Basisklasse (7.4).

---

## 8. Items, Zeit-Manipulation, Drohnen & Progression

- **Pflichtziel:** 8 Reaktorkerne (8-Segmente-Ring, verteilt über alle Etagen `E1–En`).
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
- **5 Skill-Kategorien:** *Attack*, *Healing/Vitalität*, *Mobility*, *Tech/Schild*, *Radar/Schulter-Systeme* (Railgun, Drohnen und Schulter-Slots sind Freischaltungen, keine eigenen Bäume). **Skillpunkte** werden während des Spiels gesammelt (XP, Relikte) und **nach jedem Level in einem Skill-Menü** (im Sieg-Bildschirm) verteilt — Etappe P4.3 (Punktformel, Respec und Speicherung noch festzulegen).

### 8.1 Vorrats-Kisten-Loot-System (Gewichtung & Qualität)
Vorrats-Kisten lassen sich **nur mit der Laserkeule** aufbrechen. (Der bisherige Code gibt beim Zerschlagen sofort Munition ins Inventar — das wird durch den sichtbaren Drop ersetzt.) Beim Aufbrechen ploppt ein **sichtbares, leuchtendes 3D-Item** mit kleinem Hüpf-Bogen am Kistenplatz heraus und muss aktiv eingesammelt werden. Alle Gewichte liegen in `balanceConfig.js` (`CRATE_LOOT_CONFIG`) und sind live über `F2` einstellbar (Standard-Drop-Chance: **100 %**, konfigurierbar `70–100 %`):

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

### 8.2 Reaktorkern-Verteilung (`CORE_PLACEMENT`) *(Bugfix P4.1a)*
Beobachtung: Kerne liegen zu oft in den äußeren Ecken. Neue Regeln (Werte in `balanceConfig.js`, Vorschläge zum Feintuning):
- Das Level wird in **Zonen** (Etage × Quadrant) aufgeteilt, pro Zone max. 1–2 Kerne (`zoneGrid`).
- `maxEdgeCores` (Standard `2` von 8) begrenzt Kerne am Randbereich; `minCoreDist` zwischen Kernen und zum Spawn.
- Kandidaten auch in Hallen, Mittelbereichen und Seitenräumen; seed-deterministisch (`mulberry32`); nach der Platzierung Erreichbarkeits-Check (3D-BFS) und `invalidateCompassCache()`.

---

## 9. Radar, Statistik, Hybrid-Audio (MP3-Drop-In) & Treffer-Feedback

- **Minimap & Gesamtkarte (`Tab`):** Fog of War, gepunkteter Cyan-Pfad-Kompass (nur im erkundeten Bereich), Leiter-/Fallloch-/Schalter-Symbole, farbcodierte `E1–En`-Tabs, anklickbare Etagen-Umschalter in der `Tab`-Übersichtskarte, akustische Bot-Pings, Item-Tracker-Ping. **3D-Etagenkarte *(P4.4)*:** Drehbarer Etagenstapel als einfaches Drahtgitter (nur erkundete Zellen, Verbindungen wie Leitern/Löcher/Teleporter und Spielermarker) — reine Anzeige ohne Gameplay-Einfluss.
- **Hybrid-Audio-Engine (`src/audio/audio.js`):**
  - Eingebaute **Bunker-Hall-Synthese** (`ConvolverNode` + `DynamicsCompressorNode` + `StereoPannerNode`, `0,45×`-Dämpfung über Etagen hinweg) für alle Spielereignisse inkl. Herzschlag (< 25 % HP) & dynamische Ambient-Musik.
  - **Null-Konfig MP3/OGG/WAV-Drop-In (`public/sounds/`):** Eigene lizenzfreie Samples (z. B. CC0 von *Kenney.nl*, *Pixabay*, *Mixkit*, *Freesound*, *OpenGameArt*) einfach als `<schluessel>.mp3` in `public/sounds/` ablegen und `start.bat` neu starten — automatische Erkennung durch Vite inkl. Stereo-Ortung, Etagen-Muffling & Hall.
  - **Komfort-Features für lange MP3s *(v2.0)*:**
    - **Auto-Trim am Anfang:** Überspringt beim Dekodieren automatisch stille Einleitungen (`abs(sample) > 0.02`) für 0 ms Verzögerung.
    - **Clip-Steuerung über `public/sounds/manifest.json`:** Optional pro Schlüssel `{ "file": "...", "start": 0.45, "duration": 0.25, "volume": 0.85, "loop": false }` — lange MP3s müssen nicht zwingend extern zugeschnitten werden.
    - **Voice-Limit fürs Schnellfeuer (MG):** Max. 4 parallele Stimmen (älteste wird sanft ausgeblendet), damit kein Soundbrei entsteht.
    - **Fallback-Kette:** Spezifischer Schlüssel → allgemeiner Fallback (z. B. `pickup_medkit` → `pickup_item`) → eingebaute Synthese.
  - **Dynamische Gefahren-Untergrundmusik (`threatLevel` `0.0 → 1.0`):** Berechnet laufend die Bedrohung aus Bots im eigenen Quadranten/Umkreis (`<= 16 m`, gleiche Etage), aktiven `HUNT`/Sichtkontakt-Bots, niedrigen HP und Flucht-Countdown — blendet stufenlos von tiefem Bunker-Ambient über Industrial-Bass/Percussion bis zu vollem Kampf-Puls/Synth-Arp hoch (und nach Gefahr in ~3 s weich zurück). Optional per MP3-Crossfade zwischen `ambient_music.mp3` und `combat_music.mp3`.
  - **Laden, Musik & Lautstärke *(Audio v2.1)*:**
    - **Vor dem Spielstart** werden alle Sounddateien aus `public/sounds/` geladen (Ladebalken im Startmenü); fehlt eine Datei, greift die Fallback-Kette (spezifisch → allgemein → eingebaute Synthese), das Spiel startet immer.
    - **Nachladbar:** Button „Sounds neu laden“ im Startmenü und in `F2` (im Dev-Server erkennt Vite neue Dateien; in einem fertigen Build läuft es über `manifest.json`).
    - **Musik:** `menu_music` (Startmenü), `ambient_music` (im Spiel) mit Crossfade zu `combat_music`; **Sieg** (`victory`) und **Niederlage** getrennt: `defeat_death` (Spieler stirbt) und `defeat_timeout` (Countdown abgelaufen, davor `bunker_explosion`).
    - **Lautstärke-Regler** für *Musik*, *Effekte* und *Gesamt* im **Startmenü**, im **Pause-Menü** und im **`F2`-Bereich „Audio“** (gemeinsame gespeicherte Werte in `localStorage`); `N` bleibt als Stumm-Taste.
    - Alle Aktionen (auch Hunde, Spinnen, Drohnen, Aufzug) haben eigene Schlüssel; ohne Datei wird automatisch der Standard-Sound erzeugt.
  - **Vollständiger Sound-Trigger-Katalog (78 Schlüssel — jeder mit prozeduralem Standard-Sound als Fallback; die ursprünglichen 45 sind unten aufgeführt, die neuen 33 stehen in Anhang A):**
    - *Waffen & Kampf:* `club`, `pistol`, `mg`, `laser`, `railgun`, `ricochet`, `weapon_switch`, `empty_click`
    - *Umgebung & Zerstörung:* `brick_hit`, `brick_break`, `crate_break`, `window_break` (zersplitterndes Glas), `switch_activate` (Treppenschalter), `stair_move` (Ausfahren der 6 Stufen), `door_open`, `teleporter`
    - *Bewegung & Etagen:* `step_player`, `step_scout`, `step_hunter`, `step_elite`, `jump`, `ladder_step`, `fall_land`
    - *Bots & Zentralen:* `bot_alert`, `bot_hit`, `bot_destroy`, `spawner_spawn`, `spawner_destroy`
    - *Items & Pickups:* `pickup_core`, `pickup_item`, `pickup_medkit`, `pickup_ammo`, `pickup_shield`, `pickup_dispenser`, `pickup_relic`
    - *Level-Ablauf, Alarm & Musik:* `level_start`, `all_cores_collected` (alle 8 Kerne / Ausgang aktiv), `escape_alarm` (Flucht-Alarm-Loop), `countdown_tick` (letzte 10 s), `level_end` / `victory`, `player_hit`, `shield_hit`, `player_death`, `ambient_music` (ruhiger Loop), `combat_music` (Gefahren-Loop)
     - *Neu (33):* `menu_music`, `defeat_death`, `defeat_timeout`, `bunker_explosion`; Hunde `dog_bark`, `dog_bite`, `dog_explode`, `dog_step`, `dog_die`, `kennel_spawn`, `kennel_destroy`, `elite_breed`; Spinnen `spider_step`, `web_shoot`, `web_hit`, `web_clear`, `spider_die`, `acid_burst`, `nest_spawn`; Elite-KI `elite_duck`, `elite_pop`, `elite_flee`, `elite_regen`; Aufzug `elevator_use`, `elevator_cooldown`; weitere Gegner `drone_hover`, `drone_alarm`, `drone_flash`, `aegis_step`, `aegis_deflect`, `leech_attach`, `leech_detach`, `leech_step`
- **Treffer-Feedback:** Kräftiger roter Vollbild- & Kanten-Treffer-Flash (`0,52 s` mit nichtlinearer Kurve) + Screen-Shake.
- **Statistik-Seite:** Zählt Schüsse, Trefferquote, Kills nach Typ & Keule, Treffer, zerstörte Blöcke, Items, Spielzeit, Tode.

---

## 10. Entwicklermodus (`F2`), erweiterte Cheats & Hybrid-Editor

### 10.1 Entwicklermodus (`F2`) & Cheat-System *(v2.0 Upgrade)*
- **Linke Regler-Leiste (`F2`) als Akkordeon:** Damit die Liste nicht endlos wird, sind alle Bereiche **auf- und zuklappbar** (Standard: zugeklappt, Zustand wird in `localStorage` gemerkt) + Suchfeld + Button „Alles einklappen“. Die Regler-Bedienung bleibt wie gehabt (alles live einstellbar). Bereiche: **Spieler** (HP, Tempo, Munition, Skills, Cheats), **Bots** (Scout/Hunter/Elite, Bot-KI v2, Zentralen), **Hunde** (Alarm-/Beiß-/Sprenghund, Zwinger, Elite-Zucht), **Spinnen** (Netz-/Säurespinne, Nester), **Weitere Gegner** (Drohne/Schildkröte/Zecke), **Welt** (Etagen-Wachstum, Kisten-Loot, Kern-Platzierung, Fallen, Aufzug), **Grafik**, **Audio** (Musik/Effekte/Gesamt, Sound-Test, „Sounds neu laden“), **Live-Monitor & Export**. Die Bereiche werden datengetrieben aus einer Definitionsliste (`section(titel, regler[])`) gebaut, damit neue Gegner ohne neuen UI-Code erscheinen. Dazu exakte Munitions-Zahlenfelder + JSON-Export.
- **Live-Bot-Monitor:** Zeigt Status (`PATROL`, `HUNT`, `SEEK_ITEM`), HP und Sichtlinie pro Bot.
- **Reversibler Cheat-Modus (`Strg+Alt+C`):** Schaltet *Unverwundbar*, *Unendlich Munition* und *Alle Skills max* ein — und beim Ausschalten sauber zurück auf die echten Werte.
- **Neue Cheat- & Test-Werkzeuge *(v2.0)*:**
  1. **Sofort-Exit (`Strg+Alt+X` / Button):** Beendet das aktuelle Level sofort als bestanden (optional auch Button „Alle Kerne einsammeln“).
  2. **Durch Mauern laufen (`Noclip`):** Schaltet horizontale Wandkollision ab (Außenrand bleibt dicht), inkl. `Space`/`C`-Etagenwechsel.
  3. **Taktische Drohnen-Draufsicht (`V` / Toggle):** Kamera fährt 14–18 m über den Spieler, blendet die Decke der aktiven Etage aus, markiert den Spieler deutlich und erlaubt normales Weiterlaufen mit `WASD` von oben.
  4. **Spawner-Buttons:** *„Neue Bots an Zentralen spawnen“* und *„+ Zentrale auf anderer Etage hinzufügen“*.
  5. **Gegner-Buttons:** *„Hund spawnen“* und *„Spinne spawnen“*.

### 10.2 Hybrid-Editor (2D + 3D)
1. **2D-Grundriss:** Etagen (`E1–En`) mit eigener Größe, Linien- (`Shift`) & Rechteck-Tool, Pinsel `1–3`, `Strg+Z`, *„Basis generieren“*, *„+ Ebene hinzufügen“* (mit durchscheinender Nachbar-Etage), *„Auto-Befüllen“*.
2. **3D-Gesamtansicht:** Drehbare Vogelperspektive über alle Etagen.
3. **3D-Durchlauf:** Direkt durchlaufen und per Raycast-Mausklick Laserhöhen, Minen, Schalter, Fenster oder Blöcke exakt an Wänden setzen.
4. **Team-Austausch:** Export & Import als `.maze.json` (inkl. Autor, Name, Version).

---

## 11. Modulare Architektur (Isolierte Erweiterbarkeit)

Jedes Modul kapselt seinen Bereich mit `init()`, `update(dt, ctx)`, `exportState()` und `importState(s)` — Änderungen betreffen immer nur 1–3 gezielte Dateien:

1. `src/config/balanceConfig.js` — Alle Zahlen, Presets (Welt 1–10, Schwierigkeit, Grafik-Presets, `FLOOR_GROWTH`, `VERTICAL_CONFIG`, `CORE_PLACEMENT`, `BOT_AI_CONFIG`, `DOG_CONFIG`, `SPIDER_CONFIG`, `ELEVATOR_CONFIG`, Spawner-Mix, `CRATE_LOOT_CONFIG`, `DEV_OVERRIDES`)
2. `src/config/weaponsRegistry.js` — Datengetriebene Waffendefinitionen
3. `src/world/mazeGenerator.js` — Seeded PRNG (`Mulberry32`), Räume, Etagen `E1–En` (Etagen-Wachstum), Teleporter-Aufzug, Kern-Platzierung, Fenster, Wand-Decals, Spinnennetze, Zonen, Verstecke
4. `src/world/worldRenderer.js` — Three.js-Szene, `16×16`-Chunked `InstancedMesh`, Grafik-Presets (`Niedrig`–`Ultra`), Decals, Lampen, Fenster + Glasscherben, Taktik-Draufsicht-Kamera
5. `src/gameplay/playerController.js` — Bewegung, Ducken, Sprung, Leitern, Falllöcher, Treppen, `Noclip`, Magnete, Schilde, Rucksack, XP/Skills
6. `src/gameplay/weapons.js` — Raycasts, Tracer, 3× Ricochet + Vorschau, Schalter-Treffer, Fenster-Bruch, Laserkeule, Schulter-Waffe
7. `src/gameplay/botManager.js` — Bot-Basisklasse mit Hooks, 3 Bot-Typen + Bot-KI v2 (Zustandsautomaten), Anti-Stau-KI, gemischte Bot-Zentralen (≥ 2/Etage, Mindestabstand, Live-Nachspawn); die neuen Gegner liegen in `src/gameplay/enemies/` (`dogs.js`, `spiders.js`, `drones.js`, …)
8. `src/gameplay/items.js` — 8 Kerne, 3D-BFS-Pfad-Kompass, Relikte, Zeit-Items, Minen, Drohnen, Stiefel, Fallen
9. `src/audio/audio.js` — Web Audio API Bunker-Hall-Synthese, dynamische Gefahren-Musik (`threatLevel`), Null-Konfig MP3/OGG/WAV-Drop-In (`public/sounds/`), Vorab-Laden, Musik, Lautstärke-Regler
10. `src/ui/minimap.js` & `src/ui/ui.js` — HUD, 8er-Ring, Multi-Floor-Minimap, `Tab`-Umschalter, Grafik- & Schwierigkeits-Menüs, Sound-Regler, Statistik; `src/ui/map3d.js` (3D-Etagenkarte)
11. `src/storage/saveManager.js` — `IndexedDB` Save/Resume & Highscores
12. `src/tools/devMode.js` — `F2`-Akkordeon-Regler-Leiste, Bot-Monitor, Cheats (`Strg+Alt+C`, Exit, `Noclip`, Draufsicht, Spawner-Buttons), JSON-Export
13. `src/tools/editor.js` — Hybrid 2D/3D Editor & `.maze.json` Export/Import

---

## 12. Aktueller Stand & Weiterer Ausbauplan (Etappen)

Fortschritt, Unit-Tests, Builds und Browser-Abnahmen werden laufend in `BUILD_STATUS.md` dokumentiert.

| Etappe | Umfang | Status |
| :--- | :--- | :--- |
| **P1–P3.2** | Grundgerüst, Waffen/Ricochet, 3 Bot-Typen, Stereo-Bunker-Audio + MP3-Loader, 8-Kern-Loop, `F2`-Dev-Mode, `Install.bat` & `start.bat` | **Abgeschlossen** |
| **P4.1** | 3D-Etagen (`E1–E3`), Leitern, Falllöcher, Schalter-Podeste + 6-Stufen-Treppen, 3D-BFS-Pfad-Kompass, Multi-Floor-Minimap/`Tab`-Tabs, Etagen-Audio, starker roter Treffer-Flash | **Abgeschlossen** |
| **P4.1a-Fix** | **Bugfixes:** (1) Spieler rutscht in Ecken durch die Außenwand → harter Perimeter-Clamp, Bewegungs-Substeps, Out-of-Bounds-Rettung (`playerController.js`); (2) Reaktorkern-Verteilung (`CORE_PLACEMENT`, Abschnitt 8.2) | **Nächster Schritt (S)** |
| **P4.1b (Paket A)** | **Spawner-Upgrade** + **Cheat-Upgrades** (Sofort-Exit, `Noclip`, Draufsicht `V`) + **sichtbare Kisten-Loot-Drops** (ersetzen die Sofort-Munition) + **Audio v2.1** (Auto-Trim, `manifest.json`, MG-Voice-Limit, Katalog mit Fallbacks, Vorab-Laden mit Ladebalken, „Sounds neu laden“, `menu_music`, dynamische Gefahrenmusik, Sieg-/Niederlage-Sounds) | **Geplant (M–L)** |
| **P4.1b2** | **`F2`-Akkordeon** (aufklappbare Bereiche + Suche) + **Sound-Regler** (Musik/Effekte/Gesamt) in Startmenü, Pause-Menü und `F2` | **Geplant (S)** |
| **P4.1c (Paket B)** | **Grafik-Presets** (`Niedrig`–`Ultra`) + **Atmosphäre** (Decals, flackernde Lampen, Fenster `TILE.WINDOW` + Glasscherben) | **Geplant (M)** |
| **P4.2a** | **Bot-Basisklasse** (Hooks/Zustandsautomaten), **Roboterhunde** (ab Welt 2) + Zwinger + Elite-Zucht, **Spinnen** + Netze (ab Welt 3), **Bot-KI v2** (ab Welt 3) | **Geplant (L)** |
| **P4.2** | Fallen (Timing-Laser, Fallgitter, Minen), Magnet-Cluster, Boden-Zonen (Schlamm, Pfeile, Eis, Säure, Alarm, Ladepad), 3 Zeit-Items & 3s-Phasenschild | **Geplant (M–L)** |
| **P4.3** | Railgun, 2 Spieler-Drohnen, Schulter-Slots, Rucksack, Stiefel, Bonus-Relikte, XP, 5 Skill-Bäume + **Skill-Menü nach jedem Level**, weitere Gegner (Scanner-Drohne, Schildkröte, Magnet-Zecke) | **Geplant (L)** |
| **P4.4** | **Etagen-Wachstum** (`FLOOR_GROWTH`, bis zu 6 Etagen, Farbpalette), **Teleporter-Aufzug**, **3D-Etagenkarte** | **Geplant (M)** |
| **P5** | `IndexedDB` Save/Resume mitten im Level, 10 Kampagnen-Welten, Statistik-Seite, Highscores & Hybrid-2D/3D-Editor (`.maze.json`) | **Geplant (L)** |

### 12.1 Bewusst gestrichene Ideen
Decken-Spinnen, Echo-Sonar, Decoy-Granate, Mutator-Karten, echter Aufzug mit Bots, Endlos-Modus nach Welt 10, „Blitze reduzieren“-Option.

---

## Anhang A — Vollständige Sound-Dateiliste (`public/sounds/`)

Alle eigenen Sounddateien werden direkt im Ordner **`public/sounds/`** abgelegt (unterstützt werden **`.mp3`**, **`.ogg`** und **`.wav`**). Nach dem Ablegen einfach `start.bat` neu starten (oder im Menü „Sounds neu laden“ klicken) — das Spiel erkennt alle Dateien automatisch und lädt sie vor dem Spielstart. Fehlt eine Datei, übernimmt nahtlos der eingebaute Standard-Sound.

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
| `player_death.mp3` | Spieler stirbt (Moment des Todes) | Dramatischer Abbruch (~1–2,5 s) |
| `ambient_music.mp3` | Ruhige Untergrund-Hintergrundmusik (geringe Gefahr) | **Loop-fähig** (optional, ersetzt Synth-Ambient) |
| `combat_music.mp3` | Dramatische Kampf-Musik bei vielen Bots im Quadranten / Flucht | **Loop-fähig** (Crossfade mit `ambient_music`) |
| `menu_music.mp3` | Hintergrundmusik im Startmenü *(neu)* | **Loop-fähig** |
| `defeat_death.mp3` | Niederlage-Jingle nach dem Tod des Spielers *(neu)* | Traurig/dramatisch (~2–4 s) |
| `bunker_explosion.mp3` | Bunker explodiert, weil der Flucht-Countdown abgelaufen ist *(neu)* | Große Explosion (~1–2,5 s; Fallback: `bot_destroy`) |
| `defeat_timeout.mp3` | Niederlage-Jingle nach Ablauf des Countdowns *(neu)* | (~2–4 s; Fallback: `defeat_death`) |

### Hunde, Spinnen & Elite-KI *(neu)*
| Dateiname (in `public/sounds/`) | Sound / Auslöser im Spiel | Hinweis |
| :--- | :--- | :--- |
| `dog_bark.mp3` | Alarmhund bellt bei Entdeckung des Spielers | Kurz, schrill (~0,3–0,6 s) |
| `dog_bite.mp3` | Beißhund beißt | Kurz (~0,15–0,3 s) |
| `dog_explode.mp3` | Sprenghund explodiert | Explosion (Fallback: `bot_destroy`) |
| `dog_step.mp3` | Schritt eines Roboterhundes (Stereo-Ortung) | Sehr kurz, trippelnd (~0,1 s) |
| `dog_die.mp3` | Roboterhund zerstört | Kurz (Fallback: `bot_destroy`) |
| `kennel_spawn.mp3` | Hunde-Zwinger erzeugt einen Hund | (Fallback: `spawner_spawn`) |
| `kennel_destroy.mp3` | Hunde-Zwinger zerstört | (Fallback: `spawner_destroy`) |
| `elite_breed.mp3` | Elite erzeugt Hunde | Mechanisches Ausspucken (~0,4–0,8 s) |
| `spider_step.mp3` | Schritt einer Spinne an der Wand | Sehr kurz, klickend |
| `web_shoot.mp3` | Netzspinne schießt ein Netz | Zischen (~0,3–0,5 s) |
| `web_hit.mp3` | Netz trifft das Gesicht des Spielers | Klatschen (~0,2–0,4 s) |
| `web_clear.mp3` | Netz wird (mit der Keule) entfernt | Reißen (~0,2–0,4 s) |
| `spider_die.mp3` | Spinne abgeschossen | Kurz |
| `acid_burst.mp3` | Säurespinne explodiert, Säurelache entsteht | Zischendes Platzen (~0,4–0,8 s) |
| `nest_spawn.mp3` | Spinne krabbelt aus einem Netz | Kurz, raschelnd |
| `elite_duck.mp3` | Elite duckt sich hinter Deckung | Kurz |
| `elite_pop.mp3` | Elite taucht auf und schießt | Kurz |
| `elite_flee.mp3` | Elite flieht (unter 40 % HP) | Warn-/Notton |
| `elite_regen.mp3` | Elite regeneriert HP | **Loop-fähig**, leise |

### Aufzug & weitere Gegner *(neu)*
| Dateiname (in `public/sounds/`) | Sound / Auslöser im Spiel | Hinweis |
| :--- | :--- | :--- |
| `elevator_use.mp3` | Sprung per Teleporter-Aufzug | (Fallback: `teleporter`) |
| `elevator_cooldown.mp3` | Aufzug-Pad gesperrt / Tür schließt sich | Kurz |
| `drone_hover.mp3` | Scanner-Drohne schwebt | **Loop-fähig**, leise |
| `drone_alarm.mp3` | Scanner-Drohne erfasst den Spieler (Alarm) | Alarm (~0,5–1 s) |
| `drone_flash.mp3` | Blendung durch die Scanner-Drohne | Kurz |
| `aegis_step.mp3` | Schritt der Schildkröte | Schwer, langsam |
| `aegis_deflect.mp3` | Schuss prallt am Schild ab | (Fallback: `ricochet`) |
| `leech_attach.mp3` | Magnet-Zecke heftet sich an | Kurz |
| `leech_detach.mp3` | Zecke abgeschüttelt | Kurz |
| `leech_step.mp3` | Schritt der Magnet-Zecke | Sehr kurz |

