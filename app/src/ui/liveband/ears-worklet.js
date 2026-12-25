// The guitar's way to the band's ears, 'lb-ears' (ui/liveband/engine.js): the picked input in blocks of 512 frames, each
// with the audio-clock frame it began on, posted straight to the ears' Worker over a port handed in, so nothing here
// waits for the page. A second input is the band as it went to the speakers, for a microphone that can hear it too.
class LbEars extends AudioWorkletProcessor {
  constructor() { super(); this.N = 512; this.b = new Float32Array(512); this.r = null; this.w = 0; this.f = 0; this.out = null; this.on = true; this.port.onmessage = (e) => { if (e.data === 'off') this.on = false; else if (e.ports[0]) this.out = e.ports[0]; }; }
  process(ins) {
    if (!this.on) return false;
    const s = ins[0] && ins[0][0];
    if (!this.w) this.f = currentFrame;
    if (s) this.b.set(s, this.w); else this.b.fill(0, this.w, this.w + 128);
    const r = ins[1] && ins[1][0];
    if (r) { if (!this.r) this.r = new Float32Array(this.N); this.r.set(r, this.w); }
    this.w += 128;
    if (this.w >= this.N) { const d = this.b, ref = this.r; if (this.out) this.out.postMessage({ f: this.f, d, ref }, ref ? [d.buffer, ref.buffer] : [d.buffer]); this.b = new Float32Array(this.N); this.r = null; this.w = 0; }
    return true;
  }
}
registerProcessor('lb-ears', LbEars);
