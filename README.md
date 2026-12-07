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

De knop **Print A4** (rechtsboven, alleen op laptop/desktop) tekent het gekozen stuk opnieuw in A4-paginaformaat:
titel, partij en componist bovenaan, alle maten en rusten zoals in de orkestpartij, geen kleuren of knoppen.
Maten die op "octaaf lager" staan, worden zo afgedrukt. In het printvenster kun je ook "Opslaan als PDF" kiezen.

## Offline (installeerbare webapp)
- `sw.js` bewaart de app, de bibliotheken, het trompetgeluid en alle stukken op het toestel.
- **Bij elke publicatie** `python3 tools/bump_version.py` draaien. Telefoons zien de nieuwe versie bij het openen met
  internet, downloaden alles op de achtergrond en tonen "Nieuwe versie beschikbaar".
- Externe bestanden (OSMD, soundfont-player, trompetklanken, lettertypes) staan in `vendor/` en worden opgehaald door
  `.github/workflows/vendor.yml` (vaste versies; alleen opnieuw draaien bij een bewuste upgrade).
- Android: Chrome-menu → *App installeren* (of de knop onder Instellingen).
