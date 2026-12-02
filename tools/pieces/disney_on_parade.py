"""Disney on Parade (arr. Johnnie Vinson) - Part 3 in Bes (gedrukt als Bb Clarinet; volgens de dirigent
ook voor trompet). Getranscribeerd van de orkestpartij, maat- en oefennummers zoals op het blad."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from mxl import Piece

P = Piece('Disney on Parade', composer='Jimmie Dodd · R.M. & R.B. Sherman · Allie Wrubel', arranger='Johnnie Vinson',
          part='Part 3 in Bes',
          rights='Mickey Mouse March, Supercalifragilisticexpialidocious, Zip-A-Dee-Doo-Dah. Arr. Johnnie Vinson. '
                 'Transcriptie uitsluitend voor eigen studiegebruik.')
m = P.m

# ---------------- March Tempo (6/8, 1 kruis) ----------------
m(1, "{f} G4:q^ G4:e Bb4:q.>", time=(6, 8), key=1, words="March Tempo")
m(2, "G4:q^ G4:e Bb4:q.>")
m(3, "G4:q^ G4:e [Bb4:e G4:e Bb4:e]")
m(4, "Bb4:q.> Bb4:q.>")
m(5, "G4:q^ r:e r:q.", repeat_fwd=True, rehearsal="5")
P.rests(6, 3)

# ---------------- Mickey Mouse March ----------------
m(9, "{mf} B3:q* r:e r:q.", rehearsal="9", italic="“Mickey Mouse March”")
m(10, "B3:q* r:e r:q.")
m(11, "A3:q* r:e A3:q* r:e")
m(12, "A3:h.")
m(13, "B3:q* r:e D4:q.>")
m(14, "C4:q* r:e C4:q.>")
m(15, "D4:q* r:e D4:q* r:e")
m(16, "D4:q* r:e {f} C4:q.>", bar='light-light')

# 17: 2 mollen
m(17, "D4:q^ r:e r:q.", key=-2, rehearsal="17")
P.rests(18, 2)
m(20, "r:q. {f} [F4:e! E4:e Eb4:e]")
m(21, "D4:q* D4:e D4:q.")
m(22, "Eb4:q* Eb4:e Eb4:q.")
m(23, "F4:q* D4:e Eb4:q* Eb4:e")
m(24, "D4:h.")
m(25, "r:q. Eb4:q^ Eb4:e^", rehearsal="25")
m(26, "G4:h.>")
m(27, "r:q. [D4:e^ Bb3:e^ D4:e^]")
m(28, "F4:q.> {>} [G4:e( Gb4:e F4:e] {|}")
m(29, "{mf} E4:h.)")
m(30, "E4:q. E4:q.")
m(31, "{<} Eb4:q.>! E4:q.> {|}")
m(32, "F4:q^ r:e {f} F4:q.>", bar='light-light')

# 33: geen voortekens
m(33, "C4:q* C4:e C4:q* C4:e", key=0, rehearsal="33")
m(34, "C4:q* C4:e C4:q* C4:e")
m(35, "C4:q* C4:e C4:q* C4:e")
m(36, "B3:q. [B3:e C4:e D4:e]")
m(37, "E4:q* E4:e E4:q.")
m(38, "F4:q* F4:e F4:q.")
m(39, "G4:q* E4:e F4:q* F4:e", ending_start=1)
m(40, "E4:q* r:e F#4:q.>", ending_end=(1, 'stop'), repeat_bwd=True)
m(41, "E4:q.> E4:q.>", ending=(2, 'discontinue'))
m(42, "F4:q.> F4:q.>")
m(43, "F4:h.>(")
m(44, "E4:h.)", bar='light-light')

# ---------------- Supercalifragilisticexpialidocious (2/4, 1 mol) ----------------
m(45, "[C4:e F4:e] [F4:e F4:e]", key=-1, time=(2, 4), repeat_fwd=True, rehearsal="45",
  words="Same Tempo", italic="“Supercalifragilisticexpialidocious”")
m(46, "F4:q [F4:e C4:e]")
m(47, "[F4:e F4:e] [F#4:e F#4:e]")
m(48, "G4:q E4:e r:e")
m(49, "[G4:e G4:e] [G4:e G4:e]")
m(50, "G4:q [G4:e E4:e]")
m(51, "[G4:e G4:e] [G4:e G4:e]")
m(52, "F4:q C4:e r:e")
m(53, "[F4:e F4:e] [F4:e F4:e]", rehearsal="53")
m(54, "F4:q [F4:e F4:e]")
m(55, "[A4:e A4:e] [A4:e A4:e]")
m(56, "Bb4:q F4:e r:e")
m(57, "{mp} Bb4:q( G#4:q")
m(58, "A4:h)")
m(59, "E4:q [F4:e G4:e!]")
m(60, "A4:q- F4:e* r:e", ending_start=1)
m(61, "{mf} F4:e* r:e D#4:q>")
m(62, "E4:h>")
m(63, "{f} [C4:e* C4:s( B3:s] [C4:e*) C4:s( B3:s]")
m(64, "C4:e*) r:e Bb3:q>!", ending_end=(1, 'stop'), repeat_bwd=True)
m(65, "F4:e* {f} F4:q> D4:e", ending=(2, 'discontinue'))

# ---------------- Zip-A-Dee-Doo-Dah ----------------
m(66, "G4:q G4:q", repeat_fwd=True, rehearsal="66", italic="“Zip-A-Dee-Doo-Dah”")
m(67, "E4:q C4:q")
m(68, "F4:q F4:q~")
m(69, "F4:e A4:q> A4:e*")
m(70, "G4:e^ r:e r:e A4:e*")
m(71, "[F4:e( G4:e)] r:q")
m(72, "R")
m(73, "[C4:e C#4:e] [D4:e E4:e]")
m(74, "[F4:e. F4:s] [E4:e G4:e~]", rehearsal="74")
m(75, "G4:e A4:q.")
m(76, "[F4:e. F4:s] [F4:e G4:e~(]")
m(77, "G4:q F#4:q)")
m(78, "[D4:e. E4:s] [F4:e! A4:e~]")
m(79, "A4:e F4:q.")
m(80, "[G4:e D4:e] [E4:e F4:e^]", ending_start=1)
m(81, "r:e F4:q> D4:e", ending_end=(1, 'stop'), repeat_bwd=True)
m(82, "[Bb3:e. C4:s] [D4:e E4:e]", ending=(2, 'discontinue'))
m(83, "[G4:e E4:e] [G4:e A4:e]")
m(84, "{sfp} {<} Bb4:h>~", rehearsal="84")
m(85, "Bb4:h")
m(86, "{|} {ff} A4:h>~")
m(87, "A4:h~")
m(88, "A4:e r:e A4:e^ r:e")
m(89, "R", bar='light-heavy')

if __name__ == '__main__':
    xml, problems = P.build()
    open(sys.argv[1], 'w', encoding='utf-8').write(xml)
    print('maten:', len(P.order), '| problemen:', len(problems))
