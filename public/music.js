// UNCSRRY. muzika — krijohet në shfletues me WebAudio (pa skedarë, pa të drejta autori)
window.UNMusic = (function () {
  let AC = null, master = null, timer = null, cur = null, step = 0, nextT = 0, muted = false, tempoMul = 1;
  try { muted = localStorage.getItem('un_mute') === '1'; } catch (e) {}
  const N = n => 440 * Math.pow(2, (n - 69) / 12); // MIDI → Hz
  // Çdo temë: bpm, 16 hapa për takt, akordet (4 takte), basi, melodia (null = pushim)
  const THEMES = {
    lobby:   { bpm: 96,  wave: 'triangle', vol: .9, chords: [[60,64,67],[57,60,64],[53,57,60],[55,59,62]], bass: [48,45,41,43],
               mel: [72,null,76,null,79,null,76,null,74,null,72,null,69,null,null,null] },
    attach:  { bpm: 138, wave: 'square', vol: .55, chords: [[60,64,67],[60,64,67],[65,69,72],[67,71,74]], bass: [48,48,53,55],
               mel: [72,74,76,79,76,74,72,null,79,81,79,76,74,null,72,null], hat: true },
    home:    { bpm: 92,  wave: 'sine', vol: 1, chords: [[57,60,64],[53,57,60],[55,59,62],[52,56,59]], bass: [45,41,43,40],
               mel: [69,null,null,72,null,null,71,null,69,null,null,64,null,null,null,null], pad: true },
    toaster: { bpm: 118, wave: 'sawtooth', vol: .35, chords: [[62,65,69],[62,65,69],[60,64,67],[67,71,74]], bass: [38,38,36,43],
               mel: [74,null,74,77,null,74,72,null,69,null,72,null,74,null,null,null], hat: true, funk: true },
    games:   { bpm: 120, wave: 'triangle', vol: .8, chords: [[60,64,67],[64,67,71],[65,69,72],[67,71,74]], bass: [48,52,53,55],
               mel: [79,null,76,null,72,null,76,null,77,null,74,null,71,null,74,null], hat: true },
    final:   { bpm: 128, wave: 'square', vol: .5, chords: [[60,64,67],[65,69,72],[67,71,74],[60,64,72]], bass: [48,53,55,48],
               mel: [72,72,72,null,76,null,79,null,84,null,79,null,84,null,null,null], hat: true }
  };
  function ensure() {
    if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); master = AC.createGain(); master.gain.value = muted ? 0 : .5; master.connect(AC.destination); } catch (e) { return false; } }
    if (AC.state === 'suspended') AC.resume();
    return true;
  }
  function tone(f, t, d, type, v) {
    const o = AC.createOscillator(), g = AC.createGain();
    o.type = type; o.frequency.value = f;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + .01); g.gain.exponentialRampToValueAtTime(.0001, t + d);
    o.connect(g).connect(master); o.start(t); o.stop(t + d + .05);
  }
  function noise(t, d, v) {
    const len = AC.sampleRate * d, b = AC.createBuffer(1, len, AC.sampleRate), x = b.getChannelData(0);
    for (let i = 0; i < len; i++) x[i] = Math.random() * 2 - 1;
    const s = AC.createBufferSource(), f = AC.createBiquadFilter(), g = AC.createGain();
    s.buffer = b; f.type = 'highpass'; f.frequency.value = 7000; g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.0001, t + d);
    s.connect(f).connect(g).connect(master); s.start(t);
  }
  function kick(t) {
    const o = AC.createOscillator(), g = AC.createGain();
    o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(45, t + .12);
    g.gain.setValueAtTime(.5, t); g.gain.exponentialRampToValueAtTime(.0001, t + .18);
    o.connect(g).connect(master); o.start(t); o.stop(t + .2);
  }
  function tick() {
    if (!cur) return;
    const th = THEMES[cur], sp = 60 / (th.bpm * tempoMul) / 4; // kohëzgjatja e një hapi (1/16)
    while (nextT < AC.currentTime + .15) {
      const s = step % 16, bar = Math.floor(step / 16) % 4, t = nextT, v = th.vol;
      if (s % 4 === 0) kick(t);
      if (th.hat && s % 2 === 1) noise(t, .04, .06);
      if (s === 4 || s === 12) noise(t, .09, .1);
      if (th.funk ? [0, 3, 6, 10, 11].includes(s) : s % 4 === 0) tone(N(th.bass[bar]), t, sp * 1.8, 'triangle', .22 * v);
      if (th.pad && s === 0) th.chords[bar].forEach(n => tone(N(n), t, sp * 15, 'sine', .05 * v));
      else if (!th.pad && (s === 0 || s === 8)) th.chords[bar].forEach(n => tone(N(n), t, sp * 3, th.wave, .035 * v));
      const m = th.mel[s];
      if (m != null) tone(N(m + (bar === 3 && cur !== 'final' ? 2 : 0)), t, sp * 1.6, th.wave, .07 * v);
      step++; nextT += sp;
    }
  }
  return {
    play(name) {
      if (!THEMES[name] || !ensure()) return;
      if (cur === name) return;
      cur = name; step = 0; tempoMul = 1; nextT = AC.currentTime + .05;
      clearInterval(timer); timer = setInterval(tick, 40);
    },
    stop() { cur = null; clearInterval(timer); timer = null; },
    hurry(on) { tempoMul = on ? 1.25 : 1; }, // sekondat e fundit: muzika shpejtohet
    unlock() { ensure(); },
    get muted() { return muted; },
    toggle() { muted = !muted; try { localStorage.setItem('un_mute', muted ? '1' : '0'); } catch (e) {} if (ensure()) master.gain.setTargetAtTime(muted ? 0 : .5, AC.currentTime, .05); return muted; },
    get playing() { return cur; }
  };
})();
