# Eigene Sound-Dateien (Optional — MP3 / OGG / WAV)

MazeOverdrive nutzt standardmäßig die eingebaute **Bunker-Hall-Synthese** (`src/audio/audio.js`) ohne externe Dateien.

Wenn du **echte Aufnahmen** (z. B. lizenzfreie CC0-Sounds von **Kenney.nl**, ohne Anmeldung) verwenden möchtest:

1. Lege deine Dateien einfach direkt hier in `public/sounds/` ab — benannt nach dem jeweiligen Schlüssel (z. B. `pistol.mp3`, `mg.mp3`, `step_player.ogg`, `brick_break.wav`).
2. Starte `start.bat` (bzw. Vite) neu — das Vite-Plugin (`soundManifestPlugin` in `vite.config.js`) erkennt alle `.mp3`-, `.ogg`- und `.wav`-Dateien **vollautomatisch** (kein Editieren einer JSON-Datei nötig).
3. Optional kannst du über `manifest.json` abweichende Dateinamen gezielt einem Schlüssel zuordnen:

```json
{
  "files": {
    "pistol": "mein_schuss.mp3"
  }
}
```

Alle Dateien werden automatisch mit **Stereo-Ortung**, **Entfernungs-Dämpfung**, **Bunker-Hall** und leichter **Tonhöhen-Variation** abgespielt. Fehlt eine Datei, greift nahtlos die integrierte Sound-Engine.

## Unterstützte Schlüssel

| Schlüssel | Verwendung |
| :--- | :--- |
| `club` | Laserkeule (Nahkampf-Schwung) |
| `pistol` | Pistolen-Schuss |
| `mg` | Maschinengewehr-Schuss |
| `laser` | Laser-Impuls |
| `railgun` | Railgun-Schuss |
| `ricochet` | Abpraller an Stahlbeton |
| `brick_hit` | Wand-Treffer |
| `brick_break` | Ziegel-Einsturz / Zerstörung |
| `step_player` | Spieler-Schritt auf Stein |
| `step_scout` | Scout-Bot-Schritt |
| `step_hunter` | Hunter-Bot-Schritt |
| `step_elite` | Elite-Bot-Stampfen |
| `bot_alert` | Ziel-Warnung vor erstem Bot-Schuss |
| `bot_destroy` | Bot- / Zentralen-Explosion |
| `spawner_spawn` | Neuer Scout aus Bot-Zentrale |
| `pickup_core` | Reaktorkern eingesammelt |
| `pickup_item` | Medikit / Munition / Schild / Dispenser |
| `player_hit` | Spieler kassiert Treffer |
| `player_death` | Tod / Labyrinth-Explosion |
| `victory` | Level erfolgreich abgeschlossen |
