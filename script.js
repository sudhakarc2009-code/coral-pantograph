(() => {
  "use strict";
  const canvas = document.getElementById("reef");
  const ctx = canvas.getContext("2d");
  const $ = id => document.getElementById(id);
  const W = 1440, H = 780;
  const miniCenter = { x: 265, y: 380 };
  const wallCenter = { x: 1000, y: 395 };
  const wall = { x: 620, y: 145, w: 755, h: 495 };
  const scales = [1.8, 2.0, 2.2];
  const stage = document.querySelector(".stage-wrap");
  const armObstacles = [
    { x: 405, y: 190, r: 17 },
    { x: 405, y: 535, r: 17 }
  ];
  let scaleIndex = 1, level = 1, running = false, wonOne = false, levelComplete = false;
  let pointerDown = false, keyDrawing = false, noise = 0, alarm = 0, elapsed = 0;
  let handle = { x: miniCenter.x, y: miniCenter.y };
  let strokes = [], currentStroke = null, bubbles = [];
  let lastMove = 0, gateFlash = 0, impactTimer = 0, failureReason = "";
  let warningReason = "", warningKind = "", warningTimer = 0;
  let transitionTarget = null, transitionEnd = 0, autoAdvanceAt = 0, currentVector = { x: 0, y: 0 };
  let audioContext = null;

  const star = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + i * Math.PI / 5;
    const r = i % 2 === 0 ? 93 : 43;
    star.push({ x: miniCenter.x + Math.cos(a) * r, y: miniCenter.y + Math.sin(a) * r });
  }
  star.push({ ...star[0] });
  for (let i = 0; i < 34; i++) {
    bubbles.push({ x: Math.random() * W, y: Math.random() * H, r: 1 + Math.random() * 3, speed: 9 + Math.random() * 19, phase: Math.random() * 8 });
  }

  function resize() {
    const rect = canvas.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
  }
  window.addEventListener("resize", resize);
  resize();

  function wallPoint(p) {
    const s = scales[scaleIndex];
    return { x: wallCenter.x + (p.x - miniCenter.x) * s, y: wallCenter.y + (p.y - miniCenter.y) * s };
  }
  function gateY() { return 387 + Math.sin(elapsed / 1150 + 1.2) * 148; }
  function currentAt(p) {
    const phase = elapsed / 1000;
    return {
      x: Math.sin(phase * .8 + p.y * .012) * 9,
      y: Math.cos(phase * .63 + p.x * .01) * 6
    };
  }
  function playSound(kind) {
    const AudioContextType = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextType) return;
    if (!audioContext) audioContext = new AudioContextType();
    if (audioContext.state === "suspended") audioContext.resume();
    const frequencies = { start: 440, win: 660, fail: 145, collision: 210, transition: 520 };
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();
    const now = audioContext.currentTime;
    oscillator.type = kind === "fail" || kind === "collision" ? "triangle" : "sine";
    oscillator.frequency.setValueAtTime(frequencies[kind] || 440, now);
    if (kind === "win") oscillator.frequency.exponentialRampToValueAtTime(880, now + .22);
    gain.gain.setValueAtTime(.0001, now);
    gain.gain.exponentialRampToValueAtTime(.07, now + .025);
    gain.gain.exponentialRampToValueAtTime(.0001, now + (kind === "fail" ? .42 : .24));
    oscillator.connect(gain); gain.connect(audioContext.destination);
    oscillator.start(now); oscillator.stop(now + (kind === "fail" ? .45 : .27));
  }
  function failGame(reason, kind = "collision") {
    if (failureReason || levelComplete) return;
    failureReason = reason;
    warningReason = ""; warningKind = ""; warningTimer = 0;
    running = false; currentStroke = null;
    impactTimer = .32;
    if (kind === "sentry") { alarm = 4; noise = 100; }
    playSound(kind === "sentry" ? "fail" : "collision");
    stage.classList.remove("impact");
    void stage.offsetWidth;
    stage.classList.add("impact");
  }
  function warnPlayer(reason, kind) {
    if (failureReason || levelComplete) return;
    if (!warningReason) {
      warningTimer = 5;
      warningKind = kind;
      warningReason = reason;
      currentStroke = null;
      playSound(kind === "sentry" ? "fail" : "collision");
      stage.classList.remove("impact");
      void stage.offsetWidth;
      stage.classList.add("impact");
      return;
    }
    if (kind !== "sentry") {
      warningKind = kind;
      warningReason = reason;
    }
  }
  function clearWarning() {
    warningReason = ""; warningKind = ""; warningTimer = 0; alarm = 0;
    if (running && (pointerDown || keyDrawing)) {
      currentStroke = [wallPoint(handle)];
      strokes.push(currentStroke);
    }
  }
  function finishLevel() {
    if (levelComplete || failureReason) return;
    levelComplete = true; running = false; currentStroke = null;
    warningReason = ""; warningKind = ""; warningTimer = 0;
    if (level === 1) {
      wonOne = true;
      autoAdvanceAt = performance.now() + 2200;
    }
    playSound("win");
  }
  function resetLevel() {
    running = false; levelComplete = false; failureReason = "";
    autoAdvanceAt = 0;
    warningReason = ""; warningKind = ""; warningTimer = 0;
    pointerDown = false; keyDrawing = false; currentStroke = null;
    handle = { ...miniCenter }; strokes = []; noise = 0; alarm = 0; impactTimer = 0;
  }
  function transitionTo(nextLevel) {
    if (transitionTarget !== null || (nextLevel === 2 && !wonOne) || nextLevel === level) return;
    autoAdvanceAt = 0;
    transitionTarget = nextLevel;
    transitionEnd = performance.now() + 340;
    running = false; currentStroke = null;
    stage.classList.add("transitioning");
    playSound("transition");
  }
  function path(points, close = false) {
    ctx.beginPath();
    points.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
    if (close) ctx.closePath();
  }
  function roundRect(x, y, w, h, r) {
    ctx.beginPath(); ctx.roundRect(x, y, w, h, r);
  }
  function text(str, x, y, size, color, weight = 500, align = "left") {
    ctx.font = `${weight} ${size}px Inter, ui-sans-serif, system-ui, sans-serif`;
    ctx.fillStyle = color; ctx.textAlign = align; ctx.fillText(str, x, y);
  }
  function glow(color, blur) { ctx.shadowColor = color; ctx.shadowBlur = blur; }
  function noGlow() { ctx.shadowBlur = 0; }

  function background(dt) {
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, "#211b3c"); grad.addColorStop(.58, "#111a35"); grad.addColorStop(1, "#101728");
    ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);
    const light = ctx.createRadialGradient(885, 12, 12, 850, 130, 780);
    light.addColorStop(0, "rgba(155,113,225,.18)"); light.addColorStop(1, "rgba(43,54,112,0)");
    ctx.fillStyle = light; ctx.fillRect(0, 0, W, H);
    ctx.save();
    for (let i = 0; i < 3; i++) {
      const x = 170 + i * 470 + Math.sin(elapsed / 2400 + i) * 24;
      const beam = ctx.createLinearGradient(x, 0, x + 120, 560);
      beam.addColorStop(0, "rgba(117,229,235,.065)");
      beam.addColorStop(1, "rgba(117,229,235,0)");
      ctx.fillStyle = beam;
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + 54, 0); ctx.lineTo(x + 190, 560); ctx.lineTo(x + 105, 560); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
    const flockX = (elapsed * .03 + 360) % (W + 120) - 60;
    for (let i = 0; i < 4; i++) {
      drawBird(flockX - i * 31, 25 + (i % 2) * 4, .82, i);
    }
    ctx.save();
    for (const b of bubbles) {
      b.y -= b.speed * dt;
      if (b.y < -10) { b.y = H + 10; b.x = Math.random() * W; }
      ctx.beginPath(); ctx.arc(b.x + Math.sin(elapsed / 1100 + b.phase) * 7, b.y, b.r, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(155,235,236,.18)"; ctx.fill();
    }
    ctx.restore();
    for (let school = 0; school < 3; school++) {
      const direction = school === 1 ? -1 : 1;
      const span = W + 180;
      const travel = elapsed * .018 * direction + school * 510;
      const x = ((travel % span) + span) % span - 90;
      const y = [118, 475, 685][school] + Math.sin(elapsed / 950 + school) * 11;
      for (let i = 0; i < 5; i++) {
        drawFish(x - i * 25 * direction, y + Math.sin(elapsed / 400 + i + school) * 4, .48, direction);
      }
    }
    // Distant kelp silhouettes
    for (let i = 0; i < 8; i++) {
      const x = 25 + i * 195, sway = Math.sin(elapsed / 900 + i) * 19;
      ctx.strokeStyle = "rgba(79,78,139,.34)"; ctx.lineWidth = 8; ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(x, H); ctx.bezierCurveTo(x + sway, 645, x - sway, 595, x + sway * .55, 550); ctx.stroke();
      for (let j = 0; j < 3; j++) {
        const yy = 670 - j * 38;
        ctx.beginPath(); ctx.ellipse(x + sway * (1 - j * .1) + (j % 2 ? 17 : -17), yy, 18, 5, j % 2 ? .55 : -.55, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(98,101,171,.25)"; ctx.fill();
      }
    }
    // Reef floor
    ctx.fillStyle = "rgba(22,31,57,.86)";
    ctx.beginPath(); ctx.moveTo(0, 735);
    for (let x = 0; x <= W; x += 70) ctx.quadraticCurveTo(x + 35, 712 + Math.sin(x) * 5, x + 70, 735);
    ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.fill();
    drawCoral(80, 715, .85, "#8c78ef"); drawCoral(1375, 720, .95, "#68c5e7");
    drawCoral(545, 730, .56, "#bd78db"); drawCoral(1175, 725, .66, "#d08b9e");
  }
  function drawFish(x, y, scale, direction) {
    ctx.save(); ctx.translate(x, y); ctx.scale(direction * scale, scale);
    ctx.fillStyle = "rgba(110,224,231,.42)"; glow("#68e9e3", 7);
    ctx.beginPath(); ctx.ellipse(0, 0, 10, 5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.moveTo(-7, 0); ctx.lineTo(-14, -5); ctx.lineTo(-14, 5); ctx.closePath(); ctx.fill();
    noGlow(); ctx.restore();
  }
  function drawBird(x, y, scale, phase) {
    const flap = Math.sin(elapsed / 280 + phase) * 4;
    ctx.save(); ctx.translate(x, y); ctx.scale(scale, scale);
    ctx.beginPath(); ctx.moveTo(-12, flap); ctx.quadraticCurveTo(-6, -7, 0, 0);
    ctx.quadraticCurveTo(6, -7, 12, flap);
    ctx.strokeStyle = "rgba(220,248,255,.82)"; ctx.lineWidth = 2.5; ctx.lineCap = "round";
    glow("#b6f5ff", 8); ctx.stroke(); noGlow(); ctx.restore();
  }
  function drawCoral(x, y, s, color) {
    ctx.save(); ctx.translate(x, y); ctx.scale(s, s); ctx.lineCap = "round";
    ctx.strokeStyle = color; ctx.lineWidth = 8; glow(color, 13);
    const branches = [[0,0,-12,-30,-7,-52], [0,-15,14,-35,10,-53], [-4,-25,-22,-39,-23,-58], [8,-28,28,-42,27,-59]];
    branches.forEach(b => { ctx.beginPath(); ctx.moveTo(b[0], b[1]); ctx.bezierCurveTo(b[2], b[3], b[4], b[5], b[4], b[5] - 5); ctx.stroke(); });
    noGlow(); ctx.restore();
  }

  function panel(x, y, w, h, title, tag) {
    roundRect(x, y, w, h, 15); ctx.fillStyle = "rgba(6,25,40,.76)"; ctx.fill();
    ctx.strokeStyle = "rgba(181,156,230,.25)"; ctx.lineWidth = 1; ctx.stroke();
    text(title, x + 18, y + 27, 11, "#b7acd7", 700);
    text(tag, x + w - 17, y + 27, 10, "#8e83b6", 600, "right");
  }
  function drawBlueprint() {
    panel(38, 38, 404, 595, "FIELD BLUEPRINT", "01 · REFERENCE");
    text("Lumen star", 58, 95, 23, "#e4fbff", 650);
    text("Follow the outline with the control node.", 58, 117, 12, "#8fb1bf");
    // Blueprint grid
    ctx.save(); ctx.beginPath(); ctx.rect(57, 141, 366, 402); ctx.clip();
    ctx.strokeStyle = "rgba(175,153,224,.09)"; ctx.lineWidth = 1;
    for (let x = 65; x <= 420; x += 24) { ctx.beginPath(); ctx.moveTo(x, 141); ctx.lineTo(x, 543); ctx.stroke(); }
    for (let y = 148; y <= 543; y += 24) { ctx.beginPath(); ctx.moveTo(57, y); ctx.lineTo(423, y); ctx.stroke(); }
    ctx.restore();
    // Blueprint axis
    ctx.setLineDash([3, 7]); ctx.strokeStyle = "rgba(167,151,216,.27)";
    ctx.beginPath(); ctx.moveTo(miniCenter.x, 160); ctx.lineTo(miniCenter.x, 520); ctx.moveTo(75, miniCenter.y); ctx.lineTo(406, miniCenter.y); ctx.stroke(); ctx.setLineDash([]);
    path(star); ctx.lineWidth = 2.2; ctx.strokeStyle = "#ffffff"; glow("#e6f4ff", 14); ctx.stroke(); noGlow();
    const first = star[0];
    ctx.beginPath(); ctx.arc(first.x, first.y, 5, 0, Math.PI * 2); ctx.fillStyle = "#e4ff83"; glow("#e4ff83", 12); ctx.fill(); noGlow();
    text("START", first.x + 12, first.y - 7, 9, "#e4ff83", 700);
    if (level === 2) {
      for (const obstacle of armObstacles) {
        ctx.beginPath(); ctx.arc(obstacle.x, obstacle.y, obstacle.r, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(211,132,188,.18)"; ctx.fill();
        ctx.strokeStyle = "rgba(224,166,224,.8)"; ctx.lineWidth = 1.5; ctx.stroke();
        ctx.beginPath(); ctx.arc(obstacle.x - 4, obstacle.y - 4, 3, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(255,221,248,.65)"; ctx.fill();
      }
      const flow = currentAt(handle);
      const flowLength = Math.hypot(flow.x, flow.y) || 1;
      const fx = flow.x / flowLength, fy = flow.y / flowLength;
      ctx.strokeStyle = "rgba(104,233,227,.72)"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(360, 180); ctx.lineTo(360 + fx * 27, 180 + fy * 27); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(360 + fx * 27, 180 + fy * 27);
      ctx.lineTo(354 + fx * 27 - fy * 5, 180 + fy * 27 + fx * 5);
      ctx.lineTo(366 + fx * 27 - fy * 5, 180 + fy * 27 + fx * 5); ctx.closePath();
      ctx.fillStyle = "#68e9e3"; ctx.fill();
      text("CURRENT", 383, 184, 9, "#8dece5", 700);
    }
    // Moving handle
    ctx.beginPath(); ctx.arc(handle.x, handle.y, 17, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(104,233,227,.17)"; ctx.fill(); ctx.strokeStyle = "#7dece6"; ctx.lineWidth = 2; glow("#68e9e3", 14); ctx.stroke(); noGlow();
    ctx.beginPath(); ctx.arc(handle.x, handle.y, 5, 0, Math.PI * 2); ctx.fillStyle = "#b4fffa"; ctx.fill();
    text("CONTROL NODE", 58, 576, 10, "#7fa7b4", 700);
    text("Move me around the outline", 58, 597, 12, "#b5d5dc");
    ctx.fillStyle = "#68e9e3"; ctx.beginPath(); ctx.arc(374, 581, 5, 0, Math.PI * 2); ctx.fill();
    text("INPUT", 386, 585, 9, "#8eafbe", 650);
  }

  function drawWall() {
    // Outer frame and luminous wall
    roundRect(wall.x, wall.y, wall.w, wall.h, 17);
    const g = ctx.createLinearGradient(wall.x, wall.y, wall.x + wall.w, wall.y + wall.h);
    g.addColorStop(0, "rgba(39,37,77,.96)"); g.addColorStop(1, "rgba(18,30,61,.97)");
    ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = "rgba(173,145,239,.4)"; ctx.lineWidth = 1.4; ctx.stroke();
    text("TRACING WALL", wall.x + 20, wall.y + 27, 11, "#a0c8d1", 700);
    text("OUTPUT · " + scales[scaleIndex].toFixed(1) + "×", wall.x + wall.w - 20, wall.y + 27, 10, "#b99aff", 700, "right");
    ctx.save(); ctx.beginPath(); ctx.rect(wall.x + 12, wall.y + 43, wall.w - 24, wall.h - 55); ctx.clip();
    ctx.strokeStyle = "rgba(169,157,221,.09)"; ctx.lineWidth = 1;
    for (let x = wall.x + 22; x < wall.x + wall.w; x += 28) { ctx.beginPath(); ctx.moveTo(x, wall.y + 42); ctx.lineTo(x, wall.y + wall.h); ctx.stroke(); }
    for (let y = wall.y + 52; y < wall.y + wall.h; y += 28) { ctx.beginPath(); ctx.moveTo(wall.x, y); ctx.lineTo(wall.x + wall.w, y); ctx.stroke(); }
    // Expected outline, intentionally faint until traced
    const expected = star.map(wallPoint);
    path(expected); ctx.setLineDash([5, 8]); ctx.strokeStyle = "rgba(255,255,255,.5)"; ctx.lineWidth = 2; ctx.stroke(); ctx.setLineDash([]);
    for (const stroke of strokes) {
      if (stroke.length < 2) continue;
      path(stroke); ctx.lineJoin = "round"; ctx.lineCap = "round"; ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 3.2;
      glow("#e6f4ff", 13); ctx.stroke(); noGlow();
    }
    // Output linkage stylus and tip
    const output = wallPoint(handle);
    ctx.beginPath(); ctx.moveTo(output.x, output.y - 16); ctx.lineTo(output.x, output.y + 16);
    ctx.moveTo(output.x - 16, output.y); ctx.lineTo(output.x + 16, output.y);
    ctx.strokeStyle = "rgba(146,255,229,.54)"; ctx.lineWidth = 1; ctx.stroke();
    ctx.beginPath(); ctx.arc(output.x, output.y, 6, 0, Math.PI * 2); ctx.fillStyle = "#e2ff9d"; glow("#aaff8b", 12); ctx.fill(); noGlow();
    if (level === 2) drawTideGate();
    ctx.restore();
    // Mechanical arms, a fixed pantograph anchor connects both nodes
    const out = wallPoint(handle), pivot = { x: 515, y: 364 };
    ctx.lineCap = "round";
    ctx.strokeStyle = "rgba(141,185,205,.57)"; ctx.lineWidth = 8;
    ctx.beginPath(); ctx.moveTo(handle.x, handle.y); ctx.lineTo(pivot.x, pivot.y); ctx.stroke();
    ctx.strokeStyle = "rgba(116,142,170,.8)"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(handle.x, handle.y); ctx.lineTo(pivot.x, pivot.y); ctx.stroke();
    ctx.strokeStyle = "rgba(150,129,213,.56)"; ctx.lineWidth = 9;
    ctx.beginPath(); ctx.moveTo(pivot.x, pivot.y); ctx.lineTo(out.x, out.y); ctx.stroke();
    ctx.strokeStyle = "rgba(182,150,255,.82)"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(pivot.x, pivot.y); ctx.lineTo(out.x, out.y); ctx.stroke();
    ctx.beginPath(); ctx.arc(pivot.x, pivot.y, 11, 0, Math.PI * 2); ctx.fillStyle = "#193b50"; ctx.fill();
    ctx.strokeStyle = "#c5aaff"; ctx.lineWidth = 2; ctx.stroke();
    ctx.beginPath(); ctx.arc(pivot.x, pivot.y, 3, 0, Math.PI * 2); ctx.fillStyle = "#c8ffff"; ctx.fill();
    text("LINKED ARMS", 462, 421, 9, "#6f9eae", 700, "center");
    // sentries on the right-side ledge
    if (level === 2) drawSentries();
  }
  function drawTideGate() {
    const y = gateY();
    const active = alarm <= 0;
    ctx.fillStyle = gateFlash > 0 ? "rgba(255,82,112,.25)" : (active ? "rgba(220,139,92,.13)" : "rgba(255,82,91,.2)");
    ctx.fillRect(wall.x + 7, y - 10, wall.w - 14, 20);
    ctx.fillStyle = gateFlash > 0 ? "rgba(255,112,143,.95)" : (active ? "rgba(248,179,112,.75)" : "rgba(255,110,116,.88)");
    ctx.fillRect(wall.x + 7, y - 2, wall.w - 14, 4);
    glow(active ? "#f8b370" : "#ff5666", 10);
    for (let x = wall.x + 20; x < wall.x + wall.w - 10; x += 24) {
      ctx.beginPath(); ctx.moveTo(x, y - 11); ctx.lineTo(x + 8, y - 3); ctx.lineTo(x, y + 5); ctx.lineTo(x + 8, y + 11);
      ctx.strokeStyle = active ? "rgba(255,204,154,.56)" : "rgba(255,153,155,.7)"; ctx.lineWidth = 2; ctx.stroke();
    }
    noGlow();
    text("TIDAL BARRIER", wall.x + wall.w - 21, y - 17, 9, "#ffc28f", 700, "right");
  }
  function drawSentries() {
    const alerting = alarm > 0;
    [0, 1].forEach(i => {
      const x = 1334 + i * 22, y = 98 + i * 43 + Math.sin(elapsed / 430 + i) * 5;
      ctx.save(); ctx.translate(x, y);
      ctx.fillStyle = alerting ? "rgba(255,89,102,.2)" : "rgba(73,206,212,.13)";
      ctx.beginPath(); ctx.ellipse(0, 0, 24, 15, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = alerting ? "#ff7d83" : "#70dce0"; glow(alerting ? "#ff536d" : "#4ae3dd", 11);
      ctx.beginPath(); ctx.ellipse(0, 0, 15, 9, 0, 0, Math.PI * 2); ctx.fill(); noGlow();
      ctx.beginPath(); ctx.moveTo(-13, 0); ctx.lineTo(-23, -8); ctx.lineTo(-22, 8); ctx.fillStyle = alerting ? "#ee6e7c" : "#5fb9ce"; ctx.fill();
      ctx.fillStyle = "#062537"; ctx.beginPath(); ctx.arc(6, -2, 2.3, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    });
    text(alerting ? "SENTRY ALERT" : "SENTRY: CLEAR", 1397, 190, 9, alerting ? "#ff8c91" : "#72bac9", 700, "right");
    // Noise meter
    roundRect(1291, 205, 104, 7, 4); ctx.fillStyle = "rgba(255,255,255,.1)"; ctx.fill();
    roundRect(1291, 205, 104 * Math.min(noise / 100, 1), 7, 4); ctx.fillStyle = alerting ? "#ff6370" : "#68e9e3"; ctx.fill();
    text("MOVEMENT NOISE", 1397, 200, 8, "#85acb9", 700, "right");
  }
  function drawSideLabels() {
    // Controller / stylus labels and measurements
    ctx.strokeStyle = "rgba(106,185,197,.25)"; ctx.setLineDash([3, 5]); ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(440, 454); ctx.lineTo(603, 454); ctx.stroke(); ctx.setLineDash([]);
    text("PANTOGRAPH", 521, 474, 9, "#78a5b2", 700, "center");
    text("INPUT  →  SCALED OUTPUT", 1000, 665, 10, "#8bb7c1", 700, "center");
    // wall corner markers
    ctx.strokeStyle = "rgba(181,140,255,.62)"; ctx.lineWidth = 2;
    [[wall.x + 10, wall.y + 48], [wall.x + wall.w - 10, wall.y + 48], [wall.x + 10, wall.y + wall.h - 10], [wall.x + wall.w - 10, wall.y + wall.h - 10]].forEach(([x,y], i) => {
      const sx = i % 2 ? -1 : 1, sy = i < 2 ? 1 : -1;
      ctx.beginPath(); ctx.moveTo(x, y + sy * 13); ctx.lineTo(x, y); ctx.lineTo(x + sx * 13, y); ctx.stroke();
    });
  }
  function sampleExpected() {
    const samples = [];
    for (let i = 0; i < star.length - 1; i++) {
      for (let j = 0; j < 20; j++) {
        const a = star[i], b = star[i + 1], t = j / 20;
        samples.push(wallPoint({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }));
      }
    }
    return samples;
  }
  function distToSegment(p, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y, len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, ((p.x-a.x)*dx + (p.y-a.y)*dy) / len)) : 0;
    return Math.hypot(p.x - (a.x + t*dx), p.y - (a.y + t*dy));
  }
  function accuracy() {
    const lineSegments = [];
    strokes.forEach(s => { for (let i = 1; i < s.length; i++) lineSegments.push([s[i-1], s[i]]); });
    if (!lineSegments.length) return 0;
    const samples = sampleExpected();
    let hit = 0;
    for (const p of samples) {
      if (lineSegments.some(([a,b]) => distToSegment(p,a,b) < 14)) hit++;
    }
    return hit / samples.length;
  }
  function updateUI() {
    const showWarning = warningReason && warningKind !== "sentry";
    $("scaleValue").textContent = scales[scaleIndex].toFixed(1) + "×";
    $("levelLabel").textContent = level === 1 ? "01 / Quiet waters" : "02 / The Narrows";
    $("currentLevelText").textContent = level === 1 ? "01 · Stillwater" : "02 · The Narrows";
    $("levelOne").classList.toggle("active", level === 1);
    $("levelTwo").classList.toggle("active", level === 2);
    $("levelTwo").disabled = !wonOne;
    $("startButton").textContent = failureReason ? "Tracing stopped" :
      showWarning ? `Recover · ${Math.ceil(warningTimer)}s` :
      (levelComplete ? "Glyph complete" : (running ? "Tracing…" : "Begin tracing"));
    $("startButton").disabled = !!failureReason || !!warningReason || levelComplete || transitionTarget !== null;
    const pct = Math.round(accuracy() * 100);
    $("progressText").textContent = failureReason ? failureReason :
      showWarning ? `${warningReason} · ${Math.ceil(warningTimer)}s to recover` :
      levelComplete ? (level === 1 ? "Level complete · The Narrows loading…" : "The reef is restored · Level complete") :
      running ? `Level ${String(level).padStart(2, "0")} · Wall coverage ${pct}%${level === 2 ? ` · Sentry ${alarm > 0 ? "alert" : "clear"} · Noise ${Math.round(noise)}%` : ""}` :
      "Trace the blueprint to wake the reef";
    $("scaleDown").disabled = scaleIndex === 0;
    $("scaleUp").disabled = scaleIndex === scales.length - 1;
    $("restartButton").disabled = transitionTarget !== null;
  }
  function drawStatus() {
    const pct = Math.round(accuracy() * 100);
    roundRect(620, 678, 755, 54, 13); ctx.fillStyle = "rgba(17,21,43,.9)"; ctx.fill();
    ctx.strokeStyle = "rgba(181,156,230,.22)"; ctx.stroke();
    text(level === 1 ? "RESTORE THE LUMEN STAR" : "THREAD THE NARROWS", 643, 701, 10, "#8fb9c6", 700);
    const detail = level === 2
      ? `Current ${Math.round(Math.hypot(currentVector.x, currentVector.y))}% · Sentry ${alarm > 0 ? "searching" : "clear"} · 5s to recover from a warning.`
      : "Trace at least 92% of the outline to complete the glyph.";
    text(detail, 643, 718, 11, "#bedce2");
    roundRect(1244, 697, 105, 8, 4); ctx.fillStyle = "rgba(255,255,255,.1)"; ctx.fill();
    roundRect(1244, 697, 105 * pct / 100, 8, 4); ctx.fillStyle = "#b58cff"; ctx.fill();
    text(pct + "%", 1360, 705, 11, "#d1baff", 700);
  }
  function drawOverlay() {
    if (failureReason) {
      ctx.fillStyle = "rgba(13,5,20,.78)"; ctx.fillRect(0, 0, W, H);
      roundRect(390, 236, 660, 300, 22); ctx.fillStyle = "rgba(43,18,42,.98)"; ctx.fill();
      ctx.strokeStyle = "rgba(255,111,145,.7)"; ctx.lineWidth = 1.6; ctx.stroke();
      text("!", 720, 302, 36, "#ff8b9f", 750, "center");
      text(level === 2 && alarm > 0 ? "The sentries found you" : "The mechanism stalled", 720, 354, 28, "#fff0f4", 700, "center");
      text(failureReason, 720, 389, 14, "#ddb8c9", 500, "center");
      text("Restart the level to try again", 720, 445, 13, "#ffc1d0", 650, "center");
      text("Tip: watch the tide and guide the arms around the reef.", 720, 478, 11, "#b995a9", 500, "center");
    } else if (warningReason && warningKind !== "sentry") {
      ctx.fillStyle = "rgba(10,14,30,.56)"; ctx.fillRect(0, 0, W, H);
      roundRect(455, 271, 530, 220, 20); ctx.fillStyle = "rgba(39,35,63,.97)"; ctx.fill();
      ctx.strokeStyle = "rgba(255,209,127,.72)"; ctx.lineWidth = 1.5; ctx.stroke();
      text("CORRECT YOUR PATH", 720, 330, 13, "#ffd17f", 750, "center");
      text(`${Math.ceil(warningTimer)} seconds`, 720, 377, 28, "#fff3d4", 700, "center");
      text("Move the stylus clear of the hazard to continue.", 720, 418, 13, "#d5c9e6", 500, "center");
      text("Recover in time or restart the level.", 720, 453, 11, "#a99cbd", 500, "center");
    } else if (levelComplete && level === 1) {
      ctx.fillStyle = "rgba(4,17,28,.76)"; ctx.fillRect(0, 0, W, H);
      roundRect(390, 236, 660, 300, 22); ctx.fillStyle = "rgba(9,42,56,.97)"; ctx.fill();
      ctx.strokeStyle = "rgba(181,140,255,.56)"; ctx.lineWidth = 1.4; ctx.stroke();
      text("✦", 720, 302, 34, "#e6ff99", 700, "center");
      text("A light returns to the reef", 720, 354, 28, "#e8ffff", 700, "center");
      text("The Lumen Star is whole. A new passage is open.", 720, 389, 14, "#a5cbd3", 500, "center");
      text("Level 02 · The Narrows begins shortly", 720, 445, 12, "#c4a6ff", 650, "center");
      text("Choose it above to continue right away", 720, 478, 11, "#85aab7", 500, "center");
    } else if (levelComplete && level === 2) {
      ctx.fillStyle = "rgba(4,17,28,.76)"; ctx.fillRect(0, 0, W, H);
      roundRect(390, 236, 660, 300, 22); ctx.fillStyle = "rgba(9,42,56,.97)"; ctx.fill();
      ctx.strokeStyle = "rgba(181,140,255,.56)"; ctx.lineWidth = 1.4; ctx.stroke();
      text("✦", 720, 302, 34, "#e6ff99", 700, "center");
      text("The Narrows shine again", 720, 354, 28, "#e8ffff", 700, "center");
      text("You traced the glyph through tide and watchful eyes.", 720, 389, 14, "#a5cbd3", 500, "center");
      text("The reef is safe. Beautifully done.", 720, 445, 12, "#c4a6ff", 650, "center");
    }
  }
  function render(dt) {
    elapsed += dt * 1000;
    noise = Math.max(0, noise - dt * 16);
    alarm = level === 2 && (failureReason || warningKind === "sentry") ? alarm : Math.max(0, alarm - dt);
    gateFlash = Math.max(0, gateFlash - dt);
    impactTimer = Math.max(0, impactTimer - dt);
    if (warningReason) {
      warningTimer = Math.max(0, warningTimer - dt);
      if (warningKind === "sentry" && noise < 35) clearWarning();
      else if (warningTimer <= 0) failGame("The recovery window expired. Restart to try again.");
    }
    if (transitionTarget !== null && performance.now() >= transitionEnd) {
      level = transitionTarget; transitionTarget = null;
      stage.classList.remove("transitioning");
      resetLevel();
    }
    if (autoAdvanceAt && performance.now() >= autoAdvanceAt && transitionTarget === null && levelComplete && level === 1) {
      transitionTo(2);
    }
    currentVector = level === 2 ? currentAt(handle) : { x: 0, y: 0 };
    if (level === 2 && running && (pointerDown || keyDrawing) && !failureReason) {
      moveHandle(handle.x + currentVector.x * dt, handle.y + currentVector.y * dt, "current");
    }
    background(dt);
    drawBlueprint();
    drawWall();
    drawSideLabels();
    drawStatus();
    if (impactTimer > 0) {
      ctx.fillStyle = `rgba(255,70,105,${impactTimer * .18})`;
      ctx.fillRect(0, 0, W, H);
    }
    drawOverlay();
    updateUI();
  }
  let previous = performance.now();
  function frame(now) {
    const dt = Math.min((now - previous) / 1000, .05); previous = now;
    render(dt); requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  function worldPos(event) {
    const r = canvas.getBoundingClientRect();
    return { x: (event.clientX - r.left) * W / r.width, y: (event.clientY - r.top) * H / r.height };
  }
  function armHitsObstacle(point) {
    const pivot = { x: 515, y: 364 };
    return armObstacles.some(obstacle => distToSegment(obstacle, point, pivot) < obstacle.r + 5);
  }
  function crossesTide(from, to) {
    const y = gateY();
    if (Math.abs(to.y - y) < 14 && to.x >= wall.x && to.x <= wall.x + wall.w) return true;
    if ((from.y - y) * (to.y - y) > 0 || from.y === to.y) return false;
    const t = (y - from.y) / (to.y - from.y);
    const x = from.x + (to.x - from.x) * t;
    return x >= wall.x && x <= wall.x + wall.w;
  }
  function startStroke() {
    if (!running || failureReason || warningReason || levelComplete) return;
    currentStroke = []; strokes.push(currentStroke);
    addStrokePoint(wallPoint(handle));
  }
  function addStrokePoint(point) {
    if (!currentStroke || !running || failureReason || warningReason) return;
    const last = currentStroke[currentStroke.length - 1];
    if (!last) {
      currentStroke.push(point);
    } else {
      const distance = Math.hypot(point.x - last.x, point.y - last.y);
      const steps = Math.max(1, Math.ceil(distance / 4));
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        currentStroke.push({ x: last.x + (point.x - last.x) * t, y: last.y + (point.y - last.y) * t });
      }
    }
    if (accuracy() >= .92) {
      finishLevel();
    }
  }
  function moveHandle(x, y, source = "player") {
    if (!running || failureReason || levelComplete) return;
    const old = { ...handle };
    const next = {
      x: Math.max(90, Math.min(425, x)),
      y: Math.max(165, Math.min(555, y))
    };
    const distance = Math.hypot(next.x - old.x, next.y - old.y);
    const oldOutput = wallPoint(old), nextOutput = wallPoint(next);
    if (level === 2 && source === "player" && distance > 7) {
      noise = Math.min(100, noise + Math.min(23, (distance - 6) * 1.25));
      if (noise >= 72) {
        warnPlayer("A noisy movement alerted the sentries.", "sentry");
      }
    }
    const sweptArmHitsObstacle = level === 2 && armObstacles.some(obstacle =>
      distToSegment(obstacle, old, next) < obstacle.r + 5);
    if (level === 2 && (armHitsObstacle(next) || sweptArmHitsObstacle)) {
      warnPlayer("A pantograph arm struck a reef obstruction.", "obstacle");
      return;
    }
    if (level === 2 && crossesTide(oldOutput, nextOutput) && warningKind !== "tide") {
      gateFlash = .35;
      warnPlayer("The moving tide barrier struck the stylus.", "tide");
      return;
    }
    if (nextOutput.x < wall.x + 14 || nextOutput.x > wall.x + wall.w - 14 ||
        nextOutput.y < wall.y + 43 || nextOutput.y > wall.y + wall.h - 10) {
      warnPlayer("The stylus moved outside the tracing wall.", "bounds");
      return;
    }
    if (warningKind === "tide" && Math.abs(nextOutput.y - gateY()) < 22) return;
    handle = next;
    if (warningReason && warningKind !== "sentry" && source === "player") clearWarning();
    if (currentStroke && !warningReason) addStrokePoint(wallPoint(handle));
  }
  canvas.addEventListener("pointerdown", event => {
    if (transitionTarget !== null || failureReason || levelComplete) return;
    const p = worldPos(event);
    if (Math.hypot(p.x - handle.x, p.y - handle.y) < 40) {
      pointerDown = true; canvas.setPointerCapture(event.pointerId);
      if (!currentStroke) startStroke();
    }
  });
  canvas.addEventListener("pointermove", event => {
    if (!pointerDown) return;
    const now = performance.now();
    if (level === 2 && lastMove && now - lastMove < 45) noise = Math.min(100, noise + 2.5);
    lastMove = now;
    if (level === 2 && noise >= 72) {
      warnPlayer("A noisy movement alerted the sentries.", "sentry");
    }
    const p = worldPos(event); moveHandle(p.x, p.y);
  });
  function stopPointer() { pointerDown = false; currentStroke = null; }
  canvas.addEventListener("pointerup", stopPointer);
  canvas.addEventListener("pointercancel", stopPointer);
  window.addEventListener("keydown", event => {
    if (["ArrowUp","ArrowDown","ArrowLeft","ArrowRight"," "].includes(event.key)) event.preventDefault();
    if (event.code === "Space" && !event.repeat && !failureReason && !levelComplete) {
      keyDrawing = true;
      if (!currentStroke) startStroke();
      return;
    }
    if (!keyDrawing || !["ArrowUp","ArrowDown","ArrowLeft","ArrowRight"].includes(event.key)) return;
    const step = event.shiftKey ? 3 : 5;
    let {x,y} = handle;
    if (event.key === "ArrowUp") y -= step;
    if (event.key === "ArrowDown") y += step;
    if (event.key === "ArrowLeft") x -= step;
    if (event.key === "ArrowRight") x += step;
    moveHandle(x, y);
  });
  window.addEventListener("keyup", event => {
    if (event.code === "Space") { keyDrawing = false; currentStroke = null; }
  });
  $("startButton").addEventListener("click", () => {
    if (failureReason || levelComplete || transitionTarget !== null) return;
    running = !running;
    if (running) playSound("start");
    else currentStroke = null;
  });
  $("clearButton").addEventListener("click", () => {
    strokes = []; currentStroke = null; handle = { ...miniCenter }; running = false;
    autoAdvanceAt = 0;
    pointerDown = false; keyDrawing = false; noise = 0; alarm = 0;
    failureReason = ""; warningReason = ""; warningKind = ""; warningTimer = 0; levelComplete = false;
  });
  $("restartButton").addEventListener("click", resetLevel);
  $("scaleDown").addEventListener("click", () => { scaleIndex = Math.max(0, scaleIndex - 1); });
  $("scaleUp").addEventListener("click", () => { scaleIndex = Math.min(scales.length - 1, scaleIndex + 1); });
  $("levelOne").addEventListener("click", () => transitionTo(1));
  $("levelTwo").addEventListener("click", () => transitionTo(2));
})();
