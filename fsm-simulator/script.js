// ============ KONSTANTA ============
const SVG_NS = 'http://www.w3.org/2000/svg';
const NODE_R = 26;
const SVG_W = 900;
const SVG_H = 700;

// ============ CONTOH ============
const EXAMPLE_DFA = `#states
q0
q1
q2
#initial
q0
#accepting
q2
#alphabet
a
b
#transitions
q0:a>q1
q0:b>q0
q1:a>q1
q1:b>q2
q2:a>q1
q2:b>q0`;

// NFA: string yang mengandung "ab"
const EXAMPLE_NFA = `#states
q0
q1
q2
#initial
q0
#accepting
q2
#alphabet
a
b
#transitions
q0:a>q0
q0:a>q1
q0:b>q0
q1:b>q2
q2:a>q2
q2:b>q2`;

// ============ PARSER ============
function parseFSM(text) {
  const lines = text.split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('//'));
  const fsm = {
    states: [], initial: null, accepting: new Set(),
    alphabet: new Set(), transitions: {}, positions: {}
  };
  let section = null;
  for (const line of lines) {
    if (line.startsWith('#')) { section = line.slice(1).toLowerCase(); continue; }
    if (section === 'states') fsm.states.push(line);
    else if (section === 'initial') fsm.initial = line;
    else if (section === 'accepting') fsm.accepting.add(line);
    else if (section === 'alphabet') fsm.alphabet.add(line);
    else if (section === 'transitions') {
      const m = line.match(/^(.+?):(.*)>(.+)$/);
      if (!m) continue;
      const [, from, sym, to] = m;
      const key = from + '|' + sym;
      (fsm.transitions[key] = fsm.transitions[key] || []).push(to);
    }
  }
  return fsm;
}

function epsilonClosure(fsm, states) {
  const result = new Set(states);
  const stack = [...states];
  while (stack.length) {
    const q = stack.pop();
    for (const t of (fsm.transitions[q + '|'] || [])) {
      if (!result.has(t)) { result.add(t); stack.push(t); }
    }
  }
  return result;
}

// ============ LAYOUT ============
function layoutStates(fsm) {
  const n = fsm.states.length;
  const cx = SVG_W / 2, cy = SVG_H / 2;
  const r = Math.min(SVG_W, SVG_H) * 0.32;
  fsm.positions = {};
  fsm.states.forEach((s, i) => {
    const angle = (2 * Math.PI * i / n) - Math.PI / 2;
    fsm.positions[s] = {
      x: cx + r * Math.cos(angle),
      y: cy + r * Math.sin(angle)
    };
  });
}

// ============ STATE SIMULASI ============
let sim = {
  fsm: null, string: '', pos: 0,
  states: new Set(), history: [], lastUsed: [],
  started: false, finished: false
};

// ============ HELPER SVG ============
function svgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const k in attrs) el.setAttribute(k, attrs[k]);
  return el;
}

function svgPoint(svg, x, y) {
  const pt = svg.createSVGPoint();
  pt.x = x; pt.y = y;
  const ctm = svg.getScreenCTM();
  if (!ctm) return { x, y };
  const p = pt.matrixTransform(ctm.inverse());
  return { x: p.x, y: p.y };
}

// ============ RENDER ============
function render() {
  const svg = document.getElementById('graph');
  svg.innerHTML = '';

  // Arrow marker
  const defs = svgEl('defs');
  for (const [id, color] of [['arrow', '#6b7280'], ['arrow-active', '#10b981']]) {
    const marker = svgEl('marker', {
      id, viewBox: '0 0 10 10', refX: '9', refY: '5',
      markerWidth: '6', markerHeight: '6', orient: 'auto-start-reverse'
    });
    marker.appendChild(svgEl('path', { d: 'M 0 0 L 10 5 L 0 10 z', fill: color }));
    defs.appendChild(marker);
  }
  svg.appendChild(defs);

  if (!sim.fsm) return;
  const fsm = sim.fsm;
  const positions = fsm.positions;

  // Group edge per (from,to)
  const edgeGroups = {};
  for (const key in fsm.transitions) {
    const [from, sym] = key.split('|');
    for (const to of fsm.transitions[key]) {
      const ek = from + '>' + to;
      if (!edgeGroups[ek]) edgeGroups[ek] = { from, to, symbols: new Set() };
      edgeGroups[ek].symbols.add(sym || 'ε');
    }
  }

  // Cek reverse
  const hasReverse = {};
  for (const ek in edgeGroups) {
    const [f, t] = ek.split('>');
    hasReverse[ek] = !!edgeGroups[t + '>' + f];
  }

  // Edge yang dipakai di step terakhir
  const activeEdges = new Set();
  for (const u of sim.lastUsed) activeEdges.add(u.from + '>' + u.to);

  // Gambar edge
  for (const ek in edgeGroups) {
    const { from, to, symbols } = edgeGroups[ek];
    const isActive = activeEdges.has(ek);
    const offset = (hasReverse[ek] && from !== to) ? 35 : 0;
    drawEdge(svg, from, to, [...symbols].join(','), positions, offset, isActive);
  }

  // Panah masuk untuk initial state
  if (fsm.initial && positions[fsm.initial]) {
    const p = positions[fsm.initial];
    svg.appendChild(svgEl('line', {
      x1: p.x - NODE_R - 42, y1: p.y,
      x2: p.x - NODE_R - 2, y2: p.y,
      stroke: '#6b7280', 'stroke-width': '1.8', 'marker-end': 'url(#arrow)'
    }));
  }

  // Gambar node
  for (const s of fsm.states) {
    const p = positions[s];
    if (!p) continue;
    const isActive = sim.states.has(s) && sim.started;
    const isAccept = fsm.accepting.has(s);
    const showGreen = isActive && isAccept && sim.finished;

    let fill = '#ffffff', stroke = '#1f2937';
    if (isActive) {
      fill = showGreen ? '#10b981' : '#fbbf24';
      stroke = showGreen ? '#047857' : '#d97706';
    }

    const g = svgEl('g', { class: 'node', 'data-state': s });

    if (isAccept) {
      g.appendChild(svgEl('circle', {
        cx: p.x, cy: p.y, r: NODE_R,
        fill, stroke, 'stroke-width': '1.8'
      }));
      g.appendChild(svgEl('circle', {
        cx: p.x, cy: p.y, r: NODE_R - 5,
        fill: 'none', stroke, 'stroke-width': '1.5'
      }));
    } else {
      g.appendChild(svgEl('circle', {
        cx: p.x, cy: p.y, r: NODE_R,
        fill, stroke, 'stroke-width': '1.8'
      }));
    }

    const label = svgEl('text', { x: p.x, y: p.y, class: 'node-label' });
    label.textContent = s;
    g.appendChild(label);

    makeDraggable(g, s, svg);
    svg.appendChild(g);
  }
}

function drawEdge(svg, from, to, label, positions, offset, isActive) {
  const p1 = positions[from], p2 = positions[to];
  if (!p1 || !p2) return;

  const g = svgEl('g');
  const markerId = isActive ? 'arrow-active' : 'arrow';
  const strokeColor = isActive ? '#10b981' : '#6b7280';
  const strokeWidth = isActive ? 3 : 1.8;

  let pathD, labelX, labelY;

  if (from === to) {
    const x = p1.x, y = p1.y;
    labelX = x;
    labelY = y - NODE_R - 55;
    pathD = `M ${x - 12} ${y - NODE_R + 2} C ${x - 55} ${y - NODE_R - 60}, ` +
            `${x + 55} ${y - NODE_R - 60}, ${x + 12} ${y - NODE_R + 2}`;
  } else {
    const dx = p2.x - p1.x, dy = p2.y - p1.y;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len, uy = dy / len;
    const px = -uy, py = ux;

    const startX = p1.x + ux * NODE_R;
    const startY = p1.y + uy * NODE_R;
    const endX = p2.x - ux * (NODE_R + 9);
    const endY = p2.y - uy * (NODE_R + 9);

    if (offset === 0) {
      pathD = `M ${startX} ${startY} L ${endX} ${endY}`;
      labelX = (startX + endX) / 2;
      labelY = (startY + endY) / 2;
    } else {
      const mx = (startX + endX) / 2 + px * offset;
      const my = (startY + endY) / 2 + py * offset;
      pathD = `M ${startX} ${startY} Q ${mx} ${my} ${endX} ${endY}`;
      labelX = 0.25 * startX + 0.5 * mx + 0.25 * endX;
      labelY = 0.25 * startY + 0.5 * my + 0.25 * endY;
    }
  }

  g.appendChild(svgEl('path', {
    d: pathD, class: 'edge',
    stroke: strokeColor, 'stroke-width': strokeWidth,
    'marker-end': `url(#${markerId})`
  }));

  const bgW = label.length * 8 + 8;
  g.appendChild(svgEl('rect', {
    x: labelX - bgW / 2, y: labelY - 9,
    width: bgW, height: 18, class: 'edge-label-bg', rx: 3
  }));

  const text = svgEl('text', { x: labelX, y: labelY, class: 'edge-label' });
  text.textContent = label;
  g.appendChild(text);

  svg.appendChild(g);
}

// ============ DRAG ============
let dragState = null;

function makeDraggable(g, state, svg) {
  g.addEventListener('mousedown', (e) => {
    e.preventDefault();
    const pt = svgPoint(svg, e.clientX, e.clientY);
    dragState = {
      state,
      offsetX: sim.fsm.positions[state].x - pt.x,
      offsetY: sim.fsm.positions[state].y - pt.y
    };
  });
}

document.addEventListener('mousemove', (e) => {
  if (!dragState) return;
  const svg = document.getElementById('graph');
  const pt = svgPoint(svg, e.clientX, e.clientY);
  sim.fsm.positions[dragState.state].x = pt.x + dragState.offsetX;
  sim.fsm.positions[dragState.state].y = pt.y + dragState.offsetY;
  render();
});

document.addEventListener('mouseup', () => { dragState = null; });

// ============ LOGIKA SIMULASI ============
function resetSim() {
  if (!sim.fsm) return;
  sim.string = document.getElementById('test-string').value;
  sim.pos = 0;
  sim.states = epsilonClosure(sim.fsm, new Set([sim.fsm.initial]));
  sim.history = [];
  sim.lastUsed = [];
  sim.started = true;
  sim.finished = sim.pos >= sim.string.length;
  render();
  updateUI();
}

function stepForward() {
  if (!sim.fsm || !sim.started || sim.pos >= sim.string.length) return;

  const symbol = sim.string[sim.pos];
  const used = [];
  const next = new Set();

  for (const q of sim.states) {
    for (const t of (sim.fsm.transitions[q + '|' + symbol] || [])) {
      next.add(t);
      used.push({ from: q, to: t, symbol });
    }
  }

  sim.history.push({
    states: new Set(sim.states),
    pos: sim.pos,
    lastUsed: sim.lastUsed
  });

  sim.states = epsilonClosure(sim.fsm, next);
  sim.lastUsed = used;
  sim.pos++;
  if (sim.pos >= sim.string.length) sim.finished = true;
  render();
  updateUI();
}

function stepBackward() {
  if (!sim.history.length) return;
  const h = sim.history.pop();
  sim.states = h.states;
  sim.pos = h.pos;
  sim.lastUsed = h.lastUsed || [];
  sim.finished = false;
  render();
  updateUI();
}

function runAll() {
  if (!sim.fsm) return;
  if (!sim.started || sim.finished) resetSim();
  while (sim.pos < sim.string.length) stepForward();
}

function isAccepted() {
  if (!sim.finished) return null;
  for (const s of sim.states) if (sim.fsm.accepting.has(s)) return true;
  return false;
}

function updateUI() {
  const fsm = sim.fsm;
  const str = sim.string;
  const view = document.getElementById('string-view');

  let html = '';
  for (let i = 0; i < str.length; i++) {
    if (i < sim.pos) html += `<span class="done">${str[i]}</span>`;
    else if (i === sim.pos && sim.started && !sim.finished)
      html += `<span class="current">${str[i]}</span>`;
    else html += `<span class="pending">${str[i]}</span>`;
  }
  if (str.length === 0) html = '<em>(string kosong)</em>';
  view.innerHTML = html;

  const status = document.getElementById('status');
  const startBtn = document.getElementById('start-btn');
  const backBtn = document.getElementById('back-btn');
  const forwardBtn = document.getElementById('forward-btn');
  const runBtn = document.getElementById('run-btn');
  const resetBtn = document.getElementById('reset-btn');

  startBtn.disabled = !fsm;
  backBtn.disabled = !sim.started || sim.history.length === 0;
  forwardBtn.disabled = !sim.started || sim.pos >= sim.string.length;
  runBtn.disabled = !fsm;
  resetBtn.disabled = !fsm;

  if (!fsm) {
    status.textContent = 'Klik "Load FSM" untuk memuat mesin.';
    status.className = '';
    return;
  }

  if (!sim.started) {
    status.textContent = 'Klik "Start" untuk memulai simulasi.';
    status.className = '';
    return;
  }

  const statesStr = [...sim.states].sort().join(', ') || '∅';
  const accepted = isAccepted();

  if (sim.finished) {
    if (accepted) {
      status.innerHTML =
        `✅ <strong>ACCEPTED</strong> — string diterima.<br>` +
        `<small>State akhir: {${statesStr}}</small>`;
      status.className = 'accepted';
    } else {
      status.innerHTML =
        `❌ <strong>REJECTED</strong> — string ditolak.<br>` +
        `<small>State akhir: {${statesStr}}</small>`;
      status.className = 'rejected';
    }
  } else {
    status.innerHTML =
      `⏳ Posisi: ${sim.pos} / ${sim.string.length}<br>` +
      `<small>State aktif: {${statesStr}}</small>`;
    status.className = '';
  }
}

// ============ LOAD & INISIALISASI ============
function loadFSM(text) {
  try {
    const fsm = parseFSM(text);
    if (!fsm.states.length) throw new Error('Tidak ada state yang didefinisikan.');
    if (!fsm.initial) throw new Error('State awal (#initial) belum diisi.');
    if (!fsm.states.includes(fsm.initial))
      throw new Error('State awal tidak ada dalam daftar state.');
    for (const a of fsm.accepting) {
      if (!fsm.states.includes(a))
        throw new Error(`State akhir "${a}" tidak ada dalam daftar state.`);
    }
    for (const key in fsm.transitions) {
      const [from] = key.split('|');
      if (!fsm.states.includes(from))
        throw new Error(`Transisi dari state tak dikenal: ${from}`);
      for (const to of fsm.transitions[key]) {
        if (!fsm.states.includes(to))
          throw new Error(`Transisi ke state tak dikenal: ${to}`);
      }
    }

    sim.fsm = fsm;
    sim.string = document.getElementById('test-string').value;
    sim.started = false;
    sim.finished = false;
    sim.states = new Set([fsm.initial]);
    sim.history = [];
    sim.lastUsed = [];
    sim.pos = 0;

    layoutStates(fsm);
    render();
    updateUI();
  } catch (err) {
    alert('Gagal memuat FSM: ' + err.message);
  }
}

// ============ WIRING ============
const $def = document.getElementById('fsm-def');
$def.value = EXAMPLE_DFA;

document.getElementById('load-btn').addEventListener('click', () => loadFSM($def.value));
document.getElementById('example-dfa').addEventListener('click', () => {
  $def.value = EXAMPLE_DFA; loadFSM(EXAMPLE_DFA);
});
document.getElementById('example-nfa').addEventListener('click', () => {
  $def.value = EXAMPLE_NFA; loadFSM(EXAMPLE_NFA);
});

document.getElementById('test-string').addEventListener('input', (e) => {
  sim.string = e.target.value;
  sim.started = false;
  sim.finished = false;
  sim.pos = 0;
  if (sim.fsm) {
    sim.states = epsilonClosure(sim.fsm, new Set([sim.fsm.initial]));
    sim.history = [];
    sim.lastUsed = [];
  }
  render();
  updateUI();
});

document.getElementById('start-btn').addEventListener('click', () => resetSim());
document.getElementById('forward-btn').addEventListener('click', stepForward);
document.getElementById('back-btn').addEventListener('click', stepBackward);
document.getElementById('run-btn').addEventListener('click', runAll);
document.getElementById('reset-btn').addEventListener('click', () => {
  if (!sim.fsm) return;
  sim.started = false;
  sim.finished = false;
  sim.pos = 0;
  sim.states = new Set([sim.fsm.initial]);
  sim.history = [];
  sim.lastUsed = [];
  render();
  updateUI();
});

// Boot
loadFSM(EXAMPLE_DFA);