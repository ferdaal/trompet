# Trompet oefenspeler

Interactieve oefenspeler voor trompetpartijen: bladmuziek met meelopende cursor, klinkende trompet (Bes-stemming),
ventielstand per noot, herhalingen / volta's / D.C. al Fine, tempo en metronoom.

## Een nieuw stuk toevoegen
1. Zet de partij om naar **MusicXML**: ofwel via MuseScore 4 (*Bestand → Importeren → PDF*, controleren, exporteren als
   *ongecomprimeerde MusicXML*), ofwel door hem in te voeren in de notatietaal van `tools/mxl.py`
   (zie `tools/pieces/*.py`) en `python3 tools/pieces/<stuk>.py pieces/<stuk>.musicxml` te draaien.
2. Zet het bestand in `pieces/`.
3. Voeg het toe aan `pieces/pieces.json` (id, titel, partij, bestand, tempo).

Bladmuziek wordt getekend met [OpenSheetMusicDisplay](https://opensheetmusicdisplay.org), geluid via [soundfont-player](https://github.com/danigb/soundfont-player).

De bladmuziek in `pieces/` is uitsluitend bedoeld voor eigen studiegebruik; het auteursrecht ligt bij de uitgever.

## Afdrukken op A4

De knop **Print A4** (rechtsboven, alleen op laptop/desktop) geeft twee keuzes; daarna opent het printvenster
van de browser met het voorbeeld (ook "Opslaan als PDF" kan daar):

- **Slim & duidelijk**: zo groot mogelijk (100%). Een nieuw blad begint bij een nieuw deel of na een rust, zolang dat
  geen extra blad kost (desnoods tot 85% kleiner); een laatste blad met één regel wordt voorkomen.
- **Compact**: zo min mogelijk bladen; de noten worden zo groot als dan nog past (niet kleiner dan 65%).

Beide drukken alle maten en rusten af zoals in de orkestpartij, zonder kleuren of knoppen; maten die op
"octaaf lager" staan, worden zo afgedrukt.

## Offline (installeerbare webapp)
- `sw.js` bewaart de app, de bibliotheken, het trompetgeluid en alle stukken op het toestel.
- **Bij elke publicatie** `python3 tools/bump_version.py` draaien. Telefoons zien de nieuwe versie bij het openen met
  internet, downloaden alles op de achtergrond en tonen "Nieuwe versie beschikbaar".
- Externe bestanden (OSMD, soundfont-player, trompetklanken, lettertypes) staan in `vendor/` en worden opgehaald door
  `.github/workflows/vendor.yml` (vaste versies; alleen opnieuw draaien bij een bewuste upgrade).
- Android: Chrome-menu → *App installeren* (of de knop onder Instellingen).
