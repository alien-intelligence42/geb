// Lamplight, a slow waltz in D. Each bar holds six eighth notes. A dash
// sustains the preceding note, a dot is a rest, and capitals rise an octave.
const eighth = 30 / 76;
const melody: Record<string, number> = {d:62, e:64, f:66, g:67, a:69, b:71, c:73, D:74, E:76};
const chords = {
  D: [50,57,62,66,69], A: [45,52,57,61,64], Ac: [49,57,61,64,69],
  Bm: [47,54,59,62,66], G: [43,55,59,62,69], Em: [40,52,59,64,67],
  Df: [42,54,57,62,69], Fsm: [42,54,57,61,66], As: [45,52,57,62,64],
};
const bars: [keyof typeof chords, string][] = [
  ['D','......'], ['Ac','......'], ['Bm','....fa'], ['G','b--a-f'],
  ['D','e-d---'], ['Df','..f-a-'], ['G','b--D-a'], ['A','e---..'],
  ['Bm','f--a-b'], ['Fsm','a--fe-'], ['G','d--e-g'], ['As','a---..'],
  ['D','......'], ['Ac','....ab'], ['Bm','D---c-'], ['G','b--a..'],
  ['Em','g--e-g'], ['A','a-b-c-'], ['Df','D---a-'], ['D','f---..'],
  ['G','b--D-E'], ['A','c---a-'], ['Bm','f-a--e'], ['Df','d---..'],
  ['Em','e--g-b'], ['G','a---g-'], ['D','f--ed-'], ['A','e---..'],
  ['Bm','....fa'], ['G','b--a-g'], ['As','e--d--'], ['A','......'],
];
const picking = ['.123.2', '.1.342', '.12.32', '.12.3.'];

function score(ctx: BaseAudioContext) {
  const volume = ctx.createGain();
  volume.gain.value = 0;
  volume.connect(ctx.destination);
  const wave = (...partials: number[]) =>
    ctx.createPeriodicWave(new Float32Array(partials.length + 1), new Float32Array([0, ...partials]));
  const bass = wave(1, .6, .18, .08);
  const harp = wave(1, .33, .14, .06, .04);
  const flute = wave(1, .1, .055);
  const vibrato = Float32Array.from({length: 128}, (_, i) =>
    Math.min(1, i / 35) * 4 * Math.sin(i * .4));
  const seat = (pan: number) => {
    const position = ctx.createStereoPanner();
    position.pan.value = pan;
    position.connect(volume);
    return position;
  };
  const left = seat(-.28), right = seat(.22);
  // A single quiet reflection trails the harp on the opposite side.
  const reflection = ctx.createDelay();
  reflection.delayTime.value = eighth * 1.5;
  const send = ctx.createGain();
  send.gain.value = .12;
  left.connect(send).connect(reflection).connect(right);

  function note(tone: PeriodicWave, midi: number, at: number, length: number, level: number) {
    const voice = ctx.createOscillator();
    const envelope = ctx.createGain();
    voice.setPeriodicWave(tone);
    voice.frequency.value = 440 * 2 ** ((midi - 69) / 12);
    const gain = envelope.gain;
    gain.setValueAtTime(0, at);
    if (tone === harp) {
      gain.linearRampToValueAtTime(level, at + .012);
      gain.exponentialRampToValueAtTime(.0001, at + length);
    } else {
      // A little pitch settling and a soft breath at the end of each phrase.
      voice.detune.setValueAtTime(-6, at);
      voice.detune.linearRampToValueAtTime(0, at + .12);
      if (tone === flute && length > .5) voice.detune.setValueCurveAtTime(vibrato, at + .14, 1.7);
      gain.linearRampToValueAtTime(level, at + .105);
      gain.linearRampToValueAtTime(level * .62, at + length - .095);
      gain.setTargetAtTime(0, at + length - .095, .065);
    }
    voice.connect(envelope).connect(tone === harp ? left : tone === flute ? right : volume);
    voice.start(at);
    voice.stop(at + length + .25);
  }

  function playBar(index: number, at: number) {
    const [chord, phrase] = bars[index % bars.length];
    const tones = chords[chord];
    const alternate = index % (2 * bars.length) >= bars.length;
    const pattern = picking[(index + (alternate ? 2 : 0)) % picking.length];
    note(bass, tones[0], at, 5 * eighth, .24);
    note(harp, tones[2], at + .022, 2.8, .19);
    for (let i = 0; i < 6; i++) {
      const time = at + i * eighth;
      const string = Number(pattern[i]);
      if (string) note(harp, tones[string], time + (i % 2 ? .016 : 0), 2.3, i === 2 ? .21 : .15);
      const pitch = melody[phrase[i]];
      if (!pitch) continue;
      let held = 1;
      while (phrase[i + held] === '-') held++;
      // On the return, let the harp take the tune for the first two phrases.
      if (alternate && index % bars.length < 12) note(harp, pitch, time, 3, .31);
      else note(flute, pitch, time, held * eighth, held > 1 ? .2 : .16);
    }
  }
  return {volume: volume.gain, playBar};
}

function openTrack() {
  const ctx = new AudioContext();
  return {ctx, ...score(ctx), next: ctx.currentTime + .05, bar: 0};
}

export class GuildMusic {
  private track?: ReturnType<typeof openTrack>;
  private timer?: number;
  private release?: number;

  // Schedule on the audio clock so walking, drawing and solving a puzzle
  // never need to keep time for the music.
  private schedule = () => {
    const track = this.track;
    if (!track) return;
    const now = track.ctx.currentTime;
    if (track.next < now) track.next = now + .05;
    if (track.next < now + .8) {
      track.playBar(track.bar++, track.next);
      track.next += 6 * eighth;
    }
  };

  private update = () => {
    if (document.hidden) {
      window.clearInterval(this.timer);
      this.timer = undefined;
      if (this.track) void this.track.ctx.suspend().catch(() => {});
      return;
    }
    if (this.timer !== undefined) return;
    try {
      const {ctx, volume} = this.track ??= openTrack();
      if (ctx.state === 'suspended') volume.setValueAtTime(0, ctx.currentTime);
      void ctx.resume().catch(() => {});
      volume.setTargetAtTime(.145, ctx.currentTime, .27);
      this.schedule();
      this.timer = window.setInterval(this.schedule, 300);
    } catch { /* The game is playable without Web Audio. */ }
  };

  setEnabled(enabled: boolean) {
    window.clearTimeout(this.release);
    if (enabled) {
      document.addEventListener('visibilitychange', this.update);
      this.update();
      return;
    }
    document.removeEventListener('visibilitychange', this.update);
    window.clearInterval(this.timer);
    this.timer = undefined;
    const track = this.track;
    if (!track) return;
    track.volume.setTargetAtTime(0, track.ctx.currentTime, .045);
    this.release = window.setTimeout(() => {
      void track.ctx.close().catch(() => {});
      this.track = undefined;
    }, 300);
  }
}
