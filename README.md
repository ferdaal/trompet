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
