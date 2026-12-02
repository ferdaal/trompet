"""Danza Fiera, naar de Spaanse Dans op. 12 nr. 4 (Moritz Moszkowski, arr. Vincent Terlouw) - Trumpet (Bb) 2.
Toonhoogtes uitgelezen uit de PDF (Bravura-notatiefont), ritme per maat nagelezen. Maat-, oefenletters en tempo's zoals op het blad."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from mxl import Piece

P = Piece('Danza Fiera', composer='Moritz Moszkowski, arr. Vincent Terlouw', part='Trumpet (Bb) 2',
          rights='Arrangement © 2026 Vincent Terlouw. Published by Naklank, Rotterdam. Transcriptie uitsluitend voor eigen studiegebruik.')
m = P.m

# ---------------- Allegro comodo ♩=114 ----------------
P.rests(1, 2, time=(3, 4), words="Allegro comodo", tempo=114)
m(3, "{f} C5:q G4:q. E4:e")
m(4, "B4:h.>")
m(5, "A4:q B4:q. C5:e")
m(6, "B4:q E4:h-")
m(7, "A4:q F#4:h")
m(8, "{>} G#4:h.> {|}")
P.rests(9, 2)
m(11, "D4:h.")
m(12, "D4:h.,")
m(13, "{f} C4:q> C4:q.> C4:e>")
m(14, "C4:q> C4:q> r:q")
m(15, "R", bar='light-light')

# ---------------- A  Con fuoco ♩=156 ----------------
P.rests(16, 21, rehearsal="A", words="Con fuoco", tempo=156)
m(37, "r:q {f} C4:q* D4:q*")
m(38, "E4:q>* A4:h>~")
m(39, "A4:q E4:q* D4:q*")
m(40, "C4:q>* C4:h>~")
m(41, "C4:q C4:q* C4:q*")
m(42, "E4:q>* E4:h>~")
m(43, "E4:q E4:q* F#4:q*")
m(44, "G4:q* r:q r:q")
m(45, "R", bar='light-light')

# ---------------- B ----------------
P.rests(46, 7, rehearsal="B")
m(53, "r:q {f} C4:q* D4:q*")
m(54, "E4:q>* A4:h>~")
m(55, "A4:q E4:q* D4:q*")
m(56, "C4:q>* C4:h>~")
m(57, "C4:q C4:q* C4:q*")
m(58, "E4:q>* E4:h>~")
m(59, "E4:q E4:q* F#4:q*")
m(60, "G4:q* r:q r:q")
m(61, "G4:q> r:q r:q", bar='light-light')

# ---------------- C ----------------
m(62, "{ff} E4:h.>", rehearsal="C")
m(63, "F4:h.>")
m(64, "E4:q E4:q E4:q", repeat_fwd=True)
m(65, "C4:h C4:q")
m(66, "D4:h.")
m(67, "D4:q> G4:h")
m(68, "D4:q D4:q D4:q")
m(69, "Bb4:h Bb4:q")
m(70, "C4:h.")
m(71, "C4:q> F4:h")
m(72, "C5:q C5:q C5:q")
m(73, "C5:q [F4:e E4:e] [D4:e E4:e]")
m(74, "B4:q E4:h")
m(75, "C4:q [D4:e C4:e] [D4:e E4:e]")
m(76, "G#4:q G#4:h")
m(77, "F#4:q F#4:h")
m(78, "G#4:h.~", ending_start=1)
m(79, "G#4:q r:q r:q", ending_end=(1, 'stop'), repeat_bwd=True)
m(80, "G#4:h.~", ending_start=2)
m(81, "G#4:q r:q r:q", ending_end=(2, 'discontinue'), bar='light-light')

# ---------------- D  Allegro comodo ♩=114 ----------------
m(82, "{f} C5:h.>", rehearsal="D", words="Allegro comodo", tempo=114)
m(83, "D5:h.>")
P.rests(84, 23)
m(107, "RF", bar='light-light')

# ---------------- E  Con fuoco ♩=160 ----------------
m(108, "{ff} F4:q> F4:q> F4:q>", rehearsal="E", words="Con fuoco", tempo=160)
m(109, "F4:q> F4:q>- r:q")
m(110, "E4:q> E4:q> E4:q>")
m(111, "E4:q> E4:q>- r:q")
m(112, "{p} E4:h.(")
m(113, "G4:h.")
m(114, "E4:h.")
m(115, "{<} G4:h.) {|}")
m(116, "{ff} F4:q> F4:q> F4:q>")
m(117, "F4:q> F4:q>- r:q")
m(118, "E4:q> E4:q> E4:q>")
m(119, "E4:q> E4:q>- r:q")
m(120, "{mp} G4:h G4:q")
m(121, "F#4:h D4:q")
m(122, "{<} G4:q> A4:q> A4:q>", italic="molto rit.")
m(123, "B4:q> B4:q> B4:q> {|}", bar='light-light')

# ---------------- F  Allegro con brio ♩=135 ----------------
m(124, "{ff} C4:q E4:q. G4:e", rehearsal="F", words="Allegro con brio", tempo=135)
m(125, "F4:q D4:h-")
m(126, "C5:q G4:q. E4:e")
m(127, "G4:h.>")
m(128, "A4:q B4:q. C5:e")
m(129, "B4:q E4:h-")
m(130, "A4:q F#4:h")
m(131, "G#4:h.>")
m(132, "C4:h.")
m(133, "F4:h.")
m(134, "F4:h.")
m(135, "D4:h.")
m(136, "Ab4:q> Ab4:q.> Ab4:e>")
m(137, "C4:q> E4:q> r:q")
m(138, "G4:q> F#4:q> F4:q>", bar='light-light')

# ---------------- Con fuoco ♩=160 ----------------
m(139, "{ff} E4:q> [E4:e E4:e E4:e E4:e]", words="Con fuoco", tempo=160)
m(140, "E4:q> [E4:e E4:e E4:e E4:e]")
m(141, "E4:q> [E4:e E4:e E4:e E4:e]")
m(142, "E4:q> r:q r:q", bar='light-heavy')

if __name__ == '__main__':
    xml, problems = P.build()
    open(sys.argv[1], 'w', encoding='utf-8').write(xml)
    print('maten:', len(P.order), '| problemen:', len(problems))
