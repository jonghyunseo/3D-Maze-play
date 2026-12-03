(() => {
  "use strict";

  class ChalkPad {
    constructor(canvas, clearButton, saveButton, playSound) {
      this.canvas = canvas;
      this.context = canvas.getContext("2d");
      this.clearButton = clearButton;
      this.saveButton = saveButton;
      this.playSound = playSound;
      this.pointer = null;
      this.last = null;
      this.quietTimer = 0;

      canvas.addEventListener("pointerdown", event => this.start(event));
      canvas.addEventListener("pointermove", event => this.move(event));
      canvas.addEventListener("pointerup", event => this.finish(event));
      canvas.addEventListener("pointercancel", event => this.finish(event));
      canvas.addEventListener("lostpointercapture", event => this.finish(event));
      canvas.addEventListener("contextmenu", event => event.preventDefault());
      clearButton.addEventListener("click", () => this.clear());
      this.clear();
    }

    clear() {
      this.cancelStroke();
      this.context.clearRect(0, 0, this.canvas.width, this.canvas.height);
      this.clearButton.disabled = true;
      this.saveButton.disabled = true;
    }

    cancelStroke() {
      clearTimeout(this.quietTimer);
      this.playSound(0);
      const pointer = this.pointer;
      this.pointer = null;
      this.last = null;
      if (pointer !== null && this.canvas.hasPointerCapture(pointer)) {
        this.canvas.releasePointerCapture(pointer);
      }
    }

    point(event, bounds) {
      return {
        x: (event.clientX - bounds.left) * this.canvas.width / bounds.width,
        y: (event.clientY - bounds.top) * this.canvas.height / bounds.height,
        time: event.timeStamp
      };
    }

    start(event) {
      if (this.pointer !== null || event.button !== 0) return;
      this.canvas.setPointerCapture(event.pointerId);
      this.pointer = event.pointerId;
      this.last = this.point(event, this.canvas.getBoundingClientRect());
      this.draw(this.last, this.last);
      this.clearButton.disabled = false;
      this.saveButton.disabled = false;
      this.scrape(0.32);
      event.preventDefault();
    }

    move(event) {
      if (this.pointer !== event.pointerId) return;
      const bounds = this.canvas.getBoundingClientRect();
      const positions = event.getCoalescedEvents?.();
      const first = this.last;
      for (const position of positions?.length ? positions : [event]) {
        const next = this.point(position, bounds);
        if (Math.hypot(next.x - this.last.x, next.y - this.last.y) < 0.5) continue;
        this.draw(this.last, next);
        this.last = next;
      }
      const distance = Math.hypot(this.last.x - first.x, this.last.y - first.y);
      if (distance > 0) {
        const speed = distance / Math.max(8, this.last.time - first.time);
        this.scrape(Math.min(1, 0.22 + speed * 0.34));
      }
    }

    finish(event) {
      if (this.pointer !== event.pointerId) return;
      if (event.type === "pointerup") this.move(event);
      this.cancelStroke();
    }

    scrape(speed) {
      this.playSound(speed);
      clearTimeout(this.quietTimer);
      this.quietTimer = setTimeout(() => this.playSound(0), 90);
    }

    draw(from, to) {
      const ctx = this.context;
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const length = Math.hypot(dx, dy);
      const dots = Math.min(140, Math.max(2, Math.ceil(length / 2)));
      ctx.lineCap = "round";
      if (length > 0) {
        ctx.beginPath();
        ctx.moveTo(from.x, from.y);
        ctx.lineTo(to.x, to.y);
        ctx.lineWidth = 10;
        ctx.strokeStyle = "rgba(244, 230, 201, 0.38)";
        ctx.stroke();
        ctx.lineWidth = 6;
        ctx.strokeStyle = "rgba(251, 239, 216, 0.91)";
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(to.x, to.y, 4, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(251, 239, 216, 0.89)";
        ctx.fill();
      }
      ctx.fillStyle = "rgba(255, 246, 223, 0.28)";
      for (let index = 0; index < dots; index++) {
        const fraction = index / dots;
        const x = from.x + dx * fraction + (Math.random() - 0.5) * 13;
        const y = from.y + dy * fraction + (Math.random() - 0.5) * 13;
        ctx.fillRect(x, y, 0.7 + Math.random() * 1.6, 0.7 + Math.random() * 1.6);
      }
    }
  }

  window.ChalkPad = ChalkPad;
})();
