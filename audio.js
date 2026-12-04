(() => {
  "use strict";

  const MASTER_LEVEL = 0.43;
  const MEOW_DURATION = 0.72;

  function decode(context, recording) {
    const bytes = Uint8Array.from(atob(recording), byte => byte.charCodeAt(0));
    return new Promise((resolve, reject) => context.decodeAudioData(bytes.buffer, resolve, reject));
  }

  function sweep(parameter, start, points) {
    parameter.setValueAtTime(points[0][1], start);
    for (const [time, value] of points.slice(1)) {
      parameter.exponentialRampToValueAtTime(value, start + time);
    }
  }

  class MazeAudio {
    constructor() {
      this._enabled = true;
      this.context = null;
      this.meowUntil = 0;
      this.chalkBuffer = null;
      this.chalkSource = null;
    }

    get enabled() {
      return this._enabled;
    }

    set enabled(value) {
      this._enabled = value;
      if (this.context) {
        this.master.gain.setTargetAtTime(value ? MASTER_LEVEL : 0, this.context.currentTime, 0.02);
      }
      if (!value) this.chalk(0);
    }

    open() {
      if (!this.enabled) return;
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return;
      if (!this.context) {
        try {
          this.setup(new Audio());
        } catch {
          this.context = null;
          return;
        }
      }
      if (this.context.state !== "running") return this.context.resume().catch(() => {});
    }

    setup(context) {
      this.context = context;
      this.master = context.createGain();
      this.master.gain.value = MASTER_LEVEL;
      this.master.connect(context.destination);

      this.ambient = context.createGain();
      this.ambient.gain.value = 0;
      this.ambient.connect(this.master);
      for (const [type, frequency] of [["sine", 43.65], ["triangle", 65.4], ["sine", 86.9]]) {
        const oscillator = context.createOscillator();
        oscillator.type = type;
        oscillator.frequency.value = frequency;
        oscillator.connect(this.ambient);
        oscillator.start();
      }

      const recordings = window.MazeRecordings;
      if (!recordings) return;
      decode(context, recordings.chalk).then(buffer => {
        this.chalkBuffer = buffer;
      }).catch(error => console.warn("분필 소리를 불러올 수 없어요.", error));
    }

    setWalking(active) {
      if (!this.context) return;
      this.ambient.gain.setTargetAtTime(active && this.enabled ? 0.04 : 0, this.context.currentTime, 0.28);
    }

    startChalk() {
      const context = this.context;
      this.chalkSource = context.createBufferSource();
      this.chalkSource.buffer = this.chalkBuffer;
      this.chalkSource.loop = true;
      this.chalkFilter = context.createBiquadFilter();
      this.chalkFilter.type = "lowpass";
      this.chalkFilter.frequency.value = 3400;
      this.chalkGain = context.createGain();
      this.chalkGain.gain.value = 0;
      this.chalkSource.connect(this.chalkFilter).connect(this.chalkGain).connect(this.master);
      this.chalkSource.start(0, Math.random() * this.chalkBuffer.duration);
    }

    chalk(speed) {
      if (!this.context) return;
      const motion = this.enabled && this.context.state === "running"
        ? Math.max(0, Math.min(1, speed))
        : 0;
      if (!this.chalkSource && motion > 0 && this.chalkBuffer) this.startChalk();
      if (!this.chalkSource) return;

      const now = this.context.currentTime;
      const volume = this.chalkGain.gain;
      volume.cancelScheduledValues(now);
      if (!motion) {
        volume.setTargetAtTime(0, now, 0.022);
        return;
      }

      this.chalkFilter.frequency.setTargetAtTime(2500 + motion * 1800, now, 0.035);
      this.chalkSource.playbackRate.setTargetAtTime(0.84 + motion * 0.35, now, 0.035);
      volume.setTargetAtTime(0.23 + 0.64 * motion, now, 0.016);
      // Also fade if the pointer stays down but stops moving.
      volume.setTargetAtTime(0, now + 0.074, 0.03);
    }

    exit(finalStage) {
      const pitches = finalStage ? [261.63, 329.63, 392, 523.25] : [220, 329.63, 440];
      this.chime(pitches, 0.15, 1.25, 0.13);
    }

    coin() {
      this.chime([783.99, 1046.5], 0.07, 0.25, 0.085);
    }

    async meow() {
      await this.open();
      const context = this.context;
      if (!this.enabled || context?.state !== "running" || context.currentTime < this.meowUntil) return;

      const start = context.currentTime;
      const end = start + MEOW_DURATION;
      this.meowUntil = end;
      const voice = context.createOscillator();
      const level = context.createGain();
      voice.type = "sawtooth";
      sweep(voice.frequency, start, [[0, 375], [0.10, 560], [0.24, 635], [0.39, 520], [0.57, 335], [MEOW_DURATION, 261]]);
      sweep(level.gain, start, [[0, 0.0001], [0.047, 0.13], [0.19, 0.49], [0.36, 0.41], [0.60, 0.12], [MEOW_DURATION, 0.0001]]);
      level.connect(this.master);

      // Moving vocal resonances shape the buzzy source into a soft "miaow."
      for (const [resonanceQ, gain, frequencies] of [
        [1.4, 0.65, [[0, 415], [0.17, 792], [0.31, 1030], [0.52, 645], [MEOW_DURATION, 430]]],
        [3.2, 0.42, [[0, 1280], [0.13, 2150], [0.30, 1740], [0.49, 1330], [MEOW_DURATION, 930]]],
        [4.8, 0.14, [[0, 2400], [0.27, 2830], [MEOW_DURATION, 2010]]],
      ]) {
        const resonance = context.createBiquadFilter();
        const amount = context.createGain();
        resonance.type = "bandpass";
        resonance.Q.value = resonanceQ;
        sweep(resonance.frequency, start, frequencies);
        amount.gain.value = gain;
        voice.connect(resonance).connect(amount).connect(level);
      }

      const vibrato = context.createOscillator();
      const vibratoDepth = context.createGain();
      vibrato.frequency.value = 8;
      sweep(vibratoDepth.gain, start, [[0, 0.1], [0.19, 15], [0.49, 10], [MEOW_DURATION, 0.1]]);
      vibrato.connect(vibratoDepth).connect(voice.detune);
      voice.onended = () => level.disconnect();
      voice.start(start);
      vibrato.start(start);
      voice.stop(end);
      vibrato.stop(end);
    }

    chime(pitches, interval, duration, volume) {
      if (!this.enabled || this.context?.state !== "running") return;
      const context = this.context;
      pitches.forEach((pitch, index) => {
        const at = context.currentTime + index * interval;
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.type = "triangle";
        oscillator.frequency.value = pitch;
        gain.gain.setValueAtTime(0.0001, at);
        gain.gain.exponentialRampToValueAtTime(volume, at + 0.019);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
        oscillator.connect(gain).connect(this.master);
        oscillator.start(at);
        oscillator.stop(at + duration);
      });
    }
  }

  window.MazeAudio = MazeAudio;
})();
