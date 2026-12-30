/* What each of them does while thinking. A Mind holds how far into thought one
 * of them is; the renderers read it. Everything in it is zero when he is not
 * thinking, so his idle and speaking looks are untouched. */
(function (global) {
  'use strict';
  const { TAU, mulberry32 } = global.HoloGL;

  // The effects of each: [key, name], as the viewer lists them.
  const EFFECTS = {
    jarvis: [['gyro', 'Gyroscope'], ['ratchet', 'Clockwork'], ['intake', 'Intake'], ['orbit', 'Orbits']],
    ultron: [['vortex', 'Vortex'], ['recall', 'Recall'], ['crown', 'Crown'], ['shuffle', 'Shuffle'], ['haste', 'Haste'], ['strands', 'Strands']],
  };

  const approach = (value, target, dt, tau) => {
    const next = value + (target - value)*(1 - Math.exp(-dt/tau));
    return Math.abs(next - target) < 0.002 ? target : next;
  };

  // An angle that turns while wanted, then carries on round to where it began.
  function turner(speed) {
    const t = { angle: 0, velocity: 0, home: null };
    t.update = (dt, wanted) => {
      if (wanted) {
        t.home = null;
        t.velocity += (speed - t.velocity)*(1 - Math.exp(-dt/0.5));
        t.angle += t.velocity*dt;
      } else if (t.angle !== 0 || t.velocity !== 0) {
        // Back, if it has barely left; else on to the next full turn ahead.
        if (t.home === null) {
          const turns = (t.angle + t.velocity*0.3)/TAU;
          t.home = TAU*(Math.abs(turns - Math.round(turns)) < 0.2 ? Math.round : speed > 0 ? Math.ceil : Math.floor)(turns);
        }
        t.velocity += (7.0*(t.home - t.angle) - 5.3*t.velocity)*dt;
        t.angle += t.velocity*dt;
        if (Math.abs(t.home - t.angle) < 0.003 && Math.abs(t.velocity) < 0.02) {
          t.angle = 0; t.velocity = 0; t.home = null;
        }
      }
    };
    return t;
  }

  class Mind {
    constructor(who, seed) {
      this.effects = EFFECTS[who];
      this.random = mulberry32(seed);
      this.on = false;                 // the assistant says he is thinking
      this.disabled = new Set();
      this.level = 0;                  // how far into it he is
      this.hush = 9;                   // seconds since he last spoke
      this.w = {};                     // and each effect
      for (const [key] of this.effects) this.w[key] = 0;
      this.clock = 0;
      this.kicks = [];                 // beats of thought still ringing
      this.count = 0; this.since = 9; this.fed = 9; this.next = 0.2; this.pending = 0;
      if (who === 'jarvis') {
        this.bands = [turner(2.3), turner(-1.7)];
        this.core = turner(3.2);
        // His shell layers click round like the wheels of a lock.
        this.wheels = Array.from({ length: 8 }, () => ({ angle: 0, target: 0 }));
      } else {
        this.crown = turner(1.25);
        this.sprout = 0;               // how far the extra strands have come out
      }
    }

    // A piece of reasoning has arrived: call it for each chunk the model streams.
    thought(strength = 1) {
      this.fed = 0;
      this.pending = Math.max(this.pending, Math.min(1, strength));
    }

    _kick(strength) {
      this.kicks.push({ age: 0, strength, id: ++this.count });
      if (this.kicks.length > 8) this.kicks.shift();
      this.since = 0;
      if (this.wheels) {
        for (let n = 0; n < 2; n++) {
          const wheel = this.wheels[Math.floor(8*this.random())];
          wheel.target += (this.random() < 0.5 ? -1 : 1)*(0.30 + 0.55*this.random())*this.w.ratchet;
        }
      }
    }

    // How hard the latest beats are still ringing.
    pulse() {
      let sum = 0;
      for (const kick of this.kicks) sum += kick.strength*Math.exp(-kick.age/0.22);
      return Math.min(1, sum)*this.level;
    }

    update(dt, speaking) {
      // His voice comes first, and a pause between words is not yet silence.
      this.hush = speaking ? 0 : this.hush + dt;
      const wanted = this.on && this.hush > 1.2;
      this.level = approach(this.level, wanted ? 1 : 0, dt, wanted ? 0.45 : 0.28);
      for (const [key] of this.effects) {
        const target = wanted && !this.disabled.has(key) ? 1 : 0;
        this.w[key] = approach(this.w[key], target, dt, target ? 0.45 : 0.28);
      }
      for (const kick of this.kicks) kick.age += dt;
      this.kicks = this.kicks.filter(kick => kick.age < 1.6);
      this.since += dt;
      this.fed += dt;
      if (wanted) {
        // Fed by the model's own output; without it, an irregular beat of his own.
        if (this.fed > 1.5) {
          this.next -= dt;
          if (this.next <= 0) { this._kick(1); this.next = 0.22 + 0.8*this.random()**2; }
        }
        if (this.pending > 0 && this.since >= 0.14) { this._kick(this.pending); this.pending = 0; }
      } else this.pending = 0;
      this.clock = (this.clock + dt*this.level*(1 + 0.8*this.pulse())) % 400;

      const running = key => wanted && !this.disabled.has(key);
      if (this.bands) {
        for (const band of this.bands) band.update(dt, running('gyro'));
        this.core.update(dt, running('gyro'));
        for (const wheel of this.wheels) {
          if (!running('ratchet')) wheel.target = TAU*Math.round(wheel.target/TAU);
          const tau = running('ratchet') ? 0.09 : 0.35;
          wheel.angle += (wheel.target - wheel.angle)*(1 - Math.exp(-dt/tau));
          if (!running('ratchet') && Math.abs(wheel.target - wheel.angle) < 0.002) wheel.angle = wheel.target = 0;
        }
      } else {
        this.crown.update(dt, running('crown'));
        this.sprout = running('strands') ? Math.min(1, this.sprout + dt/1.6) : Math.max(0, this.sprout - dt/0.5);
      }
    }
  }

  global.HoloMind = { Mind, EFFECTS };
})(window);
