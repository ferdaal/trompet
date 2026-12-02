"""Genereert MusicXML voor 'Eurovisie Mars' (2e trompet in Bes) uit een compacte notatie.

Notatie per maat: tokens gescheiden door spaties.
  [  ... ]     waardebalk-groep (beam)
  PITCH:DUR    bv. G4:e  C#4:q.  Bb4:h   r:e (rust)
  DUR          s=16e, e=8e, q=kwart, h=half, '.'=punt, te=triool-8e, g=voorslag (16e)
  modifiers    > accent, - tenuto, ~ overbinding naar volgende noot
"""
import re, sys
from xml.sax.saxutils import escape

DIV = 12
DUR = {'s': (3, '16th'), 'e': (6, 'eighth'), 'q': (12, 'quarter'), 'h': (24, 'half'),
       'te': (4, 'eighth'), 'g': (0, '16th')}

M = {}  # nummer -> (tokens, opties)
def m(n, s, **o): M[n] = (s, o)

# ---------------- Deel 1 (Marcia) ----------------
m(1,  "[G4:e.> G4:s>] G4:q>~", words="Marcia", dyn="f")
m(2,  "[G4:e G4:s> G4:s>] [G4:e> G4:e>]")
m(3,  "[G4:e> G4:s> G4:s>] [B4:e> D5:e>]")
m(4,  "G4:e> r:e G4:q>")
m(5,  "E4:q> [E4:e> F4:e>]", repeat_fwd=True)
m(6,  "G4:q> E4:q>")
m(7,  "[G4:e> G4:s> G4:s>] [D5:e> G5:e>]")
m(8,  "[E5:e> G5:e>] [E5:e> C5:e>]")
m(9,  "A4:q> A4:q>")
m(10, "G4:q> [G4:e> A4:e>]")
m(11, "[B4:e> A4:e>] [B4:e> C5:e>]")
m(12, "B4:e> r:e G4:q>")
m(13, "E4:q> [E4:e> F4:e>]")
m(14, "G4:q> E4:q>")
m(15, "[G4:e> G4:s> G4:s>] [D5:e> G5:e>]")
m(16, "[E5:e> G5:e>] [E5:e> C5:e>]")
m(17, "A4:q> G4:q>")
m(18, "[G4:e> G4:s> G4:s>] [G4:e> G4:e>]")
m(19, "[C5:e> C5:s> C5:s>] [E5:e> G5:e>]")
m(20, "C5:e> r:e G4:q>", ending=(1, 'stop'), repeat_bwd=True)
m(21, "[C5:e> G4:s> G4:s>] [G4:e> G4:e>]", ending=(2, 'discontinue'), wedge='diminuendo', bar='light-light')
m(22, "G4:h>~", dyn="mf")
m(23, "[G4:e G4:s> G4:s>] [G4:e> G4:e>]")
m(24, "G4:h>~")
m(25, "[G4:e G4:s> G4:s>] [G4:e> G4:e>]")
m(26, "G4:h>~")
m(27, "[G4:e G4:s> G4:s>] [G#4:e> G#4:e>]")
m(28, "[A4:e> A4:s> A4:s>] [D5:e> D5:e>]")
m(29, "G5:e> r:e G4:q>", bar='light-light')
m(30, "E4:q> [E4:e> F4:e>]")
m(31, "G4:q> E4:q>")
m(32, "[G4:e> G4:s> G4:s>] [D5:e> G5:e>]")
m(33, "[E5:e> G5:e>] [E5:e> C5:e>]")
m(34, "A4:q> A4:q>")
m(35, "G4:q> [G4:e> A4:e>]")
m(36, "[B4:e> A4:e>] [B4:e> C5:e>]")
m(37, "B4:e> r:e G4:q>")
m(38, "E4:q> [E4:e> F4:e>]")
m(39, "G4:q> E4:q>")
m(40, "[G4:e> G4:s> G4:s>] [D5:e> G5:e>]")
m(41, "[E5:e> G5:e>] [E5:e> C5:e>]")
m(42, "A4:q> G4:q>")
m(43, "[G4:e> G4:s> G4:s>] [G4:e> G4:e>]")
m(44, "[C5:e> C5:s> C5:s>] [E5:e> G5:e>]")
m(45, "C5:e> r:e r:e [C5:s> C5:s>]", bar='light-light')
m(46, "[C5:te> G4:te> C5:te>] [E5:te> G5:te> E5:te>]")
m(47, "C5:e> r:e r:q", fine=True, bar='light-heavy')

# ---------------- Trio (1 mol) ----------------
m(48, "F4:h", key=-1, words="Trio", dyn="mf")
m(49, "G4:q. G4:e", words_italic="legato")
m(50, "[A4:e> D5:s> D5:s>] [A4:e> D5:e>]")
m(51, "F5:q> C5:q")
m(52, "Bb4:q F4:q")
m(53, "F4:q F4:q")
m(54, "[F4:e C5:s> C5:s>] [C5:e> C5:e>]")
m(55, "[C5:e> C5:e>] [C5:e> C5:e>]")
m(56, "C#4:h")
m(57, "C#4:q. C#4:e")
m(58, "[D4:e A4:s> A4:s>] [A4:e> A4:e>]")
m(59, "D5:q> D4:q")
m(60, "Bb4:q A4:q")
m(61, "G4:q F4:q")
m(62, "[E4:e C5:s> C5:s>] [C5:e> C5:e>]")
m(63, "[C5:e> C5:e>] [C5:e> C5:e>]")
m(64, "F4:h")
m(65, "G4:q. G4:e")
m(66, "[A4:e> D5:s> D5:s>] [A4:e> D5:e>]")
m(67, "F5:q> C5:q")
m(68, "Bb4:q F4:q")
m(69, "F4:q F4:q")
m(70, "[F4:e C5:s> C5:s>] [C5:e> C5:e>]")
m(71, "[C5:e> C5:e>] [C5:e> C5:e>]")
m(72, "F4:h")
m(73, "E4:q. E4:e")
m(74, "F4:q E4:q")
m(75, "F4:q D4:q")
m(76, "[C4:e C5:s> C5:s>] [C5:e> C5:e>]")
m(77, "[C5:e> C5:e>] [C5:e> C5:e>]")
m(78, "[F5:e> C5:s> C5:s>] [A4:e> C5:e>]")
m(79, "F5:e> r:e [F4:g G4:g G#4:g] A4:e> r:e", bar='light-light')

# ---------------- Overgang ----------------
m(80, "MR", multirest=2)
m(81, "MR")
m(82, "Bb4:q> Bb4:q>", dyn="ff")
m(83, "[A4:e> A4:s> A4:s>] A4:e> r:e")
m(84, "MR", multirest=2)
m(85, "MR")
m(86, "D5:q> D5:q>")
m(87, "C#5:e>- r:e r:q")
m(88, "[E4:e.> E4:s>] [E4:e> E4:e>]")
m(89, "[F4:e> F4:e>] r:q")
m(90, "[E4:e.> E4:s>] [E4:e> E4:e>]")
m(91, "[F4:e> F4:e>] r:q")
m(92, "[E4:e.> E4:s>] F4:q>")
m(93, "[E4:e.> E4:s>] F4:q>")
m(94, "[E4:e> C5:s> C5:s>] [E5:s> C5:s> E5:s> G5:s>]")
m(95, "[C5:e> C5:s> C5:s>] [C5:e> C5:e>]", wedge='crescendo', bar='light-light')

# ---------------- Grandioso ----------------
m(96,  "F4:h>", words="Grandioso", dyn="ff")
m(97,  "G4:q.> G4:e>")
m(98,  "[A4:e> D5:s> D5:s>] [A4:e> D5:e>]")
m(99,  "F5:q> C5:q>")
m(100, "Bb4:q> F4:q>")
m(101, "F4:q> F4:q>")
m(102, "[F4:e> C5:s> C5:s>] [C5:e> C5:e>]")
m(103, "[C5:e> C5:e>] [C5:e> C5:e>]")
m(104, "C#4:h>")
m(105, "C#4:q.> C#4:e>")
m(106, "[D4:e> A4:s> A4:s>] [A4:e> A4:e>]")
m(107, "D5:q> D4:q>")
m(108, "Bb4:q> A4:q>")
m(109, "G4:q> F4:q>")
m(110, "[E4:e> C5:s> C5:s>] [C5:e> C5:e>]")
m(111, "[C5:e> C5:e>] [C5:e> C5:e>]")
m(112, "F4:h>")
m(113, "G4:q.> G4:e>")
m(114, "[A4:e> D5:s> D5:s>] [A4:e> D5:e>]")
m(115, "F5:q> C5:q>")
m(116, "Bb4:q> F4:q>")
m(117, "F4:q> F4:q>")
m(118, "[F4:e> C5:s> C5:s>] [C5:e> C5:e>]")
m(119, "[C5:e> C5:e>] [C5:e> C5:e>]")
m(120, "F4:h>")
m(121, "E4:q.> E4:e>")
m(122, "F4:q> E4:q>")
m(123, "F4:q> D4:q>")
m(124, "[C4:e> C5:s> C5:s>] [C5:e> C5:e>]")
m(125, "[C5:e> C5:e>] [C5:e> C5:e>]")
m(126, "[F5:e> C5:s> C5:s>] [A4:e> C5:e>]")
m(127, "F5:e> r:e [F4:g G4:g G#4:g] A4:e> r:e", dc=True, bar='light-heavy')

TOK = re.compile(r'^(?P<p>r|[A-G](?:#|b)?\d):(?P<d>te|s|e|q|h|g)(?P<dot>\.?)(?P<mods>[>\-~]*)$')

def parse(s):
    """-> lijst van noot-dicts met beamgroep-index"""
    out, grp, gid = [], None, 0
    for raw in s.split():
        if raw == 'MR':
            out.append({'mr': True}); continue
        t = raw
        open_ = t.startswith('[')
        close = t.endswith(']')
        t = t.strip('[]')
        if open_:
            gid += 1; grp = gid
        mt = TOK.match(t)
        if not mt:
            raise ValueError(f'onbekend token {raw!r}')
        d = mt.groupdict()
        n = {'rest': d['p'] == 'r', 'dur': d['d'], 'dot': bool(d['dot']),
             'acc': '>' in d['mods'], 'ten': '-' in d['mods'], 'tie': '~' in d['mods'],
             'grp': grp, 'grace': d['d'] == 'g'}
        if not n['rest']:
            pm = re.match(r'([A-G])(#|b)?(\d)', d['p'])
            n['step'], n['alter'], n['oct'] = pm.group(1), {'#': 1, 'b': -1, None: 0}[pm.group(2)], int(pm.group(3))
        out.append(n)
        if close:
            grp = None
    return out

def duration(n):
    base = DUR[n['dur']][0]
    return base * 3 // 2 if n['dot'] else base

def assign_beams(notes):
    groups = {}
    for i, n in enumerate(notes):
        if n.get('grp'):
            groups.setdefault(n['grp'], []).append(i)
    for idxs in groups.values():
        if len(idxs) < 2:
            continue
        for k, i in enumerate(idxs):
            b1 = 'begin' if k == 0 else 'end' if k == len(idxs) - 1 else 'continue'
            notes[i]['beams'] = [b1]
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

ACC_NAME = {1: 'sharp', -1: 'flat', 0: 'natural'}

def build():
    x = []
    a = x.append
    a('<?xml version="1.0" encoding="UTF-8" standalone="no"?>')
    a('<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">')
    a('<score-partwise version="4.0">')
    a('  <work><work-title>Eurovisie Mars</work-title></work>')
    a('  <identification><creator type="composer">Van Holland</creator>'
      '<rights>Worldcopyright 1958 Muziekuitgeverij A. Dreissen (Basart B.V.) / Tierolff-Muziekcentrale. Transcriptie uitsluitend voor eigen studiegebruik.</rights>'
      '<encoding><software>handmatige transcriptie van de orkestpartij</software></encoding></identification>')
    a('  <part-list><score-part id="P1"><part-name>2e Trompet in Bes</part-name>'
      '<score-instrument id="P1-I1"><instrument-name>Trumpet in Bb</instrument-name></score-instrument></score-part></part-list>')
    a('  <part id="P1">')
    key = 0
    tie_open = False
    for num in sorted(M):
        s, o = M[num]
        notes = parse(s)
        assign_beams(notes)
        a(f'    <measure number="{num}">')
        # linker barline
        if o.get('repeat_fwd'):
            a('      <barline location="left"><bar-style>heavy-light</bar-style><repeat direction="forward"/></barline>')
        if o.get('ending'):
            a(f'      <barline location="left"><ending number="{o["ending"][0]}" type="start">{o["ending"][0]}.</ending></barline>')
        if num == 1 or 'key' in o:
            if 'key' in o:
                key = o['key']
            a('      <attributes>')
            if num == 1:
                a(f'        <divisions>{DIV}</divisions>')
            a(f'        <key><fifths>{key}</fifths></key>')
            if num == 1:
                a('        <time><beats>2</beats><beat-type>4</beat-type></time>')
                a('        <clef><sign>G</sign><line>2</line></clef>')
                a('        <transpose><diatonic>-1</diatonic><chromatic>-2</chromatic></transpose>')
            a('      </attributes>')
        if o.get('multirest'):
            a(f'      <attributes><measure-style><multiple-rest>{o["multirest"]}</multiple-rest></measure-style></attributes>')
        if o.get('words'):
            a(f'      <direction placement="above"><direction-type><words font-weight="bold" font-size="12">{escape(o["words"])}</words></direction-type></direction>')
        if o.get('words_italic'):
            a(f'      <direction placement="above"><direction-type><words font-style="italic" font-weight="bold">{escape(o["words_italic"])}</words></direction-type></direction>')
        if o.get('dyn'):
            a(f'      <direction placement="below"><direction-type><dynamics><{o["dyn"]}/></dynamics></direction-type></direction>')
        if o.get('wedge'):
            a(f'      <direction placement="below"><direction-type><wedge type="{o["wedge"]}"/></direction-type></direction>')
        key_alt = {'B': -1} if key == -1 else {}
        meas_acc = {}
        tup_count = 0
        total = 0
        for i, n in enumerate(notes):
            if n.get('mr'):
                a(f'      <note><rest measure="yes"/><duration>{2*DIV}</duration></note>')
                total += 2 * DIV
                continue
            d = duration(n)
            total += d
            parts = ['      <note>']
            if n['grace']:
                parts.append('<grace slash="no"/>')
            if n['rest']:
                parts.append('<rest/>')
            else:
                alt = f'<alter>{n["alter"]}</alter>' if n['alter'] else ''
                parts.append(f'<pitch><step>{n["step"]}</step>{alt}<octave>{n["oct"]}</octave></pitch>')
            if not n['grace']:
                parts.append(f'<duration>{d}</duration>')
            this_tie_stop = tie_open and not n['rest']
            if this_tie_stop:
                parts.append('<tie type="stop"/>')
            if n['tie']:
                parts.append('<tie type="start"/>')
            parts.append(f'<type>{DUR[n["dur"]][1]}</type>')
            if n['dot']:
                parts.append('<dot/>')
            if not n['rest']:
                kk = (n['step'], n['oct'])
                cur = meas_acc.get(kk, key_alt.get(n['step'], 0))
                if n['alter'] != cur and not this_tie_stop:
                    parts.append(f'<accidental>{ACC_NAME[n["alter"]]}</accidental>')
                meas_acc[kk] = n['alter']
            if n['dur'] == 'te':
                parts.append('<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>')
            for lvl, b in enumerate(n.get('beams', []), 1):
                parts.append(f'<beam number="{lvl}">{b}</beam>')
            nots = []
            if this_tie_stop:
                nots.append('<tied type="stop"/>')
            if n['tie']:
                nots.append('<tied type="start"/>')
            if n['dur'] == 'te':
                if tup_count % 3 == 0:
                    nots.append('<tuplet type="start" bracket="no" show-number="actual"/>')
                elif tup_count % 3 == 2:
                    nots.append('<tuplet type="stop"/>')
                tup_count += 1
            arts = ''.join(['<accent/>' if n['acc'] else '', '<tenuto/>' if n['ten'] else ''])
            if arts:
                nots.append(f'<articulations>{arts}</articulations>')
            if nots:
                parts.append('<notations>' + ''.join(nots) + '</notations>')
            parts.append('</note>')
            a(''.join(parts))
            if not n['rest'] and not n['grace']:
                tie_open = n['tie']
        if o.get('wedge'):
            a('      <direction placement="below"><direction-type><wedge type="stop"/></direction-type></direction>')
        if o.get('fine'):
            a('      <direction placement="below"><direction-type><words font-style="italic" font-weight="bold">Fine</words></direction-type><sound fine="yes"/></direction>')
        if o.get('dc'):
            a('      <direction placement="below"><direction-type><words font-style="italic" font-weight="bold">D.C.</words></direction-type><sound dacapo="yes"/></direction>')
        # rechter barline
        rb = []
        if o.get('repeat_bwd') or o.get('bar') or (o.get('ending') and o['ending'][1]):
            style = 'light-heavy' if o.get('repeat_bwd') else o.get('bar')
            inner = f'<bar-style>{style}</bar-style>' if style else ''
            if o.get('ending'):
                inner += f'<ending number="{o["ending"][0]}" type="{o["ending"][1]}"/>'
            if o.get('repeat_bwd'):
                inner += '<repeat direction="backward"/>'
            a(f'      <barline location="right">{inner}</barline>')
        a('    </measure>')
        if total != 2 * DIV:
            print(f'WAARSCHUWING maat {num}: duur {total/DIV} kwarten', file=sys.stderr)
    a('  </part>')
    a('</score-partwise>')
    return '\n'.join(x) + '\n'

if __name__ == '__main__':
    xml = build()
    open(sys.argv[1], 'w', encoding='utf-8').write(xml)
    print('maten:', len(M))
