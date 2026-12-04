(() => {
  "use strict";

  const MASTER_LEVEL = 0.43;

  function decode(context, recording) {
    const bytes = Uint8Array.from(atob(recording), byte => byte.charCodeAt(0));
    return new Promise((resolve, reject) => context.decodeAudioData(bytes.buffer, resolve, reject));
  }

  class MazeAudio {
    constructor() {
      this._enabled = true;
      this.context = null;
      this.steps = [];
      this.lastStep = -1;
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
      if (this.context.state !== "running") this.context.resume().catch(() => {});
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
      Promise.all(recordings.steps.map(step => decode(context, step))).then(steps => {
        this.steps = steps;
      }).catch(error => console.warn("발소리를 불러올 수 없어요.", error));
      decode(context, recordings.chalk).then(buffer => {
        this.chalkBuffer = buffer;
      }).catch(error => console.warn("분필 소리를 불러올 수 없어요.", error));
    }

    setWalking(active) {
      if (!this.context) return;
      this.ambient.gain.setTargetAtTime(active && this.enabled ? 0.04 : 0, this.context.currentTime, 0.28);
    }

    footstep(strength) {
      if (!this.enabled || this.context?.state !== "running" || !this.steps.length) return;
      const context = this.context;
      const source = context.createBufferSource();
      const gain = context.createGain();
      const next = 1 + Math.floor(Math.random() * (this.steps.length - 1));
      this.lastStep = (this.lastStep + next) % this.steps.length;
      source.buffer = this.steps[this.lastStep];
      source.playbackRate.value = 0.96 + Math.random() * 0.08;
      gain.gain.value = 0.87 * Math.max(0, Math.min(1, strength));
      source.connect(gain).connect(this.master);
      source.start();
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
      if (!this.enabled || this.context?.state !== "running") return;
      const context = this.context;
      const pitches = finalStage ? [261.63, 329.63, 392, 523.25] : [220, 329.63, 440];
      pitches.forEach((pitch, index) => {
        const at = context.currentTime + index * 0.15;
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.type = "triangle";
        oscillator.frequency.value = pitch;
        gain.gain.setValueAtTime(0.0001, at);
        gain.gain.exponentialRampToValueAtTime(0.13, at + 0.019);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + 1.25);
        oscillator.connect(gain).connect(this.master);
        oscillator.start(at);
        oscillator.stop(at + 1.25);
      });
    }
  }

  window.MazeAudio = MazeAudio;
})();
