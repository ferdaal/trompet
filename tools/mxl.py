"""Kleine notatietaal -> MusicXML, voor het overzetten van één partij (bijv. 2e trompet).

Per maat een string met tokens, gescheiden door spaties:
  [ ... ]          waardebalk-groep (beam)
  PITCH:DUR        noot, bv. G4:e  C#4:q.  Bb4:h.  r:e (rust)
  R                rust van een hele maat
  DUR              s=16e  e=8e  q=kwart  h=half  w=hel  te=triool-8e  g=voorslag;  '.' = punt
  modifiers        >  accent        -  tenuto       ^  marcato      *  staccato
                   ~  overbinding naar volgende noot     !  voorteken tussen haakjes (herinnering)
                   (  boog begint   )  boog eindigt   F  fermate      /  caesuur (//) na de noot   ,  ademteken
  RF               rust van een hele maat met fermate
  {..}             aanwijzing op die plek: {f} {mf} {pp} ... dynamiek, {<} crescendo, {>} decrescendo,
                   {|} einde haarspeld, elke andere tekst = cursieve tekst onder de balk ({rit.}, {cresc.})

Opties per maat (keyword-argumenten van m()):
  time=(3,4)  key=-1  words='Trio' (vet, boven)  tempo=114 (metronoomgetal ♩=, ook voor afspelen; tellen per minuut, in 6/8 met tempo_unit='♩.')  italic='legato' (boven)  rehearsal='58'
  dyn='f'  below='rit.' (cursief onder de balk)  wedge='crescendo'|'diminuendo' (over de hele maat)  repeat_fwd  repeat_bwd
  tie_in (eerste noot is overgebonden vanuit de maat vóór de volta)  ending=(1,'stop') (volta van één maat)  ending_start=1 + ending_end=(1,'stop') (volta over meer maten)  bar='light-light'|'light-heavy'  fine  dc  segno (𝄋 aan het begin)  ds='D.S. al Coda'  tocoda (aan het eind)  coda (begin coda)  newline (nieuwe regel)  multirest=8  pickup (opmaat)
"""
import re, sys
from xml.sax.saxutils import escape

DIV = 12
DUR = {'s': (3, '16th'), 'e': (6, 'eighth'), 'q': (12, 'quarter'), 'h': (24, 'half'), 'w': (48, 'whole'),
       'te': (4, 'eighth'), 'g': (0, '16th')}
DYNAMICS = {'ppp', 'pp', 'p', 'mp', 'mf', 'f', 'ff', 'fff', 'sf', 'sfz', 'fp'}
TOK = re.compile(r'^(?P<p>r|[A-G](?:#|b)?\d):(?P<d>te|s|e|q|h|w|g)(?P<dot>\.?)(?P<mods>[>\-~^*()F/!,]*)$')
ACC_NAME = {1: 'sharp', -1: 'flat', 0: 'natural'}


class Piece:
    def __init__(self, title, composer='', arranger='', part='', rights='', transpose=(-1, -2), credit_note=''):
        self.title, self.composer, self.arranger, self.part = title, composer, arranger, part
        self.rights, self.transpose = rights, transpose
        self.M = {}  # nummer -> (tokens, opties)
        self.order = []

    def m(self, n, s, **o):
        if n in self.M:
            raise ValueError(f'maat {n} dubbel')
        self.M[n] = (s, o)
        self.order.append(n)

    def rests(self, first, count, **o):
        """Meermaatse rust: maten first .. first+count-1, opties alleen op de eerste."""
        for i in range(count):
            self.m(first + i, 'R', **(dict(o, multirest=count) if i == 0 and count > 1 else (o if i == 0 else {})))

    # ------------------------------------------------------------------
    @staticmethod
    def parse(s):
        out, grp, gid = [], None, 0
        for raw in re.findall(r'\{[^}]*\}|\S+', s):
            if raw.startswith('{') and raw.endswith('}'):
                out.append({'dir': raw[1:-1]}); continue
            if raw in ('R', 'RF'):
                out.append({'mr': True, 'ferm': raw == 'RF'}); continue
            t = raw
            open_, close = t.startswith('['), t.endswith(']')
            t = t.strip('[]')
            if open_:
                gid += 1; grp = gid
            mt = TOK.match(t)
            if not mt:
                raise ValueError(f'onbekend token {raw!r}')
            d = mt.groupdict(); mods = d['mods']
            n = {'rest': d['p'] == 'r', 'dur': d['d'], 'dot': bool(d['dot']), 'grp': grp, 'grace': d['d'] == 'g',
                 'acc': '>' in mods, 'ten': '-' in mods, 'marc': '^' in mods, 'stacc': '*' in mods,
                 'tie': '~' in mods, 'slur_start': '(' in mods, 'slur_stop': ')' in mods,
                 'ferm': 'F' in mods, 'caes': '/' in mods, 'cautionary': '!' in mods, 'breath': ',' in mods}
            if not n['rest']:
                pm = re.match(r'([A-G])(#|b)?(\d)', d['p'])
                n['step'], n['alter'], n['oct'] = pm.group(1), {'#': 1, 'b': -1, None: 0}[pm.group(2)], int(pm.group(3))
            out.append(n)
            if close:
                grp = None
        return out

    @staticmethod
    def duration(n):
        base = DUR[n['dur']][0]
        return base * 3 // 2 if n['dot'] else base

    @staticmethod
    def assign_beams(notes):
        groups = {}
        for i, n in enumerate(notes):
            if n.get('grp'):
                groups.setdefault(n['grp'], []).append(i)
        for idxs in groups.values():
            if len(idxs) < 2:
                continue
            for k, i in enumerate(idxs):
                notes[i]['beams'] = ['begin' if k == 0 else 'end' if k == len(idxs) - 1 else 'continue']
            is16 = [notes[i]['dur'] in ('s', 'g') for i in idxs]
            k = 0
            while k < len(idxs):
                if not is16[k]:
                    k += 1; continue
                j = k
                while j + 1 < len(idxs) and is16[j + 1]:
                    j += 1
                if j > k:
                    for q in range(k, j + 1):
                        notes[idxs[q]]['beams'].append('begin' if q == k else 'end' if q == j else 'continue')
                else:
                    notes[idxs[k]]['beams'].append('forward hook' if k == 0 else 'backward hook')
                k = j + 1

    @staticmethod
    def direction(text):
        if text in DYNAMICS:
            return f'<direction placement="below"><direction-type><dynamics><{text}/></dynamics></direction-type></direction>'
        if text == '<':
            return '<direction placement="below"><direction-type><wedge type="crescendo"/></direction-type></direction>'
        if text == '>':
            return '<direction placement="below"><direction-type><wedge type="diminuendo"/></direction-type></direction>'
        if text == '|':
            return '<direction placement="below"><direction-type><wedge type="stop"/></direction-type></direction>'
        return f'<direction placement="below"><direction-type><words font-style="italic">{escape(text)}</words></direction-type></direction>'

    # ------------------------------------------------------------------
    def build(self):
        x = []; a = x.append
        a('<?xml version="1.0" encoding="UTF-8" standalone="no"?>')
        a('<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">')
        a('<score-partwise version="4.0">')
        a(f'  <work><work-title>{escape(self.title)}</work-title></work>')
        ident = f'<creator type="composer">{escape(self.composer)}</creator>' if self.composer else ''
        if self.arranger:
            ident += f'<creator type="arranger">{escape(self.arranger)}</creator>'
        a(f'  <identification>{ident}<rights>{escape(self.rights)}</rights>'
          '<encoding><software>handmatige transcriptie van de orkestpartij</software></encoding></identification>')
        a(f'  <part-list><score-part id="P1"><part-name>{escape(self.part)}</part-name>'
          '<score-instrument id="P1-I1"><instrument-name>Trumpet in Bb</instrument-name></score-instrument></score-part></part-list>')
        a('  <part id="P1">')
        key, beats, beat_type = 0, 4, 4
        tie_open = False
        problems = []
        for idx, num in enumerate(self.order):
            s, o = self.M[num]
            notes = self.parse(s)
            self.assign_beams(notes)
            attrs = f' implicit="yes"' if o.get('pickup') else ''
            a(f'    <measure number="{num}"{attrs}>')
            if o.get('newline'):
                a('      <print new-system="yes"/>')   # begint op een nieuwe regel (bijv. de coda)
            if o.get('repeat_fwd'):
                a('      <barline location="left"><bar-style>heavy-light</bar-style><repeat direction="forward"/></barline>')
            if o.get('ending') or o.get('ending_start'):
                en = o['ending'][0] if o.get('ending') else o['ending_start']
                a(f'      <barline location="left"><ending number="{en}" type="start">{en}.</ending></barline>')
            first = idx == 0
            if first or 'key' in o or 'time' in o:
                if 'key' in o: key = o['key']
                if 'time' in o: beats, beat_type = o['time']
                a('      <attributes>')
                if first: a(f'        <divisions>{DIV}</divisions>')
                if first or 'key' in o: a(f'        <key><fifths>{key}</fifths></key>')
                if first or 'time' in o: a(f'        <time><beats>{beats}</beats><beat-type>{beat_type}</beat-type></time>')
                if first:
                    a('        <clef><sign>G</sign><line>2</line></clef>')
                    if self.transpose:
                        a(f'        <transpose><diatonic>{self.transpose[0]}</diatonic><chromatic>{self.transpose[1]}</chromatic></transpose>')
                a('      </attributes>')
            if o.get('multirest'):
                a(f'      <attributes><measure-style><multiple-rest>{o["multirest"]}</multiple-rest></measure-style></attributes>')
            if o.get('rehearsal'):
                a(f'      <direction placement="above"><direction-type><rehearsal enclosure="square" font-weight="bold">{escape(o["rehearsal"])}</rehearsal></direction-type></direction>')
            if o.get('segno'):
                a('      <direction placement="above"><direction-type><segno/></direction-type><sound segno="segno"/></direction>')
            if o.get('coda'):
                # begin van de coda: coda-teken + tekst; de speler springt hierheen na "To Coda"
                a('      <direction placement="above"><direction-type><coda/></direction-type><direction-type><words font-weight="bold">Coda</words></direction-type><sound coda="coda"/></direction>')
            if o.get('words') or o.get('tempo'):
                # metronoomgetal in dezelfde tekstregel: OSMD zet een los metronoom-element over de tekst heen
                # tempo telt in tellen per minuut; in 6/8 is de tel een gepunteerde kwart (tempo_unit='♩.')
                txt = (o.get('words') or '') + (f'  {o.get("tempo_unit", "♩")} = {o["tempo"]}' if o.get('tempo') else '')
                snd = f'<sound tempo="{o["tempo"]}"/>' if o.get('tempo') else ''
                a(f'      <direction placement="above"><direction-type><words font-weight="bold" font-size="12">{escape(txt.strip())}</words></direction-type>{snd}</direction>')
            if o.get('italic'):
                a(f'      <direction placement="above"><direction-type><words font-style="italic" font-weight="bold">{escape(o["italic"])}</words></direction-type></direction>')
            if o.get('dyn'):
                a('      ' + self.direction(o['dyn']))
            if o.get('below'):
                a('      ' + self.direction(o['below']))
            if o.get('wedge'):
                a(f'      <direction placement="below"><direction-type><wedge type="{o["wedge"]}"/></direction-type></direction>')
            measure_len = beats * DIV * 4 // beat_type
            key_alt = {st: (1 if key > 0 else -1) for st in (('F', 'C', 'G', 'D', 'A', 'E', 'B')[:key] if key > 0 else ('B', 'E', 'A', 'D', 'G', 'C', 'F')[:-key])}
            meas_acc, tup_count, total = {}, 0, 0
            if o.get('tie_in'):
                tie_open = True  # overbinding loopt door vanuit de maat vóór de volta (2e keer)
            for n in notes:
                if 'dir' in n:
                    a('      ' + self.direction(n['dir'])); continue
                if n.get('mr'):
                    ferm = '<notations><fermata type="upright"/></notations>' if n.get('ferm') else ''
                    a(f'      <note><rest measure="yes"/><duration>{measure_len}</duration>{ferm}</note>')
                    total += measure_len; continue
                d = self.duration(n)
                total += d
                p = ['      <note>']
                if n['grace']: p.append('<grace slash="no"/>')
                if n['rest']: p.append('<rest/>')
                else:
                    alt = f'<alter>{n["alter"]}</alter>' if n['alter'] else ''
                    p.append(f'<pitch><step>{n["step"]}</step>{alt}<octave>{n["oct"]}</octave></pitch>')
                if not n['grace']: p.append(f'<duration>{d}</duration>')
                tie_stop = tie_open and not n['rest']
                if tie_stop: p.append('<tie type="stop"/>')
                if n['tie']: p.append('<tie type="start"/>')
                p.append(f'<type>{DUR[n["dur"]][1]}</type>')
                if n['dot']: p.append('<dot/>')
                if not n['rest']:
                    kk = (n['step'], n['oct'])
                    cur = meas_acc.get(kk, key_alt.get(n['step'], 0))
                    if n['alter'] != cur and not tie_stop:
                        p.append(f'<accidental>{ACC_NAME[n["alter"]]}</accidental>')
                    elif n['cautionary']:
                        p.append(f'<accidental parentheses="yes">{ACC_NAME[n["alter"]]}</accidental>')
                    meas_acc[kk] = n['alter']
                if n['dur'] == 'te':
                    p.append('<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>')
                for lvl, b in enumerate(n.get('beams', []), 1):
                    p.append(f'<beam number="{lvl}">{b}</beam>')
                nots = []
                if tie_stop: nots.append('<tied type="stop"/>')
                if n['tie']: nots.append('<tied type="start"/>')
                if n['slur_stop']: nots.append('<slur type="stop" number="1"/>')
                if n['slur_start']: nots.append('<slur type="start" number="1"/>')
                if n['dur'] == 'te':
                    if tup_count % 3 == 0: nots.append('<tuplet type="start" bracket="no" show-number="actual"/>')
                    elif tup_count % 3 == 2: nots.append('<tuplet type="stop"/>')
                    tup_count += 1
                if n['ferm']: nots.append('<fermata type="upright"/>')
                arts = ''.join(['<accent/>' if n['acc'] else '', '<strong-accent type="down"/>' if n['marc'] else '',
                                '<staccato/>' if n['stacc'] else '', '<tenuto/>' if n['ten'] else '',
                                '<caesura/>' if n['caes'] else '', '<breath-mark/>' if n['breath'] else ''])
                if arts: nots.append(f'<articulations>{arts}</articulations>')
                if nots: p.append('<notations>' + ''.join(nots) + '</notations>')
                p.append('</note>')
                a(''.join(p))
                if not n['rest'] and not n['grace']:
                    tie_open = n['tie']
            if o.get('wedge'):
                a('      <direction placement="below"><direction-type><wedge type="stop"/></direction-type></direction>')
            if o.get('fine'):
                a('      <direction placement="below"><direction-type><words font-style="italic" font-weight="bold">Fine</words></direction-type><sound fine="yes"/></direction>')
            if o.get('tocoda'):
                # alleen tekst (geen coda-element), anders ziet de speler dit voor het begin van de coda aan
                a('      <direction placement="above"><direction-type><words font-weight="bold">To Coda ⊕</words></direction-type><sound tocoda="coda"/></direction>')
            if o.get('ds'):
                a(f'      <direction placement="above"><direction-type><words font-weight="bold">{escape(o["ds"] if isinstance(o["ds"], str) else "D.S. al Coda")}</words></direction-type><sound dalsegno="segno"/></direction>')
            if o.get('dc'):
                a('      <direction placement="below"><direction-type><words font-style="italic" font-weight="bold">D.C.</words></direction-type><sound dacapo="yes"/></direction>')
            end_r = o.get('ending') or o.get('ending_end')
            if o.get('repeat_bwd') or o.get('bar') or end_r:
                style = 'light-heavy' if o.get('repeat_bwd') else o.get('bar')
                inner = f'<bar-style>{style}</bar-style>' if style else ''
                if end_r: inner += f'<ending number="{end_r[0]}" type="{end_r[1]}"/>'
                if o.get('repeat_bwd'): inner += '<repeat direction="backward"/>'
                a(f'      <barline location="right">{inner}</barline>')
            a('    </measure>')
            if total != measure_len and not o.get('pickup'):
                problems.append(f'maat {num}: {total / DIV} kwarten, verwacht {measure_len / DIV}')
        a('  </part>')
        a('</score-partwise>')
        for p in problems:
            print('WAARSCHUWING', p, file=sys.stderr)
        return '\n'.join(x) + '\n', problems
