(() => {
  const DATA = window.PROJECT_DATA;
  const CATS = DATA.categories;
  // Warm, muted Claude-ish palette per category
  const WARM = ['#c96f50','#7c906f','#6b8ba4','#bf9750','#b4788a','#8a7fa6',
    '#a9805f','#6d9288','#a88972','#7d829e','#c0846a','#819a72'];
  const PROJECTS = [];
  CATS.forEach((cat, ci) => {
    cat.color = WARM[ci % WARM.length];
    cat.projects.forEach((p, pi) => {
      p.cat = cat; p.indexInCat = pi;
      p.cover = p.shot || './covers/' + p.id + '.svg';
      PROJECTS.push(p);
    });
  });
  const TAGS = [...new Set(PROJECTS.flatMap(p => p.tags || []))];

  const $ = id => document.getElementById(id);
  const canvas = $('stage'), ctx = canvas.getContext('2d');
  const tooltip = $('tooltip');
  const section = document.querySelector('.wheel-section');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  $('stRepos').textContent = '149';
  $('stStars').textContent = '223';
  $('stFollow').textContent = '38';
  $('stSince').textContent = '2026';

  const state = {
    expanded: false, drop: 0, cat: null, active: 0,
    hoverId: null, detailOpen: false, carHover: false, carPaused: false,
    index: null, results: [], selResult: -1
  };
  let hoverT = {}, introStart = performance.now();
  let rot = 0, lastFrame = performance.now(), ripples = [];
  const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let W = 0, H = 0, DPR = 1;
  const resize = () => {
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    W = section.clientWidth; H = section.clientHeight;
    canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
    canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  };
  window.addEventListener('resize', resize); resize();

  const geom = () => {
    const drop = state.drop;
    const r0 = Math.min(W * 0.44, H * 0.44, 410);
    const r = r0 * (1 - drop * 0.1);
    const cx = W / 2;
    const cy = (H / 2 + 8) + drop * (H + 24 - (H / 2 + 8));
    return {cx, cy, r, inner: r * 0.31, outer: r * 0.96};
  };

  function hexToHsl(hex) {
    const n = parseInt(hex.slice(1), 16);
    let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    const max = Math.max(r,g,b), min = Math.min(r,g,b);
    let h = 0, s = 0, l = (max + min) / 510;
    if (max !== min) {
      const d = max - min; s = d / (510 - max - min);
      if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
      else if (max === g) h = ((b - r) / d + 2) * 60;
      else h = ((r - g) / d + 4) * 60;
    }
    return [h, s * 100, l * 100];
  }
  function hslToHex(h, s, l) {
    s /= 100; l /= 100;
    const k = n => (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    const f = n => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))));
    return '#' + [f(0), f(8), f(4)].map(v => v.toString(16).padStart(2, '0')).join('');
  }
  const shiftColor = (hex, deg) => { const [h,s,l] = hexToHsl(hex); return hslToHex((h + deg + 360) % 360, s, l); };

  const items = CATS.map(c => ({
    id: 'cat:' + c.id, label: c.name, sub: c.projects.length + ' 个项目',
    color: c.color, kind: 'cat', catObj: c
  }));

  function truncate(text, maxW, font) {
    ctx.font = font;
    if (ctx.measureText(text).width <= maxW) return text;
    let s = text;
    while (s.length > 1 && ctx.measureText(s + '…').width > maxW) s = s.slice(0, -1);
    return s + '…';
  }

  // Soft drifting color blobs — Claude editorial warmth, gently alive
  const blobs = [
    {x:.18, y:.22, r:.34, dx:.000018, dy:.000013, c:'217,119,87', a:.09},  // terracotta
    {x:.82, y:.28, r:.30, dx:-.000015, dy:.000011, c:'124,144,111', a:.08}, // sage
    {x:.72, y:.82, r:.36, dx:-.000012, dy:-.000016, c:'191,151,80', a:.07}, // sand
    {x:.26, y:.78, r:.28, dx:.000014, dy:-.000012, c:'180,120,138', a:.06}  // rose
  ];
  function drawBackground(now) {
    const bg = ctx.createRadialGradient(W / 2, H / 2, 40, W / 2, H / 2, Math.max(W, H) * .8);
    bg.addColorStop(0, '#faf8f4'); bg.addColorStop(1, '#f2eee6');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    if (reduceMotion) return;
    const base = Math.max(W, H);
    blobs.forEach(b => {
      const bx = (b.x + Math.sin(now * b.dx * 60) * .08) * W;
      const by = (b.y + Math.cos(now * b.dy * 60) * .08) * H;
      const rad = b.r * base;
      const g = ctx.createRadialGradient(bx, by, 0, bx, by, rad);
      g.addColorStop(0, `rgba(${b.c},${b.a})`);
      g.addColorStop(1, `rgba(${b.c},0)`);
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(bx, by, rad, 0, Math.PI * 2); ctx.fill();
    });
  }

  function drawWheel(g, now) {
    const list = items;
    ctx.save(); ctx.translate(g.cx, g.cy);
    const inner = g.inner, outer = g.outer, step = (Math.PI * 2) / list.length;
    const gap = Math.min(0.016, step * 0.06);
    const SERIF = '"Newsreader", "Songti SC", "Noto Serif CJK SC", Georgia, serif';
    const MONO = '"JetBrains Mono", monospace';

    // thin guide rings
    ctx.strokeStyle = '#e5dfd4'; ctx.lineWidth = 1;
    [inner - 14, outer + 14].forEach(r => { ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke(); });

    list.forEach((it, i) => {
      const a0 = i * step - Math.PI / 2 + rot + gap / 2;
      const a1 = (i + 1) * step - Math.PI / 2 + rot - gap / 2;
      const mid = (a0 + a1) / 2;
      const isSel = state.cat && state.cat.id === it.catObj.id;
      const ht = Math.max(hoverT[it.id] || 0, isSel ? 0.85 : 0);
      const intro = clamp((now - introStart - i * 55) / 620, 0, 1);
      const ie = 1 - Math.pow(1 - intro, 3);
      const o = (inner + (outer - inner) * ie) + ht * 12;
      const inn = inner;
      const [h, s, l] = hexToHsl(it.color);
      const lum = l + ht * 7;

      ctx.beginPath(); ctx.arc(0, 0, o, a0, a1); ctx.arc(0, 0, inn, a1, a0, true); ctx.closePath();
      ctx.fillStyle = `hsl(${h.toFixed(0)},${s.toFixed(0)}%,${lum.toFixed(0)}%)`;
      ctx.globalAlpha = ie; ctx.fill();
      ctx.strokeStyle = '#faf8f4'; ctx.lineWidth = 3; ctx.stroke();
      ctx.globalAlpha = 1;

      const font = `500 ${list.length > 10 ? 13 : 15}px ${SERIF}`;
      const maxW = o - inn - 30;
      const label = truncate(it.label, maxW, font);
      const sub = truncate(it.sub, maxW, `10px ${MONO}`);
      const leftSide = Math.cos(mid) < -0.05;
      ctx.save(); ctx.rotate(mid);
      if (leftSide) { ctx.rotate(Math.PI); ctx.textAlign = 'right'; } else ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      const x = leftSide ? -(inn + 16) : (inn + 16);
      ctx.fillStyle = '#fffdf9';
      ctx.font = font; ctx.fillText(label, x, -6);
      ctx.fillStyle = 'rgba(255,253,249,.78)';
      ctx.font = `10px ${MONO}`; ctx.fillText(sub, x, 11);
      ctx.restore();
    });

    // cream center with a gentle breathing orbit dot
    const coreR = inner - 12;
    ctx.beginPath(); ctx.arc(0, 0, coreR, 0, Math.PI * 2);
    ctx.fillStyle = '#faf8f4'; ctx.fill();
    ctx.strokeStyle = '#ded7ca'; ctx.lineWidth = 1; ctx.stroke();
    if (!reduceMotion) {
      const oa = now * .00055;
      const od = coreR - 8;
      ctx.strokeStyle = 'rgba(217,119,87,.28)'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(0, 0, od, oa, oa + .9); ctx.stroke();
      ctx.fillStyle = '#d97757';
      ctx.beginPath(); ctx.arc(Math.cos(oa) * od, Math.sin(oa) * od, 2.6, 0, Math.PI * 2); ctx.fill();
    }
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const title = state.cat ? state.cat.name : '作品集';
    const size = title.length > 10 ? 17 : 23;
    ctx.fillStyle = '#24211d';
    ctx.font = `500 ${size}px ${SERIF}`;
    ctx.fillText(truncate(title, (inner - 16) * 1.9, `500 ${size}px ${SERIF}`), 0, -13);
    ctx.fillStyle = '#d97757';
    ctx.font = `italic 13px ${SERIF}`;
    ctx.fillText(state.cat ? state.cat.projects.length + ' 个项目' : 'Selected Works', 0, 11);
    ctx.fillStyle = '#a49d92';
    ctx.font = `10px ${MONO}`;
    ctx.fillText(state.cat ? '点击扇区切换分类' : CATS.length + ' 分类 · ' + PROJECTS.length + ' 项目', 0, 30);
    ctx.restore();
  }

  function drawRipples(now, g) {
    ripples = ripples.filter(r => now - r.start < 900);
    ripples.forEach(r => {
      const p = (now - r.start) / 900;
      const rad = g.inner + p * (g.outer + 60 - g.inner);
      ctx.save();
      ctx.strokeStyle = `rgba(217,119,87,${((1 - p) * .32).toFixed(3)})`;
      ctx.lineWidth = 1.5 * (1 - p) + .4;
      ctx.beginPath(); ctx.arc(g.cx, g.cy, rad, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    });
  }

  function draw(now) {
    const dt = Math.min(64, now - lastFrame); lastFrame = now;
    if (!reduceMotion) rot += dt * .000045; // very slow, calm rotation
    const targetDrop = state.expanded ? 1 : 0;
    state.drop += (targetDrop - state.drop) * .1;
    if (Math.abs(targetDrop - state.drop) < .001) state.drop = targetDrop;
    drawBackground(now);
    const g = geom();
    items.forEach(it => {
      const target = state.hoverId === it.id ? 1 : 0, cur = hoverT[it.id] || 0;
      hoverT[it.id] = Math.abs(target - cur) > .005 ? cur + (target - cur) * .2 : target;
    });
    drawWheel(g, now);
    drawRipples(now, g);
    requestAnimationFrame(draw);
  }
  requestAnimationFrame(draw);

  function hitTest(x, y) {
    const g = geom(), dx = x - g.cx, dy = y - g.cy, dist = Math.hypot(dx, dy);
    if (dist < g.inner - 12 || dist > g.outer + 14 || y > H - 4) return null;
    let ang = Math.atan2(dy, dx) + Math.PI / 2 - rot;
    ang = ((ang % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    const step = (Math.PI * 2) / items.length, idx = Math.floor(ang / step) % items.length;
    const gap = Math.min(0.016, step * 0.06), local = ang - idx * step;
    if (local < gap / 2 || local > step - gap / 2) return null;
    return items[idx];
  }

  canvas.addEventListener('mousemove', e => {
    const r = canvas.getBoundingClientRect();
    const lx = e.clientX - r.left, ly = e.clientY - r.top;
    const it = hitTest(lx, ly);
    state.hoverId = it ? it.id : null;
    canvas.style.cursor = it ? 'pointer' : 'default';
    if (it) {
      tooltip.innerHTML = `<div>${esc(it.label)}</div><div class="tt-sub">${esc(it.sub)}</div>`;
      tooltip.style.left = Math.min(window.innerWidth - 140, Math.max(140, e.clientX)) + 'px';
      tooltip.style.top = Math.max(80, e.clientY - 8) + 'px';
      tooltip.classList.add('show');
    } else tooltip.classList.remove('show');
  });
  canvas.addEventListener('mouseleave', () => { state.hoverId = null; tooltip.classList.remove('show'); });
  canvas.addEventListener('click', e => {
    const r = canvas.getBoundingClientRect();
    const it = hitTest(e.clientX - r.left, e.clientY - r.top);
    if (it) { ripples.push({start: performance.now()}); selectCategory(it.catObj); }
  });

  // ---- Expand / collapse ----
  function selectCategory(cat) {
    state.cat = cat; state.active = 0; state.expanded = true; closeDetail();
    $('carouselLayer').classList.add('open');
    $('carouselLayer').setAttribute('aria-hidden', 'false');
    $('wheelHint').classList.add('hide');
    $('btnCollapse').classList.remove('hidden');
    $('crumb').innerHTML = `分类 <span style="opacity:.5">/</span> <b>${esc(cat.name)}</b>`;
    $('carKicker').textContent = 'CATEGORY / ' + cat.id.toUpperCase();
    $('carTitle').textContent = cat.name;
    $('carSub').textContent = cat.projects.length + ' 个项目 · 自动轮播 · 悬停暂停 · 点击卡片查看详情';
    buildCarousel();
    restartAuto();
  }
  function collapse() {
    state.expanded = false; state.cat = null; closeDetail();
    $('carouselLayer').classList.remove('open');
    $('carouselLayer').setAttribute('aria-hidden', 'true');
    $('wheelHint').classList.remove('hide');
    $('btnCollapse').classList.add('hidden');
    $('crumb').textContent = '点击轮盘上的分类，浏览我的开源项目';
  }
  $('btnCollapse').onclick = collapse;

  // ---- Carousel ----
  const carTrack = $('carTrack'), carDots = $('carDots');
  let cardEls = [];
  const spacing = () => (cardEls[0] ? cardEls[0].offsetWidth : 300) + 34;
  // Position cards given a live drag offset (px). Visual scale/opacity follow the
  // effective distance from center so dragging feels physical and continuous.
  function layout(dragX = 0, isActiveIdx = state.active) {
    const sp = spacing();
    cardEls.forEach((el, k) => {
      const x = (k - isActiveIdx) * sp + dragX;
      const dist = Math.abs(x) / sp; // 0 at center, 1 at neighbor, ...
      el.style.transform = `translate(-50%,-50%) translateX(${x.toFixed(1)}px) scale(${(1 - dist * 0.12).toFixed(3)})`;
      el.style.opacity = clamp(1 - dist * 0.25, 0, 1);
      el.style.zIndex = 20 - Math.round(dist);
      el.style.pointerEvents = dist > 2.2 ? 'none' : 'auto';
      el.classList.toggle('active', k === isActiveIdx);
    });
  }
  function buildCarousel() {
    const list = state.cat.projects;
    carTrack.innerHTML = list.map((p, i) => `
      <div class="card" data-i="${i}">
        <img class="card-cover" src="${p.cover}" alt="${esc(p.name)}" draggable="false" loading="lazy" />
        <div class="card-body">
          <div class="card-top"><span class="card-num">${String(i + 1).padStart(2, '0')}</span><span class="card-status">${esc(p.status || '')}</span></div>
          <div class="card-name">${esc(p.name)}</div>
          <div class="card-tag">${esc(p.tagline || '')}</div>
          <div class="card-foot">
            <div class="card-tags">${(p.tags || []).slice(0, 3).map(t => `<span>${esc(t)}</span>`).join('')}</div>
            <span class="card-open">查看详情 →</span>
          </div>
        </div>
      </div>`).join('');
    cardEls = [...carTrack.querySelectorAll('.card')];
    cardEls.forEach((el, i) => el.onclick = () => {
      if (suppressClick) return;
      // Clicking any card centers it AND opens its detail directly
      setActive(i);
      openDetail(list[i]);
    });
    carDots.innerHTML = list.map((_, i) => `<button class="car-dot" data-i="${i}" aria-label="第 ${i + 1} 个"></button>`).join('');
    carDots.querySelectorAll('.car-dot').forEach(d => d.onclick = () => { setActive(+d.dataset.i); restartAuto(); });
    state.active = 0;
    layout(0, 0);
    updateCarChrome();
  }
  function updateCarChrome() {
    const list = state.cat.projects;
    carDots.querySelectorAll('.car-dot').forEach((d, k) => d.classList.toggle('on', k === state.active));
    $('carCounter').textContent = `${String(state.active + 1).padStart(2, '0')} / ${String(list.length).padStart(2, '0')}`;
    $('carPrev').disabled = $('carNext').disabled = list.length <= 1;
  }
  function setActive(i) {
    const list = state.cat.projects;
    state.active = (i + list.length) % list.length;
    layout(0, state.active);
    updateCarChrome();
  }
  $('carPrev').onclick = () => { setActive(state.active - 1); restartAuto(); };
  $('carNext').onclick = () => { setActive(state.active + 1); restartAuto(); };
  const viewport = document.querySelector('.car-viewport');
  viewport.addEventListener('mouseenter', () => { state.carHover = true; });
  viewport.addEventListener('mouseleave', () => { state.carHover = false; });

  // ---- Pointer drag / touch swipe (tactile, follow-the-finger) ----
  let suppressClick = false;
  const drag = {on:false, id:null, startX:0, startY:0, x:0, lastX:0, lastT:0, vx:0, moved:false};
  viewport.addEventListener('pointerdown', e => {
    if (!state.cat || state.cat.projects.length <= 1 || e.button > 0) return;
    if (e.target.closest('.car-arrow')) return;
    // Only track — do NOT capture yet, so a plain click still reaches the card
    drag.on = true; drag.id = e.pointerId;
    drag.startX = drag.lastX = e.clientX; drag.startY = e.clientY;
    drag.x = 0; drag.lastT = performance.now(); drag.vx = 0; drag.moved = false;
  });
  viewport.addEventListener('pointermove', e => {
    if (!drag.on || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.startX, dy = e.clientY - drag.startY;
    if (!drag.moved) {
      if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 8) { drag.on = false; return; } // vertical scroll
      if (Math.abs(dx) < 6) return; // not yet a drag — keep it a normal click
      // Real horizontal drag begins: capture pointer so moves keep arriving off-card
      drag.moved = true;
      carTrack.classList.add('dragging');
      try { viewport.setPointerCapture(e.pointerId); } catch (_) {}
    }
    drag.x = dx;
    const now = performance.now();
    drag.vx = (e.clientX - drag.lastX) / Math.max(1, now - drag.lastT); // px per ms
    drag.lastX = e.clientX; drag.lastT = now;
    // Rubber-band resistance at the ends
    const list = state.cat.projects;
    const atStart = state.active === 0 && dx > 0;
    const atEnd = state.active === list.length - 1 && dx < 0;
    const d = (atStart || atEnd) ? dx * 0.35 : dx;
    layout(d, state.active);
  });
  function finishDrag(e) {
    if (!drag.on || e.pointerId !== drag.id) return;
    drag.on = false;
    carTrack.classList.remove('dragging');
    if (viewport.hasPointerCapture && viewport.hasPointerCapture(e.pointerId)) {
      viewport.releasePointerCapture(e.pointerId);
    }
    const sp = spacing();
    const list = state.cat.projects;
    if (drag.moved) { suppressClick = true; setTimeout(() => suppressClick = false, 80); }
    // Decide by flick velocity or drag distance
    let step = 0;
    if (drag.moved && Math.abs(drag.vx) > 0.35) step = drag.vx < 0 ? 1 : -1;
    else if (drag.moved && Math.abs(drag.x) > sp * 0.22) step = drag.x < 0 ? 1 : -1;
    let target = state.active + step;
    if (target < 0) target = 0;
    if (target >= list.length) target = list.length - 1;
    drag.x = 0;
    setActive(target);
    restartAuto();
  }
  viewport.addEventListener('pointerup', finishDrag);
  viewport.addEventListener('pointercancel', finishDrag);

  // Gentle auto-advance — pauses on hover, detail, or search
  let autoTimer = null;
  function restartAuto() {
    clearInterval(autoTimer);
    if (reduceMotion) return;
    autoTimer = setInterval(() => {
      if (state.expanded && !state.carHover && !state.detailOpen && !modal.classList.contains('open') && state.cat.projects.length > 1) {
        setActive(state.active + 1);
      }
    }, 3800);
  }

  // ---- Detail ----
  const detail = $('detail');
  function openDetail(p) {
    state.detailOpen = true;
    $('dCode').textContent = 'PROJECT / ' + p.id.toUpperCase();
    $('dCover').innerHTML = `<img src="${p.cover}" alt="${esc(p.name)}" />`;
    $('dKicker').textContent = p.cat.name + ' · ' + (p.status || '项目');
    $('dTitle').textContent = p.name;
    $('dTagline').textContent = p.tagline || '';
    $('dMeta').textContent = [p.year, p.role].filter(Boolean).join(' · ');
    const acts = [];
    if (p.demo) acts.push(`<a class="act-btn primary" href="${esc(p.demo)}" target="_blank" rel="noopener">在线预览 ↗</a>`);
    if (p.repo) acts.push(`<a class="act-btn" href="${esc(p.repo)}" target="_blank" rel="noopener">源码 ↗</a>`);
    $('dActions').innerHTML = acts.join('');
    let html = '';
    if (p.desc) html += `<h3 class="sec-h">项目概述</h3><p class="desc">${esc(p.desc)}</p>`;
    if (p.highlights && p.highlights.length) html += `<h3 class="sec-h">核心亮点</h3><ul class="hl">${p.highlights.map(h => `<li>${esc(h)}</li>`).join('')}</ul>`;
    if (p.tags && p.tags.length) html += `<h3 class="sec-h">技术栈</h3><div class="tag-list">${p.tags.map(t => `<span class="tag">${esc(t)}</span>`).join('')}</div>`;
    $('dScroll').innerHTML = html;
    const list = p.cat.projects;
    $('dFoot').innerHTML = `<button id="dPrev" ${p.indexInCat === 0 ? 'disabled' : ''}>← 上一个</button><span>${p.indexInCat + 1} / ${list.length}</span><button id="dNext" ${p.indexInCat === list.length - 1 ? 'disabled' : ''}>下一个 →</button>`;
    if (p.indexInCat > 0) $('dPrev').onclick = () => { setActive(p.indexInCat - 1); openDetail(list[p.indexInCat - 1]); };
    if (p.indexInCat < list.length - 1) $('dNext').onclick = () => { setActive(p.indexInCat + 1); openDetail(list[p.indexInCat + 1]); };
    detail.classList.add('open'); detail.setAttribute('aria-hidden', 'false');
  }
  function closeDetail() { state.detailOpen = false; detail.classList.remove('open'); detail.setAttribute('aria-hidden', 'true'); }
  $('dClose').onclick = closeDetail;

  // ---- Find ----
  function ensureIndex() {
    if (state.index) return state.index;
    const idx = [];
    CATS.forEach(c => idx.push({k: '分类', t: c.name, s: c.projects.length + ' 个项目', cat: c, project: null}));
    PROJECTS.forEach(p => idx.push({k: '项目', t: p.name, s: p.tagline + ' · ' + (p.tags || []).join(' '), cat: p.cat, project: p}));
    state.index = idx; return idx;
  }
  const modal = $('modalFind'), searchInput = $('searchInput'), resultsBox = $('searchResults');
  const CHIPS = [...TAGS.slice(0, 6), '已上线', 'React'];
  $('searchChips').innerHTML = CHIPS.map(c => `<button class="chip" data-q="${esc(c)}">${esc(c)}</button>`).join('');
  $('searchChips').querySelectorAll('[data-q]').forEach(b => b.onclick = () => { searchInput.value = b.dataset.q; runSearch(); searchInput.focus(); });
  let findTimer = null;
  function openFind() { modal.classList.add('open'); modal.setAttribute('aria-hidden', 'false'); ensureIndex(); searchInput.value = ''; runSearch(); searchInput.focus(); }
  function closeFind() { modal.classList.remove('open'); modal.setAttribute('aria-hidden', 'true'); state.selResult = -1; }
  const findBtn = $('btnFind');
  if (findBtn) findBtn.onclick = openFind;
  modal.querySelectorAll('[data-close-modal]').forEach(b => b.onclick = closeFind);
  modal.addEventListener('click', e => { if (e.target === modal) closeFind(); });
  function runSearch() {
    const q = searchInput.value.trim().toLowerCase(), idx = ensureIndex();
    let hits = !q ? idx.filter(x => x.k === '分类').slice(0, 20) : idx.filter(x => q.split(/\s+/).every(t => (x.t + ' ' + x.s).toLowerCase().includes(t))).slice(0, 80);
    state.results = hits; state.selResult = hits.length ? 0 : -1;
    resultsBox.innerHTML = hits.length ? hits.map((x, i) =>
      `<div class="sr ${i === 0 ? 'sel' : ''}" data-i="${i}"><div class="sr-t">${esc(x.t)}</div><div class="sr-s"><span class="sr-k">${esc(x.k)}</span><span>${esc(x.s)}</span></div></div>`
    ).join('') : '<div class="empty">没有匹配结果</div>';
    resultsBox.querySelectorAll('.sr').forEach(el => el.onclick = () => chooseResult(+el.dataset.i));
  }
  searchInput.addEventListener('input', () => { clearTimeout(findTimer); findTimer = setTimeout(runSearch, 90); });
  function chooseResult(i) {
    const x = state.results[i]; if (!x) return;
    closeFind();
    if (x.k === '分类') selectCategory(x.cat);
    else if (x.project) { selectCategory(x.cat); setActive(x.project.indexInCat); openDetail(x.project); }
  }

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      if (modal.classList.contains('open')) { closeFind(); return; }
      if (featModal.classList.contains('open')) { closeFeatModal(); return; }
      if (state.detailOpen) { closeDetail(); return; }
      if (state.expanded) { collapse(); return; }
      return;
    }
    if (state.expanded && !state.detailOpen && !modal.classList.contains('open')) {
      if (e.key === 'ArrowLeft') { e.preventDefault(); setActive(state.active - 1); return; }
      if (e.key === 'ArrowRight') { e.preventDefault(); setActive(state.active + 1); return; }
      if (e.key === 'Enter') { e.preventDefault(); openDetail(state.cat.projects[state.active]); return; }
    }
    if ((e.key === 'f' || e.key === 'F') && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) { e.preventDefault(); openFind(); return; }
    if (modal.classList.contains('open') && state.results.length) {
      if (e.key === 'ArrowDown') { e.preventDefault(); state.selResult = Math.min(state.results.length - 1, state.selResult + 1); highlightSel(); }
      if (e.key === 'ArrowUp') { e.preventDefault(); state.selResult = Math.max(0, state.selResult - 1); highlightSel(); }
      if (e.key === 'Enter') { e.preventDefault(); chooseResult(state.selResult); }
    }
  });
  function highlightSel() {
    resultsBox.querySelectorAll('.sr').forEach((el, i) => {
      el.classList.toggle('sel', i === state.selResult);
      if (i === state.selResult) el.scrollIntoView({block: 'nearest'});
    });
  }

  // ---- Featured projects (homepage section) ----
  const ALL = {};
  PROJECTS.forEach(p => ALL[p.id] = p);
  const heroEl = $('featHero'), gridEl = $('featGrid');
  const featModal = $('featModal');
  function openFeatModal(p) {
    $('fmCover').innerHTML = `<img src="${p.cover}" alt="${esc(p.name)}" />`;
    $('fmCode').textContent = 'PROJECT / ' + p.id.toUpperCase();
    $('fmKicker').textContent = p.cat.name + ' · ' + (p.status || '项目');
    $('fmTitle').textContent = p.name;
    $('fmTagline').textContent = p.tagline || '';
    $('fmMeta').textContent = [`★ ${p.stars || 0}`, p.year, p.role].filter(Boolean).join(' · ');
    const acts = [];
    if (p.demo) acts.push(`<a class="act-btn primary" href="${esc(p.demo)}" target="_blank" rel="noopener">在线预览 ↗</a>`);
    if (p.repo) acts.push(`<a class="act-btn" href="${esc(p.repo)}" target="_blank" rel="noopener">源码 ↗</a>`);
    $('fmActions').innerHTML = acts.join('');
    let html = '';
    if (p.desc) html += `<h3 class="sec-h">项目概述</h3><p class="desc">${esc(p.desc)}</p>`;
    if (p.highlights && p.highlights.length) html += `<h3 class="sec-h">核心亮点</h3><ul class="hl">${p.highlights.map(h => `<li>${esc(h)}</li>`).join('')}</ul>`;
    if (p.tags && p.tags.length) html += `<h3 class="sec-h">技术栈</h3><div class="tag-list">${p.tags.map(t => `<span class="tag">${esc(t)}</span>`).join('')}</div>`;
    $('fmScroll').innerHTML = html;
    $('fmGoWheel').onclick = () => { closeFeatModal(); jumpTo(p); };
    featModal.classList.add('open'); featModal.setAttribute('aria-hidden', 'false');
  }
  function closeFeatModal() { featModal.classList.remove('open'); featModal.setAttribute('aria-hidden', 'true'); }
  $('fmClose').onclick = closeFeatModal;
  featModal.addEventListener('click', e => { if (e.target === featModal) closeFeatModal(); });
  const jumpTo = p => {
    document.querySelector('#wheel').scrollIntoView({behavior: 'smooth'});
    selectCategory(p.cat); setActive(p.indexInCat); openDetail(p);
  };
  if (heroEl && gridEl) {
    const hp = ALL['agentflow'];
    if (hp) {
      heroEl.innerHTML = `
        <div class="fh-cover"><img src="${hp.cover}" alt="${esc(hp.name)}" /></div>
        <div class="fh-body">
          <span class="fh-badge">FLAGSHIP · ${esc(hp.language || 'OPEN SOURCE')}</span>
          <h3>${esc(hp.name)}</h3>
          <p class="fh-tag">${esc(hp.tagline)}</p>
          <p class="fh-desc">${esc(hp.desc)}</p>
          <div class="fh-meta"><b>★ ${hp.stars}</b><span>${esc(hp.year)}</span><span>${esc(hp.cat.name)}</span><span>${esc((hp.tags || []).slice(0, 3).join(' · '))}</span></div>
          <div class="fh-links">
            <button class="btn primary" data-act="detail">查看详情</button>
            ${hp.repo ? `<a class="btn" href="${esc(hp.repo)}" target="_blank" rel="noopener" onclick="event.stopPropagation()">GitHub ↗</a>` : ''}
            ${hp.demo ? `<a class="btn" href="${esc(hp.demo)}" target="_blank" rel="noopener" onclick="event.stopPropagation()">在线预览 ↗</a>` : ''}
          </div>
        </div>`;
      heroEl.querySelector('[data-act="detail"]').onclick = () => openFeatModal(hp);
    }
    gridEl.innerHTML = ['smeltlab', 'ai-love-analysis', 'streamstack', 'techdebt-warrior'].map(id => {
      const p = ALL[id];
      if (!p) return '';
      return `<div class="feat-card" data-id="${esc(p.id)}">
        <div class="fc-cover"><img src="${p.cover}" alt="${esc(p.name)}" loading="lazy" /></div>
        <div class="fc-body">
          <h4>${esc(p.name)}</h4>
          <p>${esc(p.tagline)}</p>
          <div class="fc-foot"><span class="fc-star">★ ${p.stars}</span><span>${esc(p.language || '')}</span></div>
        </div>
      </div>`;
    }).join('');
    gridEl.querySelectorAll('.feat-card').forEach(el => el.onclick = () => openFeatModal(ALL[el.dataset.id]));
  }
})();
