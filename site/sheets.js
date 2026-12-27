'use strict';

// Bottom sheets: spring motion that starts from the live position (so it can
// be interrupted), 1:1 drag to dismiss with momentum projection, rubber-banding
// at the top, a scrim, and stacked sheets dim the one below.
const Sheets = (() => {
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const scrim = document.getElementById('scrim');
  const stack = [];          // open sheets, bottom to top
  const live = new Map();    // dialog -> { y, v, raf, hidden, closing }

  // Apple-style spring: damping ratio (1 = no bounce) and response (s).
  function spring(s, target, { damping = 1, response = .35, velocity = 0 } = {}, onDone) {
    cancelAnimationFrame(s.raf);
    const k = (2 * Math.PI / response) ** 2, c = 4 * Math.PI * damping / response;
    s.v = velocity;
    let last = performance.now();
    const frame = now => {
      let dt = Math.min(.064, (now - last) / 1000);
      last = now;
      while (dt > 0) {
        const h = Math.min(dt, 1 / 240);
        s.v += (-k * (s.y - target) - c * s.v) * h;
        s.y += s.v * h;
        dt -= h;
      }
      if (Math.abs(s.y - target) < .5 && Math.abs(s.v) < 10) {
        s.y = target; s.v = 0; paint(); onDone?.();
        return;
      }
      paint();
      s.raf = requestAnimationFrame(frame);
    };
    s.raf = requestAnimationFrame(frame);
  }

  // Where a flick would come to rest (UIScrollView deceleration).
  const project = (v, rate = .998) => (v / 1000) * rate / (1 - rate);
  const rubberband = (over, dim, c = .55) => (over * dim * c) / (dim + c * Math.abs(over));
  const progress = d => { const s = live.get(d); return Math.min(1, Math.max(0, 1 - s.y / s.hidden)); };

  function paint() {
    stack.forEach((d, i) => {
      const s = live.get(d);
      const above = stack[i + 1] ? progress(stack[i + 1]) : 0;
      d.style.transform = `translate3d(0,${s.y}px,0) scale(${1 - .05 * above})`;
      d.style.setProperty('--dim', (.3 * above).toFixed(3));
    });
    const p = stack.length ? progress(stack[0]) : 0;
    scrim.style.opacity = (.32 * p).toFixed(3); // M3 scrim
  }

  function open(d) {
    if (d.open) return;
    d.style.transform = 'none';
    d.showModal();
    const s = { y: 0, v: 0, raf: 0, hidden: innerHeight - d.getBoundingClientRect().top, closing: false };
    live.set(d, s);
    stack.push(d);
    if (reducedMotion.matches) {
      paint();
      d.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200 });
      return;
    }
    s.y = s.hidden;
    paint();
    spring(s, 0, { damping: .9, response: .3 }); // M3 Expressive spatial spring: a hint of bounce
  }

  function close(d, velocity = 0) {
    const s = live.get(d);
    if (!s || s.closing) return;
    s.closing = true;
    const done = () => {
      cancelAnimationFrame(s.raf);
      stack.splice(stack.indexOf(d), 1);
      live.delete(d);
      d.close();
      d.style.transform = '';
      d.style.removeProperty('--dim');
      paint();
    };
    if (reducedMotion.matches) {
      d.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200 }).onfinish = done;
      return;
    }
    spring(s, s.hidden, { response: .3, velocity: Math.max(0, velocity) }, done);
  }

  function bindDrag(d) {
    let startY = 0, history = [], pointer = null;
    d.addEventListener('pointerdown', e => {
      if (!e.isPrimary || !e.target.closest('.grabber, .sheet-head') || e.target.closest('button, input, select')) return;
      const s = live.get(d);
      if (!s) return;
      cancelAnimationFrame(s.raf);   // grab it mid-flight
      s.closing = false;
      pointer = e.pointerId;
      startY = e.clientY - Math.max(0, s.y);  // keep the grab offset
      history = [{ t: e.timeStamp, y: e.clientY }];
      d.setPointerCapture(pointer);
    });
    d.addEventListener('pointermove', e => {
      if (e.pointerId !== pointer) return;
      const s = live.get(d), raw = e.clientY - startY;
      s.y = raw >= 0 ? raw : rubberband(raw, parseFloat(getComputedStyle(d).getPropertyValue('--sheet-overscroll')) || 100);
      history.push({ t: e.timeStamp, y: e.clientY });
      while (history.length > 2 && e.timeStamp - history[0].t > 100) history.shift();
      paint();
    });
    const release = e => {
      if (e.pointerId !== pointer) return;
      pointer = null;
      const s = live.get(d), first = history[0], lastPt = history[history.length - 1];
      const dt = lastPt.t - first.t;
      const v = dt > 0 ? (lastPt.y - first.y) / dt * 1000 : 0;
      if (s.y + project(v) > s.hidden * .5) close(d, v);
      else spring(s, 0, { response: .3, velocity: v });
    };
    d.addEventListener('pointerup', release);
    d.addEventListener('pointercancel', release);
  }

  document.querySelectorAll('dialog.sheet').forEach(d => {
    bindDrag(d);
    d.addEventListener('cancel', e => { e.preventDefault(); close(d); }); // Esc
    d.addEventListener('click', e => {
      if (e.target !== d) return;
      const r = d.getBoundingClientRect(); // tap on the scrim
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close(d);
    });
    d.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => close(d)));
  });

  // Lets iOS Safari apply :active press states.
  document.addEventListener('touchstart', () => {}, { passive: true });

  return { open, close };
})();
