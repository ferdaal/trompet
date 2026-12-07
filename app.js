/*
 * Trompet oefenspeler
 * --------------------
 * Leest een stuk als MusicXML (het standaard bestandsformaat voor bladmuziek):
 *   1. parseScore()     -> maten, noten, herhalingen, volta's, D.C./Fine uit het bestand
 *   2. buildOrder()     -> de echte speelvolgorde (herhalingen, 1e/2e volta, D.C. al Fine)
 *   3. buildTimeline()  -> elke noot met starttijd, dynamiek, articulatie, overbindingen
 *   4. Sequencer        -> plant de klanken nauwkeurig in met de Web Audio-klok
 *   5. Notenbeeld       -> OpenSheetMusicDisplay tekent het blad; wij leggen er cursor en markering over
 * Een nieuw stuk toevoegen = een .musicxml-bestand in /pieces zetten en het in pieces.json opnemen.
 */
'use strict';
{
  const APP_VERSION = '2026-12-07.10'; // gelijk aan VERSION in sw.js (tools/bump_version.py)
  const $ = (s) => document.querySelector(s);
  const EPS = 1e-6;

  /* ======================================================================
   * 1. MUSICXML INLEZEN
   * ==================================================================== */
  const STEP_SEMI = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const STEPS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];

  function childText(el, sel) {
    const c = el.querySelector(sel);
    return c ? c.textContent.trim() : null;
  }
  function childNum(el, sel) {
    const t = childText(el, sel);
    return t === null ? null : parseFloat(t);
  }

  function parseScore(text) {
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    if (doc.querySelector('parsererror')) throw new Error('Dit bestand is geen geldige MusicXML.');
    const root = doc.documentElement;
    if (root.nodeName !== 'score-partwise') throw new Error('Alleen MusicXML in "partwise"-vorm wordt ondersteund.');
    const title = childText(root, 'work > work-title') || childText(root, 'movement-title') || 'Zonder titel';
    const composer = childText(root, 'identification > creator[type="composer"]') || '';
    const partName = childText(root, 'part-list score-part part-name') || '';
    const part = root.querySelector('part');
    if (!part) throw new Error('Geen partij gevonden in dit bestand.');

    let divisions = 1, beats = 4, beatType = 4, fifths = 0, chromatic = 0;
    const measures = [];
    for (const mEl of part.children) {
      if (mEl.nodeName !== 'measure') continue;
      const m = {
        index: measures.length, number: mEl.getAttribute('number') || String(measures.length + 1),
        pickup: mEl.getAttribute('implicit') === 'yes',
        notes: [], dirs: [], length: 0, beats, beatType, fifths,
        repeatForward: false, repeatBackward: false, repeatTimes: 2,
        endingStart: null, endingStop: null, fine: false, dacapo: false,
        segno: false, dalsegno: false, coda: false, tocoda: false, multiRest: 0
      };
      let t = 0, maxT = 0, voice = null, lastOnset = 0;
      const soundAttrs = (s, q) => {
        if (!s) return;
        if (s.getAttribute('fine')) m.fine = true;
        if (s.getAttribute('dacapo') === 'yes') m.dacapo = true;
        if (s.getAttribute('segno')) m.segno = true;
        if (s.getAttribute('dalsegno')) m.dalsegno = true;
        if (s.getAttribute('coda')) m.coda = true;
        if (s.getAttribute('tocoda')) m.tocoda = true;
        const tempo = s.getAttribute('tempo');
        if (tempo) m.dirs.push({ q, tempo: parseFloat(tempo) });
      };
      for (const el of mEl.children) {
        switch (el.nodeName) {
          case 'attributes': {
            const d = childNum(el, 'divisions'); if (d) divisions = d;
            const b = childNum(el, 'time > beats'); if (b) beats = b;
            const bt = childNum(el, 'time > beat-type'); if (bt) beatType = bt;
            const f = childNum(el, 'key > fifths'); if (f !== null) fifths = f;
            const c = childNum(el, 'transpose > chromatic'); if (c !== null) chromatic = c;
            const mr = childNum(el, 'measure-style > multiple-rest'); if (mr) m.multiRest = mr;
            Object.assign(m, { beats, beatType, fifths });
            break;
          }
          case 'direction': {
            const q = (t + (childNum(el, 'offset') || 0)) / divisions;
            const placement = el.getAttribute('placement') || '';
            const dyn = el.querySelector('direction-type > dynamics > *');
            if (dyn) m.dirs.push({ q, dyn: dyn.nodeName });
            const reh = el.querySelector('direction-type > rehearsal');
            if (reh && reh.textContent.trim()) m.dirs.push({ q, rehearsal: reh.textContent.trim() });
            el.querySelectorAll('direction-type > words').forEach((w) => {
              const txt = w.textContent.trim();
              if (txt) m.dirs.push({ q, words: txt, placement, bold: w.getAttribute('font-weight') === 'bold' });
            });
            if (el.querySelector('direction-type > segno')) m.segno = true;
            if (el.querySelector('direction-type > coda')) m.coda = true;
            soundAttrs(el.querySelector('sound'), q);
            break;
          }
          case 'sound': soundAttrs(el, t / divisions); break;
          case 'barline': {
            const rep = el.querySelector('repeat');
            if (rep) {
              if (rep.getAttribute('direction') === 'forward') m.repeatForward = true;
              else { m.repeatBackward = true; m.repeatTimes = parseInt(rep.getAttribute('times') || '2', 10); }
            }
            const end = el.querySelector('ending');
            if (end) {
              const nums = (end.getAttribute('number') || '1').split(/[ ,]+/).filter(Boolean).map(Number);
              const type = end.getAttribute('type');
              if (type === 'start') m.endingStart = nums;
              else m.endingStop = nums; // stop of discontinue
            }
            break;
          }
          case 'backup': t -= childNum(el, 'duration') || 0; break;
          case 'forward': t += childNum(el, 'duration') || 0; maxT = Math.max(maxT, t); break;
          case 'note': {
            const isChord = !!el.querySelector('chord');
            const isGrace = !!el.querySelector('grace');
            const dur = isGrace ? 0 : (childNum(el, 'duration') || 0);
            const v = childText(el, 'voice') || '1';
            if (voice === null) voice = v;
            const onset = isChord ? lastOnset : t;
            if (!isChord && !isGrace) { lastOnset = t; t += dur; maxT = Math.max(maxT, t); }
            if (v !== voice || isChord) break; // trompet speelt één stem
            const rest = !!el.querySelector('rest');
            const n = {
              idx: m.notes.length, q: onset / divisions, dur: dur / divisions, rest, grace: isGrace,
              midi: null, step: null, alter: 0, octave: null,
              accent: !!el.querySelector('articulations > accent, articulations > strong-accent'),
              staccato: !!el.querySelector('articulations > staccato, articulations > staccatissimo'),
              tenuto: !!el.querySelector('articulations > tenuto'),
              tieStart: !!el.querySelector('tie[type="start"]'),
              tieStop: !!el.querySelector('tie[type="stop"]'),
              slurStart: !!el.querySelector('notations > slur[type="start"]'),
              slurStop: !!el.querySelector('notations > slur[type="stop"]'),
              fermata: !!el.querySelector('notations > fermata')
            };
            if (!rest) {
              n.step = childText(el, 'pitch > step');
              n.alter = childNum(el, 'pitch > alter') || 0;
              n.octave = childNum(el, 'pitch > octave');
              n.midi = (n.octave + 1) * 12 + STEP_SEMI[n.step] + n.alter;
            }
            m.notes.push(n);
            break;
          }
        }
      }
      m.length = maxT / divisions;
      if (m.length < EPS) m.length = (beats * 4) / beatType;
      measures.push(m);
    }
    if (!measures.length) throw new Error('Het bestand bevat geen maten.');
    return { title, composer, partName, measures, chromatic };
  }

  /* ======================================================================
   * 2. SPEELVOLGORDE (herhalingen, volta's, D.C./D.S. al Fine/Coda)
   *    Conventie: na D.C./D.S. worden herhalingen niet opnieuw gespeeld
   *    en wordt meteen de laatste volta genomen.
   * ==================================================================== */
  function buildOrder(measures, withRepeats) {
    const out = [];
    const endOfEnding = (from, nums) => {
      for (let j = from; j < measures.length; j++) {
        const s = measures[j].endingStop;
        if (s && s.some((x) => nums.includes(x))) return j;
      }
      return from;
    };
    let i = 0, jumped = false, repeatStart = 0, pass = 1, guard = 0;
    const taken = new Map();
    const segnoIdx = measures.findIndex((m) => m.segno);
    const codaIdx = measures.findIndex((m, k) => m.coda && k > 0);
    let arrivedByJump = false;
    while (i < measures.length && guard++ < 20000) {
      const m = measures[i];
      const secondTime = jumped || !withRepeats;
      if (m.repeatForward && !arrivedByJump) { repeatStart = i; pass = 1; }
      arrivedByJump = false;
      if (m.endingStart) {
        const last = endOfEnding(i, m.endingStart);
        const isRepeatEnding = measures[last].repeatBackward;
        const skip = secondTime ? isRepeatEnding : !m.endingStart.includes(pass);
        if (skip) { i = last + 1; continue; }
      }
      out.push({ i, dc: jumped });
      if (jumped && m.fine) break;
      if (jumped && m.tocoda && codaIdx > i) { i = codaIdx; continue; }
      if (m.repeatBackward && !secondTime) {
        const n = taken.get(i) || 0;
        if (n < m.repeatTimes - 1) { taken.set(i, n + 1); pass++; i = repeatStart; arrivedByJump = true; continue; }
      }
      if (withRepeats && !jumped && (m.dacapo || m.dalsegno)) {
        jumped = true;
        i = m.dalsegno && segnoIdx >= 0 ? segnoIdx : 0;
        repeatStart = i; pass = 1;
        continue;
      }
      i++;
    }
    // hoeveelste keer wordt elke maat gespeeld?
    const seen = new Map();
    for (const o of out) {
      const c = (seen.get(o.i) || 0) + 1;
      seen.set(o.i, c);
      o.time = c;
    }
    return out;
  }

  /* ======================================================================
   * 3. TIJDLIJN
   * ==================================================================== */
  const GRACE_Q = 0.125; // voorslag: een 32e vóór de tel

  // Lengte van één tel in kwartnoten. Samengestelde maat (6/8, 9/8, 12/8): de tel is een gepunteerde kwart.
  const beatQ = (m) => (m.beatType === 8 && m.beats % 3 === 0 && m.beats > 3 ? 3 : 1) * 4 / m.beatType;

  // Alle tijden in de tijdlijn zijn in TELLEN (niet in kwartnoten), zodat het tempo altijd tellen per minuut is
  // en "Same Tempo" bij een wissel van 6/8 naar 2/4 klopt.
  //
  // Tempo: de schuifregelaar staat voor het eerste metronoomgetal van het stuk. Latere tempo's (bv. ♩=156)
  // en rit. worden als verhouding toegepast: f = hoeveel keer langer een tel duurt dan bij het begintempo.
  function buildTimeline(score, order) {
    const events = [], beats = [], starts = [];
    let q = 0, dyn = 'mf', legato = false, section = '', slurOpen = false;
    let refTempo = null;
    for (const m of score.measures) { const d = m.dirs.find((x) => x.tempo); if (d) { refTempo = d.tempo; break; } }
    let curTempo = refTempo, ritCount = -1;
    order.forEach((o, k) => {
      const m = score.measures[o.i];
      const bq = beatQ(m);
      const carried = (o.carry || []).flatMap((i) => score.measures[i].dirs);
      for (const d of carried) { if (d.dyn) dyn = d.dyn; if (d.words && d.bold && d.placement !== 'below' && /^[A-Z]/.test(d.words)) { legato = false; section = d.words.replace(/\s*\u2669.*$/, ''); } }
      for (const d of [...carried, ...m.dirs]) {
        if (d.tempo) { curTempo = d.tempo; ritCount = -1; }
        if (d.words) {
          if (/\b(rit|rall)/i.test(d.words)) ritCount = Math.max(ritCount, 0);
          else if (/a tempo/i.test(d.words) || (d.bold && d.placement !== 'below' && /^[A-Z]/.test(d.words))) ritCount = -1;
        }
      }
      const rit = ritCount >= 0 ? Math.min(1.6, 1.12 + 0.13 * ritCount) : 1;
      if (ritCount >= 0) ritCount++;
      const f = (refTempo && curTempo ? refTempo / curTempo : 1) * rit;
      starts.push(q);
      for (let b = 0; b * bq < m.length - EPS; b++) beats.push({ q: q + b * f, down: b === 0 });
      const dirs = m.dirs.slice().sort((a, b) => a.q - b.q);
      let di = 0;
      const applyDirs = (upto) => {
        while (di < dirs.length && dirs[di].q <= upto + EPS) {
          const d = dirs[di++];
          if (d.dyn) dyn = d.dyn;
          if (d.words) {
            if (/legato/i.test(d.words)) legato = true;
            else if (d.bold && d.placement !== 'below' && /^[A-Z]/.test(d.words)) { legato = false; section = d.words.replace(/\s*\u2669.*$/, ''); }
          }
        }
      };
      let graceRun = [];
      for (const n of m.notes) {
        applyDirs(n.q);
        // binnen een boog: noten aan elkaar spelen (behalve de laatste van de boog)
        if (n.slurStart) slurOpen = true;
        const connected = slurOpen && !n.slurStop;
        if (n.slurStop) slurOpen = false;
        const e = { q: q + n.q / bq * f, dur: n.dur / bq * f, soundDur: n.dur / bq * f, f, n, mi: o.i, k, dyn, legato: legato || connected, section, dc: o.dc, time: o.time, silent: n.rest };
        if (n.grace) { graceRun.push(e); continue; }
        graceRun.forEach((g, j) => { g.q = e.q - (graceRun.length - j) * GRACE_Q / bq; g.dur = g.soundDur = GRACE_Q / bq; events.push(g); });
        graceRun = [];
        events.push(e);
      }
      applyDirs(Infinity);
      q += m.length / bq * f;
    });
    // overbindingen samenvoegen tot één lange toon
    let lastSounding = null;
    for (const e of events) {
      if (e.n.rest || e.n.grace) { if (e.n.rest) lastSounding = null; continue; }
      if (e.n.tieStop && lastSounding && lastSounding.n.midi === e.n.midi &&
          Math.abs(lastSounding.q + lastSounding.soundDur - e.q) < 0.01) {
        lastSounding.soundDur += e.dur;
        e.silent = true;
        e.tiedFrom = lastSounding;
        continue;
      }
      lastSounding = e;
    }
    return { events, beats, starts, totalQ: q, hasTempo: !!refTempo };
  }

  /* ======================================================================
   * 4. NAMEN EN VINGERZETTINGEN (genoteerd, Bes-trompet)
   * ==================================================================== */
  const FINGER = {
    54: [1, 2, 3], 55: [1, 3], 56: [2, 3], 57: [1, 2], 58: [1], 59: [2], 60: [],
    61: [1, 2, 3], 62: [1, 3], 63: [2, 3], 64: [1, 2], 65: [1], 66: [2], 67: [],
    68: [2, 3], 69: [1, 2], 70: [1], 71: [2], 72: [], 73: [1, 2], 74: [1], 75: [2],
    76: [], 77: [1], 78: [2], 79: [], 80: [2, 3], 81: [1, 2], 82: [1], 83: [2], 84: []
  };
  const SLIDE_HINT = { 54: '3e trekker uit', 61: '3e trekker uit', 62: '3e trekker uit' };

  function dutchName(step, alter) {
    if (alter === 0) return step;
    if (alter > 0) return step + 'is'.repeat(alter);
    if (step === 'B') return alter === -1 ? 'Bes' : 'Beses';
    if (step === 'E' || step === 'A') return step + 's' + 'es'.repeat(-alter - 1);
    return step + 'es'.repeat(-alter);
  }
  // klinkende toon: één diatonische stap omlaag, 'chromatic' halve tonen (Bes-trompet: -2)
  function soundingSpelling(n, chromatic) {
    if (!chromatic) return { step: n.step, alter: n.alter, octave: n.octave, midi: n.midi };
    const diat = Math.round(chromatic * 7 / 12);
    let si = STEPS.indexOf(n.step) + diat, oct = n.octave;
    while (si < 0) { si += 7; oct--; }
    while (si > 6) { si -= 7; oct++; }
    const step = STEPS[si];
    const midi = n.midi + chromatic;
    const natural = (oct + 1) * 12 + STEP_SEMI[step];
    return { step, alter: midi - natural, octave: oct, midi };
  }
  // nootwaarde -> Nederlandse naam ("gepunteerde kwartnoot", "achtste rust", ...)
  const LEN_NAMES = {
    4: ['hele noot', 'hele rust'], 3: ['gepunteerde halve noot', 'gepunteerde halve rust'],
    2: ['halve noot', 'halve rust'], 1.5: ['gepunteerde kwartnoot', 'gepunteerde kwartrust'],
    1: ['kwartnoot', 'kwartrust'], 0.75: ['gepunteerde achtste noot', 'gepunteerde achtste rust'],
    0.5: ['achtste noot', 'achtste rust'], 0.375: ['gepunteerde zestiende noot', 'gepunteerde zestiende rust'],
    0.25: ['zestiende noot', 'zestiende rust'], 0.125: ['32e noot', '32e rust'],
    0.333: ['achtste noot (triool)', 'achtste rust (triool)'], 0.667: ['kwartnoot (triool)', 'kwartrust (triool)']
  };
  function lengthName(n) {
    if (n.grace) return 'voorslag';
    const m = S.score && S.score.measures.find((x) => x.notes.includes(n));
    if (n.rest && m) {
      const ms = S.score.measures;
      for (let j = m.index; j >= 0 && j > m.index - 32; j--) {
        if (ms[j].multiRest > 1 && j + ms[j].multiRest > m.index) return `${ms[j].multiRest} maten rust`;
      }
      if (m.notes.length === 1) return 'hele maat rust';
    }
    const d = Math.round(n.dur * 1000) / 1000;
    const pair = LEN_NAMES[d];
    if (!pair) return n.rest ? 'rust' : '';
    let t = pair[n.rest ? 1 : 0];
    if (n.tieStart) t += ', overgebonden';
    else if (n.tieStop) t += ' (vastgebonden)';
    return t;
  }
  const nameHTML = (step, alter, octave) => `${dutchName(step, alter)}<sub>${octave}</sub>`;

  /* ======================================================================
   * 5. GELUID
   * ==================================================================== */
  const DYN_GAIN = { ppp: 0.22, pp: 0.3, p: 0.4, mp: 0.52, mf: 0.64, f: 0.8, ff: 0.95, fff: 1.05, sf: 0.95, sfz: 0.95, fp: 0.8, sfp: 0.7 };

  class Trumpet {
    constructor() { this.ctx = null; this.inst = null; this.loading = null; this.volume = 0.8; this.synthNodes = new Set(); }
    setup() {
      if (this.ctx) return;
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -10; comp.ratio.value = 4;
      this.master.connect(comp).connect(this.ctx.destination);
      this.clickBus = this.ctx.createGain();
      this.clickBus.gain.value = 0.9;
      this.clickBus.connect(this.ctx.destination);
    }
    load() {
      this.setup();
      if (this.loading) return this.loading;
      const status = (t) => { $('#audioStatus').textContent = t; };
      status('Trompetgeluid laden…');
      const tryFont = (font) => Soundfont.instrument(this.ctx, 'trumpet', font === 'lokaal'
        ? { destination: this.master, nameToUrl: () => 'vendor/trumpet-mp3.js' }
        : { soundfont: font, destination: this.master });
      this.loading = (async () => {
        if (typeof Soundfont === 'undefined') { status('Trompetgeluid niet beschikbaar: eenvoudige klank gebruikt'); return; }
        for (const font of ['lokaal', 'MusyngKite', 'FluidR3_GM']) {
          try { this.inst = await tryFont(font); status('Trompetgeluid geladen · klinkt als Bes-trompet, een hele toon lager dan genoteerd'); return; } catch (e) { /* volgende proberen */ }
        }
        status('Trompetgeluid kon niet laden: eenvoudige klank gebruikt');
      })();
      return this.loading;
    }
    async start(maxWait = 8000) {
      this.setup();
      if (this.ctx.state !== 'running') await this.ctx.resume();
      unlockIOS();
      const l = this.load();
      await Promise.race([l, new Promise((r) => setTimeout(r, maxWait))]);
    }
    setVolume(v) { this.volume = v; if (this.master) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.03); }
    play(midi, when, dur, gain) {
      if (this.inst) { this.inst.play(midi, when, { duration: dur, gain: gain * 1.9 }); return; }
      this.synth(midi, when, dur, gain);
    }
    synth(midi, when, dur, gain) {
      const c = this.ctx, f = 440 * Math.pow(2, (midi - 69) / 12);
      const o = c.createOscillator(), lp = c.createBiquadFilter(), g = c.createGain();
      o.type = 'sawtooth'; o.frequency.value = f;
      lp.type = 'lowpass'; lp.frequency.setValueAtTime(f * 2, when); lp.frequency.linearRampToValueAtTime(f * 6, when + 0.05);
      g.gain.setValueAtTime(0.0001, when);
      g.gain.linearRampToValueAtTime(0.28 * gain, when + 0.03);
      g.gain.setValueAtTime(0.22 * gain, when + Math.max(0.04, dur - 0.04));
      g.gain.exponentialRampToValueAtTime(0.0001, when + dur + 0.05);
      o.connect(lp).connect(g).connect(this.master);
      o.start(when); o.stop(when + dur + 0.08);
      this.synthNodes.add(o); o.onended = () => this.synthNodes.delete(o);
    }
    click(when, down) {
      const c = this.ctx, o = c.createOscillator(), g = c.createGain();
      o.type = 'square'; o.frequency.value = down ? 1500 : 1000;
      g.gain.setValueAtTime(down ? 0.25 : 0.15, when);
      g.gain.exponentialRampToValueAtTime(0.0001, when + 0.04);
      o.connect(g).connect(this.clickBus); o.start(when); o.stop(when + 0.05);
      this.synthNodes.add(o); o.onended = () => this.synthNodes.delete(o);
    }
    stopAll() {
      if (this.inst) this.inst.stop();
      for (const o of this.synthNodes) { try { o.stop(); } catch (e) { /* al gestopt */ } }
      this.synthNodes.clear();
    }
  }

  // iPhone: Web Audio is stil als de stille-modus-schakelaar aan staat, tenzij er een <audio>-element speelt.
  let iosUnlocked = false;
  function unlockIOS() {
    if (iosUnlocked) return;
    iosUnlocked = true;
    try {
      const sr = 8000, len = sr / 2, buf = new ArrayBuffer(44 + len * 2), v = new DataView(buf);
      const w = (o, s) => [...s].forEach((ch, i) => v.setUint8(o + i, ch.charCodeAt(0)));
      w(0, 'RIFF'); v.setUint32(4, 36 + len * 2, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true);
      v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true);
      v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, len * 2, true);
      const a = new Audio(URL.createObjectURL(new Blob([buf], { type: 'audio/wav' })));
      a.loop = true; a.setAttribute('playsinline', ''); a.volume = 0.01;
      a.play().catch(() => {});
    } catch (e) { /* niet nodig buiten iOS */ }
  }

  /* ======================================================================
   * 6. SEQUENCER
   * ==================================================================== */
  const audio = new Trumpet();
  const S = {
    score: null, piece: null, order: [], tl: null,
    playing: false, tempo: 112, metro: false, repeats: true, autoScroll: true,
    evIdx: 0, beatIdx: 0, anchorT: 0, anchorQ: 0, timer: null, vq: [], current: null,
    sel: null, showFinger: true, peek: false, shortRests: true,
    xml: '', lowered: new Set(), limit: null
  };
  const spb = () => 60 / S.tempo;
  const qToT = (q) => S.anchorT + (q - S.anchorQ) * spb();
  const tToQ = (t) => S.anchorQ + (t - S.anchorT) / spb();

  // rustmaten (alleen rusten) in reeksen van 4 of meer: alleen de laatste 2 houden, om in te tellen
  const restOnly = (m) => m.notes.length > 0 && m.notes.every((n) => n.rest);
  function shortenRests(order, measures) {
    const out = [];
    let k = 0;
    while (k < order.length) {
      if (!restOnly(measures[order[k].i])) { out.push(order[k++]); continue; }
      let j = k;
      while (j + 1 < order.length && restOnly(measures[order[j + 1].i]) && order[j + 1].i === order[j].i + 1) j++;
      const run = order.slice(k, j + 1);
      if (run.length >= 4) {
        // de weggelaten maten geven hun aanwijzingen (tempo, sterkte, tekst) door aan de eerste maat die blijft
        const kept = run.slice(-2).map((o) => ({ ...o }));
        kept[0].carry = run.slice(0, -2).map((o) => o.i);
        out.push(...kept);
      } else out.push(...run);
      k = j + 1;
    }
    return out;
  }
  function rebuild() {
    S.order = buildOrder(S.score.measures, S.repeats);
    if (S.shortRests) S.order = shortenRests(S.order, S.score.measures);
    S.tl = buildTimeline(S.score, S.order);
  }

  function schedule() {
    const now = audio.ctx.currentTime, horizon = now + 0.15;
    const { events, beats } = S.tl;
    while (S.evIdx < events.length && qToT(events[S.evIdx].q) < horizon) {
      const e = events[S.evIdx++];
      const when = Math.max(now, qToT(e.q));
      if (!e.silent) {
        let gain = DYN_GAIN[e.dyn] || 0.64;
        if (e.n.accent) gain *= 1.22;
        let len = e.soundDur * spb();
        if (e.n.grace) len = Math.min(len, 0.09);
        else if (e.n.fermata) len *= 1.8;
        else if (e.n.staccato) len *= 0.5;
        else if (e.legato || e.n.tenuto || e.n.tieStart) len *= 1.0;
        else len *= e.n.accent ? 0.82 : 0.9;
        audio.play(e.n.midi + (S.score.chromatic || 0), when, Math.max(0.05, len), Math.min(gain, 1.2));
      }
      S.vq.push({ t: when, e });
    }
    while (S.beatIdx < beats.length && qToT(beats[S.beatIdx].q) < horizon) {
      const b = beats[S.beatIdx++];
      if (S.metro) audio.click(Math.max(now, qToT(b.q)), b.down);
    }
    if (S.evIdx >= events.length && now > qToT(S.tl.totalQ) + 0.2) finish();
  }

  // Scherm aan laten tijdens spelen en pauze (pauze = rustig naar de noot kijken); los bij Stop of einde.
  // Android/Chrome laat de vergrendeling zelf los als de app naar de achtergrond gaat: bij terugkomen opnieuw vragen.
  let wakeLock = null, wantAwake = false;
  async function keepAwake(on) {
    wantAwake = on;
    if (!('wakeLock' in navigator)) return;
    try {
      if (on && !wakeLock && document.visibilityState === 'visible') {
        wakeLock = await navigator.wakeLock.request('screen');
        wakeLock.addEventListener('release', () => { wakeLock = null; });
      } else if (!on && wakeLock) {
        const w = wakeLock; wakeLock = null; await w.release();
      }
    } catch (e) { wakeLock = null; /* bv. batterijbesparing: dan gaat het scherm gewoon uit zoals normaal */ }
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && wantAwake) keepAwake(true); });

  async function play(fromOrderIdx) {
    if (!S.tl) return;
    // aangewezen noot -> spelen vanaf het begin van die maat
    if (typeof fromOrderIdx !== 'number' && S.sel) fromOrderIdx = S.sel.e.k;
    S.sel = null;
    updateCtx();
    $('#lblPlay').textContent = '…';
    await audio.start();
    const { events, beats, starts } = S.tl;
    const fromMeasure = typeof fromOrderIdx === 'number';
    if (fromMeasure) {
      S.evIdx = events.findIndex((e) => e.k >= fromOrderIdx);
      if (S.evIdx < 0) S.evIdx = 0;
    }
    if (S.evIdx >= events.length) S.evIdx = 0;
    const first = events[S.evIdx];
    // vanaf een maat: begin op de eerste tel; bij hervatten: precies bij de volgende noot
    const startQ = fromMeasure || S.evIdx === 0 ? Math.min(first.q, starts[first.k]) : first.q;
    S.beatIdx = beats.findIndex((b) => b.q >= startQ - EPS);
    if (S.beatIdx < 0) S.beatIdx = beats.length;
    S.anchorQ = startQ;
    S.anchorT = audio.ctx.currentTime + 0.12;
    S.vq = [];
    S.playing = true;
    keepAwake(true);
    clearInterval(S.timer);
    S.timer = setInterval(schedule, 25);
    schedule();
    setPlayUI(true);
  }

  function pause() {
    if (!S.playing) return;
    const nowQ = tToQ(audio.ctx.currentTime);
    S.playing = false;
    clearInterval(S.timer);
    audio.stopAll();
    // verder vanaf de noot die nu klinkt of als eerstvolgende komt
    const ev = S.tl.events;
    let i = ev.findIndex((e) => e.q + e.dur > nowQ + EPS && !e.n.grace);
    S.evIdx = i < 0 ? 0 : i;
    while (S.evIdx > 0 && ev[S.evIdx - 1].n.grace && ev[S.evIdx - 1].k === ev[S.evIdx].k) S.evIdx--;
    S.vq = [];
    setPlayUI(false);
  }

  function stop(done) {
    S.playing = false;
    keepAwake(false);
    clearInterval(S.timer);
    if (audio.ctx) audio.stopAll();
    S.evIdx = 0; S.vq = []; S.sel = null;
    updateCtx();
    setPlayUI(false);
    clearHighlight();
    resetMonitor(done ? 'uitgespeeld' : 'klaar');
  }
  function finish() { stop(true); }

  function setTempo(v) {
    if (S.playing && audio.ctx) {
      const t = audio.ctx.currentTime + 0.15;
      const q = tToQ(t);
      S.tempo = v; S.anchorQ = q; S.anchorT = t;
    } else S.tempo = v;
  }

  /* ======================================================================
   * 7. NOTENBEELD (OpenSheetMusicDisplay) + OVERLAY
   * ==================================================================== */
  let osmd = null;
  const G = { rects: [], notes: new Map(), ready: false, shifts: [] };

  // OSMD 1.9.9 meet de ruimte onder/boven een balk door elke maat los op een canvas te tekenen.
  // Een overbinding naar de volgende maat wordt daarbij naar een niet-bestaand punt getekend,
  // wat een onzichtbare "piek" geeft en grote witte gaten tussen balken (scherm én papier).
  // Daarom: overbindingen niet meemeten, en als vangnet pieken afkappen die verder van de balk
  // liggen dan een trompetpartij ooit komt.
  const SKY_MIN = -6, BOTTOM_MAX = 8.5;   // in balk-eenheden (een notenbalk is 4 hoog)
  function patchOSMD() {
    const SB = window.opensheetmusicdisplay && opensheetmusicdisplay.SkyBottomLineCalculator &&
      opensheetmusicdisplay.SkyBottomLineCalculator.prototype;
    if (!SB || SB.__trompetFix || typeof SB.updateLines !== 'function') return;
    // overbindingen niet meetekenen bij het meten (die naar een andere maat geven de piek)
    const origCalc = SB.calculateLines;
    if (typeof origCalc === 'function') {
      SB.calculateLines = function (...args) {
        const ms = (this.StaffLineParent && this.StaffLineParent.Measures) || [];
        const saved = ms.map((m) => m.vfTies);
        ms.forEach((m) => { if (Array.isArray(m.vfTies)) m.vfTies = []; });
        try { return origCalc.apply(this, args); } finally { ms.forEach((m, i) => { m.vfTies = saved[i]; }); }
      };
    }
    const orig = SB.updateLines;
    SB.updateLines = function (...args) {
      orig.apply(this, args);
      try {
        const bl = this.BottomLine, sl = this.SkyLine;
        // het begin van een balk bevat alleen de sleutel; een overbinding vanaf de vorige regel
        // geeft daar een piek, dus daar strenger afkappen
        const head = Math.round(3 * (this.SamplingUnit || 3));
        if (bl) for (let i = 0; i < bl.length; i++) { const m = i < head ? 6 : BOTTOM_MAX; if (bl[i] > m) bl[i] = m; }
        if (sl) for (let i = 0; i < sl.length; i++) { const m = i < head ? -2.5 : SKY_MIN; if (sl[i] < m) sl[i] = m; }
      } catch (e) { /* ongewijzigd laten */ }
    };
    SB.__trompetFix = true;

    // Vóór een gedwongen nieuw blad (alleen bij het afdrukken) rekt OSMD de regel ervoor uit tot de volle
    // breedte, ook als er maar twee of drie maten op staan. Zo'n regel afsluiten als een slotregel:
    // de maten houden hun gewone breedte.
    const MSB = opensheetmusicdisplay.MusicSystemBuilder && opensheetmusicdisplay.MusicSystemBuilder.prototype;
    if (MSB && !MSB.__trompetFix && typeof MSB.finalizeCurrentAndCreateNewSystem === 'function') {
      const origFin = MSB.finalizeCurrentAndCreateNewSystem;
      MSB.finalizeCurrentAndCreateNewSystem = function (measures, isPartEnd, checkExtra, newPage) {
        return origFin.call(this, measures, isPartEnd || newPage === true, checkExtra, newPage);
      };
      MSB.__trompetFix = true;
    }
  }

  async function renderScore(xml, quiet) {
    G.ready = false;
    const status = $('#scoreStatus');
    if (typeof opensheetmusicdisplay === 'undefined') {
      status.textContent = 'Het notenschrift kon niet laden (geen internet?). Afspelen werkt wel.';
      status.className = 'score-status err';
      return;
    }
    if (!quiet) { status.textContent = 'Bladmuziek tekenen…'; status.className = 'score-status'; }
    patchOSMD();
    if (!osmd) {
      osmd = new opensheetmusicdisplay.OpenSheetMusicDisplay($('#osmd'), {
        backend: 'svg', autoResize: false, drawTitle: true, drawSubtitle: false, drawComposer: true,
        drawLyricist: false, drawPartNames: false, drawPartAbbreviations: false, drawCredits: true,
        drawMeasureNumbers: true, drawMeasureNumbersOnlyAtSystemStart: true,
        pageFormat: 'Endless', followCursor: false, autoBeam: false
      });
    }
    await osmd.load(xml);
    layout();
    status.textContent = '';
  }

  /* Opruimen na het tekenen (scherm én papier). OSMD houdt bij oefenletters (kaders) en bij
   * dynamiek onder een balk niet altijd rekening met wat er al staat: kaders vallen over het
   * cijfer van een meermaatse rust of over een tekst als "Warmly", en een ff of p kan ver onder
   * de balk belanden. Hier meten we wat er werkelijk getekend is en schuiven we alleen
   * oefenletters omhoog en dynamiek omhoog naar de balk. Noten verschuiven nooit. */
  // titel, componist, partij en voetregel blijven altijd staan waar ze staan
  function protectedTexts() {
    const out = [];
    try {
      const d = new DOMParser().parseFromString(S.xml || '', 'application/xml');
      d.querySelectorAll('work-title, movement-title, creator, rights, part-name, credit-words').forEach((e) => out.push(e.textContent));
    } catch (e) { /* niets */ }
    if (S.piece && S.piece.part) out.push(S.piece.part);
    return out;
  }
  const DYN_TXT = new Set(['ppp', 'pp', 'p', 'mp', 'mf', 'f', 'ff', 'fff', 'sf', 'sfz', 'sffz', 'fp', 'rfz']);
  function declutter(svg, protect) {
    if (!svg || window.__noDeclutter) return [];
    const prot = (protect || []).map((t) => String(t).trim()).filter(Boolean);
    const isProt = (t) => prot.some((p) => p.includes(t) || t.includes(p));
    const items = [];
    for (const el of svg.querySelectorAll('path, rect, text')) {
      if (el.tagName === 'path' && !el.getAttribute('d')) continue;
      let b;
      try { b = el.getBBox(); } catch (e) { continue; }
      if (!b || (b.width === 0 && b.height === 0)) continue;
      items.push({ el, x0: b.x, x1: b.x + b.width, y0: b.y, y1: b.y + b.height });
    }
    // notenbalken: groepjes van 5 lange, platte lijnen
    const lines = items.filter((i) => i.y1 - i.y0 <= 1.6 && i.x1 - i.x0 >= 30);
    lines.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
    const staves = [];
    for (const l of lines) {
      const st = staves.find((s) => Math.abs(s.x0 - l.x0) < 3 && Math.abs(s.x1 - l.x1) < 3 && l.y0 - s.y1 > 0.5 && l.y0 - s.y1 < 30 && s.n < 5);
      if (st) { st.y1 = l.y0; st.n++; st.ls.push(l.el); }
      else staves.push({ x0: l.x0, x1: l.x1, y0: l.y0, y1: l.y0, n: 1, ls: [l.el] });
    }
    const real = staves.filter((s) => s.n === 5);
    // alleen echte notenbalklijnen tellen niet als obstakel; een voltahaak of streep wel
    const lineSet = new Set(real.flatMap((s) => s.ls));
    if (!real.length) return [];
    const space = (real[0].y1 - real[0].y0) / 4;
    const pad = space * 0.35;
    const obstacles = items.filter((i) => !lineSet.has(i.el));
    const overlapX = (a, b) => a.x0 < b.x1 && b.x0 < a.x1;
    const moveY = (el, dy) => {
      if (!('otf' in el.dataset)) el.dataset.otf = el.getAttribute('transform') || '';
      const cur = (parseFloat(el.dataset.dy) || 0) + dy;
      el.dataset.dy = String(cur);
      el.setAttribute('transform', `translate(0,${cur.toFixed(2)}) ${el.dataset.otf}`.trim());
    };
    const shiftEl = (el, dy) => {
      const y = parseFloat(el.getAttribute('y'));
      if (!isNaN(y)) el.setAttribute('y', String(y + dy));
    };

    // 0. tekst die buiten het blad valt (bijv. een lange copyrightregel): kleiner en gecentreerd
    const vb = svg.viewBox && svg.viewBox.baseVal;
    const W = vb && vb.width ? vb.width : parseFloat(svg.getAttribute('width')) || 0;
    if (W) {
      for (const it of items) {
        if (it.el.tagName !== 'text' || (it.x0 >= 0 && it.x1 <= W)) continue;
        const w = it.x1 - it.x0, f = (W * 0.92) / w;
        if (!(f > 0 && f < 1)) continue;
        const fs = parseFloat(it.el.getAttribute('font-size')) || parseFloat(getComputedStyle(it.el).fontSize) || 12;
        const unit = String(it.el.getAttribute('font-size') || '').replace(/[0-9.]/g, '') || 'px';
        it.el.setAttribute('font-size', (fs * f).toFixed(2) + unit);
        const nb = it.el.getBBox();
        const x = parseFloat(it.el.getAttribute('x')) || 0;
        it.el.setAttribute('x', String(x + ((W - nb.width) / 2 - nb.x)));
      }
    }

    // vetgedrukte aanwijzingen boven de balk (Moderato, Warmly, liedtitels) schuiven in stap 1b zelf
    // naast of boven de oefenletter; de oefenletter hoeft ervoor dus niet uit te wijken
    const isWord = (o) => o.el.tagName === 'text' && (o.el.parentNode && o.el.parentNode.getAttribute('class')) === 'vf-text' &&
      !DYN_TXT.has(o.el.textContent.trim()) && !isProt(o.el.textContent.trim()) &&
      /bold|[6-9]00/.test(o.el.getAttribute('font-weight') || getComputedStyle(o.el).fontWeight);

    // 1. oefenletters: kader + tekst omhoog tot ze nergens meer overheen vallen
    const boxes = [];
    for (const r of svg.querySelectorAll('rect')) {
      if (r.getAttribute('fill') !== 'none') continue;
      let t = r.nextElementSibling, k = 0;
      while (t && t.tagName !== 'text' && k++ < 3) t = t.nextElementSibling;
      if (!t || t.tagName !== 'text') continue;
      const own = obstacles.filter((o) => o.el === r || o.el === t);
      if (own.length < 2) continue;
      // alleen een klein kader met de tekst erin is een oefenletter (geen paginarand o.i.d.)
      const ro = own.find((o) => o.el === r), to = own.find((o) => o.el === t);
      if (ro.x1 - ro.x0 > space * 8 || ro.y1 - ro.y0 > space * 4) continue;
      if (!(to.x0 >= ro.x0 - 2 && to.x1 <= ro.x1 + 2 && to.y0 >= ro.y0 - 2 && to.y1 <= ro.y1 + 2)) continue;
      const box = { x0: Math.min(...own.map((o) => o.x0)), x1: Math.max(...own.map((o) => o.x1)),
        y0: Math.min(...own.map((o) => o.y0)), y1: Math.max(...own.map((o) => o.y1)) };
      let total = 0;
      for (let it = 0; it < 10; it++) {
        const b = { x0: box.x0 - pad, x1: box.x1 + pad, y0: box.y0 + total - pad, y1: box.y1 + total + pad };
        const hits = obstacles.filter((o) => o.el !== r && o.el !== t && !isWord(o) && overlapX(o, b) && o.y0 < b.y1 && b.y0 < o.y1);
        if (!hits.length) break;
        total += Math.min(...hits.map((h) => h.y0)) - pad - (box.y1 + total);
      }
      if (total < -0.5 && total > -space * 8) {
        shiftEl(r, total); shiftEl(t, total);
        own.forEach((o) => { o.y0 += total; o.y1 += total; });
      }
      boxes.push({ els: [r, t], own });
    }

    // 1a. D.C./D.S./Fine steken soms rechts voorbij het eind van de balk: terug binnen de balk
    for (const o of obstacles) {
      if (o.el.tagName !== 'text' || !/^(D\.\s?C\.|D\.\s?S\.|Fine|To Coda|Coda)/.test(o.el.textContent.trim())) continue;
      const row = real.filter((q) => o.y1 <= q.y1 + space * 2 && q.y0 - o.y1 < space * 9).sort((a, b) => a.y0 - b.y0);
      if (!row.length) continue;
      const right = Math.max(...row.filter((q) => Math.abs(q.y0 - row[0].y0) < 2).map((q) => q.x1));
      if (o.x1 > right + 1 && o.x0 < right + space * 6) {
        const dx = right - o.x1;
        const x = parseFloat(o.el.getAttribute('x'));
        if (!isNaN(x)) { o.el.setAttribute('x', String(x + dx)); o.x0 += dx; o.x1 += dx; }
      }
    }

    // 1b. aanwijzingen boven de balk (Moderato, Warmly, rit., a tempo): naast een oefenletter in
    //     plaats van erboven, en dan omlaag tot net boven wat eronder staat. Zo stapelt er niets.
    const boxEls = new Set(boxes.flatMap((b) => b.els));
    // (aanwijzingen boven de balk zijn vet; cresc./dim. onder de balk niet en blijven staan)
    const words = obstacles.filter((o) => !boxEls.has(o.el) && isWord(o));
    // vetgedrukt wordt soms als twee gelijke teksten getekend; samen met een metronoomgetal op
    // dezelfde regel vormen ze één groepje dat in zijn geheel verschuift
    const groups = [];
    for (const w of words.sort((a, b) => a.x0 - b.x0)) {
      const g = groups.find((q) => Math.abs(q.y0 - w.y0) < 1.5 && w.x0 - q.x1 < space * 1.5);
      if (g) { g.m.push(w); g.x1 = Math.max(g.x1, w.x1); g.y1 = Math.max(g.y1, w.y1); }
      else groups.push({ m: [w], x0: w.x0, x1: w.x1, y0: w.y0, y1: w.y1 });
    }
    const moveX = (el, dx) => { const x = parseFloat(el.getAttribute('x')); if (!isNaN(x)) el.setAttribute('x', String(x + dx)); };
    groups.sort((a, b) => b.y1 - a.y1);   // van onder naar boven, zodat bovenste op onderste kan zakken
    for (const g of groups) {
      const cx = (g.x0 + g.x1) / 2;
      let st = real.filter((q) => q.x0 - 5 <= cx && cx <= q.x1 + 5 && g.y1 <= q.y0 + space && q.y0 - g.y1 < space * 9)
        .sort((a, b) => a.y0 - b.y0)[0];
      if (!st) {
        // tekst die rechts voorbij het eind van de balk steekt (zoals D.C.): binnen de balk trekken
        const row = real.filter((q) => g.y1 <= q.y0 + space && q.y0 - g.y1 < space * 9).sort((a, b) => a.y0 - b.y0);
        const last = row.filter((q) => Math.abs(q.y0 - (row[0] || q).y0) < 2).sort((a, b) => b.x1 - a.x1)[0];
        if (!last || g.x0 < last.x1 - space * 40 || g.x1 <= last.x1) continue;
        const dx = last.x1 - g.x1;
        g.m.forEach((w) => { moveX(w.el, dx); w.x0 += dx; w.x1 += dx; });
        g.x0 += dx; g.x1 += dx;
        st = last;
      }
      const mine = new Set(g.m.map((w) => w.el));
      // naast een oefenletter zetten als die eronder of erdoorheen staat
      for (const b of boxes) {
        const bb = { x0: Math.min(...b.own.map((o) => o.x0)), x1: Math.max(...b.own.map((o) => o.x1)),
          y0: Math.min(...b.own.map((o) => o.y0)), y1: Math.max(...b.own.map((o) => o.y1)) };
        // alleen een oefenletter van dezelfde balk: tussen deze tekst en de notenbalk eronder
        if (!(g.x0 < bb.x1 && bb.x0 < g.x1) || bb.y0 < g.y0 - space || bb.y1 > st.y0 + space) continue;
        const dx = bb.x1 + pad * 1.5 - g.x0;
        const row = real.filter((q) => Math.abs(q.y0 - st.y0) < 2);
        const right = Math.max(...row.map((q) => q.x1));
        if (dx > 0 && g.x1 + dx <= right + space) {
          // alleen opschuiven als er op de nieuwe plek niets anders staat
          const nb = { x0: g.x0 + dx - pad, x1: g.x1 + dx + pad, y0: g.y0 - pad, y1: g.y1 + pad };
          const clash = obstacles.some((o) => !mine.has(o.el) && !lineSet.has(o.el) && !b.els.includes(o.el) &&
            o.x0 < nb.x1 && nb.x0 < o.x1 && o.y0 < nb.y1 && nb.y0 < o.y1);
          if (!clash) {
            g.m.forEach((w) => { moveX(w.el, dx); w.x0 += dx; w.x1 += dx; });
            g.x0 += dx; g.x1 += dx;
          }
        }
      }
      let ceil = st.y0;
      for (const o of obstacles) {
        if (mine.has(o.el) || lineSet.has(o.el)) continue;
        if (!(o.x0 < g.x1 + pad && g.x0 - pad < o.x1)) continue;
        if (o.y1 <= g.y0 + 0.5 || o.y0 >= st.y1) continue;     // alleen wat tussen tekst en balk staat
        ceil = Math.min(ceil, o.y0);
      }
      const dy = ceil - pad * 1.5 - g.y1;
      if (dy > space * 0.5) {
        g.m.forEach((w) => { shiftEl(w.el, dy); w.y0 += dy; w.y1 += dy; });
        g.y0 += dy; g.y1 += dy;
      }
      // staat de tekst toch nog ergens overheen (bijv. een oefenletter ernaast), dan omhoog
      let up = 0;
      for (let it = 0; it < 8; it++) {
        const b = { x0: g.x0 - pad, x1: g.x1 + pad, y0: g.y0 + up - pad / 2, y1: g.y1 + up + pad / 2 };
        const hits = obstacles.filter((o) => !mine.has(o.el) && !lineSet.has(o.el) && o.x0 < b.x1 && b.x0 < o.x1 && o.y0 < b.y1 && b.y0 < o.y1);
        if (!hits.length) break;
        up += Math.min(...hits.map((h) => h.y0)) - pad / 2 - (g.y1 + up);
      }
      if (up < -0.5 && up > -space * 8) {
        g.m.forEach((w) => { shiftEl(w.el, up); w.y0 += up; w.y1 += up; });
        g.y0 += up; g.y1 += up;
      }
    }

    // 2. crescendo/decrescendo-vorken onder de balk: omhoog tot net onder de noten
    const isWedge = (i) => /\bvf-line\b/.test((i.el.parentNode && i.el.parentNode.getAttribute('class')) || '');
    const wedgeParts = obstacles.filter(isWedge).sort((a, b) => a.x0 - b.x0);
    const wedges = [];
    for (const w of wedgeParts) {
      const g = wedges.find((c) => overlapX(c, w) && Math.abs((c.y0 + c.y1) / 2 - (w.y0 + w.y1) / 2) < space * 2.5);
      if (g) { g.parts.push(w); g.x0 = Math.min(g.x0, w.x0); g.x1 = Math.max(g.x1, w.x1); g.y0 = Math.min(g.y0, w.y0); g.y1 = Math.max(g.y1, w.y1); }
      else wedges.push({ parts: [w], x0: w.x0, x1: w.x1, y0: w.y0, y1: w.y1 });
    }
    for (const g of wedges) {
      const cx = (g.x0 + g.x1) / 2;
      const st = real.filter((s) => s.x0 - 5 <= cx && cx <= s.x1 + 5 && s.y1 < g.y0 && g.y0 - s.y1 < space * 12)
        .sort((a, b) => b.y1 - a.y1)[0];
      if (!st) continue;
      let floor = st.y1;
      for (const o of obstacles) {
        if (isWedge(o)) continue;
        if (!(o.x0 < g.x1 && g.x0 < o.x1)) continue;
        if (o.y1 <= st.y0 || o.y0 >= g.y0) continue;
        floor = Math.max(floor, o.y1);
      }
      const dy = floor + pad * 2 - g.y0;
      if (dy < -space * 0.6) {
        for (const pt of g.parts) {
          moveY(pt.el, dy);
          pt.y0 += dy; pt.y1 += dy;
        }
      }
    }

    // 3. dynamiek onder de balk: omhoog tot net onder het laagste wat erboven staat
    for (const tx of svg.querySelectorAll('text')) {
      if (!DYN_TXT.has(tx.textContent.trim())) continue;
      const me = obstacles.find((o) => o.el === tx);
      if (!me) continue;
      const cx = (me.x0 + me.x1) / 2;
      const st = real.filter((s) => s.x0 - 5 <= cx && cx <= s.x1 + 5 && s.y1 < me.y0 && me.y0 - s.y1 < space * 12)
        .sort((a, b) => b.y1 - a.y1)[0];
      if (!st) continue;
      let floor = st.y1;
      for (const o of obstacles) {
        if (o === me || o.el.tagName === 'text' && o.el.textContent === tx.textContent && Math.abs(o.y0 - me.y0) < 1) continue;
        if (!(o.x0 < me.x1 + pad && me.x0 - pad < o.x1)) continue;
        if (o.y1 <= st.y0 || o.y0 >= me.y0) continue;   // alleen wat tussen balk en dynamiek staat
        floor = Math.max(floor, o.y1);
      }
      const dy = floor + pad * 2 - me.y0;
      if (dy < -space * 0.6) {
        shiftEl(tx, dy);
        me.y0 += dy; me.y1 += dy;
      }
    }

    // 3b. een vork die over een dynamiekteken valt, schuift eronder
    for (const g of wedges) {
      const gb = { x0: g.x0, x1: g.x1, y0: Math.min(...g.parts.map((p) => p.y0)), y1: Math.max(...g.parts.map((p) => p.y1)) };
      for (const o of obstacles) {
        if (o.el.tagName !== 'text' || !DYN_TXT.has(o.el.textContent.trim())) continue;
        if (!(o.x0 < gb.x1 && gb.x0 < o.x1 && o.y0 < gb.y1 && gb.y0 < o.y1)) continue;
        const dy = o.y1 + pad - gb.y0;
        if (dy > 0) { for (const pt of g.parts) { moveY(pt.el, dy); pt.y0 += dy; pt.y1 += dy; } gb.y0 += dy; gb.y1 += dy; }
      }
    }

    // 4. regelafstand: na het opruimen staat er vaak meer wit tussen de balken dan nodig.
    //    Elke balk (met alles wat erbij hoort) schuift omhoog tot een vaste, rustige afstand.
    const systems = [];
    for (const st of real) {
      const g = systems.find((x) => Math.abs(x.y0 - st.y0) < 2);
      if (g) { g.x0 = Math.min(g.x0, st.x0); g.x1 = Math.max(g.x1, st.x1); }
      else systems.push({ y0: st.y0, y1: st.y1, x0: st.x0, x1: st.x1, items: [] });
    }
    systems.sort((a, b) => a.y0 - b.y0);
    if (systems.length < 2) return [];
    const last = systems[systems.length - 1];
    for (const it of items) {
      const c = (it.y0 + it.y1) / 2;
      if (c > last.y1 + space * 14) continue;          // voettekst onderaan het blad blijft staan
      let k = systems.length - 1;
      for (let i = 0; i < systems.length - 1; i++) {
        if (c >= systems[i + 1].y0) continue;
        // tekst tussen twee balken (tempo, D.C., oefenletter) hoort bij de balk eronder,
        // behalve dynamiek en aanwijzingen als cresc./rit. die bij de balk erboven horen
        const t = it.el.tagName === 'text' ? it.el.textContent.trim() : '';
        const toNext = t && c > systems[i].y1 && !DYN_TXT.has(t) && !/^(cresc|decresc|dim|rit|rall|poco|molto|sempre|a tempo)/i.test(t);
        k = toNext || c >= (systems[i].y1 + systems[i + 1].y0) / 2 ? i + 1 : i;
        break;
      }
      systems[k].items.push(it);
    }
    const gap = space * 2.5;
    const shifts = [];
    let prevBottom = null, prevShift = 0;
    for (const sy of systems) {
      if (!sy.items.length) continue;
      const top = Math.min(...sy.items.map((i) => i.y0));
      const bot = Math.max(...sy.items.map((i) => i.y1));
      let sh = 0;
      if (prevBottom !== null) sh = Math.min(0, prevShift, prevBottom + gap - top);
      if (sh < -0.5) for (const it of sy.items) moveY(it.el, sh);
      shifts.push({ y0: sy.y0, y1: sy.y1, top, bottom: bot, dy: sh < -0.5 ? sh : 0 });
      prevBottom = bot + (sh < -0.5 ? sh : 0); prevShift = sh;
    }
    return shifts;
  }

  function layout() {
    if (!osmd || !osmd.Sheet) return;
    const w = $('#scoreWrap').clientWidth;
    osmd.zoom = Math.max(0.55, Math.min(1.1, w / 1000));
    osmd.render();
    G.shifts = [];
    try {
      const svg = $('#osmd svg');
      const raw = declutter(svg, protectedTexts()) || [];
      // declutter rekent in SVG-eenheden; de overlay in pixels
      const vb = svg.viewBox && svg.viewBox.baseVal;
      const k = vb && vb.width ? parseFloat(svg.getAttribute('width')) / vb.width : 1;
      G.shifts = raw.map((z) => ({ y0: z.y0 * k, y1: z.y1 * k, dy: z.dy * k }));
      const end = raw.length ? raw[raw.length - 1].dy : 0;
      if (end < 0 && vb && vb.height) {   // het weggehaalde wit onderaan ook echt weghalen
        const [vx, vy, vw, vh] = [vb.x, vb.y, vb.width, vb.height];
        svg.setAttribute('viewBox', `${vx} ${vy} ${vw} ${vh + end}`);
        svg.setAttribute('height', String((vh + end) * k));
      }
    } catch (e) { G.shifts = []; /* tekenen gaat voor */ }
    mapGraphics();
    if (S.current) highlight(S.current, S.sel ? 'sel' : undefined);
  }

  function mapGraphics() {
    G.rects = []; G.notes = new Map();
    const wrapBox = $('#scoreWrap').getBoundingClientRect();
    const U = 10 * osmd.zoom;
    const src = osmd.Sheet.SourceMeasures;
    for (const row of osmd.GraphicSheet.MeasureList) {
      const gm = row && row.find(Boolean);
      if (!gm || !gm.parentSourceMeasure) continue;
      const mi = src.indexOf(gm.parentSourceMeasure);
      if (mi < 0) continue;
      const p = gm.PositionAndShape;
      let ry = p.AbsolutePosition.y * U;
      const sh = (G.shifts || []).find((z) => ry > z.y0 - 2 * U && ry < z.y1 + 2 * U);
      if (sh) ry += sh.dy;
      G.rects[mi] = { x: p.AbsolutePosition.x * U, y: ry, w: p.Size.width * U, h: 4 * U, U };
      const sm = S.score.measures[mi];
      if (!sm) continue;
      for (const se of gm.staffEntries || []) {
        const oq = se.relInMeasureTimestamp.RealValue * 4;
        const mine = sm.notes.filter((n) => !n.grace && Math.abs(n.q - oq) < 1e-3);
        const gnotes = [];
        (se.graphicalVoiceEntries || []).forEach((gve) => (gve.notes || []).forEach((gn) => gnotes.push(gn)));
        mine.forEach((n, j) => {
          const gn = gnotes[j];
          let el = null;
          try { el = gn && gn.getSVGGElement ? gn.getSVGGElement() : null; } catch (e) { el = null; }
          let x = se.PositionAndShape.AbsolutePosition.x * U;
          if (el) {
            const b = el.getBoundingClientRect();
            if (b.width) x = b.left - wrapBox.left + Math.min(b.width, 14 * osmd.zoom) / 2;
          }
          G.notes.set(mi + ':' + n.idx, { x, el, n, mi });
        });
      }
    }
    // maten binnen een meermaatse rust delen het beeld van de eerste
    for (let i = 0; i < S.score.measures.length; i++) if (!G.rects[i] && i > 0) G.rects[i] = G.rects[i - 1];
    G.ready = true;
    applyNoteClasses();
  }

  let lastEl = null, lastScrollY = null;
  function highlight(e, mode) {
    if (!G.ready) return;
    const r = G.rects[e.mi];
    const hm = $('#hlMeasure'), hc = $('#hlCursor');
    if (!r) return;
    const sel = mode === 'sel';
    hm.classList.toggle('sel', sel); hc.classList.toggle('sel', sel);
    hm.style.display = 'block';
    hm.style.left = r.x - 2 + 'px'; hm.style.top = r.y - 2.2 * r.U + 'px';
    hm.style.width = r.w + 4 + 'px'; hm.style.height = r.h + 4.4 * r.U + 'px';
    let pos = G.notes.get(e.mi + ':' + e.n.idx);
    if (!pos && e.n.grace) {
      const main = S.score.measures[e.mi].notes.find((n) => !n.grace && n.idx > e.n.idx);
      pos = main && G.notes.get(e.mi + ':' + main.idx);
    }
    if (lastEl) lastEl.classList.remove('playing', 'selected');
    lastEl = null;
    if (pos) {
      hc.style.display = 'block';
      hc.style.left = pos.x - 1.5 + 'px';
      hc.style.top = r.y - 1.6 * r.U + 'px';
      hc.style.height = r.h + 3.2 * r.U + 'px';
      if (pos.el && !e.n.rest) { pos.el.classList.add(sel ? 'selected' : 'playing'); lastEl = pos.el; }
    } else hc.style.display = 'none';
    if (S.autoScroll && S.playing && lastScrollY !== r.y) { lastScrollY = r.y; scrollToY(r.y, false); }
    else if (mode === 'sel-scroll') scrollToY(r.y, true);
  }
  // scroll zodat een notenbalk zichtbaar is tussen de vaste greepbalk (boven) en de bediening (onder)
  function scrollToY(y, onlyIfHidden) {
    const wrapTop = $('#scoreWrap').getBoundingClientRect().top + window.scrollY;
    const topH = $('#monitor').offsetHeight, botH = $('#transport').offsetHeight;
    const abs = wrapTop + y;
    if (onlyIfHidden && abs - 40 > window.scrollY + topH && abs + 80 < window.scrollY + window.innerHeight - botH) return;
    const target = abs - topH - (window.innerHeight - botH - topH) * 0.3;
    window.scrollTo({ top: Math.max(0, target), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }
  function clearHighlight() {
    $('#ctxBar').hidden = true;
    $('#hlMeasure').style.display = 'none';
    $('#hlCursor').style.display = 'none';
    if (lastEl) lastEl.classList.remove('playing', 'selected');
    lastEl = null; lastScrollY = null; S.current = null;
  }

  // tik op een noot -> alleen aanwijzen (niet spelen), zodat er rustig gekeken kan worden
  $('#scoreWrap').addEventListener('click', (ev) => {
    if (!G.ready || !S.tl) return;
    const box = $('#scoreWrap').getBoundingClientRect();
    const x = ev.clientX - box.left, y = ev.clientY - box.top;
    let hit = -1;
    G.rects.forEach((r, i) => {
      if (hit < 0 && r && x >= r.x && x <= r.x + r.w && y >= r.y - 3 * r.U && y <= r.y + r.h + 4 * r.U) hit = i;
    });
    if (hit < 0) return;
    // dichtstbijzijnde noot in die maat
    let best = null, bd = Infinity;
    for (const n of S.score.measures[hit].notes) {
      if (n.grace) continue;
      const p = G.notes.get(hit + ':' + n.idx);
      const d = p ? Math.abs(p.x - x) : 1e6 + n.idx;
      if (d < bd) { bd = d; best = n; }
    }
    const k = S.order.findIndex((o) => o.i === hit);
    if (k < 0) { // maat wordt in deze modus niet gespeeld (bv. 1e volta zonder herhalingen)
      flash(`Maat ${S.score.measures[hit].number} wordt zonder herhalingen overgeslagen`);
      return;
    }
    const e = S.tl.events.find((x) => x.k === k && best && x.n.idx === best.idx) || S.tl.events.find((x) => x.k === k);
    if (e) selectEvent(e, false, true);
  });

  // één keer kort de aangewezen noot laten horen
  async function previewNote(e) {
    if (!e || e.n.rest || e.n.midi === null) return;
    await audio.start(1500);
    audio.stopAll();
    audio.play(e.n.midi + (S.score.chromatic || 0), audio.ctx.currentTime + 0.02, e.n.grace ? 0.25 : 0.75, DYN_GAIN.mf);
  }
  function selectEvent(e, scroll, sound) {
    if (S.playing) pause();
    if (sound) previewNote(e);
    S.sel = { e };
    S.peek = false;
    S.current = e;
    updateMonitor(e);
    const p = $('#monPass'); p.textContent = 'aangewezen'; p.className = 'tag sel';
    highlight(e, scroll ? 'sel-scroll' : 'sel');
    markSection(e);
    setPlayUI(false);
    updateCtx();
  }
  // ← → : door de noten stappen (zonder te spelen)
  function stepNote(dir) {
    if (!S.tl || S.playing) return;
    const ev = S.tl.events;
    let i = S.sel ? ev.indexOf(S.sel.e) : (S.current ? ev.indexOf(S.current) : -1);
    do { i += dir; } while (i >= 0 && i < ev.length && ev[i].n.grace);
    if (i < 0 || i >= ev.length) return;
    selectEvent(ev[i], true, true);
  }

  function stopSilently() { S.playing = false; clearInterval(S.timer); if (audio.ctx) audio.stopAll(); S.vq = []; }

  /* ======================================================================
   * 7b. HOOGSTE NOOT EN 'OCTAAF LAGER'
   *     - S.limit: hoogste (genoteerde) noot die hij kan spelen; geldt voor alle stukken
   *     - S.lowered: maatnummers die hij een octaaf lager speelt; per stuk bewaard
   * ==================================================================== */
  const LOWEST = 54; // Fis3, laagste noot van de trompet
  const isHigh = (n) => S.limit !== null && !n.rest && !n.grace && n.midi > S.limit;

  // MusicXML aanpassen: noten in de gekozen maten een octaaf lager (niet onder Fis3)
  function applyLowering(xml, set) {
    if (!set.size) return xml;
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    doc.querySelectorAll('part > measure').forEach((mEl) => {
      if (!set.has(mEl.getAttribute('number'))) return;
      mEl.querySelectorAll('note > pitch').forEach((p) => {
        const oEl = p.querySelector('octave');
        const step = p.querySelector('step').textContent.trim();
        const alter = parseFloat((p.querySelector('alter') || {}).textContent || 0);
        const oct = parseInt(oEl.textContent, 10);
        if (oct * 12 + STEP_SEMI[step] + alter >= LOWEST) oEl.textContent = String(oct - 1);
      });
    });
    return new XMLSerializer().serializeToString(doc);
  }

  async function loadEffective(quiet) {
    const xml = applyLowering(S.xml, S.lowered);
    S.score = parseScore(xml);
    rebuild();
    buildSections();
    await renderScore(xml, quiet);
    updateLimitInfo();
  }

  function applyNoteClasses() {
    for (const p of G.notes.values()) {
      if (!p.el) continue;
      p.el.classList.toggle('too-high', isHigh(p.n));
      p.el.classList.toggle('lowered', !p.n.rest && S.lowered.has(S.score.measures[p.mi].number));
    }
  }

  function highStats() {
    let notes = 0; const ms = new Set();
    for (const m of S.score.measures) for (const n of m.notes) if (isHigh(n)) { notes++; ms.add(m.number); }
    return { notes, measures: ms.size };
  }

  function updateLimitInfo() {
    const info = $('#limitInfo');
    if (!S.score) return;
    if (S.limit === null) info.textContent = 'Uit. Kies de hoogste noot die hij goed kan spelen.';
    else {
      const h = highStats();
      info.textContent = h.notes
        ? `In dit stuk: ${h.notes} ${h.notes === 1 ? 'noot' : 'noten'} boven je grens, in ${h.measures} ${h.measures === 1 ? 'maat' : 'maten'} (oranje).`
        : 'In dit stuk zit geen enkele noot boven je grens.';
    }
    const n = S.lowered.size;
    const b = $('#btnResetLower');
    b.hidden = n === 0;
    b.textContent = `${n} ${n === 1 ? 'verlaagde maat' : 'verlaagde maten'} terugzetten`;
    updateCtx();
  }

  // balkje onderaan bij een aangewezen noot
  function updateCtx() {
    const bar = $('#ctxBar');
    if (!S.sel || !S.score) { bar.hidden = true; return; }
    const m = S.score.measures[S.sel.e.mi];
    const pitched = m.notes.some((n) => !n.rest);
    if (!pitched) { bar.hidden = true; return; }
    const low = S.lowered.has(m.number);
    const high = m.notes.filter(isHigh).length;
    let txt = `Maat ${m.number}`;
    if (low) txt += ' · speelt een octaaf lager';
    else if (high) txt += ` · ${high} ${high === 1 ? 'noot' : 'noten'} boven je grens`;
    $('#ctxTxt').textContent = txt;
    const btn = $('#btnLower');
    btn.textContent = low ? 'Terug naar origineel' : 'Octaaf lager';
    btn.setAttribute('aria-pressed', low ? 'true' : 'false');
    btn.classList.toggle('hot', !low && high > 0);
    bar.hidden = false;
  }

  async function toggleLower() {
    if (!S.sel) return;
    const e0 = S.sel.e, num = S.score.measures[e0.mi].number, idx = e0.n.idx, k = e0.k;
    if (S.lowered.has(num)) S.lowered.delete(num); else S.lowered.add(num);
    store.set('lager:' + S.piece.id, [...S.lowered]);
    const y = window.scrollY;
    await loadEffective(true);
    window.scrollTo(0, y);
    const e = S.tl.events.find((x) => x.k === k && x.n.idx === idx) || S.tl.events.find((x) => x.k === k);
    if (e) selectEvent(e, false, true);
  }

  /* ======================================================================
   * 8. LIVE MONITOR
   * ==================================================================== */
  let lastShown = null;
  function updateMonitor(e) {
    const m = S.score.measures[e.mi];
    $('#monMeasure').textContent = m.pickup ? 'opmaat' : m.number;
    const pass = $('#monPass');
    if (e.dc) { pass.textContent = 'D.C.'; pass.className = 'tag dc'; }
    else if (e.time > 1) { pass.textContent = `${e.time}e keer`; pass.className = 'tag rep'; }
    else { pass.textContent = '1e keer'; pass.className = 'tag'; }
    $('#monDyn').textContent = e.dyn;
    $('#monDynSmall').textContent = e.dyn;
    $('#monSection').textContent = (e.section || ' ') + (S.tl && S.tl.hasTempo ? ` · ♩=${Math.round(S.tempo / e.f)}` : '');
    if (e !== lastShown) S.peek = false; // spieken geldt voor één noot
    lastShown = e;
    applyFingerVisibility();
    const n = e.n;
    if (n.rest) {
      $('#monWritten').textContent = 'rust';
      $('#monLen').textContent = lengthName(n);
      setValves(null);
      $('#monFinger').textContent = 'rust';
      return;
    }
    $('#monWritten').innerHTML = nameHTML(n.step, n.alter, n.octave);
    $('#monLen').textContent = lengthName(n);
    const f = FINGER[n.midi];
    setValves(f || null);
    let txt = f ? (f.length ? f.join(' + ') : 'open') : 'buiten bereik';
    if (SLIDE_HINT[n.midi]) txt += ' · ' + SLIDE_HINT[n.midi];
    if (e.silent && !n.rest) txt += ' · (overgebonden)';
    $('#monFinger').textContent = txt;
  }
  function applyFingerVisibility() {
    const c = $('#greepCell');
    c.classList.toggle('verborgen', !S.showFinger);
    c.classList.toggle('spiek', !S.showFinger && S.peek);
  }
  function setValves(list) {
    document.querySelectorAll('.valve').forEach((v) => {
      v.classList.toggle('down', !!list && list.includes(Number(v.dataset.v)));
    });
  }
  function resetMonitor(label) {
    $('#monMeasure').textContent = '–';
    const p = $('#monPass'); p.textContent = label; p.className = 'tag';
    $('#monWritten').textContent = '–'; $('#monLen').textContent = '–';
    $('#monFinger').textContent = '–'; $('#monDyn').textContent = '–'; $('#monDynSmall').textContent = '';
    S.peek = false; applyFingerVisibility();
    setValves(null);
    markSection(null);
  }

  function frame() {
    if (S.playing && audio.ctx && S.vq.length) {
      const now = audio.ctx.currentTime;
      let last = null;
      while (S.vq.length && S.vq[0].t <= now + 0.01) last = S.vq.shift();
      if (last) {
        S.current = last.e;
        updateMonitor(last.e);
        highlight(last.e);
        markSection(last.e);
      }
    }
    requestAnimationFrame(frame);
  }

  /* ======================================================================
   * 9. ONDERDELEN (uit de tekstaanwijzingen in het stuk: Marcia, Trio, ...)
   * ==================================================================== */
  let SECTIONS = [];
  function buildSections() {
    const nav = $('#sections');
    nav.innerHTML = '';
    SECTIONS = [];
    const byMeasure = new Map();
    S.score.measures.forEach((m) => m.dirs.forEach((d) => {
      const isWord = d.words && d.bold && d.placement !== 'below' && /^[A-Z]/.test(d.words);
      if (!isWord && !d.rehearsal) return;
      const s = byMeasure.get(m.index) || { mi: m.index, words: '', reh: '' };
      if (isWord && !s.words) s.words = d.words.replace(/\s*\u2669.*$/, '');
      if (d.rehearsal) s.reh = d.rehearsal;
      byMeasure.set(m.index, s);
    }));
    for (const s of [...byMeasure.values()].sort((x, y) => x.mi - y.mi)) {
      let k = S.order.findIndex((o) => o.i === s.mi);
      if (k < 0 && !SECTIONS.length && s.mi <= S.order[0].i) k = 0; // eerste aanwijzing valt in ingekorte beginrust
      if (k < 0) continue;                               // valt in een ingekorte rust: geen knop
      SECTIONS.push({ ...s, k });
    }
    if (!SECTIONS.length || SECTIONS[0].k !== 0) SECTIONS.unshift({ mi: 0, k: 0, words: 'Begin', reh: '' });
    const dcK = S.order.findIndex((o) => o.dc);
    if (dcK >= 0) SECTIONS.push({ mi: S.order[dcK].i, k: dcK, words: 'D.C.', reh: '', dc: true });
    for (const s of SECTIONS) {
      const b = document.createElement('button');
      b.type = 'button';
      if (s.reh) { const r = document.createElement('i'); r.className = 'reh'; r.textContent = s.reh; b.append(r); }
      if (s.words) { const w = document.createElement('b'); w.textContent = s.words; b.append(w); }
      const m = S.score.measures[s.mi];
      if (!s.reh) {
        const span = document.createElement('span');
        span.textContent = s.dc ? 'tot Fine' : (s.k === 0 ? '' : `maat ${m.number}`);
        if (span.textContent) b.append(span);
      }
      b.title = s.dc ? 'Da capo: vanaf het begin tot Fine' : `Naar maat ${m.number}`;
      b.addEventListener('click', () => {
        const e = S.tl.events.find((x) => x.k === s.k && !x.n.grace);
        if (e) selectEvent(e, true);
      });
      s.btn = b;
      nav.append(b);
    }
  }
  function markSection(e) {
    let active = null;
    if (e) {
      if (e.dc) active = SECTIONS.find((s) => s.dc);
      else for (const s of SECTIONS) if (!s.dc && s.k >= 0 && s.k <= e.k) active = s;
    }
    SECTIONS.forEach((s) => s.btn && s.btn.classList.toggle('on', s === active));
  }

  /* ======================================================================
   * 10. STUKKEN LADEN
   * ==================================================================== */
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* opslag niet beschikbaar */ } }
  };
  let PIECES = [];

  async function loadPieceList() {
    try {
      const r = await fetch('pieces/pieces.json', { cache: 'no-cache' });
      if (r.ok) PIECES = await r.json();
    } catch (e) { PIECES = []; }
    const own = store.get('eigenStukken', []);
    own.forEach((p) => PIECES.push({ ...p, own: true }));
    const sel = $('#pieceSelect');
    sel.innerHTML = '';
    PIECES.forEach((p) => {
      const o = document.createElement('option');
      o.value = p.id; o.textContent = p.title + (p.part ? ` · ${p.part}` : '') + (p.own ? ' (eigen)' : '');
      sel.append(o);
    });
    if (!PIECES.length) {
      const o = document.createElement('option'); o.textContent = 'Nog geen stukken'; sel.append(o);
      $('#scoreStatus').textContent = 'Er staan nog geen stukken klaar. Open hieronder een MusicXML-bestand.';
      document.querySelector('.more').open = true;
    }
  }

  async function openPiece(id) {
    const p = PIECES.find((x) => x.id === id) || PIECES[0];
    if (!p) return;
    stop();
    try {
      const xml = p.own ? p.xml : await (await fetch(p.file, { cache: 'no-cache' })).text();
      S.score = parseScore(xml);
      S.xml = xml;
      S.piece = p;
      S.lowered = new Set(store.get('lager:' + p.id, []).map(String));
      $('#pieceSelect').value = p.id;
      $('#pieceTitle').textContent = S.score.title;
      $('#pieceSub').textContent = [p.part || S.score.partName, S.score.composer].filter(Boolean).join(' · ');
      document.title = `${S.score.title} · oefenspeler`;
      const tempo = store.get('tempo:' + p.id, p.tempo || 100);
      $('#rngTempo').value = tempo; $('#valTempo').textContent = tempo; S.tempo = tempo;
      resetMonitor('klaar');
      if (location.hash !== '#' + p.id && /^[a-z0-9-]+$/.test(p.id)) history.replaceState(null, '', '#' + p.id);
      await loadEffective(false);
    } catch (err) {
      $('#scoreStatus').textContent = 'Dit stuk kon niet geladen worden: ' + err.message;
      $('#scoreStatus').className = 'score-status err';
    }
  }

  $('#fileInput').addEventListener('change', async (ev) => {
    const f = ev.target.files[0];
    if (!f) return;
    const msg = $('#fileMsg');
    try {
      const xml = await f.text();
      const sc = parseScore(xml);
      const id = 'eigen-' + sc.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '-' + Date.now().toString(36);
      const entry = { id, title: sc.title, part: sc.partName, tempo: 100, xml };
      const own = store.get('eigenStukken', []);
      own.push(entry);
      store.set('eigenStukken', own);
      PIECES.push({ ...entry, own: true });
      const o = document.createElement('option'); o.value = id; o.textContent = `${sc.title} (eigen)`;
      $('#pieceSelect').append(o);
      msg.textContent = `"${sc.title}" is toegevoegd.`;
      await openPiece(id);
    } catch (err) {
      msg.textContent = 'Dit bestand werkt niet: ' + err.message;
    }
    ev.target.value = '';
  });

  /* ======================================================================
   * 11. BEDIENING
   * ==================================================================== */
  function setPlayUI(on) {
    $('#btnPlay').classList.toggle('is-playing', on);
    let label = 'Speel';
    if (on) label = 'Pauze';
    else if (S.sel) label = 'Vanaf m.' + S.score.measures[S.sel.e.mi].number;
    else if (S.evIdx > 0) label = 'Verder';
    $('#lblPlay').textContent = label;
    $('#btnPlay').setAttribute('aria-label', on ? 'Pauzeren' : label === 'Speel' ? 'Afspelen' : 'Afspelen ' + label);
  }
  let flashT = null;
  function flash(t) {
    const el = $('#audioStatus'); const prev = el.dataset.prev || el.textContent;
    el.dataset.prev = prev; el.textContent = t;
    clearTimeout(flashT); flashT = setTimeout(() => { el.textContent = el.dataset.prev; delete el.dataset.prev; }, 3500);
  }

  $('#btnPlay').addEventListener('click', () => (S.playing ? pause() : play()));
  $('#btnStop').addEventListener('click', () => { stop(); window.scrollTo({ top: 0, behavior: 'smooth' }); });
  $('#rngTempo').addEventListener('input', (e) => {
    const v = parseInt(e.target.value, 10);
    $('#valTempo').textContent = v; setTempo(v);
    if (S.piece) store.set('tempo:' + S.piece.id, v);
  });
  $('#rngVol').addEventListener('input', (e) => {
    const v = parseInt(e.target.value, 10);
    $('#valVol').textContent = v; audio.setVolume(v / 100); store.set('volume', v);
  });
  $('#chkMetro').addEventListener('change', (e) => { S.metro = e.target.checked; store.set('metro', S.metro); });
  $('#chkScroll').addEventListener('change', (e) => { S.autoScroll = e.target.checked; store.set('scroll', S.autoScroll); });
  // hoogste-noot-keuze vullen: C5 t/m C6 (genoteerd)
  {
    const sel = $('#selLimit');
    for (let midi = 72; midi <= 84; midi++) {
      const o = document.createElement('option');
      const st = ['C', 'C', 'D', 'E', 'E', 'F', 'F', 'G', 'A', 'A', 'B', 'B'][midi % 12];
      const al = [0, 1, 0, -1, 0, 0, 1, 0, -1, 0, -1, 0][midi % 12];
      o.value = midi; o.textContent = dutchName(st, al) + (Math.floor(midi / 12) - 1);
      sel.append(o);
    }
    sel.addEventListener('change', () => {
      S.limit = sel.value === '' ? null : parseInt(sel.value, 10);
      store.set('hoogsteNoot', S.limit);
      applyNoteClasses(); updateLimitInfo();
    });
  }
  $('#btnLower').addEventListener('click', toggleLower);
  $('#btnResetLower').addEventListener('click', async () => {
    if (!S.lowered.size) return;
    S.lowered.clear(); store.set('lager:' + S.piece.id, []);
    stopSilently(); S.sel = null; S.evIdx = 0; clearHighlight(); resetMonitor('klaar'); setPlayUI(false);
    await loadEffective(true);
  });
  $('#chkShortRests').addEventListener('change', (e) => {
    S.shortRests = e.target.checked; store.set('kortRust', S.shortRests);
    if (!S.score) return;
    stopSilently(); S.sel = null; S.evIdx = 0; clearHighlight();
    rebuild(); buildSections(); resetMonitor('klaar'); setPlayUI(false);
  });
  $('#chkFinger').addEventListener('change', (e) => {
    S.showFinger = e.target.checked; S.peek = false; store.set('grepen', S.showFinger); applyFingerVisibility();
  });
  $('#btnPeek').addEventListener('click', () => { S.peek = true; applyFingerVisibility(); });
  $('#chkRepeats').addEventListener('change', (e) => {
    const wasPlaying = S.playing;
    const curMi = S.current ? S.current.mi : 0;
    if (wasPlaying) stopSilently();
    S.repeats = e.target.checked;
    S.sel = null; clearHighlight();
    rebuild(); buildSections();
    let k = S.order.findIndex((o) => o.i >= curMi);
    S.evIdx = 0;
    if (wasPlaying) play(Math.max(0, k)); else setPlayUI(false);
  });
  $('#pieceSelect').addEventListener('change', (e) => openPiece(e.target.value));
  window.addEventListener('hashchange', () => {
    const id = location.hash.slice(1);
    if (id && S.piece && id !== S.piece.id && PIECES.some((p) => p.id === id)) openPiece(id);
  });
  window.addEventListener('keydown', (e) => {
    if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
    if (e.code === 'Space') { if (e.target.tagName === 'BUTTON') return; e.preventDefault(); S.playing ? pause() : play(); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); stepNote(1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); stepNote(-1); }
  });
  let rT = null, lastW = 0;
  window.addEventListener('resize', () => {
    clearTimeout(rT);
    rT = setTimeout(() => { const w = $('#scoreWrap').clientWidth; if (w !== lastW) { lastW = w; layout(); } }, 200);
  });
  const setTrH = () => document.body.style.setProperty('--tr-h', $('#transport').offsetHeight + 'px');
  new ResizeObserver(setTrH).observe($('#transport'));

  // start
  (async () => {
    const vol = store.get('volume', 80);
    $('#rngVol').value = vol; $('#valVol').textContent = vol; audio.volume = vol / 100;
    S.metro = store.get('metro', false); $('#chkMetro').checked = S.metro;
    S.showFinger = store.get('grepen', true); $('#chkFinger').checked = S.showFinger; applyFingerVisibility();
    S.shortRests = store.get('kortRust', true); $('#chkShortRests').checked = S.shortRests;
    S.limit = store.get('hoogsteNoot', null); $('#selLimit').value = S.limit === null ? '' : String(S.limit);
    S.autoScroll = store.get('scroll', true); $('#chkScroll').checked = S.autoScroll;
    await window.__libs;
    await loadPieceList();
    const fromHash = location.hash.slice(1);
    if (PIECES.length) await openPiece(PIECES.some((p) => p.id === fromHash) ? fromHash : PIECES[0].id);
    lastW = $('#scoreWrap').clientWidth;
    requestAnimationFrame(frame);
    updateOfflineInfo();
    // samples alvast laden (de audiocontext start pas bij de eerste tik)
    try { audio.load(); } catch (e) { /* later opnieuw */ }
  })();

  /* ======================================================================
   * 11b. PRINTEN OP A4
   * Eigen, onzichtbare OSMD-weergave in paginaformaat A4: zelfde noten als
   * op het scherm (inclusief "octaaf lager"-maten), zonder kleuren of knoppen,
   * en met alle maten en rusten zoals in de orkestpartij.
   * ==================================================================== */
  // Twee indelingen, te kiezen bij Print A4:
  //  'groot'   : noten zo groot mogelijk (100%); een nieuw blad begint bij een nieuw deel of na een rust,
  //              nooit midden in een doorlopende passage. Laatste blad nooit met één regel.
  //  'compact' : zo min mogelijk bladen; de noten worden zo groot als dan nog past (niet kleiner dan 65%).
  const PRINT_ZOOM = 1.0, PRINT_MIN_ZOOM = 0.65;
  const restOnlyM = (m) => m.notes.length > 0 && m.notes.every((n) => n.rest);
  function goodBreaks() {
    // maatnummers waar een nieuw blad netjes kan beginnen
    const ms = S.score.measures, good = new Set();
    ms.forEach((m, i) => {
      const prev = ms[i - 1];
      const sectionStart = m.dirs.some((d) => d.rehearsal || d.tempo ||
        (d.words && d.bold && d.placement !== 'below' && /^[A-Z]/.test(d.words)));
      const afterRest = prev && prev.notes.length && prev.notes[prev.notes.length - 1].rest;
      const startsRest = m.notes.length && m.notes[0].rest;
      if (i > 0 && (sectionStart || restOnlyM(m) || afterRest || startsRest)) good.add(String(m.number));
    });
    return good;
  }
  function withPageBreaks(xml, nums) {
    if (!nums.size) return xml;
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    doc.querySelectorAll('part > measure').forEach((mEl) => {
      if (!nums.has(mEl.getAttribute('number'))) return;
      const pr = doc.createElement('print'); pr.setAttribute('new-page', 'yes');
      mEl.insertBefore(pr, mEl.firstChild);
    });
    return new XMLSerializer().serializeToString(doc);
  }
  let printJob = 0;
  async function renderPrint(mode) {
    mode = mode === 'compact' ? 'compact' : 'groot';
    printJob++;
    const area = $('#printArea');
    area.innerHTML = '';
    if (!S.xml || typeof opensheetmusicdisplay === 'undefined') return 0;
    patchOSMD();
    const host = document.createElement('div');
    area.appendChild(host);
    const o = new opensheetmusicdisplay.OpenSheetMusicDisplay(host, {
      backend: 'svg', autoResize: false, drawTitle: true, drawSubtitle: true, drawComposer: true,
      drawLyricist: false, drawPartNames: false, drawPartAbbreviations: false, drawCredits: true,
      drawMeasureNumbers: true, drawMeasureNumbersOnlyAtSystemStart: true, newPageFromXML: true,
      pageFormat: 'A4_P', pageBackgroundColor: '#FFFFFF', followCursor: false, autoBeam: false
    });
    const base = applyLowering(S.xml, S.lowered);
    const part = (S.piece && S.piece.part) || S.score.partName || '';
    let loaded = null;
    const layout = async (xml, z) => {
      if (xml !== loaded) {
        await o.load(xml); loaded = xml;
        try { if (part && o.Sheet) o.Sheet.Subtitle = new opensheetmusicdisplay.Label(part); } catch (e) { /* zonder ondertitel */ }
      }
      o.zoom = z; o.render();
      const pg = (o.GraphicSheet && o.GraphicSheet.MusicPages) || [];
      const firstOf = (sy) => String(sy && sy.GraphicalMeasures[0] && sy.GraphicalMeasures[0][0] ?
        sy.GraphicalMeasures[0][0].MeasureNumber : '');
      return pg.map((p) => ({
        systems: p.MusicSystems.length,
        first: firstOf(p.MusicSystems[0]),
        starts: p.MusicSystems.map(firstOf)      // eerste maat van elke regel op dit blad
      }));
    };

    if (mode === 'compact') {
      const nMin = (await layout(base, PRINT_MIN_ZOOM)).length;
      let z = PRINT_ZOOM;
      for (; z > PRINT_MIN_ZOOM + 0.001; z = Math.round((z - 0.05) * 100) / 100) {
        if ((await layout(base, z)).length <= nMin) break;
      }
      await layout(base, Math.max(z, PRINT_MIN_ZOOM));
    } else {
      // Bladen laten beginnen op een nette plek (nieuw deel, na een rust), maar nooit ten koste van een
      // extra blad: lukt dat niet op 100%, dan iets kleiner (tot 85%); anders de gewone indeling.
      const good = goodBreaks(), num = (x) => parseInt(x, 10);
      const plan = async (z) => {
        const breaks = new Set(), accepted = new Set();
        let xml = base, pages = await layout(xml, z);
        for (let it = 0; it < 8; it++) {
          const k = pages.findIndex((p, i) => i > 0 && !good.has(p.first) && !breaks.has(p.first) && !accepted.has(p.first));
          if (k < 0) break;
          const from = num(pages[k - 1].first), to = num(pages[k].first);
          // de laatste nette plek op het vorige blad, zonder dat blad voor meer dan de helft leeg te laten
          // (de regel vóór zo'n afbreking wordt niet uitgerekt: zie patchOSMD)
          const cand = [...good].map(num)
            .filter((g) => g > from && g < to && g - from >= (to - from) * 0.5).sort((x, y) => y - x)[0];
          if (!cand) { accepted.add(pages[k].first); continue; }
          breaks.add(String(cand));
          xml = withPageBreaks(base, breaks);
          pages = await layout(xml, z);
        }
        return { xml, pages, z };
      };
      const plain = await layout(base, PRINT_ZOOM);
      const n0 = plain.length;
      let pick = null;
      for (const z of [PRINT_ZOOM, 0.95, 0.9, 0.85]) {
        const r = await plan(z);
        if (r.pages.length <= n0 && (r.pages.length < 2 || r.pages[r.pages.length - 1].systems >= 2 || r.pages.length < n0)) { pick = r; break; }
      }
      if (!pick) {
        // geen nette indeling zonder extra blad: gewone indeling, en een laatste blad met één regel voorkomen
        pick = { xml: base, z: PRINT_ZOOM };
        if (n0 > 1 && plain[n0 - 1].systems < 2) {
          for (const z of [0.95, 0.9, 0.85]) {
            const pi = await layout(base, z);
            if (pi.length < n0 || pi[pi.length - 1].systems >= 2) { pick.z = z; break; }
          }
        }
      }
      await layout(pick.xml, pick.z);
    }
    const prot = protectedTexts();
    host.querySelectorAll('svg').forEach((sv) => { try { declutter(sv, prot); } catch (e) { /* tekenen gaat voor */ } });
    const pages = [...host.querySelectorAll('svg')];
    // elke pagina in een eigen blok, zodat de browser precies per A4-vel afbreekt
    pages.forEach((svg) => {
      const w = svg.getAttribute('width'), h = svg.getAttribute('height');
      if (w && h && !svg.getAttribute('viewBox')) svg.setAttribute('viewBox', `0 0 ${parseFloat(w)} ${parseFloat(h)}`);
      svg.setAttribute('preserveAspectRatio', 'xMidYMin meet');
      const pg = document.createElement('div');
      pg.className = 'pg';
      pg.appendChild(svg);
      area.appendChild(pg);
    });
    host.remove();
    return { pages: pages.length, zoom: o.zoom };
  }
  async function printA4(mode) {
    const btn = $('#btnPrint'), lbl = btn.querySelector('span'), old = lbl.textContent;
    btn.disabled = true; lbl.textContent = 'Even klaarzetten…';
    try {
      const r = await renderPrint(mode);
      if (!r || !r.pages) { flash('Afdrukken lukt niet: het notenschrift is niet geladen.'); return; }
      const t = document.title;
      document.title = [S.score.title, S.piece && S.piece.part].filter(Boolean).join(' - ');
      await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
      window.print();
      document.title = t;
    } catch (err) {
      flash('Afdrukken mislukt: ' + err.message);
    } finally {
      btn.disabled = false; lbl.textContent = old;
    }
  }
  const printMenu = $('#printMenu');
  const closePrintMenu = () => { printMenu.hidden = true; $('#btnPrint').setAttribute('aria-expanded', 'false'); };
  $('#btnPrint').addEventListener('click', (e) => {
    e.stopPropagation();
    const open = printMenu.hidden;
    printMenu.hidden = !open;
    $('#btnPrint').setAttribute('aria-expanded', String(open));
    if (open) {
      const last = store.get('printMode', null);
      printMenu.querySelectorAll('button').forEach((b) => b.classList.toggle('last', b.dataset.mode === last));
      const fb = (last && printMenu.querySelector(`button[data-mode="${last}"]`)) || printMenu.querySelector('button');
      fb.focus();
    }
  });
  printMenu.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-mode]');
    if (!b) return;
    e.stopPropagation();
    closePrintMenu();
    store.set('printMode', b.dataset.mode);
    printA4(b.dataset.mode);
  });
  document.addEventListener('click', (e) => { if (!printMenu.hidden && !printMenu.contains(e.target)) closePrintMenu(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !printMenu.hidden) { closePrintMenu(); $('#btnPrint').focus(); } });
  window.addEventListener('afterprint', () => {
    const job = printJob;   // niet leegmaken als er intussen al een nieuwe afdruk wordt klaargezet
    setTimeout(() => { if (job === printJob) $('#printArea').innerHTML = ''; }, 500);
  });

  /* ======================================================================
   * 12. OFFLINE (service worker), UPDATES EN INSTALLEREN
   * ==================================================================== */
  async function updateOfflineInfo() {
    const el = $('#offlineInfo');
    const n = PIECES.filter((p) => !p.own).length;
    const head = `Versie ${APP_VERSION} · ${n} ${n === 1 ? 'stuk' : 'stukken'}`;
    if (!('serviceWorker' in navigator) || !window.caches) { el.textContent = head + ' · deze browser kan niet offline'; return; }
    try {
      const cache = await caches.open('trompet-' + APP_VERSION);
      const need = ['index.html', 'app.js', 'style.css', 'vendor/opensheetmusicdisplay.min.js', 'vendor/soundfont-player.min.js',
        'vendor/trumpet-mp3.js', ...PIECES.filter((p) => !p.own).map((p) => p.file)];
      const have = await Promise.all(need.map((u) => cache.match(u, { ignoreSearch: true })));
      const missing = have.filter((x) => !x).length;
      el.innerHTML = '';
      el.append(head + ' · ');
      const s = document.createElement('span');
      if (!missing) { s.className = 'ok'; s.textContent = '✓ alles staat op dit apparaat, werkt zonder internet'; }
      else s.textContent = `nog niet alles opgeslagen (${missing} ${missing === 1 ? 'bestand' : 'bestanden'}); open de app een keer met internet`;
      el.append(s);
    } catch (e) { el.textContent = head; }
  }

  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register('sw.js').then((reg) => {
      const showUpdate = () => { $('#updBar').hidden = false; };
      const watch = (w) => w && w.addEventListener('statechange', () => {
        if (w.state === 'installed' && navigator.serviceWorker.controller) showUpdate();
        if (w.state === 'activated') updateOfflineInfo();
      });
      if (reg.waiting && navigator.serviceWorker.controller) showUpdate();
      watch(reg.installing);
      reg.addEventListener('updatefound', () => watch(reg.installing));
      $('#btnUpdate').addEventListener('click', () => {
        if (reg.waiting) reg.waiting.postMessage('SKIP_WAITING'); else location.reload();
      });
      // bij openen (en terugkeren naar de app) met internet: nieuwe versie zoeken
      const check = () => { if (navigator.onLine) reg.update().catch(() => {}); };
      document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
      window.addEventListener('online', check);
    }).catch(() => updateOfflineInfo());
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController) location.reload(); else updateOfflineInfo();
    });
    navigator.serviceWorker.ready.then(() => setTimeout(updateOfflineInfo, 500));
  }

  // Android/Chrome: eigen knop "Installeer als app"
  let installEvt = null;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; $('#btnInstall').hidden = false; });
  $('#btnInstall').addEventListener('click', async () => {
    if (!installEvt) return;
    installEvt.prompt();
    await installEvt.userChoice.catch(() => {});
    installEvt = null; $('#btnInstall').hidden = true;
  });
  window.addEventListener('appinstalled', () => { $('#btnInstall').hidden = true; });

  // voor tests
  window.__speler = { G, declutter, protectedTexts, renderPrint, parseScore, buildOrder, buildTimeline, soundingSpelling, dutchName, S };
}
