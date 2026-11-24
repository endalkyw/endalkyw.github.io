(() => {
  const html = document.documentElement;
  if (!html.classList.contains('maintenance')) return;
  const cover = document.querySelector('.maintenance-cover');
  const glass = cover.querySelector('.maintenance-glass');
  const glow = cover.querySelector('.maintenance-glow');
  const light = glow.getContext('2d');
  const status = cover.querySelector('.maintenance-status');
  const keyboard = cover.querySelector('.maintenance-keyboard');
  const mask = document.createElement('canvas');
  const ink = mask.getContext('2d');
  const listeners = new AbortController();
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let width = 0, height = 0, active = null, points = [], busy = false;
  let timer = 0, animation = 0, brushFrame = 0;

  // This is a visual cover, not an authentication or access-control mechanism.
  function sample(path, count = 48) {
    const distances = [0];
    for (let i = 1; i < path.length; i++) {
      distances.push(distances[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
    }
    const total = distances[distances.length - 1];
    if (!total) return [path[0]];
    let j = 1;
    return Array.from({ length: count }, (_, i) => {
      const target = total * i / (count - 1);
      while (j < distances.length - 1 && distances[j] < target) j++;
      const ratio = (target - distances[j - 1]) / (distances[j] - distances[j - 1] || 1);
      return [path[j - 1][0] + ratio * (path[j][0] - path[j - 1][0]), path[j - 1][1] + ratio * (path[j][1] - path[j - 1][1])];
    });
  }

  function isWave(path) {
    if (path.length < 8) return false;
    const xs = path.map(p => p[0]), ys = path.map(p => p[1]);
    const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
    if (w < 75 || h < 24 || w / h < 1.1) return false;
    const end = path[path.length - 1], start = path[0], direction = Math.sign(end[0] - start[0]);
    if (Math.abs(end[0] - start[0]) < w * .8) return false;
    let backwards = 0;
    for (let i = 1; i < path.length; i++) backwards += Math.max(0, -direction * (path[i][0] - path[i - 1][0]));
    if (backwards > w * .22) return false;
    const sampled = sample(path, 64);
    const smooth = sampled.map((_, i) => {
      const neighbors = sampled.slice(Math.max(0, i - 2), i + 3);
      return neighbors.reduce((sum, p) => sum + p[1], 0) / neighbors.length;
    });
    let trend = 0, extreme = smooth[0], turns = 0, travel = 0;
    for (let i = 1; i < smooth.length; i++) {
      const y = smooth[i];
      travel += Math.abs(y - smooth[i - 1]);
      if (!trend && Math.abs(y - extreme) > h * .2) { trend = Math.sign(y - extreme); extreme = y; }
      else if (trend && (y - extreme) * trend >= 0) extreme = y;
      else if (trend && (y - extreme) * trend < -h * .25) { turns++; trend = -trend; extreme = y; }
    }
    return turns >= 2 && turns <= 5 && travel > h * 1.65 && travel < h * 6;
  }

  function trace(context, path) {
    context.beginPath(); context.moveTo(...path[0]);
    if (path.length === 1) context.lineTo(path[0][0] + .01, path[0][1]);
    else {
      for (let i = 1; i < path.length - 1; i++) {
        context.quadraticCurveTo(...path[i], (path[i][0] + path[i + 1][0]) / 2, (path[i][1] + path[i + 1][1]) / 2);
      }
      context.lineTo(...path[path.length - 1]);
    }
    context.stroke();
  }

  function edgeGlow(path, strength) {
    light.clearRect(0, 0, width, height);
    light.save(); light.lineCap = 'round'; light.lineJoin = 'round';
    light.filter = 'blur(7px)'; light.strokeStyle = `rgba(112,162,156,${.24 * strength})`; light.lineWidth = 48; trace(light, path);
    light.filter = 'blur(2.5px)'; light.strokeStyle = `rgba(179,207,199,${.26 * strength})`; light.lineWidth = 39; trace(light, path);
    light.filter = 'blur(2px)'; light.globalCompositeOperation = 'destination-out';
    light.strokeStyle = '#000'; light.lineWidth = 33; trace(light, path);
    light.restore();
  }

  function paintSwipe(path) {
    ink.clearRect(0, 0, width, height);
    ink.fillStyle = '#fff'; ink.fillRect(0, 0, width, height);
    ink.save(); ink.globalCompositeOperation = 'destination-out'; ink.filter = 'blur(3.5px)';
    ink.lineWidth = 34; ink.lineCap = 'round'; ink.lineJoin = 'round'; ink.strokeStyle = '#000';
    trace(ink, path); ink.restore();
    // Mask the live backdrop so the clear channel reveals the real page underneath.
    const image = `url("${mask.toDataURL()}")`;
    glass.style.maskImage = image;
    glass.style.webkitMaskImage = image;
    edgeGlow(path, .42);
  }

  function clearTrail() {
    cancelAnimationFrame(brushFrame);
    points = [];
    glass.style.maskImage = '';
    glass.style.webkitMaskImage = '';
    light.clearRect(0, 0, width, height);
    cover.classList.remove('drawing');
  }

  function resize() {
    const bounds = cover.getBoundingClientRect();
    if (Math.abs(bounds.width - width) < 1 && Math.abs(bounds.height - height) < 1) return;
    width = bounds.width; height = bounds.height;
    mask.width = Math.ceil(width); mask.height = Math.ceil(height);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    glow.width = Math.round(width * dpr); glow.height = Math.round(height * dpr);
    light.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!busy) {
      if (active !== null && cover.hasPointerCapture(active)) cover.releasePointerCapture(active);
      active = null; clearTimeout(timer); clearTrail();
    }
  }
  const observer = new ResizeObserver(resize);
  observer.observe(cover);
  resize();

  function finish() {
    clearTimeout(timer); cancelAnimationFrame(animation); cancelAnimationFrame(brushFrame);
    const moveFocus = cover.contains(document.activeElement);
    listeners.abort(); observer.disconnect();
    html.classList.remove('maintenance');
    cover.remove();
    document.dispatchEvent(new Event('site:unlocked'));
    if (moveFocus) document.querySelector('.section-rail a').focus({ preventScroll: true });
  }

  function reveal() {
    if (busy) return;
    busy = true; cancelAnimationFrame(brushFrame); clearTimeout(timer);
    cover.classList.add('drawing'); status.textContent = 'Opening website.';
    const wave = points.length > 2 ? sample(points, 100) : Array.from({ length: 100 }, (_, i) => [width * .25 + width * .5 * i / 99, height * .5 - 30 * Math.sin(i / 99 * Math.PI * 2)]);
    paintSwipe(wave);
    const started = performance.now();
    function illuminate(now) {
      const t = Math.min(1, (now - started) / 500);
      edgeGlow(wave, reducedMotion.matches ? .8 : .42 + .58 * Math.sin(Math.PI * t * .85));
      if (t < 1) animation = requestAnimationFrame(illuminate);
    }
    animation = requestAnimationFrame(illuminate);
    timer = setTimeout(() => {
      cover.classList.add('opening');
      timer = setTimeout(finish, reducedMotion.matches ? 0 : 800);
    }, 500);
  }

  function position(event) {
    const bounds = cover.getBoundingClientRect();
    return [event.clientX - bounds.left, event.clientY - bounds.top];
  }
  function schedulePaint() {
    if (brushFrame) cancelAnimationFrame(brushFrame);
    brushFrame = requestAnimationFrame(() => {
      brushFrame = 0;
      if (points.length) paintSwipe(points);
    });
  }
  cover.addEventListener('pointerdown', event => {
    if (busy || active !== null || event.target.closest('button') || (event.pointerType === 'mouse' && event.button !== 0)) return;
    event.preventDefault(); clearTimeout(timer);
    active = event.pointerId; points.push(position(event));
    try { cover.setPointerCapture(active); } catch (_) { /* Window listeners still receive the gesture. */ }
    cover.classList.add('drawing'); schedulePaint();
  }, { signal: listeners.signal });
  window.addEventListener('pointermove', event => {
    if (event.pointerId !== active) return;
    event.preventDefault();
    const samples = event.getCoalescedEvents ? event.getCoalescedEvents() : [];
    // Always include the delivered event; embedded browsers may return no coalesced samples.
    for (const e of [...samples, event]) {
      const next = position(e), last = points[points.length - 1];
      if (Math.hypot(next[0] - last[0], next[1] - last[1]) >= 1) points.push(next);
    }
    if (points.length > 4096) points = sample(points, 1024);
    schedulePaint();
  }, { signal: listeners.signal, passive: false });
  window.addEventListener('pointerup', event => {
    if (event.pointerId !== active) return;
    points.push(position(event));
    if (cover.hasPointerCapture(active)) cover.releasePointerCapture(active);
    active = null;
    if (isWave(points)) reveal();
    else {
      schedulePaint();
      timer = setTimeout(clearTrail, 1200);
    }
  }, { signal: listeners.signal });
  window.addEventListener('pointercancel', event => {
    if (event.pointerId !== active) return;
    active = null; clearTimeout(timer); clearTrail();
  }, { signal: listeners.signal });
  keyboard.addEventListener('click', reveal, { signal: listeners.signal });
})();
