// Small synthesised sounds. Silent until the first click, as browsers require.
let ac = null, out = null, last = {};
export const sound = {
  on: true,
  wake() { if (ac || !this.on) return; try { ac = new (window.AudioContext || window.webkitAudioContext)(); out = ac.createGain(); out.gain.value = 0.22; out.connect(ac.destination); } catch { ac = null; } },
  toggle() { this.on = !this.on; if (out) out.gain.value = this.on ? 0.22 : 0; return this.on; },
  tone(f0, f1, len, type = 'sine', vol = 0.5, at = 0) {
    if (!ac || !this.on) return; const t = ac.currentTime + at, o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + len);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + len); o.connect(g); g.connect(out); o.start(t); o.stop(t + len + 0.02);
  },
  play(k) {
    const now = performance.now(); if (now - (last[k] || 0) < 60) return; last[k] = now;
    if (k === 'place') { this.tone(320, 560, 0.09, 'triangle'); this.tone(150, 90, 0.12); }
    if (k === 'remove') this.tone(420, 150, 0.16, 'triangle', 0.4);
    if (k === 'unlock') [392, 523, 659].forEach((f, i) => this.tone(f, f, 0.22, 'triangle', 0.35, i * 0.07));
    if (k === 'tick') this.tone(700, 640, 0.03, 'triangle', 0.18);
    if (k === 'no') this.tone(150, 110, 0.14, 'square', 0.12);
    if (k === 'puff') { this.tone(240, 90, 0.2, 'sawtooth', 0.12); this.tone(900, 300, 0.1, 'sine', 0.15); }
    if (k === 'grab') this.tone(200, 330, 0.08, 'square', 0.14);
    if (k === 'split') [220, 330, 440, 660].forEach((f, i) => this.tone(f, f * 1.02, 0.35, 'sine', 0.3, i * 0.09));
    if (k === 'lyse') { this.tone(500, 60, 0.35, 'sawtooth', 0.12); this.tone(180, 50, 0.4); }
    if (k === 'gulp') this.tone(130, 380, 0.22, 'sine', 0.6);
    if (k === 'win') [262, 330, 392, 523, 659, 784].forEach((f, i) => this.tone(f, f, 0.7, 'triangle', 0.3, i * 0.13));
  },
};
