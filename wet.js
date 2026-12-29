// Browser listening effect. All modulation runs on the Web Audio clock.
(() => {
  'use strict';

  // Build a sparse control envelope with soft, asymmetric edges. The
  // endpoints stay at zero so the tape can loop without discontinuities.
  function wear(context, drag) {
    const rate = 8000, duration = drag ? 19 : 23;
    const buffer = context.createBuffer(1, duration * rate, rate);
    const curve = buffer.getChannelData(0);
    let seed = drag ? 719 : 353;
    const random = () => (seed = (1664525 * seed + 1013904223) >>> 0) / 4294967296;
    const ease = t => t * t * (3 - 2 * t);
    let time = drag ? 1.36 : .73;
    while (time < duration - 1) {
      const down = drag ? .15 + random() * .13 : .009 + random() * .017;
      const hold = drag ? .03 : .015 + random() * .055;
      const up = drag ? .29 + random() * .26 : .058 + random() * .13;
      const depth = .56 + .44 * random();
      const start = Math.round(time * rate);
      for (let i = 0; i < (down + hold + up) * rate; ++i) {
        const t = i / rate;
        curve[start + i] = depth * ease(Math.min(1, t / down, (down + hold + up - t) / up));
      }
      time += down + hold + up + .86 + random() * 2.4;
    }
    return buffer;
  }

  window.createWet = (context, source, destination) => {
    const nodes = [], sources = [], taps = [], controls = [];
    const own = node => { nodes.push(node); return node; };
    const gain = value => {
      const node = own(context.createGain());
      node.gain.value = value;
      return node;
    };
    const filter = (type, hz) => {
      const node = own(context.createBiquadFilter());
      node.type = type;
      node.frequency.value = hz;
      return node;
    };
    const shape = fn => {
      const node = own(context.createWaveShaper());
      const curve = new Float32Array(4097);
      for (let i = 0; i < curve.length; ++i) curve[i] = fn(i / 2048 - 1);
      node.curve = curve;
      return node;
    };
    let closed = false;
    function disconnect() {
      if (closed) return;
      closed = true;
      for (const tap of taps) {
        try { source.disconnect(tap); } catch {}
      }
      for (const mod of sources) {
        try { mod.stop(); } catch {}
      }
      for (const node of nodes) node.disconnect();
    }

    try {
      // The dry branch is one unity gain with no delay or dynamics.
      const dry = gain(1), wet = gain(0);
      const head = filter('lowshelf', 152), drive = gain(1), level = gain(1);
      const tape = shape(x => Math.tanh(4 * x));
      tape.oversample = '2x';
      const tilt = filter('highshelf', 3450), rolloff = filter('lowpass', 14000);
      rolloff.Q.value = -3;
      const transport = own(context.createDelay(.06)), contact = gain(1);
      transport.delayTime.value = .019;
      const guard = shape(x => Math.abs(x) < .72 ? x
        : Math.sign(x) * (.72 + .24 * Math.tanh((Math.abs(x) - .72) / .24)));

      const path = [head, drive, tape, level, tilt, rolloff, transport, contact, guard, wet, destination];
      for (let i = 1; i < path.length; ++i) path[i - 1].connect(path[i]);
      dry.connect(destination);

      // Modulation is stereo-linked and connects only to AudioParams.
      // The shared delay stays positive even with every oscillator at -1.
      function modulate(node, parameter) {
        const depth = gain(0);
        sources.push(node);
        node.connect(depth);
        depth.connect(parameter);
        return depth.gain;
      }
      for (const [hz, seconds] of [[.61,.0118], [.927,.0043], [5.61,.00073], [10.83,.0002]]) {
        const motor = own(context.createOscillator());
        controls.push({ rate: motor.frequency, hz, seconds, depth: modulate(motor, transport.delayTime) });
      }
      const loop = drag => {
        const node = own(context.createBufferSource());
        node.buffer = wear(context, drag);
        node.loop = true;
        return node;
      };
      const slip = loop(true), dropout = loop(false);
      const drag = modulate(slip, transport.delayTime), loss = modulate(dropout, contact.gain);

      const last = new Map();
      const bounded = (x, min, max, fallback) => Number.isFinite(x) ? Math.min(max, Math.max(min, x)) : fallback;
      let from = 0, to = 0, start = 0;
      const fade = .032;
      function update(state = {}) {
        if (closed) return;
        const now = context.currentTime;
        function set(param, value, time = .035) {
          if (last.get(param) === value) return;
          if (!last.has(param) || now === 0) param.value = value;
          else param.setTargetAtTime(value, now, time);
          last.set(param, value);
        }
        const flow = bounded(state.flow, 0, 100, 70) / 100;
        const air = bounded(state.air, 0, 100, 22) / 100;
        const v = bounded(state.viscosity, 0, 100, 54) / 100;
        const speed = bounded(state.speed, .1, 3, 1);
        const push = .7 + 2.35 * flow ** 1.65 + .95 * v * v;
        set(head.gain, .6 + 1.6 * v);
        set(drive.gain, push / 4);
        set(level.gain, Math.hypot(1 / push, .37));
        set(tilt.gain, -1.2 - 5.3 * v);
        set(rolloff.frequency, Math.min(.44 * context.sampleRate, 16300 - 10400 * v * v));
        const bend = .01 + .115 * v + .875 * v ** 3;
        for (const motor of controls) {
          set(motor.rate, motor.hz * speed, .08);
          set(motor.depth, motor.seconds * bend, .085);
        }
        set(slip.playbackRate, speed, .08);
        set(drag, .011 * v ** 3, .085);
        set(dropout.playbackRate, .55 + .45 * speed, .08);
        set(loss, -.97 * air ** 1.2);

        // Continue a rapid reversal from the current crossfade position.
        // Complementary linear ramps reach exact unity and zero at rest.
        const next = state.wet ? 1 : 0;
        if (next === to) return;
        // A preselected effect in a suspended context should be fully wet
        // on its first sample, without a burst of unprocessed input.
        if (now === 0) {
          from = to = next;
          dry.gain.value = 1 - next;
          wet.gain.value = next;
          return;
        }
        from += (to - from) * Math.max(0, Math.min(1, (now - start) / fade));
        start = now;
        to = next;
        function ramp(param, current, target) {
          param.cancelScheduledValues(now);
          param.setValueAtTime(current, now);
          param.linearRampToValueAtTime(target, now + fade);
        }
        ramp(dry.gain, 1 - from, 1 - to);
        ramp(wet.gain, from, to);
      }

      update();
      for (const mod of sources) mod.start();
      for (const tap of [dry, head]) {
        source.connect(tap);
        taps.push(tap);
      }
      return { update, disconnect };
    } catch (error) {
      disconnect();
      throw error;
    }
  };
})();
