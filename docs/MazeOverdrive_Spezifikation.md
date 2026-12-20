# MazeOverdrive — Vollständige Spiel- & Technik-Spezifikation (v1.0)

**Projekt-Typ:** Modularer 3D-Voxel-Labyrinth-Shooter (Browser / WebGL)  
**Technologie-Stack:** Vite + Vanilla JavaScript (ES-Module) + Three.js + Web Audio API + IndexedDB  
**Ziel-Hardware:** Läuft flüssig (60 FPS) auf Standard-Notebooks (z. B. Intel i7 + Onboard-Grafik) durch `InstancedMesh` + `16×16`-Chunking  
**Repository:** `ChrisWies/maze-overdrive`

---

## 1. Spielkonzept & Kern-Loop

Der Spieler startet in einem prozedural erzeugten (oder selbst gebauten) 3D-Voxel-Labyrinth mit begrenzter Munition und der Start-Pistole.

1. **Erkunden & Überleben:** Gänge, Hallen, Etagen, Fallen und geheime Wand-Verstecke durchsuchen, während Bots unterschiedlicher Intelligenz patrouillieren und um Items konkurrieren.
2. **8 Reaktorkerne sammeln:** Ein 8-Segmente-Ring im HUD zeigt den Fortschritt. Ein Kompass-Pfeil (mit Höhen-Anzeige `▲` / `▼`) weist grob die Richtung zum nächsten Kern.
3. **Flucht-Countdown (Finale):** Sobald Kern #8 eingesammelt ist, spawnt/aktiviert sich der Ausgang (auf Karte + Radar markiert). Alle überlebenden Bots schalten in den Jagd-Modus, und ein Countdown startet. Der Spieler muss das Labyrinth verlassen, bevor es explodiert.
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
- **Welt 1 (Trainings-Sektor):** Start `20×20` (+5 je Level bis `65×65`), 1 Etage, einfache Gänge & Hallen, Scouts & wenige Hunter, kaum Fallen.
- **Welt 2–3 (Industrie-Komplex):** Start `25×25` (+5 je Level) mit Timing-Lasern, Fallgittern, ersten Magnet-Steinen; früher 2 Etagen.
- **Welt 4–6 (Tiefbunker):** Start `30–35` (+5 je Level) mit 2–3 Etagen, Bot-Zentralen, Säure-Gittern, Minen und vielen Hunter/Elite-Bots.
- **Welt 7–10 (Overdrive-Zitadelle):** Start `35–45` (+5 je Level bis `90×90`) auf 3 stark verknüpften Etagen, dichte Magnet-Cluster, viele Elite-Bots, knappes Munitions-Budget, hohe XP.

### 2.3 Schwierigkeit, Profi-Tempo & Versuche
- **Schwierigkeitsgrade:** `Leicht`, `Mittel`, `Schwer` (steuert Bot-Werte, Fallen-Dichte, Spawner-Limits, Munitions-Puffer).
- **Profi-Geschwindigkeit (`globalSpeedScale`):** Frei wählbar ab `1.0×` (Standard-Minimum, nicht unterschreitbar) bis `3.0×+`. Höheres Tempo erhöht direkt den **XP- und Highscore-Multiplikator**.
- **3 Level-Wiederholungen:** Über das Pause-Menü kann man ein Level aufgeben und bis zu **3× neu starten** (mit dem Skill-Stand vom Level-Beginn). Beim 4. Scheitern endet der Run.
- **Pause & Save/Resume (`IndexedDB`):** Automatisches & manuelles Speichern mitten im Level (inkl. zerstörter Wände, Fog-of-War, Bots, Items, Inventar, Rest-Timer), sodass lange Level (z. B. Level 80) am nächsten Tag exakt fortgesetzt werden können.
- **Highscore-Liste (`localStorage` / `IndexedDB`):** Speichert Spielername (gemerkt), Punkte, Level/Welt, Gesamtzeit und Speed-Faktor.

---

## 3. Weltaufbau, 3D-Etagen & Farborientierung

### 3.1 Architektur & Größen
- **Startgröße:** `20 × 20` Blöcke (400 Felder/Etage), steigend in **`+5`-Schritten je Level** (`20 → 25 → 30 → ...`) bis max. `90×90` in späten Welten/Leveln.
- **Raum-Mix:** Enge Schleichgänge (1 Block), breite Hauptkorridore (2–3 Blöcke zum Ausweichen/Strafen) und offene Hallen (4×4 bis 10×10) mit Säulen, halbhohen Deckungen und Tresor-Kammern.
- **Unterschiedliche Etagengrößen:** Jede Etage kann eine eigene aktive Fläche haben (z. B. E1 klein → E2 riesig → E3 mittel), sodass verwinkelte 3D-Schleifen entstehen.
- **Etagen-Progression:** Frühe Level 1 Etage (2D) → mittlere Level 2 Etagen seriell → späte Level 2–3 stark verknüpfte Etagen.

### 3.2 Farborientierung in 3D
- **Etage 1:** Kühles Stahl-Blaugrau
- **Etage 2:** Warmes Sand-/Bronze-Ocker
- **Etage 3:** Dunkles Schiefer-/Violett-Grau
- Die Minimap-Tabs (`E1`, `E2`, `E3`) tragen exakt dieselbe Farbe wie der jeweilige Etagen-Boden.

### 3.3 Etagen-Verbindungen & Mechaniken
- **Leitern:** Schadensfreies Hoch- und Runterklettern.
- **Bodenlöcher:** Schneller Abstieg nach unten, verursacht jedoch Fallschaden (außer mit *Feder-Stiefeln* oder *Jetpack*).
- **Schalter-Podeste (statt Moving Platforms):** Schalter (`E` oder Anschießen) lässt eine statische 1–3-Block-Treppe aus dem Boden einrasten (dauerhaft oder zeitbegrenzt).
- **Schlüssel-Türen:** Verschlossene Durchgänge zu höheren Etagen oder Waffenkammern.
- **Teleporter-Paare (ab 3 Etagen):** Farb- und Zahlencodiert (z. B. `Blau-1 ↔ Blau-1`), bleiben nach Entdeckung fix auf der Karte. Standard-Bots nutzen keine Teleporter (optional Elite-Bots auf *Schwer*).

---

## 4. Wand-Materialien, Boden-Zonen & Fallen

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

### 4.2 Boden-Zonen & Fallen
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

## 5. Waffen, Querschläger & Schulter-Module

Alle Waffen sind datengetrieben in `weaponsRegistry.js` definiert (leicht erweiterbar ohne Engine-Umbau):

| Waffe | Freischaltung | Wand-Schaden | Besonderheit |
| :--- | :--- | :--- | :--- |
| **Laserkeule** | Start (Nahkampf) | Kisten | Knockback gegen Blockieren in Gängen; finisht schwache Bots. |
| **Pistole** | Start | 0 (kein Loch) | Gelber Tracer, **3× Abpraller** an Stahlbeton. |
| **Maschinengewehr** | Level 1+ (Findbar) | Hoch | Schnellfeuer, oranger Tracer, **3× Abpraller** an Stahlbeton. |
| **Laser** | Ab Level 3 | Hoch (Dauer) | Kontinuierlicher Cyan-Strahl, kein Abpraller. |
| **Railgun** | Ab Level 8 | Durchschlägt Weich | Durchschlägt **mehrere Bots in Reihe**; hohe Ladezeit. |

- **Querschläger (Ricochet) & Vorschau:** Kugeln prallen bis zu **3×** an Stahlbeton ab und können ab Abpraller #1 auch den Spieler selbst treffen. Beim Zielen auf Beton zeigt eine gestrichelte **Vorschau-Linie** den Abprall-Winkel.
- **Schulter-Slots (ab Level 5–7, per Skillpunkte ausbaubar):**
  - **Links – Schulter-Automatikwaffe:** Greift selbstständig den stärksten Bot in Sichtweite an.
  - **Rechts – Schulter-Scanner:** Vergrößert Fog-of-War-Aufdeckradius und Sensor-Reichweite.
- **Munitions-Ökonomie:** Begrenzte Kisten + Bot-Drops + 1–2 seltene **Munitions-Dispenser** (alle 60–90s), damit Level nie unlösbar werden. Der **Rucksack** verdoppelt das Munitionslimit und bietet **2 Notfall-Slots** (`F`/`G`).

---

## 6. Bots, Spawner-Zentralen & Anti-Stau-KI

### 6.1 Die 3 Bot-Typen (3–5 Blöcke Aufbau + Waffenmodell)
1. **Typ 1 – Scout (Grün/Gelb, 1 Auge):** Klein, schmal, zufällige Patrouille, hohe Streuung, schnelle helle Schritte.
2. **Typ 2 – Hunter (Orange, 2 Augen):** Mittelgroß, verfolgt bei Sichtkontakt, flankiert, mittlere Schritte.
3. **Typ 3 – Elite (Rot/Violett, Schulterpanzer + Brustkern):** Groß, trägt oft Schild/MG/Laser, Warn-Laser vor Schuss, schwere Stampf-Schritte.

### 6.2 KI- & Fairness-Regeln
- **Kein Horten:** Bots tragen max. 1 aktives Item und sammeln Munition nur bei < 30 % Rest.
- **Zustand sichtbar:** Unter 30 % HP sprühen Bots Funken; die getragene Waffe ist deutlich erkennbar.
- **Körper-Kollision & Anti-Stau:** Feste Kollision (kein Durchlaufen). Im Gang gilt Rang-Vorfahrt (`Elite > Hunter > Scout`), ein `0,8s` Stuck-Timer löst Blockaden auf, und Separation verhindert Bot-Knubbel.
- **Erstkontakt-Schutz:** Bei neuem Sichtkontakt gibt es immer `0,6–0,9s` Anlege-Verzögerung (Stereo-Lade-Piep + roter Warn-Laser).
- **Einfaches Springen:** Bots hüpfen über 1-Block-hohe Deckungen/Säure-Gitter.
- **Bot-Zentralen (Spawner):** Zerstörbare Terminals (ca. 120 HP) mit aktivem Limit (2–4) und Gesamt-Auswurf-Limit (4–10 je nach Schwierigkeit/Level), markantem Spawn-Sound und Bonus-XP.

---

## 7. Items, Zeit-Manipulation, Drohnen & Progression

- **Pflichtziel:** 8 Reaktorkerne (8-Segmente-Ring).
- **Heilung & Schilde:** Medikits (Klein/Mittel/Groß), Schwacher Schild, Starker Schild, **3s-Phasenschild** (komplette Abprall-Immunität für Krisen).
- **Stiefel:** Feder-Stiefel (Wand-Sprung, kein Fallschaden), Anti-Schlamm-Stiefel, Turbo-Stiefel, Magnet-Stiefel.
- **Gadgets & Fallen:** Jetpack, Mega-Dynamit (3×3), Röntgen-Brille, Köder-Hologramm, Schleim-Falle, Schrumpf-Trank, **Druckmine & Fernzünder-Mine (C4)**.
- **2 Drohnen:** *Aufklärungs-Drohne* (deckt Flugbahn auf) & *Ecken-Späher-Drohne* (scannt Bots hinter Ecken live auf Minimap).
- **3 Zeit-Items:**
  - *Time-Slow:* Blau-Shift, tiefer Ton, Welt auf 25 % Tempo (Schüsse fliegen langsam).
  - *Time-Stop:* Tiefblau, Welt auf 0 % Tempo (Schüsse schweben gefährlich in der Luft!).
  - *Zeitbeschleuniger:* Rot-Shift, weiter FOV, hoher Ton, Spieler extrem schnell (2–3s), Schussrate bleibt normal.
- **Geheime Wand-Verstecke:** Dauerhafte Skill-Upgrades hinter Panzer-Basalt mit großem Radar-Suchkreis.
- **5 Bonus-Relikte:** Bronze (+25 XP), Silber (+60 XP), Gold (+120 XP), Lila (+250 XP), Cyan (+500 XP).
- **5 Skill-Kategorien:** *Attack*, *Healing/Vitalität*, *Mobility*, *Tech/Schild*, *Radar/Schulter-Systeme*.

---

## 8. Radar, Statistik, Audio & Steuerung

- **Minimap & Gesamtkarte (`Tab`):** Fog of War, Nahbereichs-Schall-Ping für sich bewegende Bots, akustischer Item-Tracker (schnelleres *Ping* je näher), Suchkreise für Kerne/Verstecke, 3D-Drahtgitter-Gesamtansicht über alle Etagen.
- **Audio (Web Audio API):** Stereo-Panning (`StereoPannerNode`) für 4 Schritt-Profile (Spieler, Scout, Hunter, Elite), dynamische Synth-Musik (beschleunigt im Countdown, reagiert auf Zeit-Items), Herzschlag (< 25 % HP), Todessound.
- **Treffer-Feedback:** Richtungs-Vignette am Bildschirmrand + Screen-Shake.
- **Statistik-Seite:** Zählt Schüsse, Trefferquote, Kills nach Typ & Keule, Treffer, zerstörte Blöcke, Items, Spielzeit, Tode.

---

## 9. Stufenweise Freischaltung (`unlockSchedule`) — Welt 1

| Level | Neue Elemente |
| :--- | :--- |
| **1–2** | Pistole, MG, Laserkeule, 1 Etage, Scouts & wenige Hunter, weiche/Ziegel-Wände, Medikits, schwacher Schild |
| **3–4** | Laser-Waffe, halbhohe Deckungen & Hallen, Rucksack, Stiefel, Schlamm- & Pfeil-Gänge |
| **5–7** | Elite-Bots, Bot-Zentralen, 2 Etagen (Leiter & Schalter-Podest), Timing-Laser, Minen, Schulter-Waffe & -Scanner |
| **8–11** | Railgun, Zeit-Items (Slow/Speed/Stop), 3s-Phasenschild, Magnet-Wände, Drohnen |
| **12+ (3 Etagen)** | Teleporter-Paare, voll verknüpfte 3D-Etagen, Bodenlöcher, Fallgitter |

---

## 10. Hybrid-Level-Editor & Entwicklermodus (`F2`)

### 10.1 Entwicklermodus (`F2`)
- **Linke Regler-Leiste:** Schieberegler für Multiplikatoren/Zeiten + Zahlenfelder für exakte Munitionsmengen (Waffenschaden, Wand-HP, Bot-Werte, Spawner-Limits, Schlamm/Pfeile, Magnetkraft, Zeit-Items, Tracker-Radius, Countdown).
- **Bot-Debug:** Live-Status über Bots (`PATROL`, `HUNT`, `SEEK_ITEM`, HP, Sichtlinie).
- **Versteckter Cheat-Toggle (`Strg+Alt+C`):** Schaltet *Unverwundbar*, *Unendlich Munition* und *Alle Skills max* ein – und beim Ausschalten sauber auf die vorherigen echten Werte zurück.
- **Export:** Getestete Balance-Werte als JSON kopieren.

### 10.2 Hybrid-Editor (2D + 3D)
1. **2D-Grundriss:** Etagen (`E1–E3`) mit eigener Größe, Linien- (`Shift`) & Rechteck-Tool, Pinsel `1–3`, `Strg+Z`, *„Basis generieren“*, *„+ Ebene hinzufügen“* (mit durchscheinender Nachbar-Etage), *„Auto-Befüllen“* (verteilt Munition/Items fair).
2. **3D-Gesamtansicht:** Drehbare Vogelperspektive über alle Etagen.
3. **3D-Durchlauf:** Direkt durchlaufen und per Raycast-Mausklick Laserhöhen, Minen, Schalter oder Blöcke exakt an Wänden setzen.
4. **Team-Austausch:** Export & Import als `.maze.json` (inkl. Autor, Name, Version).

---

## 11. Modulare Architektur & Inkrementeller Bauplan

Damit Änderungen isoliert bleiben und nie alles neu gebaut werden muss, wird das Projekt in strikt getrennte ES-Module mit `exportState()`/`importState()` aufgeteilt:

1. `src/config/balanceConfig.js` — Alle Zahlen, Presets (Welt 1–10, Schwierigkeit, `unlockSchedule`, Farbpaletten)
2. `src/config/weaponsRegistry.js` — Datengetriebene Waffendefinitionen
3. `src/world/mazeGenerator.js` — Seeded PRNG (`Mulberry32`), Räume, Etagen, Zonen, Verstecke
4. `src/world/worldRenderer.js` — Three.js-Szene, `16×16`-Chunked `InstancedMesh`, prozedurale Texturen, Nebel/Farb-Shifts
5. `src/gameplay/playerController.js` — Bewegung, Ducken, Sprung, Kollision, Magnete, Schilde, Rucksack, XP/Skills
6. `src/gameplay/weapons.js` — Raycasts, Tracer, 3× Ricochet + Vorschau, Laserkeule, Schulter-Waffe
7. `src/gameplay/botManager.js` — 3 Bot-Typen, Anti-Stau-KI, Spawner-Zentralen, Drops
8. `src/gameplay/items.js` — Kerne, Relikte, Zeit-Items, Minen, Drohnen, Stiefel, Fallen
9. `src/audio/audio.js` — Web Audio API, Stereo-Panning, 4 Schritt-Profile, dynamische Musik
10. `src/ui/ui.js` — HUD, 8er-Ring, Minimap, 3D-Karte, Statistik, Menüs
11. `src/storage/saveManager.js` — `IndexedDB` Save/Resume & Highscores
12. `src/tools/devMode.js` — Linke Regler-Leiste, Debug-Overlay, Cheat-Toggle
13. `src/tools/editor.js` — Hybrid 2D/3D Editor & `.maze.json` Export/Import

Fortschritt und Modul-Abnahmen werden laufend in `BUILD_STATUS.md` protokolliert.

---

## 12. Detaillierter 5-Stufen-Bauplan (für schrittweise Umsetzung)

Jede Stufe wird einzeln gebaut, mit `npm run build` geprüft, im Browser getestet und in `BUILD_STATUS.md` abgehakt, bevor die nächste Stufe beginnt.

### Stufe 1 — Laufen, Ducken & Erste Karte (Der Grundstein)
- **Umfang:** Vite-Projektsetup, `balanceConfig.js`, prozeduraler Labyrinth-Generator (1 Etage, Start `20×20` mit `+5`/Level — ab P3 angepasst von ursprünglich `50×50`, breite/enge Gänge, Hallen mit Säulen & halbhohen Deckungen), Chunked-Renderer (`16×16` `InstancedMesh`, prozedurale Texturen), Spieler-Steuerung (`WASD`, Maus, Springen, Ducken) und erste Fog-of-War-Minimap.
- **Test-Ziel:** Flüssiges Laufen/Ducken in 3D mit stabilen 60 FPS auf dem i7-Notebook.

### Stufe 2 — Waffen, Wandzerstörung & Querschläger
- **Umfang:** `weaponsRegistry.js` + `weapons.js` (Laserkeule, Pistole, Maschinengewehr, Laser), Wand-Materialien mit eigenen HP (Weich, Roter Ziegel, Panzer-Basalt, Stahlbeton), sichtbare Risse & Trümmer-Partikel, Leuchtspurmunition sowie 3× Abpraller an Beton inklusive gestrichelter Reflexions-Vorschau.
- **Test-Ziel:** Wände und Kriechlöcher zerschießen, Bandenschüsse an Beton testen.

### Stufe 3 — Bots, Stereo-Sound & Das Spielziel (Erstes komplettes Spiel)
- **Umfang:** `botManager.js` (Scout, Hunter, Elite mit 3-Block-Aufbau, Anti-Stau-KI, Erstkontakt-Verzögerung, Körper-Kollision, Bot-Zentralen), `audio.js` (Stereo-Panning, 4 Schritt-Profile, Waffen/Ziegel/Spawn/Todessound, dynamische Musik, Herzschlag), Treffer-Vignette, 8 Reaktorkerne + 8er-Ring + Kompass + Flucht-Countdown.
- **Test-Ziel:** Voll spielbarer Core-Loop vom Start bis zur Flucht.

### Stufe 4 — 3D-Etagen, Fallen, Magnete & Spezial-Gadgets
- **Umfang:** Etagen `E1–E3` (feste Etagen-Farbcodes, Leitern, Bodenlöcher, Schalter-Podeste, Schlüssel-Türen, Teleporter-Paare), Boden-Zonen (Schlamm, Richtungs-Pfeile, Flackerlicht, Säure, Alarm, Ladepad, Magnet-Cluster), Timing-Laser, Fallgitter & Minen, sowie alle Gadgets (Rucksack, 3 Schilde inkl. 3s-Phasenschild, 4 Stiefel, 3 Zeit-Items mit Farb-/Ton-Shift, 2 Drohnen, Railgun, Schulter-Waffe & -Scanner, 5 Bonus-Relikte, geheime Wand-Verstecke, XP & 5 Skill-Bäume).
- **Test-Ziel:** Komplettes Feature-Set im 3D-Mehrgeschoss-Labyrinth.

### Stufe 5 — Langzeit-Features, Entwicklermodus (`F2`) & Hybrid-Editor
- **Umfang:** 10 Kampagnen-Welten (1.000 feste Seeds), Zufalls-Run, `IndexedDB` Save/Resume mitten im Level, 3 Level-Neustarts, Statistik-Seite & Highscores, linke Dev-Leiste (`F2`) + versteckter Cheat-Toggle (`Strg+Alt+C`), sowie Hybrid-Editor (2D-Grundriss + 3D-Gesamtansicht + 3D-Durchlauf + `.maze.json` Datei-Export/Import).
- **Test-Ziel:** Vollständiges, teamfähiges und feintunbares Release.

