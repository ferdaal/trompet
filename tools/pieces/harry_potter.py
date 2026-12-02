"""Highlights from Harry Potter (John Williams, arr. Michael Story) - 2nd Bb Trumpet.
Getranscribeerd van de orkestpartij. Maatnummers en oefennummers zoals op het blad."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from mxl import Piece

P = Piece('Highlights from Harry Potter', composer='John Williams', arranger='Michael Story',
          part='2nd Bb Trumpet',
          rights='Muziek: John Williams, arrangement: Michael Story. Transcriptie uitsluitend voor eigen studiegebruik.')
m = P.m

# ---------------- Mysteriously: opmaat + lange rust ----------------
m(0, "r:q", pickup=True, time=(3, 4), key=1, words="Mysteriously")
P.rests(1, 8)
P.rests(9, 8, rehearsal="9")
P.rests(17, 8, rehearsal="17")
P.rests(25, 10, rehearsal="25")
P.rests(35, 8, rehearsal="35")
P.rests(43, 6, rehearsal="43")
P.M[48][1]['bar'] = 'light-light'
m(49, "R", time=(4, 4), rehearsal="49")

# ---------------- 50-57 ----------------
m(50, "{mf} [G4:e* G4:e* G4:e* G4:e*] [G4:e* G4:e* F#4:e* G4:e*]")
m(51, "Ab4:q>( [G4:e*) F#4:e*] G4:q* E4:q*")
m(52, "E4:q>- [E4:e* D#4:e*] E4:q* C4:q(")
m(53, "B3:q*) [B3:e* E4:e*] F#4:h>")
m(54, "[G4:e* G4:e* G4:e* G4:e*] [G4:e* G4:e* F#4:e* G4:e*]")
m(55, "Bb4:q>( [Ab4:e*) G4:e*] Ab4:q* F4:q*")
m(56, "Ab4:q>( [G4:e*) F#4:e*!] G4:q* E4:q*")
m(57, "E4:h B3:h")
P.rests(58, 9, rehearsal="58")
m(67, "r:h {<} F#4:h {|}")
m(68, "G4:q^ r:q {f} B4:h>")

# ---------------- 69-76 (herhaling van 50-57, ander slot) ----------------
m(69, "[G4:e* G4:e* G4:e* G4:e*] [G4:e* G4:e* F#4:e* G4:e*]", rehearsal="69")
m(70, "Ab4:q>( [G4:e*) F#4:e*] G4:q* E4:q*")
m(71, "E4:q>- [E4:e* D#4:e*] E4:q* C4:q(")
m(72, "B3:q*) [B3:e* E4:e*] F#4:h>")
m(73, "[G4:e* G4:e* G4:e* G4:e*] [G4:e* G4:e* F#4:e* G4:e*]")
m(74, "Bb4:q>( [Ab4:e*) G4:e*] Ab4:q* F4:q*")
m(75, "Ab4:q>( [G4:e*) F#4:e*!] G4:q* E4:q*")
m(76, "E4:h G4:h", bar='light-light')

# ---------------- 77: 1 mol ----------------
m(77, "[E4:e( F4:e] G4:q) G4:q G4:q", key=-1, rehearsal="77")
m(78, "A4:h A4:q( G4:q)")
m(79, "A4:q. A4:e G4:q A4:q")
m(80, "F#4:q F4:q D#4:h")
P.rests(81, 2)
m(83, "{>} A4:q. A4:e F4:q", time=(3, 4))
m(84, "D4:q. D4:e Bb3:q {|}")
P.rests(85, 2, below="rit.")
P.M[86][1]['bar'] = 'light-light'

# ---------------- 87 Moderato ----------------
m(87, "{mf} [F4:e* F4:e*] F4:q> F4:q-", rehearsal="87", words="Moderato")
m(88, "[F4:e* F4:e*] F4:q> F4:q-")
m(89, "[F4:e* F4:e*] F4:q> F4:q-")
m(90, "D4:q E4:h")
P.rests(91, 4)
m(95, "[F4:e* F4:e*] F4:q> F4:q-", rehearsal="95")
m(96, "[F4:e* F4:e*] F4:q> F4:q-")
m(97, "[F4:e* F4:e*] F4:q> F4:q-")
m(98, "F4:q G4:h")
m(99, "[A4:e F4:e] Ab4:q F4:q")
m(100, "[A4:e F4:e] Ab4:q F4:q")
m(101, "{>} F4:h. {|}")
P.rests(102, 2, below="rit.")
P.M[103][1]['bar'] = 'light-light'

# ---------------- 104 Warmly ----------------
P.rests(104, 12, rehearsal="104", words="Warmly")
m(116, "{mp} D4:h.")
m(117, "{cresc.} E4:h.")
m(118, "Bb3:q( C4:q D4:q)")
m(119, "[E4:e( F4:e] G4:q A4:q)")
m(120, "F4:h.")
m(121, "{<} {rit.} Bb4:q( C5:h) {|}")
m(122, "{f} {a tempo} C5:h.>~", rehearsal="122")
m(123, "C5:h.")
m(124, "F4:h.")
m(125, "D4:h./", bar='light-light')

# ---------------- 126 Faster ----------------
m(126, "A4:h.~", rehearsal="126", words="Faster")
m(127, "A4:h.~")
m(128, "A4:h.~")
m(129, "{rit.} A4:h r:q")
m(130, "{ff} [G4:e( A4:e~] A4:hF)", bar='light-heavy')

if __name__ == '__main__':
    xml, problems = P.build()
    open(sys.argv[1], 'w', encoding='utf-8').write(xml)
    print('maten:', len(P.order), '| problemen:', len(problems))
