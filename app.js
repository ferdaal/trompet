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
  const APP_VERSION = '2026-12-07.2'; // gelijk aan VERSION in sw.js (tools/bump_version.py)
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
  const G = { rects: [], notes: new Map(), ready: false };

  // OSMD 1.9.9 meet de ruimte onder/boven een balk door elke maat los op een canvas te tekenen.
  // Een overbinding naar de volgende maat wordt daarbij naar een niet-bestaand punt getekend,
  // wat een onzichtbare "piek" geeft en grote witte gaten tussen balken (scherm én papier).
  // Echte inhoud van een trompetpartij komt nooit zo ver van de balk: pieken afkappen.
  const SKY_MIN = -9, BOTTOM_MAX = 9.5;   // in balk-eenheden (een notenbalk is 4 hoog)
  function patchOSMD() {
    const SB = window.opensheetmusicdisplay && opensheetmusicdisplay.SkyBottomLineCalculator &&
      opensheetmusicdisplay.SkyBottomLineCalculator.prototype;
    if (!SB || SB.__trompetFix || typeof SB.updateLines !== 'function') return;
    const orig = SB.updateLines;
    SB.updateLines = function (...args) {
      orig.apply(this, args);
      try {
        const bl = this.BottomLine, sl = this.SkyLine;
        if (bl) for (let i = 0; i < bl.length; i++) if (bl[i] > BOTTOM_MAX) bl[i] = BOTTOM_MAX;
        if (sl) for (let i = 0; i < sl.length; i++) if (sl[i] < SKY_MIN) sl[i] = SKY_MIN;
      } catch (e) { /* ongewijzigd laten */ }
    };
    SB.__trompetFix = true;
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

  function layout() {
    if (!osmd || !osmd.Sheet) return;
    const w = $('#scoreWrap').clientWidth;
    osmd.zoom = Math.max(0.55, Math.min(1.1, w / 1000));
    osmd.render();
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
      G.rects[mi] = { x: p.AbsolutePosition.x * U, y: p.AbsolutePosition.y * U, w: p.Size.width * U, h: 4 * U, U };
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
  const PRINT_ZOOM = 1.0;
  async function renderPrint() {
    const area = $('#printArea');
    area.innerHTML = '';
    if (!S.xml || typeof opensheetmusicdisplay === 'undefined') return 0;
    patchOSMD();
    const host = document.createElement('div');
    area.appendChild(host);
    const o = new opensheetmusicdisplay.OpenSheetMusicDisplay(host, {
      backend: 'svg', autoResize: false, drawTitle: true, drawSubtitle: true, drawComposer: true,
      drawLyricist: false, drawPartNames: false, drawPartAbbreviations: false, drawCredits: true,
      drawMeasureNumbers: true, drawMeasureNumbersOnlyAtSystemStart: true,
      pageFormat: 'A4_P', pageBackgroundColor: '#FFFFFF', followCursor: false, autoBeam: false
    });
    await o.load(applyLowering(S.xml, S.lowered));
    const part = (S.piece && S.piece.part) || S.score.partName || '';
    try { if (part && o.Sheet) o.Sheet.Subtitle = new opensheetmusicdisplay.Label(part); } catch (e) { /* zonder ondertitel */ }
    o.zoom = PRINT_ZOOM;
    o.render();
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
    return pages.length;
  }
  async function printA4() {
    const btn = $('#btnPrint');
    btn.disabled = true;
    try {
      const n = await renderPrint();
      if (!n) { flash('Afdrukken lukt niet: het notenschrift is niet geladen.'); return; }
      const t = document.title;
      document.title = [S.score.title, S.piece && S.piece.part].filter(Boolean).join(' - ');
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      window.print();
      document.title = t;
    } catch (err) {
      flash('Afdrukken mislukt: ' + err.message);
    } finally {
      btn.disabled = false;
    }
  }
  $('#btnPrint').addEventListener('click', printA4);
  window.addEventListener('afterprint', () => { setTimeout(() => { $('#printArea').innerHTML = ''; }, 500); });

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
  window.__speler = { renderPrint, parseScore, buildOrder, buildTimeline, soundingSpelling, dutchName, S };
}
