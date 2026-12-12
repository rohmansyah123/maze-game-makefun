// Procedural WebAudio: soft footsteps, brass keys, a gate that grinds open, and a slow
// two-chord pad with distant water. No audio files, nothing fetched.
export class Sound {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.padTimer = null;
    this.chord = 0;
  }

  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.55;
    this.master.connect(this.ctx.destination);
    this.startPad();
    this.startWater();
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.55;
    return this.muted;
  }

  tone(freq, dur, { type = 'sine', gain = 0.15, slide = 0, delay = 0 } = {}) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t0 + dur);
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  noise(dur, { gain = 0.1, freq = 800, q = 0.8, delay = 0 } = {}) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime + delay;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = freq;
    filter.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.value = gain;
    src.connect(filter).connect(g).connect(this.master);
    src.start(t0);
  }

  step(wet) {
    if (wet) this.noise(0.12, { gain: 0.05, freq: 900, q: 0.6 });
    else this.noise(0.06, { gain: 0.028, freq: 420, q: 1.2 });
  }

  bump() { this.tone(90, 0.09, { type: 'triangle', gain: 0.06 }); }

  key() {
    this.tone(1318, 0.35, { gain: 0.12 });
    this.tone(1975, 0.5, { gain: 0.09, delay: 0.09 });
    this.noise(0.08, { gain: 0.03, freq: 5200, q: 2 });
  }

  crystal() {
    this.tone(1567, 0.3, { gain: 0.08 });
    this.tone(2349, 0.45, { gain: 0.06, delay: 0.07 });
  }

  locked() {
    this.tone(196, 0.18, { type: 'square', gain: 0.045 });
    this.tone(147, 0.28, { type: 'square', gain: 0.045, delay: 0.14 });
  }

  wisp() {
    this.tone(880, 0.5, { type: 'sine', gain: 0.12, slide: -520 });
    this.noise(0.4, { gain: 0.06, freq: 1400, q: 0.5 });
  }

  gate() {
    this.noise(1.1, { gain: 0.1, freq: 160, q: 0.7 });
    this.tone(65, 1.2, { type: 'triangle', gain: 0.14, slide: 25 });
    this.tone(523, 0.8, { gain: 0.07, delay: 0.55 });
    this.tone(784, 1.0, { gain: 0.07, delay: 0.75 });
  }

  win() {
    [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.9, { gain: 0.1, delay: i * 0.16 }));
  }

  startPad() {
    const chords = [[110, 164.8, 261.6], [98, 146.8, 246.9], [87.3, 130.8, 220], [110, 164.8, 329.6]];
    const play = () => {
      if (!this.ctx) return;
      const notes = chords[this.chord++ % chords.length];
      for (const f of notes) {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        const filter = this.ctx.createBiquadFilter();
        osc.type = 'triangle';
        osc.frequency.value = f;
        filter.type = 'lowpass';
        filter.frequency.value = 700;
        const t0 = this.ctx.currentTime;
        g.gain.setValueAtTime(0, t0);
        g.gain.linearRampToValueAtTime(0.028, t0 + 2.2);
        g.gain.linearRampToValueAtTime(0, t0 + 6.4);
        osc.connect(filter).connect(g).connect(this.master);
        osc.start(t0);
        osc.stop(t0 + 6.6);
      }
    };
    play();
    this.padTimer = setInterval(play, 6000);
  }

  startWater() {
    const len = this.ctx.sampleRate * 2;
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 3.2;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    const g = this.ctx.createGain();
    g.gain.value = 0.05;
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    lfo.frequency.value = 0.09;
    lfoGain.gain.value = 0.025;
    lfo.connect(lfoGain).connect(g.gain);
    src.connect(filter).connect(g).connect(this.master);
    src.start();
    lfo.start();
  }
}
