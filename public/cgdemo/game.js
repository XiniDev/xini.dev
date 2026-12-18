(function () {
  'use strict';
  var THREE = window.THREE, GLTFLoader = window.GLTFLoader, SkeletonUtils = window.SkeletonUtils;
  var $ = function (id) { return document.getElementById(id); };
  var canvas = $('stage');

  // ---------- game recorder: each game is saved to the page's database so Claude can read it afterwards ----------
  var rec = null, recDb = null, recBusy = null, recAgain = false;
  if (window.claude && window.claude.use) window.claude.use('db').then(function (d) { recDb = d; if (d && rec) saveRec(); }).catch(function () {});
  function hexTag(h) { return h ? h.r + ',' + h.dx : '?'; }
  function tag(u) { return u ? (u.type === 'post' ? (u.team === 'you' ? 'yourPost' : 'enemyPost') : (u.team === 'you' ? 'Y.' : 'E.') + u.type + '#' + u.id) + '@' + hexTag(u.hex) : '?'; }
  function log(text) { if (typeof TUT !== 'undefined' && TUT) tutLog.push(text); if (!rec) return; rec.events.push('T' + turn + (phase === 'foe' ? 'e ' : ' ') + text); }
  function newRec() { rec = { id: 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), page: 'merc-demo', board: BIG ? 'big' : 'small', decks: PICK.you + '-' + PICK.foe, started: new Date().toISOString(), result: 'playing', turns: 0, events: [] }; }
  function saveRec() {
    if (!rec || !recDb) return;
    if (recBusy) { recAgain = true; return; }
    var r = rec; r.turns = turn; r.saved = new Date().toISOString();
    var data = JSON.parse(JSON.stringify(r)); delete data.id;
    try { recBusy = Promise.resolve(recDb.doc('games/' + r.id).set(data)); } catch (e) { recBusy = null; return; }
    recBusy.catch(function () {}).then(function () { recBusy = null; if (recAgain) { recAgain = false; saveRec(); } });
  }
  function fail(text) { var m = $('msg'); m.textContent = text; m.style.display = 'flex'; }
  var renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true }); }
  catch (e) { fail('This device could not start 3D graphics, so the demo cannot be shown here.'); return; }
  var calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var DPR = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(DPR);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  var VERD = 0x43B3AE, VERD_D = 0x1F6F6B, BRASS = 0xB8923C, BRASS_D = 0x6E5420, BONE = 0xF2EBDD, INK = 0x050807;
  var scene = new THREE.Scene();
  scene.background = new THREE.Color(0x070B0A);
  scene.fog = new THREE.Fog(0x070B0A, 14, 40);
  var camera = new THREE.PerspectiveCamera(32, 1, 0.1, 200);
  var controls = new window.OrbitControls(camera, canvas);
  controls.enableDamping = true; controls.dampingFactor = 0.12; controls.screenSpacePanning = false;
  controls.rotateSpeed = 0.55; controls.zoomSpeed = 0.9; controls.panSpeed = 1;
  controls.touches = { ONE: THREE.TOUCH.PAN, TWO: -1 };
  controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
  controls.minPolarAngle = 0.2; controls.maxPolarAngle = 1.36; controls.target.set(0, 0.3, 0);

  // ---------- ink materials ----------
  var grad = new THREE.DataTexture(new Uint8Array([0, 0, 150, 255]), 4, 1, THREE.RedFormat);
  grad.minFilter = grad.magFilter = THREE.NearestFilter; grad.needsUpdate = true;
  var U = { dot: { value: 6.5 * DPR }, zero: { value: 0 }, cream: { value: new THREE.Color(1.0, 0.95, 0.82) }, rim: { value: new THREE.Color(0x7fd9d2) }, px: { value: 2.3 * DPR }, res: { value: new THREE.Vector2(1, 1) } };
  var HALFTONE = [
    'float dLum = dot(reflectedLight.directDiffuse, vec3(0.3333));',
    'float bLum = dot(diffuseColor.rgb, vec3(0.3333)) + 0.004;',
    'float lit = clamp(dLum / bLum, 0.0, 1.0);',
    'float dark = 1.0 - lit;',
    'vec2 hp = mat2(0.7071, -0.7071, 0.7071, 0.7071) * (gl_FragCoord.xy / uDot);',
    'float hd = length(fract(hp) - 0.5);',
    'float rad = 0.40 * dark;',
    'float dots = (1.0 - smoothstep(rad - 0.05, rad + 0.05, hd)) * step(0.12, dark);',
    'gl_FragColor.rgb *= 1.0 - 0.55 * dots;',
    'float rimv = 1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0);',
    'gl_FragColor.rgb += uRim * smoothstep(0.70, 0.76, rimv) * 0.35 * lit;',
    'gl_FragColor.rgb = mix(gl_FragColor.rgb, uFlashCol, uFlash);'
  ].join('\n');
  function toon(color, flashU) {
    var m = new THREE.MeshToonMaterial({ color: color, gradientMap: grad });
    m.onBeforeCompile = function (sh) {
      sh.uniforms.uDot = U.dot; sh.uniforms.uFlash = flashU || U.zero; sh.uniforms.uRim = U.rim; sh.uniforms.uFlashCol = (flashU && flashU.col) || U.cream;
      sh.fragmentShader = 'uniform float uDot;\nuniform float uFlash;\nuniform vec3 uFlashCol;\nuniform vec3 uRim;\n' + sh.fragmentShader.replace('#include <opaque_fragment>', '#include <opaque_fragment>\n' + HALFTONE);
    };
    return m;
  }
  var outlineMat = new THREE.MeshBasicMaterial({ color: INK, side: THREE.BackSide });
  outlineMat.onBeforeCompile = function (sh) {
    sh.uniforms.uPx = U.px; sh.uniforms.uRes = U.res;
    sh.vertexShader = 'attribute vec3 aSmooth;\nuniform float uPx;\nuniform vec2 uRes;\n' + sh.vertexShader.replace('#include <project_vertex>', [
      '#include <project_vertex>',
      'vec3 oN = aSmooth;',
      '#ifdef USE_SKINNING',
      '  mat4 sm = bindMatrixInverse * (skinWeight.x * boneMatX + skinWeight.y * boneMatY + skinWeight.z * boneMatZ + skinWeight.w * boneMatW) * bindMatrix;',
      '  oN = (sm * vec4(oN, 0.0)).xyz;',
      '#endif',
      'vec3 vN = normalize(normalMatrix * oN);',
      'vec4 cN = projectionMatrix * vec4(vN, 0.0);',
      'vec2 dir = normalize(cN.xy + vec2(1e-6));',
      'gl_Position.xy += dir * uPx * 2.0 / uRes * gl_Position.w;'
    ].join('\n'));
  };
  function addSmooth(geo) {
    if (geo.attributes.aSmooth) return;
    var p = geo.attributes.position, n = geo.attributes.normal, map = {}, out = new Float32Array(p.count * 3), keys = [];
    var sz = 1; geo.computeBoundingSphere(); if (geo.boundingSphere) sz = geo.boundingSphere.radius || 1;
    var q = 2000 / sz;
    for (var i = 0; i < p.count; i++) {
      var k = Math.round(p.getX(i) * q) + ',' + Math.round(p.getY(i) * q) + ',' + Math.round(p.getZ(i) * q);
      keys.push(k); var a = map[k] || (map[k] = [0, 0, 0]);
      a[0] += n.getX(i); a[1] += n.getY(i); a[2] += n.getZ(i);
    }
    for (var j = 0; j < p.count; j++) {
      var s = map[keys[j]], l = Math.hypot(s[0], s[1], s[2]) || 1;
      out[j * 3] = s[0] / l; out[j * 3 + 1] = s[1] / l; out[j * 3 + 2] = s[2] / l;
    }
    geo.setAttribute('aSmooth', new THREE.BufferAttribute(out, 3));
  }
  var styled = [], outlines = [];
  function dress(mesh, color, opts) {
    opts = opts || {};
    var ink = opts.glow ? new THREE.MeshBasicMaterial({ color: color }) : toon(color, opts.flash);
    var plain = opts.glow ? ink : new THREE.MeshStandardMaterial({ color: color, roughness: 0.8, metalness: 0.1 });
    mesh.material = ink; mesh.castShadow = !opts.noCast; mesh.receiveShadow = true;
    styled.push({ mesh: mesh, ink: ink, plain: plain });
    if (opts.noOutline) return;
    addSmooth(mesh.geometry);
    var o;
    if (mesh.isSkinnedMesh) { o = new THREE.SkinnedMesh(mesh.geometry, outlineMat); o.bind(mesh.skeleton, mesh.bindMatrix); }
    else o = new THREE.Mesh(mesh.geometry, outlineMat);
    o.position.copy(mesh.position); o.quaternion.copy(mesh.quaternion); o.scale.copy(mesh.scale);
    o.frustumCulled = false; mesh.frustumCulled = false; mesh.parent.add(o); outlines.push(o);
  }

  // ---------- palette by the kit's material names ----------
  var STEEL = { Black: 0x161b1c, Dark: 0x161b1c, DarkGrey: 0x252c2d, Grey: 0x3f4a4b, LightGrey: 0x5f6c6d, MetalLight: 0x8b9899, Main2: 0x8f9b9c, Edge: 0xcdd5d5,
    Material: 0xb7c1c1, 'Material.002': 0x8f9b9c, 'Material.003': 0x161b1c, 'Material.004': 0xcdd5d5, Screen: 0x1d4a4a, Orange: 0x7d5132, Texture_Signs: 0x9a8444, Light: BONE };
  function colourFor(name, team) {
    if (team === 'you') { if (name === 'Main') return 0xa3aeaf; if (name === 'Accent') return VERD; if (name === 'Accent_Dark') return VERD_D; if (name === 'Orange') return VERD_D; }
    if (team === 'foe') { if (name === 'Main' || name === 'Material.001') return BRASS; if (name === 'Orange') return BRASS_D; if (name === 'LightGreen') return 0xE3C878; }
    return STEEL[name] !== undefined ? STEEL[name] : 0x6a7576;
  }
  function isGlow(name, team, file) {
    if (name === 'Eye' || name === 'Light') return true;
    if (file === 'Enemy_Flying_Gun' && name === 'Material') return true;
    return false;
  }

  function prep(gltf, file, o) {
    var root = gltf.scene, holder = new THREE.Group(); holder.add(root);
    var meshes = [];
    root.traverse(function (n) { if (n.isMesh) meshes.push(n); });
    meshes.forEach(function (m) {
      var nm = m.material && m.material.name || '';
      if (o.hide && o.hide(m, nm)) { m.visible = false; return; }
      var glow = !o.noGlow && isGlow(nm, o.team, file);
      var col = o.colours && o.colours[nm] !== undefined ? o.colours[nm] : colourFor(nm, o.team);
      dress(m, glow ? (o.team === 'foe' ? 0xFFC65A : BONE) : col, { glow: glow, flash: o.flash, noOutline: glow, noCast: o.noCast });
    });
    root.updateMatrixWorld(true);
    var box = new THREE.Box3();
    meshes.forEach(function (m) { if (m.visible) box.expandByObject(m); });
    var s = o.size ? o.size / Math.max(box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z) : o.height / (box.max.y - box.min.y);
    root.scale.multiplyScalar(s); root.updateMatrixWorld(true);
    box.makeEmpty(); meshes.forEach(function (m) { if (m.visible) box.expandByObject(m); });
    root.position.x -= (box.max.x + box.min.x) / 2; root.position.z -= (box.max.z + box.min.z) / 2; root.position.y -= box.min.y;
    holder.userData.clips = gltf.animations; holder.userData.root = root;
    return holder;
  }

  // ---------- models: each file is parsed once, then cloned per unit ----------
  var loader = new GLTFLoader(), parsed = {}, GL = {};
  function model(file) {
    if (!parsed[file]) parsed[file] = new Promise(function (res, rej) {
      var b64 = window.MODELS && window.MODELS[file]; if (!b64) { rej(new Error('missing model ' + file)); return; }
      var bin = atob(b64), buf = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
      loader.parse(buf.buffer, '', function (g) { GL[file] = g; res(g); }, rej);
    });
    return parsed[file];
  }
  function instance(file) { return { scene: SkeletonUtils.clone(GL[file].scene), animations: GL[file].animations }; }

  // ---------- board ----------
  var GAP = 0.04, D = Math.sqrt(3) * (1 + GAP), ZR = 1.5 * (1 + GAP);
  // Two boards: the big one (7 rows, posts 9 apart) and the small one (5 rows, posts 6 apart). The choice is kept in the page address.
  var BIG = !/small/.test(location.hash), ROWS = BIG ? 7 : 5, MID = (ROWS - 1) / 2, WIDE = BIG ? 8 : 5, POSTX = WIDE + 1;
  var hexes = [];
  function addHex(r, dx, kind) { var h = { i: hexes.length, r: r, dx: dx, x: dx * D / 2, z: (r - MID) * ZR, kind: kind || 'tile', block: false, unit: null }; hexes.push(h); return h; }
  var postYouHex, postFoeHex;
  for (var rr = 0; rr < ROWS; rr++) {
    if (rr === MID) postYouHex = addHex(MID, -POSTX, 'post');
    var half = (rr % 2) === (MID % 2) ? WIDE - 1 : WIDE;
    for (var cx = -half; cx <= half; cx += 2) addHex(rr, cx);
    if (rr === MID) postFoeHex = addHex(MID, POSTX, 'post');
  }
  function hexAt(r, dx) { return hexes.filter(function (h) { return h.r === r && h.dx === dx; })[0]; }
  function hdist(a, b) { var dr = Math.abs(a.r - b.r), ddx = Math.abs(a.dx - b.dx); return dr + Math.max(0, (ddx - dr) / 2); }
  function neighbours(h) { return hexes.filter(function (o) { return o !== h && hdist(o, h) === 1; }); }
  var BX = POSTX * D / 2 + 1.05, BZ = MID * ZR + 1.05;

  var groundMesh = new THREE.Mesh(new THREE.PlaneGeometry(160, 160), null); groundMesh.rotation.x = -Math.PI / 2; groundMesh.position.y = -0.16; scene.add(groundMesh);
  dress(groundMesh, 0x141b1a, { noOutline: true, noCast: true });
  var tileCols = [0x39423f, 0x323a38, 0x3d4744, 0x2f3735];
  hexes.forEach(function (h) {
    var t = new THREE.Mesh(new THREE.CylinderGeometry(1, 0.96, 0.16, 6), null); t.position.set(h.x, -0.08, h.z); scene.add(t);
    dress(t, h.kind === 'post' ? (h === postYouHex ? 0x2c4a48 : 0x4a4230) : tileCols[(h.i * 7 + h.r) % 4], { noCast: true });
    var edge = new THREE.Mesh(new THREE.RingGeometry(0.9, 0.96, 6), new THREE.MeshBasicMaterial({ color: 0x1c2322 }));
    edge.rotation.x = -Math.PI / 2; edge.rotation.z = Math.PI / 6; edge.position.set(h.x, 0.004, h.z); scene.add(edge);
    h.fill = new THREE.Mesh(new THREE.CircleGeometry(0.86, 6), new THREE.MeshBasicMaterial({ color: VERD, transparent: true, opacity: 0.26, depthWrite: false }));
    h.fill.rotation.x = -Math.PI / 2; h.fill.rotation.z = Math.PI / 6; h.fill.position.set(h.x, 0.006, h.z); h.fill.visible = false; scene.add(h.fill);
    h.mark = new THREE.Mesh(new THREE.RingGeometry(0.74, 0.88, 6), new THREE.MeshBasicMaterial({ color: VERD, transparent: true, depthWrite: false }));
    h.mark.rotation.x = -Math.PI / 2; h.mark.rotation.z = Math.PI / 6; h.mark.position.set(h.x, 0.007, h.z); h.mark.visible = false; scene.add(h.mark);
    // Shot pips: how many Grapple Swing shots landing here would fire.
    h.pips = [0, 1].map(function () {
      var pip = new THREE.Mesh(new THREE.CircleGeometry(0.19, 16), new THREE.MeshBasicMaterial({ color: BONE, depthWrite: false })); pip.renderOrder = 3;
      var rim = new THREE.Mesh(new THREE.CircleGeometry(0.26, 16), new THREE.MeshBasicMaterial({ color: INK, depthWrite: false })); rim.position.z = -0.001; rim.renderOrder = 2; pip.add(rim);
      pip.rotation.x = -Math.PI / 2; pip.visible = false; scene.add(pip); return pip;
    });
  });
  // The selected unit gets a bone chevron bobbing over its head.
  var selMark = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.38, 3), new THREE.MeshBasicMaterial({ color: BONE })); selMark.rotation.x = Math.PI; selMark.visible = false; scene.add(selMark);
  var selEdge = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.46, 3), new THREE.MeshBasicMaterial({ color: INK, side: THREE.BackSide })); selEdge.position.y = 0.02; selEdge.scale.z = 1; selMark.add(selEdge); selEdge.renderOrder = -1;
  function clearHL() { hexes.forEach(function (h) { h.fill.visible = false; h.mark.visible = false; h.hl = null; h.pips[0].visible = h.pips[1].visible = false; }); }
  function shotPips(h, n) { h.pips.forEach(function (pip, i) { pip.visible = i < n; pip.position.set(h.x + (n === 2 ? (i ? 0.3 : -0.3) : 0), 0.012, h.z); }); }
  function setHL(h, mode) {
    h.hl = mode;
    var col = mode === 'target' ? BONE : VERD;
    h.mark.material.color.setHex(col); h.mark.visible = true;
    h.fill.material.color.setHex(col); h.fill.material.opacity = mode === 'target' ? 0.14 : 0.26; h.fill.visible = mode !== 'own';
  }

  // ---------- backdrop, debris, lights ----------
  var seed = 21; function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
  var blockMat = new THREE.MeshBasicMaterial({ color: 0x0c1312 }), winA = new THREE.MeshBasicMaterial({ color: 0x2f7f7b }), winB = new THREE.MeshBasicMaterial({ color: 0x8a6d2c });
  for (var bi = 0; bi < 18; bi++) {
    var bw = 3 + rnd() * 3.5, bh = 5 + rnd() * 10, ang = -1.7 + bi * 0.2 + rnd() * 0.08, rad = 28 + rnd() * 8;
    var blk = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bw), blockMat); blk.position.set(Math.sin(ang) * rad, bh / 2 - 0.2, -Math.cos(ang) * rad); blk.lookAt(0, blk.position.y, 0); scene.add(blk);
    for (var wi = 0; wi < 5; wi++) {
      var win = new THREE.Mesh(new THREE.PlaneGeometry(0.5 + rnd() * 0.9, 0.16), rnd() < 0.6 ? winA : winB);
      win.position.set((rnd() - 0.5) * (bw - 1), (rnd() - 0.4) * (bh - 1.5), bw / 2 + 0.02); blk.add(win);
    }
  }
  var debrisCols = [0x2b3332, 0x394341, 0x5a3f2a, 0x1c2322];
  for (var di = 0; di < 34; di++) {
    var a2 = rnd() * Math.PI * 2, ds = 0.08 + rnd() * 0.16, px0 = Math.cos(a2) * (BX + 1 + rnd() * 3), pz0 = Math.sin(a2) * (BZ + 0.6 + rnd() * 2.4);
    var deb = new THREE.Mesh(new THREE.BoxGeometry(ds * (1 + rnd()), ds * 0.5, ds), null); deb.position.set(px0, -0.16 + ds * 0.2, pz0);
    deb.rotation.set(0, rnd() * 3, 0); scene.add(deb); dress(deb, debrisCols[di % 4]);
  }
  function addLights(s) {
    s.add(new THREE.HemisphereLight(0xa9cfca, 0x1b2422, Math.PI * 0.5));
    var k = new THREE.DirectionalLight(0xfff3dc, Math.PI); k.position.set(-4.5, 11, 5); s.add(k);
    var b = new THREE.DirectionalLight(VERD, Math.PI * 0.3); b.position.set(6, 4, -7); s.add(b);
    return k;
  }
  var key = addLights(scene); key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048); key.shadow.camera.left = -12; key.shadow.camera.right = 12; key.shadow.camera.top = 9; key.shadow.camera.bottom = -9;
  key.shadow.camera.far = 36; key.shadow.bias = -0.0006; key.shadow.normalBias = 0.03;

  // ---------- timers, tweens, labels ----------
  var timers = [], tweens = [], pops = [], shake = 0, v3 = new THREE.Vector3();
  function later(ms, fn) { timers.push({ t: ms / 1000, fn: fn }); }
  function wait(ms) { return new Promise(function (res) { later(ms, res); }); }
  function tween(dur, fn) { return new Promise(function (res) { tweens.push({ t: 0, d: dur, fn: fn, done: res }); }); }
  function pop(text, hex, height, cls) {
    var el = document.createElement('div'); el.className = 'pop' + (cls ? ' ' + cls : ''); el.textContent = text; document.body.appendChild(el);
    pops.push({ el: el, p: new THREE.Vector3(hex.x, height || 1.6, hex.z), t: 0, life: cls ? 1.25 : 0.95 });
  }
  function screenOf(x, y, z) { v3.set(x, y, z).project(camera); return [(v3.x * 0.5 + 0.5) * window.innerWidth, (-v3.y * 0.5 + 0.5) * window.innerHeight]; }

  // ---------- unit types: the Mercenary deck. Every number is a placeholder. ----------
  var GUNA = { idle: 'Idle_Gun_Pointing', run: 'Run', attack: 'Gun_Shoot', hit: 'HitRecieve', death: 'Death', cast: 'Interact' };
  var FIST = { idle: 'Idle_Neutral', run: 'Run', attack: 'Punch_Right', hit: 'HitRecieve', death: 'Death', cast: 'Interact' };
  var SWORD = { idle: 'Idle_Sword', run: 'Run', attack: 'Sword_Slash', hit: 'HitRecieve', death: 'Death', cast: 'Interact', roll: 'Roll' };
  // Board riders glide in their idle pose; Celine kicks; Moxie never attacks.
  var GLIDE_SWORD = { idle: 'Idle_Sword', run: 'Idle_Sword', attack: 'Sword_Slash', hit: 'HitRecieve', death: 'Death', cast: 'Interact' };
  var GLIDE_FIST = { idle: 'Idle_Neutral', run: 'Idle_Neutral', attack: 'Punch_Right', hit: 'HitRecieve', death: 'Death', cast: 'Interact' };
  var KICK = { idle: 'Idle_Neutral', run: 'Idle_Neutral', attack: 'Kick_Right', hit: 'HitRecieve', death: 'Death', cast: 'Interact', kick: 'Kick_Left' };
  var PIP = { idle: 'Idle_Neutral', run: 'Run', hit: 'HitRecieve', wave: 'Wave' };
  var RAPTOR = { idle: 'Velociraptor_Idle', run: 'Velociraptor_Run', attack: 'Velociraptor_Attack', death: 'Velociraptor_Death', cast: 'Velociraptor_Jump' };
  var DRONE = { idle: 'Idle', run: 'Run', death: 'Dead' };
  var HAIR_TEAL = 0x2FD6C0, GANG_PINK = 0xC94F86, SKAR = 0xD6B23C;
  function acc(t) { return t === 'you' ? VERD : BRASS; }
  function accD(t) { return t === 'you' ? VERD_D : BRASS_D; }
  var EYES = { Eyebrows: 0x1a1f21, Eye: 0x0d1011 };
  function mix(a, b) { var o = {}, k; for (k in a) o[k] = a[k]; for (k in b) o[k] = b[k]; return o; }
  var SILENCE_COLS = function (t) { return { Black: 0x14181a, White: acc(t), Skin: 0x1a1f21, Hair_Blond: 0x0e1112, Hair_Brown: 0x0e1112, Brown: 0x23292b }; };
  var TYPES = {
    recruit: { name: 'Recruit', body: 'Casual', height: 1.36, hp: 3, atk: 1, move: 3, range: 1, melee: true, anims: FIST, cost: 1,
      colours: function (t) { return mix(EYES, { Purple: acc(t), LightBlue: 0x2F4347, White: 0x8f9b9c, Skin: 0xB98C6E, Hair: 0x1a1f21 }); } },
    hiredgun: { name: 'Hired Gun', body: 'Casual2', gun: 'Pistol_1', gunLen: 0.3, height: 1.38, hp: 1, atk: 1, move: 3, range: 2, anims: GUNA, muzzle: 0.85, cost: 1,
      colours: function (t) { return mix(EYES, { Red_Dark: accD(t), White: acc(t), LightBrown: 0x4a463e, LightBlue: 0x2F4347, Skin: 0xC79A7B, Skin_Darker: 0x9c7a60, Hair: 0x2a2f31 }); } },
    operator: { name: 'Operator', model: 'Character', height: 1.38, hp: 3, atk: 2, move: 2, range: 2, anims: GUNA, muzzle: 0.85, cost: 2 },
    breacher: { name: 'Pointman', body: 'Worker', height: 1.52, hp: 6, atk: 2, move: 3, range: 1, melee: true, anims: FIST, cost: 3,
      colours: function (t) { return mix(EYES, { Worker_Yellow: acc(t), Worker_Vest: 0x2F4347, LightBrown: 0x5f6c6d, Skin: 0xB98C6E, Black: 0x1a1f21, Grey: 0x3f4a4b, Moustache: 0x1a1f21, Brown2: 0x2a2f31, Brown: 0x3a3430 }); } },
    medic: { name: 'Medic', body: 'W_SciFi', gun: 'SMG_1', gunLen: 0.42, height: 1.32, hp: 3, atk: 1, move: 2, range: 2, anims: GUNA, muzzle: 0.82, cost: 3,
      colours: function (t) { return { Black: 0x1a1f21, LightBlue: 0xBFC7C4, Blue: acc(t), Metal: 0x8b9899, Hair_Black: 0x15191b, Brown: 0x3a3430, Skin: 0xC79A7B }; } },
    demo: { name: 'Demolitionist', body: 'Punk', gun: 'Grenade_1', gunLen: 0.55, height: 1.42, hp: 3, atk: 2, move: 2, range: 2, splash: 1, anims: GUNA, muzzle: 0.85, cost: 4,
      colours: function (t) { return mix(EYES, { Skin: 0xC79A7B, Black: 0x1a1f21, White: 0xBFC7C4, LightBlue: 0x2F4347, Red: acc(t), Red_Dark: accD(t), Earrings: 0xE8E0CC }); } },
    veteran: { name: 'Veteran', body: 'Suit', gun: 'Sniper_1', gunLen: 0.78, height: 1.46, hp: 7, atk: 2, move: 2, range: 2, anims: GUNA, muzzle: 0.88, cost: 6,
      colours: function (t) { return { Suit: 0x2a2f31, White: 0x8f9b9c, Tie: acc(t), Skin: 0xB98C6E, Black: 0x15191b, Hair: 0x9aa5a6, Eyebrows: 0x9aa5a6, Eye: 0x0d1011 }; } },
    sentinel: { name: 'Sentinel', body: 'Swat', gun: 'AR_1', gunLen: 0.66, height: 1.46, hp: 6, atk: 2, move: 2, range: 2, anims: GUNA, muzzle: 0.88, cost: 5, hero: true,
      colours: function (t) { return { Swat_Black: 0x111517, Swat: 0x1f2527, Visor: acc(t), Skin: 0x1f2527 }; } },
    predator: { name: 'Predator', body: 'W_Soldier', gun: 'AR_3', gunLen: 0.62, height: 1.36, hp: 5, atk: 2, move: 3, range: 2, hitrun: true, anims: GUNA, muzzle: 0.84, cost: 4, lead: 2, hero: true,
      colours: function (t) { return { Black: 0x15191b, Swat: accD(t), Grey: 0x3f4a4b, Hair_Brown: 0x2a2f31, Brown: 0x3a3430, Skin: 0x1f2527 }; } },
    sharpshooter: { name: 'Sharpshooter', body: 'W_Soldier', gun: 'Sniper_1', gunLen: 0.78, height: 1.38, hp: 3, atk: 2, move: 2, range: 4, steady: true, overwatch: true, anims: GUNA, muzzle: 0.88, cost: 5,
      colours: function (t) { return { Swat: 0x4b5444, Black: 0x22271f, Grey: 0x6b705e, Hair_Brown: 0x1a1f21, Skin: 0x8a6a52 }; } },
    silence: { name: 'Silence', body: 'W_Suit', blades: true, height: 1.34, hp: 3, atk: 2, move: 4, range: 1, melee: true, unseen: true, anims: SWORD, cost: 2, lead: 1, hero: true, colours: SILENCE_COLS },
    decoy: { name: 'Silence', body: 'W_Suit', blades: true, height: 1.34, hp: 3, atk: 0, move: 4, range: 1, melee: true, unseen: true, anims: SWORD, cost: 2, decoy: true, colours: SILENCE_COLS },
    // ---------- the Skarrian Gangs. Placeholder figures: humans from the kit, Skarrians are big yellow bodies with horns. ----------
    ivan: { name: 'Ivan', body: 'Casual2', blade: { hand: 'R', len: 1.15, col: 0x3FE8D0 }, board: true, hover: 0.2, height: 1.4, hp: 4, atk: 2, move: 4, range: 1, melee: true, glide: true, driveby: true, momentum: true, anims: GLIDE_SWORD, cost: 5, lead: 4, hero: true,
      colours: function (t) { return mix(EYES, { Hair: HAIR_TEAL, Eyebrows: HAIR_TEAL, LightBrown: 0x1c2226, Red_Dark: acc(t), White: 0x2a3034, LightBlue: 0x23292c, Skin: 0xC79A7B, Skin_Darker: 0x9c7a60 }); } },
    celine: { name: 'Celine', body: 'W_Suit', skates: true, hover: 0.1, height: 1.4, hp: 6, atk: 3, move: 3, range: 1, melee: true, momentum: true, streak: true, anims: KICK, cost: 6, lead: 4, hero: true,
      colours: function (t) { return { Black: 0x1a1f21, White: acc(t), Skin: 0xD2A684, Hair_Blond: 0xE8D27A, Hair_Brown: 0xE8D27A, Brown: GANG_PINK }; } },
    hayato: { name: 'Hayato', body: 'Casual', height: 1.44, hp: 6, atk: 2, move: 2, range: 1, melee: true, gravity: true, gangup: true, anims: FIST, cost: 4, lead: 3, hero: true,
      colours: function (t) { return mix(EYES, { Hair: 0xE9ECEC, Eyebrows: 0xE9ECEC, Purple: 0x15191b, White: acc(t), LightBlue: 0x15191b, Skin: 0xC79A7B }); } },
    spike: { name: 'Spike', body: 'Swat', gun: 'SMG_1', gunLen: 0.42, mohawk: true, height: 1.4, hp: 3, atk: 1, move: 2, range: 2, firestarter: true, anims: GUNA, muzzle: 0.84, cost: 3, lead: 2, hero: true,
      colours: function (t) { return { Swat_Black: 0x15191b, Swat: 0x2b2228, Visor: acc(t), Skin: 0x15191b }; } },
    moxie: { name: 'Moxie', body: 'W_SciFi', tails: true, height: 1.04, hp: 2, atk: 0, move: 3, range: 0, sister: true, anims: PIP, cost: 1, lead: 1, hero: true,
      colours: function (t) { return { Black: 0x1a1f21, LightBlue: GANG_PINK, Blue: acc(t), Metal: 0x8b9899, Hair_Black: HAIR_TEAL, Brown: 0x3a3430, Skin: 0xD2A684 }; } },
    punk: { name: 'Punk', body: 'Punk', height: 1.38, hp: 2, atk: 1, move: 3, range: 1, melee: true, gangup: true, anims: FIST, cost: 1,
      colours: function (t) { return mix(EYES, { Skin: 0xC79A7B, Black: 0x2b2228, White: 0x8f9b9c, LightBlue: 0x23292c, Red: acc(t), Red_Dark: GANG_PINK, Earrings: 0xE8E0CC }); } },
    lookout: { name: 'Lookout', body: 'Casual', gun: 'Pistol_1', gunLen: 0.3, pistol: 'one', height: 1.34, hp: 1, atk: 1, move: 3, range: 2, anims: GUNA, muzzle: 0.84, cost: 1,
      colours: function (t) { return mix(EYES, { Purple: acc(t), LightBlue: 0x3a2a36, White: GANG_PINK, Skin: 0xB98C6E, Hair: 0x6b3a1e }); } },
    bruiser: { name: 'Bruiser', body: 'Worker', height: 1.56, wide: 1.15, hp: 4, atk: 2, move: 2, range: 1, melee: true, gangup: true, anims: FIST, cost: 2,
      colours: function (t) { return mix(EYES, { Worker_Yellow: acc(t), Worker_Vest: 0x2b2228, LightBrown: 0x3a2a36, Skin: 0xB98C6E, Black: 0x1a1f21, Grey: 0x3f4a4b, Moustache: 0xB98C6E, Brown2: 0x2a2f31, Brown: GANG_PINK }); } },
    slinger: { name: 'Slinger', body: 'Casual2', gun: 'Grenade_1', gunLen: 0.4, height: 1.36, hp: 2, atk: 2, move: 2, range: 2, anims: GUNA, muzzle: 0.85, cost: 2,
      colours: function (t) { return mix(EYES, { Red_Dark: GANG_PINK, White: acc(t), LightBrown: 0x2b2228, LightBlue: 0x23292c, Skin: 0xC79A7B, Skin_Darker: 0x9c7a60, Hair: 0xD8C27A }); } },
    rider: { name: 'Rider', body: 'Casual', blade: { hand: 'R', len: 0.8 }, board: true, hover: 0.2, height: 1.36, hp: 3, atk: 1, move: 4, range: 1, melee: true, momentum: true, anims: GLIDE_SWORD, cost: 3,
      colours: function (t) { return mix(EYES, { Purple: GANG_PINK, LightBlue: 0x23292c, White: acc(t), Skin: 0xC79A7B, Hair: 0x1a1f21 }); } },
    skbrawler: { name: 'Skarrian Brawler', body: 'Punk', skarrian: true, height: 1.78, wide: 1.3, hp: 7, atk: 2, move: 2, range: 1, melee: true, claws: true, anims: FIST, cost: 4,
      colours: function (t) { return { Skin: SKAR, Black: 0x2b2228, White: 0x8f9b9c, LightBlue: 0x23292c, Red: acc(t), Red_Dark: GANG_PINK, Earrings: 0xE8E0CC, Eyebrows: SKAR, Eye: 0x0d1011 }; } },
    skwrecker: { name: 'Skarrian Wrecker', body: 'Worker', skarrian: true, height: 1.95, wide: 1.4, hp: 8, atk: 3, move: 2, range: 1, melee: true, enraged: true, claws: true, anims: FIST, cost: 5,
      colours: function (t) { return { Worker_Yellow: acc(t), Worker_Vest: 0x2b2228, LightBrown: 0x3a2a36, Skin: SKAR, Black: 0x1a1f21, Grey: 0x3f4a4b, Moustache: SKAR, Brown2: 0x2a2f31, Brown: GANG_PINK, Eyebrows: SKAR, Eye: 0x0d1011 }; } },
    // ---------- the Koshkul Syndicate: Vargokk, his brother Zogokk, the clinician Silas, and the newer Skarrians ----------
    skprowler: { name: 'Skarrian Prowler', body: 'Punk', skarrian: true, height: 1.62, wide: 1.05, hp: 2, atk: 1, move: 3, range: 1, melee: true, claws: true, anims: FIST, cost: 2,
      colours: function (t) { return { Skin: 0xC9A43A, Black: 0x2b2228, White: 0x5a4a3a, LightBlue: 0x23292c, Red: acc(t), Red_Dark: 0x6b3a1e, Earrings: 0xE8E0CC, Eyebrows: 0xC9A43A, Eye: 0x0d1011 }; } },
    skmauler: { name: 'Skarrian Mauler', body: 'Worker', skarrian: true, height: 1.86, wide: 1.32, hp: 4, atk: 1, hits: 2, move: 2, range: 1, melee: true, claws: true, anims: FIST, cost: 3,
      colours: function (t) { return { Worker_Yellow: acc(t), Worker_Vest: 0x3a2a20, LightBrown: 0x4a3a2a, Skin: 0xC49A34, Black: 0x1a1f21, Grey: 0x3f4a4b, Moustache: 0xC49A34, Brown2: 0x2a2f31, Brown: 0x6b3a1e, Eyebrows: 0xC49A34, Eye: 0x0d1011 }; } },
    vargokk: { name: 'Vargokk Koshkul', body: 'Worker', skarrian: true, chain: true, knives: true, height: 2.12, wide: 1.55, hp: 9, atk: 1, hits: 2, move: 2, range: 1, melee: true, gutter: true, anims: FIST, cost: 6, lead: 4, ret: [3], hero: true,
      colours: function (t) { return { Worker_Yellow: acc(t), Worker_Vest: 0x2b2228, LightBrown: 0x3a2a20, Skin: 0xB8902E, Black: 0x15191b, Grey: 0x3f4a4b, Moustache: 0xB8902E, Brown2: 0x2a2f31, Brown: 0x4a2a1a, Eyebrows: 0xB8902E, Eye: 0x0d1011 }; } },
    zogokk: { name: 'Zogokk Koshkul', body: 'Punk', skarrian: true, shackles: true, height: 1.74, wide: 1.12, hp: 4, atk: 2, move: 3, range: 1, melee: true, claws: true, pinBleed: true, anims: FIST, cost: 3, lead: 2, ret: [2], hero: true,
      colours: function (t) { return { Skin: 0xA88830, Black: 0x15191b, White: 0x3a2a20, LightBlue: 0x2b2228, Red: acc(t), Red_Dark: 0x4a2a1a, Earrings: 0x8b9899, Eyebrows: 0xA88830, Eye: 0x0d1011 }; } },
    silas: { name: 'Silas Reiss', body: 'Suit', gun: 'Pistol_1', gunLen: 0.3, pistol: 'one', specs: true, height: 1.44, hp: 3, atk: 1, move: 2, range: 2, noheal: true, losses: true, anims: GUNA, muzzle: 0.84, cost: 2, lead: 2, ret: [2], hero: true,
      colours: function (t) { return { Suit: 0xD9DCD4, White: 0xBFC7C4, Tie: acc(t), Skin: 0xC7A488, Black: 0x15191b, Hair: 0x2a2f31, Eyebrows: 0x2a2f31, Eye: 0x0d1011 }; } },
    // ---------- Wanderers. Chae (Wanderer and Gangs), a raptor, a lone gunman and a scout drone. ----------
    chae: { name: 'Chae', body: 'W_Casual', gun: 'Pistol_1', gunLen: 0.3, pistol: 'one', akimbo: true, height: 1.34, hp: 6, atk: 2, move: 3, range: 2, anims: GUNA, muzzle: 0.84, cost: 7, lead: 5, ret: [4], hero: true,
      outfit: { from: 'W_Punk', host: 'Casual_Legs', take: ['Punk_Body', { name: 'Suit_Body', from: 'W_Suit', keep: ['Black'], as: 'Denim', crop: 0.5, puff: 0.012 }], drop: ['Casual_Body'], shorts: { mesh: 'Casual_Legs', at: 0.66 } },
      colours: function (t) { return { Pink: 0x15191b, Black: 0x2a3033, Jeans: 0x3D5A78, Denim: 0x5B7FA6, Grey: acc(t), Brown: 0x23292b, Hair_Blond: 0x0c0e0f, Hair_Brown: 0x0c0e0f, Skin: 0xD8AE8E }; } },
    raptor: { name: 'Raptor', model: 'Velociraptor', size: 1.25, hp: 1, atk: 2, move: 4, range: 1, melee: true, anims: RAPTOR, cost: 1,
      colours: function (t) { return { LightBrown: 0x8a6440, Brown: 0x5a3d26, Black: 0x15191b }; } },
    drifter: { name: 'Drifter', body: 'Suit', gun: 'AR_1', gunLen: 0.62, height: 1.4, hp: 4, atk: 2, move: 2, range: 2, loner: true, anims: GUNA, muzzle: 0.9, cost: 3,
      colours: function (t) { return { Suit: 0x4a3f33, White: 0x8f9b9c, Tie: acc(t), Skin: 0xB98C6E, Black: 0x15191b, Hair: 0x2a2f31, Eyebrows: 0x2a2f31, Eye: 0x0d1011 }; } },
    drone: { name: 'Scout Drone', model: 'Enemy_Flying', size: 0.8, hover: 0.5, hp: 1, atk: 0, move: 4, range: 0, glide: true, spotter: true, hookable: true, anims: DRONE, cost: 1 },
    post: { name: 'Command post', model: 'Turret_Gun', size: 1.55, muzzle: 0.75, fixed: true }
  };
  var POOL = {};
  function hideSword(m, nm) { return nm === 'Blade' || nm === 'Blade_Edge' || /sword/i.test(m.name) || /sword/i.test(m.parent.name); }
  function bonesByName(root) { var m = {}; root.traverse(function (o) { if (o.isBone) m[o.name] = o; }); return m; }

  // Copies a source rig's pose onto a differently built body, bone by bone, as rotation changes from each rig's bind pose.
  // A carried weapon follows the source rig's Weapon bone; arm blades run along each forearm, past the fist.
  function makeRetarget(holder, srcRoot, tgtRoot, weapon, blades) {
    var sB = bonesByName(srcRoot), tB = bonesByName(tgtRoot);
    [srcRoot, tgtRoot].forEach(function (root) { var done = []; root.traverse(function (o) { if (o.isSkinnedMesh && done.indexOf(o.skeleton) < 0) { done.push(o.skeleton); o.skeleton.pose(); } }); });
    holder.updateMatrixWorld(true);
    var hInv = new THREE.Quaternion(), hMatInv = new THREE.Matrix4(), dp = new THREE.Vector3(), dsc = new THREE.Vector3();
    function frame() { holder.matrixWorld.decompose(dp, hInv, dsc); hInv.invert(); hMatInv.copy(holder.matrixWorld).invert(); }
    function relQ(o, out) { o.matrixWorld.decompose(dp, out, dsc); return out.premultiply(hInv); }
    function relP(o, out) { return out.setFromMatrixPosition(o.matrixWorld).applyMatrix4(hMatInv); }
    frame();
    var order = []; (function walk(o) { if (o.isBone) order.push(o); o.children.forEach(walk); })(tgtRoot);
    var rest = {}, cur = {};
    order.forEach(function (b) {
      rest[b.name] = { t: relQ(b, new THREE.Quaternion()), s: sB[b.name] ? relQ(sB[b.name], new THREE.Quaternion()).invert() : null, ps: b.parent.isBone ? null : relQ(b.parent, new THREE.Quaternion()) };
      cur[b.name] = new THREE.Quaternion();
    });
    var hipsS = sB.Hips, hipsT = tB.Hips, sHip0 = relP(hipsS, new THREE.Vector3()), tHip0 = relP(hipsT, new THREE.Vector3()), ratio = tHip0.y / sHip0.y;
    var a = new THREE.Vector3(), b2 = new THREE.Vector3(), c = new THREE.Vector3();
    // Some bodies (the women's packs) hang the legs off Root instead of Hips, so they must follow the hips' movement themselves.
    var hipRest = hipsT.position.clone(), loose = order.filter(function (b) { return b !== hipsT && b.parent === hipsT.parent && /Leg/.test(b.name); }).map(function (b) { return { b: b, p: b.position.clone() }; });
    return function () {
      holder.updateMatrixWorld(true); frame();
      for (var i = 0; i < order.length; i++) {
        var b = order[i], r = rest[b.name], pq = r.ps || cur[b.parent.name], w = cur[b.name];
        if (r.s) { relQ(sB[b.name], w).multiply(r.s).multiply(r.t); b.quaternion.copy(pq).invert().multiply(w); }
        else w.copy(pq).multiply(b.quaternion);
        if (b === hipsT) {
          b.parent.updateWorldMatrix(true, false);
          relP(hipsS, a).sub(sHip0).multiplyScalar(ratio).add(tHip0).applyMatrix4(holder.matrixWorld); b.parent.worldToLocal(a); b.position.copy(a);
        }
      }
      for (var li = 0; li < loose.length; li++) loose[li].b.position.copy(loose[li].p).add(hipsT.position).sub(hipRest);
      if (weapon) {
        tB.HandR.updateWorldMatrix(true, false);
        relP(sB.Weapon, a); relP(sB.HandR, b2); relP(tB.HandR, c);
        weapon.position.copy(c).add(a).sub(b2); relQ(sB.Weapon, weapon.quaternion);
      }
      if (blades) blades.forEach(function (bl) {
        tB[bl.hand].updateWorldMatrix(true, false); relP(tB[bl.hand], a); relP(tB[bl.arm], b2);
        c.copy(a).sub(b2).normalize(); bl.g.quaternion.setFromUnitVectors(bl.axis, c); bl.g.position.copy(a).addScaledVector(c, bl.off);
      });
    };
  }
  // ---------- pose layer (14 Dec model review) ----------
  // Runs after the retarget every frame. The kit clips were made for a robot with a one-handed gun arm and fists, so on the
  // human bodies it: closes the fingers (grips, fists, relaxed), seats each gun in the right palm with the off hand on the
  // foregrip (two-bone IK), holds melee units in a guard and throws a real punch, plants board riders sideways on the board,
  // skates Celine, crouches Braced units and kneels an armed Overwatch Sharpshooter. Clip timing still comes from the mixer.
  var PV = THREE.Vector3, PQ = THREE.Quaternion;
  var Y_AX = new PV(0, 1, 0), X_AX = new PV(1, 0, 0), Z_AX = new PV(0, 0, 1);
  // Gun points in the model's own frame (barrel +x, up +y), as fractions of the gun's length from its centre: grip, foregrip, muzzle.
  var GUNPTS = {
    Pistol_1: { g: [-0.37, -0.16], f: [-0.37, -0.2], m: [0.5, 0.21], hand: 'pistol' },
    SMG_1: { g: [-0.02, -0.04], f: [0.36, -0.14], m: [0.5, 0.2], stock: -0.48 },
    AR_1: { g: [-0.03, -0.08], f: [0.25, -0.05], m: [0.5, 0.09], stock: -0.48 },
    AR_3: { g: [-0.05, -0.05], f: [0.27, -0.06], m: [0.5, 0.12], stock: -0.48 },
    Sniper_1: { g: [-0.09, -0.05], f: [0.16, -0.01], m: [0.5, 0.05], stock: -0.44 },
    Grenade_1: { g: [0.12, -0.08], f: [0.31, -0.03], m: [0.5, 0.07], stock: -0.48 }
  };
  // Finger curl per joint [base, middle, tip] in radians.
  var CURL = {
    relaxed: { f: [0.25, 0.35, 0.25], t: [0.15, 0.15, 0.1] },
    fist: { f: [1.45, 1.55, 1.1], t: [0.7, 0.6, 0.5] },
    grip: { f: [1.25, 1.35, 0.9], i: [0.45, 0.6, 0.35], t: [0.55, 0.45, 0.35] },
    fore: { f: [0.95, 1.05, 0.7], t: [0.45, 0.35, 0.25] },
    claw: { f: [0.55, 0.85, 0.7], t: [0.35, 0.3, 0.2] }
  };
  function hasType(T, k) { return !!T[k]; }
  function poseKind(T) {
    if (!T.body) return null;
    if (T.gun) return 'gun';
    if (T.blade) return 'blade';
    if (T.blades) return 'blades';
    if (T.skarrian) return 'claw';
    if (T.sister) return 'kid';
    return 'fist';
  }
  function smoothstep(a, b, x) { var t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }
  function makePoser(h, T, rig, gun, blades, retarget) {
    var kind = poseKind(T); if (!kind) return retarget;
    var root = h.userData.root, B = {}, sB = {};
    root.traverse(function (o) { if (o.isBone) B[o.name] = o; });
    rig.traverse(function (o) { if (o.isBone) sB[o.name] = o; });
    var k = (T.height || 1.4) / 1.4, hk = Math.max(0.0001, k);
    var tmpV = new PV(), tmpV2 = new PV(), tmpQ = new PQ(), tmpQ2 = new PQ(), tmpS = new PV(), tmpM = new THREE.Matrix4();
    function wp(o, out) { return (out || new PV()).setFromMatrixPosition(o.matrixWorld); }
    function wq(o, out) { o.matrixWorld.decompose(tmpV, out || (out = new PQ()), tmpS); return out; }
    function setWQ(b, q) { b.parent.matrixWorld.decompose(tmpV, tmpQ2, tmpS); b.quaternion.copy(tmpQ2.invert().multiply(q)); b.updateMatrixWorld(true); }
    function rotWorld(b, q) { setWQ(b, q.clone().multiply(wq(b))); }
    function rotTo(b, from, to) { if (from.lengthSq() < 1e-8 || to.lengthSq() < 1e-8) return; rotWorld(b, new PQ().setFromUnitVectors(from.normalize(), to.normalize())); }
    // holder-space helpers
    function toW(x, y, z) { return new PV(x, y, z).applyMatrix4(h.matrixWorld); }
    function dirW(x, y, z) { h.matrixWorld.decompose(tmpV, tmpQ, tmpS); return new PV(x, y, z).applyQuaternion(tmpQ).normalize(); }
    function hq() { h.matrixWorld.decompose(tmpV, tmpQ, tmpS); return tmpQ.clone(); }
    function toH(v) { return v.clone().applyMatrix4(tmpM.copy(h.matrixWorld).invert()); }

    // ----- hands: a frame per hand from the bind pose (F wrist to middle knuckle, I pinky to index, N = F x I) -----
    root.updateMatrixWorld(true);
    function fingerNames(side, f) { var out = []; [1, 2, 3, 4].forEach(function (i) { if (B[f + i + side]) out.push(B[f + i + side]); }); return out; }
    function handInfo(side) {
      var hand = B['Hand' + side]; if (!hand) return null;
      var mid = fingerNames(side, 'Middle'), idx = fingerNames(side, 'Index'), pin = fingerNames(side, 'Pinky');
      if (!mid.length || !idx.length || !pin.length) return null;
      var hw = wp(hand), hqb = wq(hand), inv = hqb.clone().invert();
      var Fw = wp(mid[0]).sub(hw), Iw = wp(idx[0]).sub(wp(pin[0]));
      var Lw = Fw.length(); Fw.normalize(); Iw.sub(Fw.clone().multiplyScalar(Iw.dot(Fw))).normalize();
      var Nw = new PV().crossVectors(Fw, Iw);
      var palmW = side === 'R' ? Nw.clone().negate() : Nw.clone();
      var Fl = Fw.clone().applyQuaternion(inv), Il = Iw.clone().applyQuaternion(inv), Nl = Nw.clone().applyQuaternion(inv);
      var basisL = new PQ().setFromRotationMatrix(new THREE.Matrix4().makeBasis(Fl, Il, Nl));
      var sc = new PV(); hand.matrixWorld.decompose(tmpV, tmpQ, sc);
      // palm centre as an offset in hand-local units
      var pcl = hand.worldToLocal(hw.clone().addScaledVector(Fw, Lw * 0.5).addScaledVector(palmW, Lw * 0.18));
      var chains = [];
      ['Index', 'Middle', 'Ring', 'Pinky', 'Thumb'].forEach(function (f) {
        var bs = fingerNames(side, f); if (!bs.length) return;
        var ch = { f: f, bones: [] };
        bs.forEach(function (b, i) {
          var p0 = wp(b), p1 = bs[i + 1] ? wp(bs[i + 1]) : p0.clone().add(p0.clone().sub(i ? wp(bs[i - 1]) : hw).normalize().multiplyScalar(0.01));
          var d = p1.sub(p0).normalize(), axW = new PV().crossVectors(d, palmW);
          if (f === 'Thumb') axW = new PV().crossVectors(d, palmW.clone().add(Iw.clone().multiplyScalar(-0.6)).normalize());
          if (axW.lengthSq() < 1e-6) axW = Iw.clone();
          axW.normalize();
          var bq = wq(b).invert();
          ch.bones.push({ b: b, q0: b.quaternion.clone(), ax: axW.applyQuaternion(bq).normalize() });
        });
        chains.push(ch);
      });
      return { side: side, hand: hand, lower: B['LowerArm' + side], upper: B['UpperArm' + side], basisL: basisL, len: Lw, pcl: pcl, chains: chains };
    }
    var HR = handInfo('R'), HL = handInfo('L');
    var qa = new PQ();
    function curl(H, preset, amt) {
      if (!H) return; var P = CURL[preset] || CURL.relaxed;
      H.chains.forEach(function (ch) {
        var arr = ch.f === 'Thumb' ? P.t : (ch.f === 'Index' && P.i ? P.i : P.f);
        ch.bones.forEach(function (j, i) { qa.setFromAxisAngle(j.ax, (arr[Math.min(i, 2)] || 0) * amt); j.b.quaternion.copy(j.q0).multiply(qa); });
      });
      H.hand.updateMatrixWorld(true);
    }
    // world hand rotation that puts the hand's F and I on the given world directions
    function handQ(H, F, I) {
      F = F.clone().normalize(); I = I.clone().sub(F.clone().multiplyScalar(I.dot(F))).normalize();
      var N = new PV().crossVectors(F, I), tq = new PQ().setFromRotationMatrix(new THREE.Matrix4().makeBasis(F, I, N));
      return tq.multiply(H.basisL.clone().invert());
    }
    // where the wrist must be so the palm centre lands on p with rotation q
    function wristFor(H, p, q) {
      var s = new PV(); H.hand.matrixWorld.decompose(tmpV, tmpQ, s);
      return p.clone().sub(H.pcl.clone().multiply(s).applyQuaternion(q));
    }
    function palmOf(H) { return H.hand.localToWorld(H.pcl.clone()); }
    // two-bone IK: end bone c reaches t (blend w), middle joint bends toward pole
    function ik(a, b, c, t, pole, w) {
      if (!a || !b || !c || w <= 0.001) return;
      var A = wp(a), Bp = wp(b), C = wp(c), Tt = C.clone().lerp(t, Math.min(1, w));
      var l1 = A.distanceTo(Bp), l2 = Bp.distanceTo(C), dv = Tt.clone().sub(A), d = Math.max(0.001, Math.min(dv.length(), (l1 + l2) * 0.999));
      var dir = dv.normalize(), pl = pole.clone().sub(A); pl.sub(dir.clone().multiplyScalar(pl.dot(dir)));
      if (pl.lengthSq() < 1e-8) pl = Bp.clone().sub(A).sub(dir.clone().multiplyScalar(Bp.clone().sub(A).dot(dir)));
      pl.normalize();
      var ca = Math.max(-1, Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d))), sa = Math.sqrt(1 - ca * ca);
      var E = A.clone().addScaledVector(dir, l1 * ca).addScaledVector(pl, l1 * sa);
      rotTo(a, Bp.clone().sub(A), E.clone().sub(A));
      Bp = wp(b); C = wp(c); var T2 = A.clone().addScaledVector(dir, d);
      rotTo(b, C.clone().sub(Bp), T2.sub(Bp));
    }
    function setHandQ(H, q, w) { if (w >= 0.999) setWQ(H.hand, q); else setWQ(H.hand, wq(H.hand).slerp(q, w)); }
    // reach: palm to p with rotation q, elbow toward pole (world), blend w
    function reach(H, p, q, pole, w) {
      if (!H || w <= 0.001) return;
      var cur = wq(H.hand), qb = w >= 0.999 ? q : cur.clone().slerp(q, w);
      ik(H.upper, H.lower, H.hand, wristFor(H, p, qb), pole, w);
      setHandQ(H, q, w);
    }

    // ----- weapon frames -----
    var gp = gun ? GUNPTS[T.gun] : null, gl = T.gunLen || 0.4;
    function gpt(a, z) { return new PV(a[0] * gl, a[1] * gl, z || 0); }
    var oneHand = T.gun === 'Pistol_1' && T.pistol === 'one';
    // hand on grip / foregrip, in gun-local axes (x barrel, y up, z right)
    var GRIP_F = new PV(0.97, -0.26, 0), GRIP_I = new PV(0.26, 0.97, 0);
    var FORE_F = new PV(0.45, 0, 0.9), FORE_I = new PV(0.9, 0, -0.45);
    var CUP_F = new PV(0.9, -0.42, 0.1), CUP_I = new PV(0.3, 0.9, 0.3);
    var gunQb = new PQ().setFromAxisAngle(Y_AX, -Math.PI / 2);
    function stanceQ(yaw, pitch, roll) {
      return new PQ().setFromAxisAngle(Y_AX, yaw).multiply(gunQb).multiply(new PQ().setFromAxisAngle(Z_AX, pitch)).multiply(new PQ().setFromAxisAngle(X_AX, roll));
    }
    // stances: grip point offset from the right shoulder in holder space (scaled by k), gun yaw/pitch/roll
    var STANCE = gp && gp.hand === 'pistol' ? (oneHand ? {
      aim: { p: [0.02, -0.02, 0.5], r: [0.12, 0.02, -1.15] },
      low: { p: [-0.02, -0.42, 0.1], r: [0.1, -0.9, 0] },
      hit: { p: [-0.04, -0.3, 0.2], r: [0.2, 0.3, -0.6] }
    } : {
      aim: { p: [0.13, -0.06, 0.43], r: [0.12, 0.0, 0] },
      low: { p: [0.1, -0.24, 0.24], r: [0.15, -0.75, 0] },
      hit: { p: [0.08, -0.2, 0.22], r: [0.25, 0.25, 0] }
    }) : {
      aim: { p: [0.07, 0.0, -0.02], r: [0.02, -0.03, 0], stock: true },
      low: { p: [0.16, -0.26, 0.16], r: [0.6, -0.45, 0.35] },
      hit: { p: [0.1, -0.22, 0.12], r: [0.35, 0.35, 0.2] }
    };
    var heavy = T.gun === 'Sniper_1' ? 1.4 : T.gun === 'Grenade_1' ? 1.25 : T.gun === 'Pistol_1' ? 0.8 : 1;
    // the source rig's sword direction relative to its Weapon bone (for Ivan's blade)
    var swordAx = null;
    if (kind === 'blade' && sB.Weapon) {
      var sw = null; rig.traverse(function (o) { if (!sw && o.isMesh && hideSword(o, o.material.name || '')) sw = o; });
      rig.updateMatrixWorld(true);
      if (sw) { var bb = new THREE.Box3().setFromObject(sw), cc = bb.getCenter(new PV()); swordAx = cc.sub(wp(sB.Weapon)).applyQuaternion(wq(sB.Weapon).invert()).normalize(); }
      else swordAx = new PV(0, 1, 0);
    }
    // ----- per-frame state -----
    var st = h.userData.pose = { brace: 0, kneel: 0, move: 0, snap: false, sm: {} };
    var last = 0;
    function smooth(key, target, dt) {
      var c = st.sm[key]; if (c === undefined || st.snap || window.__poseSnap) { st.sm[key] = target; return target; }
      c += (target - c) * Math.min(1, dt * 7); st.sm[key] = c; return c;
    }
    function weights() {
      var acts = h.userData.acts, out = [];
      for (var n in acts) { var a = acts[n]; var w = a.isRunning() || (a.paused && a.enabled) ? a.getEffectiveWeight() : 0; if (w > 0.001) out.push({ n: n, w: w, t: a.time, d: a.getClip().duration, run: a.isRunning() }); }
      var s = out.reduce(function (x, o) { return x + o.w; }, 0); if (s > 0) out.forEach(function (o) { o.w /= s; });
      return out;
    }
    function wOf(ws, re) { var s = 0; ws.forEach(function (o) { if (re.test(o.n)) s += o.w; }); return s; }
    function tOf(ws, re) { var o = ws.filter(function (x) { return re.test(x.n); })[0]; return o ? o.t : 0; }
    var board = T.board, skates = T.skates;
    var hipsT = B.Hips, legL = [B.UpperLegL, B.LowerLegL, B.FootL], legR = [B.UpperLegR, B.LowerLegR, B.FootR];
    var loose = [B.UpperLegL, B.UpperLegR].filter(function (b) { return b && b.parent !== hipsT; });
    // each foot's bind rotation relative to the holder: feet stand flat, toes forward
    var footQ0 = [legL[2], legR[2]].map(function (f) { return f ? hq().invert().multiply(wq(f)) : null; });
    var hip0 = wp(hipsT).applyMatrix4(new THREE.Matrix4().copy(h.matrixWorld).invert()).y;
    function lowerHips(dy) {
      if (dy <= 0.0005) return;
      var d = dirW(0, -1, 0).multiplyScalar(dy * (1 / Math.max(1e-6, hipsT.parent.matrixWorld.getMaxScaleOnAxis())));
      [hipsT].concat(loose).forEach(function (b) { b.position.add(d.clone().applyQuaternion(wq(b.parent).invert())); b.updateMatrixWorld(true); });
    }
    function legIK(leg, target, poleDir, w) {
      if (!leg[0] || w <= 0.001) return;
      var knee = wp(leg[1]); ik(leg[0], leg[1], leg[2], target, knee.add(poleDir.clone().multiplyScalar(0.4)), w);
    }
    function twist(b, ang, ax) { if (!b || Math.abs(ang) < 1e-4) return; rotWorld(b, new PQ().setFromAxisAngle(ax || dirW(0, 1, 0), ang)); }

    return function () {
      var now = (window.performance ? performance.now() : Date.now()) / 1000, dt = last ? Math.min(0.1, now - last) : 1; last = now;
      var ws = weights(), dead = wOf(ws, /Death/), hit = wOf(ws, /HitRecieve/), runW = wOf(ws, /^Run/);
      // board riders turn sideways on the board: the source rig is yawed before the retarget copies it
      var atk = wOf(ws, /Sword_Slash|Punch|Kick/), moving = smooth('move', st.move ? 1 : 0, dt);
      if (board) {
        var side = smooth('bside', 1 - atk * 0.75, dt) * (1 - dead);
        rig.rotation.set(0, -1.35 * side, 0);
        rig.rotation.x = 0; rig.updateMatrixWorld(true);
      }
      retarget();
      h.updateMatrixWorld(true);
      var alive = 1 - dead;
      // ----- lower body -----
      var crouch = 0, kneelW = 0;
      var idleW = wOf(ws, /^Idle/), standW = idleW + wOf(ws, /Gun_Shoot/);
      var bw = smooth('brace', st.brace ? 1 : 0, dt), kw = smooth('kneel', st.kneel ? 1 : 0, dt);
      crouch += bw * 0.09 * k * idleW; kneelW = kw * standW * alive;
      if (board) crouch += (0.07 + 0.05 * moving) * k * alive;
      var skW = skates ? moving * alive * (1 - atk) * (1 - hit) : 0, skPh = tOf(ws, /^Idle/) / 1.67 * Math.PI * 4;
      if (skates) crouch += 0.13 * k * skW;
      if (kind === 'claw') crouch += 0.07 * k * alive * (1 - runW);
      crouch += kneelW * 0.36 * k;
      if (crouch > 0.001 || board || skW > 0.01) {
        var fL = wp(legL[2]), fR = wp(legR[2]);
        var fwd = dirW(0, 0, 1);
        if (board && alive > 0.01) {
          var by = wp(root).y; // board top sits at the root
          var bfL = toW(0, 0, 0.24), bfR = toW(0, 0, -0.2); bfL.y = bfR.y = by + 0.03 * k;
          fL.lerp(bfL, alive); fR.lerp(bfR, alive);
        }
        if (skW > 0.01) {
          // roller-skate stride: one foot glides under the body while the other pushes out to the side and back, then swings in low
          var bY = wp(root).y + 0.02 * k;
          [[fL, 1, 0], [fR, -1, Math.PI]].forEach(function (q) {
            var s = Math.sin(skPh + q[2]), push = Math.max(0, s), back = Math.max(0, -s);
            var tgt = toW(q[1] * (0.09 + 0.2 * push) * k, 0, (0.06 - 0.26 * push + 0.08 * back) * k);
            tgt.y = bY + 0.045 * k * back * back;
            q[0].lerp(tgt, skW);
          });
        }
        if (kind === 'claw' && alive > 0.01) { var wd = 0.06 * k * (1 - runW) * alive; fL.add(dirW(1, 0, 0).multiplyScalar(wd)); fR.add(dirW(-1, 0, 0).multiplyScalar(wd)); }
        if (kneelW > 0.01) { var kn = toW(-0.12 * k, 0, -0.3 * k); kn.y = wp(root).y + 0.06 * k; fR.lerp(kn, kneelW); }
        lowerHips(crouch);
        if (skW > 0.01) { var sw0 = Math.sin(skPh) * 0.045 * k * skW, sv = dirW(-1, 0, 0).multiplyScalar(sw0); [hipsT].concat(loose).forEach(function (b) { b.position.add(sv.clone().applyQuaternion(wq(b.parent).invert()).multiplyScalar(1 / Math.max(1e-6, b.parent.matrixWorld.getMaxScaleOnAxis()))); b.updateMatrixWorld(true); }); }
        var bodyF = board ? dirW(-Math.sin(1.35 * (1 - atk * 0.75)), 0, Math.cos(1.35 * (1 - atk * 0.75))) : fwd;
        legIK(legL, fL, bodyF, 1); legIK(legR, fR, bodyF, 1);
        if (skW > 0.01) [0, 1].forEach(function (i) {
          // skates stay flat on the floor; the pushing skate turns its toe out
          var f = [legL, legR][i][2]; if (!f || !footQ0[i]) return;
          var side = i ? -1 : 1, push = Math.max(0, Math.sin(skPh + (i ? Math.PI : 0)));
          var tq = hq().multiply(new PQ().setFromAxisAngle(Y_AX, side * (0.15 + 0.55 * push))).multiply(footQ0[i]);
          setWQ(f, wq(f).slerp(tq, skW));
        });
      }
      // ----- spine: lean, hunch, look ahead from a sideways stance -----
      if (board && alive > 0.01) {
        var sideNow = 1.35 * (1 - atk * 0.75);
        twist(B.Abdomen, sideNow * 0.25 * alive); twist(B.Chest, sideNow * 0.2 * alive); twist(B.Neck, sideNow * 0.35 * alive);
        var lean = (0.12 + 0.12 * moving) * alive; twist(B.Hips, lean, dirW(1, 0, 0));
      }
      if (skW > 0.01) { twist(B.Abdomen, 0.42 * skW, dirW(1, 0, 0)); twist(B.Neck, -0.25 * skW, dirW(1, 0, 0)); }
      if (kind === 'claw') { twist(B.Chest, 0.1 * alive, dirW(1, 0, 0)); twist(B.Neck, -0.06 * alive, dirW(1, 0, 0)); }
      if (kneelW > 0.01) twist(B.Abdomen, 0.08 * kneelW, dirW(1, 0, 0));
      // ----- arms and hands -----
      var sR = B.UpperArmR ? wp(B.UpperArmR) : null, sL = B.UpperArmL ? wp(B.UpperArmL) : null;
      function off(s, p) { var q = hq(); return s.clone().add(new PV(p[0] * k, p[1] * k, p[2] * k).applyQuaternion(q)); }
      function poleAt(s, x, y, z) { return off(s, [x, y, z]); }
      if (kind === 'gun' && HR) {
        var aimW = wOf(ws, /Idle_Gun|Gun_Shoot/), shootT = tOf(ws, /Gun_Shoot/), shootW = wOf(ws, /Gun_Shoot/);
        var castW = wOf(ws, /Interact|Wave/);
        var parts = [['aim', aimW], ['low', runW + castW], ['hit', hit]];
        var sum = parts.reduce(function (x, p) { return x + p[1]; }, 0) || 1;
        var gpos = new PV(), gq = null, acc = 0;
        parts.forEach(function (p) {
          if (p[1] <= 0) return; var S = STANCE[p[0]], r = S.r.slice();
          var q = hq().multiply(stanceQ(r[0], r[1], r[2])); acc += p[1];
          var at = off(sR, S.p);
          // long guns: the stance names where the stock sits, so the butt is in the shoulder whatever the gun's length
          if (S.stock && gp.stock !== undefined) at.sub(new PV((gp.stock - gp.g[0]) * gl, (gp.m[1] * 0.6 - gp.g[1]) * gl, 0).applyQuaternion(q));
          gpos.addScaledVector(at, p[1] / sum);
          gq = gq ? gq.slerp(q, p[1] / acc) : q;
        });
        if (!gq) gq = hq().multiply(stanceQ(0, 0, 0));
        // recoil: a sharp kick at the shot (fired 0.14 s into the attack), settling by 0.45 s
        if (shootW > 0) {
          var e = shootT < 0.12 ? 0 : Math.exp(-(shootT - 0.12) / 0.09) * smoothstep(0.12, 0.15, shootT), kick = e * shootW * heavy;
          var bx = new PV(1, 0, 0).applyQuaternion(gq);
          gpos.addScaledVector(bx, -0.05 * k * kick);
          gq = new PQ().setFromAxisAngle(new PV(0, 0, 1).applyQuaternion(gq), 0.22 * kick).multiply(gq);
        }
        var ikW = alive * (dead > 0 ? 0 : 1);
        var qR = handQ(HR, GRIP_F.clone().applyQuaternion(gq), GRIP_I.clone().applyQuaternion(gq));
        // keep the gun's grip relation to the hand so the gun never leaves the palm
        var poleR = poleAt(sR, -0.25, -0.35, -0.05);
        curl(HR, 'grip', 1);
        reach(HR, gpos.clone().add(new PV(0, 0, 0.022 * k).applyQuaternion(gq)), qR, poleR, ikW);
        // place the gun from the hand as it ended up
        var hq1 = wq(HR.hand), rel = qR.clone().invert().multiply(gq), gqA = hq1.clone().multiply(rel);
        var palm = palmOf(HR), gripOff = gpt(gp.g, 0.022 * k).applyQuaternion(gqA);
        var gunWorld = palm.clone().sub(gripOff);
        if (ikW > 0.001 && !oneHand && HL) {
          var foreW = gpt(gp.f, -0.02 * k).applyQuaternion(gqA).add(gunWorld);
          var cup = gp.hand === 'pistol';
          var qL = cup ? handQ(HL, CUP_F.clone().applyQuaternion(gqA), CUP_I.clone().applyQuaternion(gqA)) : handQ(HL, FORE_F.clone().applyQuaternion(gqA), FORE_I.clone().applyQuaternion(gqA));
          if (cup) foreW.add(new PV(0, -0.03 * k, -0.035 * k).applyQuaternion(gqA));
          else foreW.add(new PV(0, -0.025 * k, 0).applyQuaternion(gqA));
          curl(HL, cup ? 'fore' : 'fore', 1);
          reach(HL, foreW, qL, poleAt(sL, 0.3, -0.35, -0.05), ikW * (1 - castW));
        } else curl(HL, 'relaxed', 1);
        // gun into holder space
        var hinv = hq().invert();
        gun.position.copy(toH(gunWorld)); gun.quaternion.copy(hinv.multiply(gqA));
        gun.userData.inner.rotation.set(0, 0, 0); gun.userData.inner.position.set(0, 0, 0);
        if (h.userData.muzzleW) h.userData.muzzleW.copy(gpt(gp.m, 0).applyQuaternion(gqA).add(gunWorld));
      } else if ((kind === 'fist' || kind === 'claw' || kind === 'blades') && HR && HL) {
        var guardW = alive * (1 - runW) * (1 - skW) * (1 - hit) * (1 - wOf(ws, /Wave|Interact/)) * (T.skates && wOf(ws, /Kick/) ? 0 : 1);
        var punchW = wOf(ws, /Punch_Right/), pt = tOf(ws, /Punch_Right/);
        var claw = kind === 'claw', bl = kind === 'blades';
        var hi = bw * 0.06;
        var gL = claw ? [0.17, -0.4, 0.1] : bl ? [0.06, -0.18, 0.3] : [-0.12, 0.02 + hi, 0.3];
        var gR = claw ? [-0.17, -0.42, 0.08] : bl ? [-0.06, -0.22, 0.26] : [0.1, -0.02 + hi, 0.22];
        if (T.loose) { gL = [-0.05, -0.12, 0.26]; gR = [0.02, -0.16, 0.18]; }
        var fq = hq();
        function fistQ(H, F, P) { F = F.clone().applyQuaternion(fq).normalize(); P = P.clone().applyQuaternion(fq); P.sub(F.clone().multiplyScalar(P.dot(F))).normalize(); return handQ(H, F, H.side === 'R' ? new PV().crossVectors(F, P) : new PV().crossVectors(P, F)); }
        var pL = off(sL, gL), pR = off(sR, gR);
        var qL2 = claw ? fistQ(HL, new PV(0.1, -1, 0.3), new PV(-0.7, 0, -0.3)) : fistQ(HL, new PV(-0.15, 0.55, 0.85), new PV(-1, 0, 0));
        var qR2 = claw ? fistQ(HR, new PV(-0.1, -1, 0.3), new PV(0.7, 0, -0.3)) : fistQ(HR, new PV(0.15, 0.55, 0.85), new PV(1, 0, 0));
        if (bl) { qL2 = fistQ(HL, new PV(0, -0.2, 1), new PV(-1, 0, 0)); qR2 = fistQ(HR, new PV(0, -0.2, 1), new PV(1, 0, 0)); }
        if (punchW > 0 && claw) {
          // Skarrian swipe: claws come down from high and wide across the target
          var e3 = smoothstep(0.07, 0.3, pt), e4 = smoothstep(0.3, 0.55, pt), e5 = smoothstep(0.62, 0.83, pt);
          var up = off(sR, [-0.3, 0.42, 0.05]), dn = off(sR, [0.42, -0.34, 0.55]);
          var pp2 = pR.clone().lerp(up, e3).lerp(dn, e4).lerp(pR, e5); pR = pp2;
        }
        curl(HL, claw ? 'claw' : 'fist', 1); curl(HR, claw ? 'claw' : 'fist', 1);
        // the punch itself is the clip's (sped up so it lands with the hit); the guard lets go of that arm while it plays
        var wR = claw ? Math.max(guardW, punchW * alive) : guardW * (1 - punchW), wL = guardW + punchW * alive * (1 - guardW);
        if (T.skates) wR *= 0.7;
        reach(HL, pL, qL2, poleAt(sL, 0.35, -0.4, -0.1), Math.min(1, wL));
        reach(HR, pR, qR2, poleAt(sR, -0.35, -0.4, -0.1), Math.min(1, wR));
        if (skW > 0.01) {
          var a1 = Math.sin(skPh);
          reach(HL, off(sL, [0.1 - 0.14 * a1, -0.34, 0.3 * a1]), fistQ(HL, new PV(0, -1, 0.2), new PV(-1, 0, 0)), poleAt(sL, 0.3, -0.2, -0.3), skW);
          reach(HR, off(sR, [-0.1 - 0.14 * a1, -0.34, -0.3 * a1]), fistQ(HR, new PV(0, -1, 0.2), new PV(1, 0, 0)), poleAt(sR, -0.3, -0.2, -0.3), skW);
        }
      } else if (kind === 'blade' && HR) {
        curl(HR, 'fist', 1); curl(HL, 'fist', 0.8);
        if (board && HL && alive > 0.01) {
          // free arm out for balance while riding
          var sw2 = 1 - atk; var pl2 = off(sL, [0.32, -0.18, 0.12]);
          reach(HL, pl2, handQ(HL, dirW(0.8, -0.3, 0.3), dirW(0, 0.3, 1)), poleAt(sL, 0.3, -0.2, -0.3), 0.8 * sw2 * alive);
        }
      } else if (kind === 'kid') { curl(HR, 'relaxed', 1.4); curl(HL, 'relaxed', 1.4); }
      else { curl(HR, 'relaxed', 1); curl(HL, 'relaxed', 1); }
      if (board && kind === 'fist' && HL && HR) { /* rider keeps the guard */ }
      // ----- blades -----
      if (kind === 'blade' && blades && blades[0] && swordAx) {
        // the blade follows the rig's sword; the fist is turned so the handle runs through the curled fingers (pinky to index)
        var bl0 = blades[0], dirW2 = swordAx.clone().applyQuaternion(wq(sB.Weapon)).normalize();
        var hq0 = wq(HR.hand), Iw0 = new PV(0, 1, 0).applyQuaternion(HR.basisL).applyQuaternion(hq0);
        setWQ(HR.hand, new PQ().setFromUnitVectors(Iw0.normalize(), dirW2).multiply(hq0)); curl(HR, 'fist', 1);
        var hq2 = wq(HR.hand), Fw2 = new PV(1, 0, 0).applyQuaternion(HR.basisL).applyQuaternion(hq2);
        Fw2.sub(dirW2.clone().multiplyScalar(Fw2.dot(dirW2))).normalize();
        var Xw2 = new PV().crossVectors(dirW2, Fw2), qB = new PQ().setFromRotationMatrix(new THREE.Matrix4().makeBasis(Xw2, dirW2, Fw2));
        bl0.g.quaternion.copy(hq().invert().multiply(qB));
        bl0.g.position.copy(toH(palmOf(HR).addScaledVector(dirW2, 0.41 * T.blade.len)));
      }
      if (kind === 'blades' && blades) blades.forEach(function (bl) { /* forearm blades stay along the forearm, past the fist */ });
      h.updateMatrixWorld(true);
    };
  }
  function finish(h, flash, clips, mixRoot) {
    h.userData.flash = flash; h.userData.mixer = new THREE.AnimationMixer(mixRoot || h.userData.root); h.userData.acts = {};
    h.userData.clips = clips || []; h.userData.baseY = h.userData.root.position.y; return h;
  }
  var GUNCOL = { Black: 0x161b1c, Grey: 0x3f4a4b, White: 0x8b9899 };
  // How a gun from the modular gun pack sits in the kit rig's Weapon bone (found by test renders).
  var GUNFIX = { rot: [0, 0, 0], off: [0, 0, 0] };
  function gunGroup(T, team, flash) {
    var g = new THREE.Group(), gm = GL[T.gun].scene.clone();
    gm.traverse(function (o) { if (o.isMesh) dress(o, o.material.name === 'Main' ? accD(team) : (GUNCOL[o.material.name] !== undefined ? GUNCOL[o.material.name] : 0x3f4a4b), { flash: flash }); });
    var bx = new THREE.Box3().setFromObject(gm), sz = bx.getSize(new THREE.Vector3()), ctr = bx.getCenter(new THREE.Vector3()), s = T.gunLen / Math.max(sz.x, sz.y, sz.z);
    var inner = new THREE.Group(); inner.add(gm); gm.scale.setScalar(s); gm.position.copy(ctr).multiplyScalar(-s);
    inner.rotation.set(GUNFIX.rot[0], GUNFIX.rot[1], GUNFIX.rot[2]); inner.position.set(GUNFIX.off[0], GUNFIX.off[1], GUNFIX.off[2]);
    g.add(inner); g.userData.inner = inner; g.userData.len = T.gunLen; return g;
  }
  function bladeGroup(flash, len, glow) {
    var g = new THREE.Group(), km = GL.Katana.scene.clone();
    km.traverse(function (o) { if (!o.isMesh) return; if (glow && o.material.name === 'Metal') dress(o, glow, { glow: true, noOutline: true }); else dress(o, ({ Black: 0x15191b, Golden: 0x8b9899, Metal: 0xCDD5D5 })[o.material.name] || 0x8b9899, { flash: flash }); });
    var bx = new THREE.Box3().setFromObject(km), sz = bx.getSize(new THREE.Vector3()), ctr = bx.getCenter(new THREE.Vector3()), m = Math.max(sz.x, sz.y, sz.z), s = len / m;
    km.scale.setScalar(s); km.position.copy(ctr).multiplyScalar(-s); g.add(km);
    var axis = sz.x === m ? new THREE.Vector3(1, 0, 0) : sz.y === m ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1);
    return { g: g, axis: axis };
  }
  // Placeholder add-ons: hoverboards, skates, Skarrian horns and claws, Spike's mask spikes, Moxie's twin tails. Each rides on a bone of the body.
  function extras(h, T, team, flash) {
    if (!(T.board || T.skates || T.skarrian || T.mohawk || T.tails || T.specs)) return;
    var root = h.userData.root; h.updateMatrixWorld(true);
    var bone = function (n) { var b = null; root.traverse(function (o) { if (!b && o.isBone && o.name === n) b = o; }); return b; };
    var wp = function (o) { return new THREE.Vector3().setFromMatrixPosition(o.matrixWorld); };
    function part(parent, geo, col, x, y, z, rx, rz, glow) {
      var m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial()); m.position.set(x, y, z); m.rotation.set(rx || 0, 0, rz || 0);
      h.add(m); h.updateMatrixWorld(true); parent.attach(m); dress(m, col, glow ? { glow: true, noOutline: true } : { flash: flash }); return m;
    }
    var head = bone('Head'), H = T.height, hp = head ? wp(head) : null, w = T.wide || 1;
    if (T.board) {
      part(root, new THREE.BoxGeometry(0.36, 0.05, 1.0), 0x1a1f21, 0, -0.06, 0);
      part(root, new THREE.BoxGeometry(0.26, 0.02, 0.8), T.board === true ? HAIR_TEAL : T.board, 0, -0.1, 0, 0, 0, true);
    }
    if (T.skates) ['FootL', 'FootR'].forEach(function (n) {
      var f = bone(n); if (!f) return; var p = wp(f);
      part(f, new THREE.BoxGeometry(0.1, 0.05, 0.28), 0x1a1f21, p.x, 0.01, p.z + 0.02);
      part(f, new THREE.BoxGeometry(0.03, 0.04, 0.26), 0xCDD5D5, p.x, -0.035, p.z + 0.02);
      part(f, new THREE.BoxGeometry(0.06, 0.05, 0.06), GANG_PINK, p.x, 0.05, p.z - 0.13, 0, 0, true);
    });
    if (T.skarrian && head) {
      var cy = (hp.y + H) / 2, rr = (H - hp.y) * 0.42 * w;
      [-1, 1].forEach(function (sx) { part(head, new THREE.ConeGeometry(0.05, 0.22, 6), 0xE8DFC8, sx * rr, cy + 0.06, 0, 0, -sx * 0.85); });
      part(head, new THREE.ConeGeometry(0.035, 0.12, 6), 0xE8DFC8, 0, H + 0.02, 0.03);
      ['HandL', 'HandR'].forEach(function (n) {
        var hd = bone(n); if (!hd) return; var p = wp(hd), sx = p.x < 0 ? -1 : 1;
        [-0.04, 0, 0.04].forEach(function (dz) { part(hd, new THREE.ConeGeometry(0.022, 0.12, 5), 0xE8DFC8, p.x + sx * 0.1, p.y, p.z + dz, 0, -sx * Math.PI / 2); });
      });
    }
    // Vargokk: a chain wound round his body with a gut knife in each hand. Zogokk: wrist shackles with a short chain. Silas: glasses.
    var torso = bone('Chest') || bone('UpperChest') || bone('Spine') || bone('Spine1') || bone('Torso') || bone('Body') || root;
    if (T.chain) {
      [[0.66, 0.5], [0.5, -0.45], [0.38, 0.15]].forEach(function (lp) {
        var cyy = H * lp[0], tilt = lp[1], rx = 0.2 * w, rz = 0.15 * w, n = 16;
        for (var i = 0; i < n; i++) {
          var a = i / n * Math.PI * 2, x = Math.cos(a) * rx, z = Math.sin(a) * rz, y = cyy + Math.cos(a) * rx * Math.tan(tilt) * 0.6;
          var lk = part(torso, new THREE.TorusGeometry(0.03, 0.011, 4, 8), 0x8b9899, x, y, z, i % 2 ? 0 : Math.PI / 2, a);
          lk.rotation.y = -a;
        }
      });
    }
    if (T.knives) ['HandL', 'HandR'].forEach(function (n) {
      var hd = bone(n); if (!hd) return; var p = wp(hd), sx = p.x < 0 ? -1 : 1;
      part(hd, new THREE.BoxGeometry(0.12, 0.05, 0.05), 0x2b2228, p.x + sx * 0.1, p.y, p.z);
      part(hd, new THREE.BoxGeometry(0.3, 0.075, 0.018), 0xCDD5D5, p.x + sx * 0.3, p.y + 0.02, p.z, 0, -sx * 0.25);
      part(hd, new THREE.ConeGeometry(0.04, 0.1, 4), 0xCDD5D5, p.x + sx * 0.49, p.y + 0.06, p.z, 0, -sx * 1.2);
    });
    if (T.shackles) ['HandL', 'HandR'].forEach(function (n) {
      var hd = bone(n); if (!hd) return; var p = wp(hd), sx = p.x < 0 ? -1 : 1;
      part(hd, new THREE.TorusGeometry(0.055, 0.02, 6, 12), 0x8b9899, p.x - sx * 0.07, p.y, p.z, 0, Math.PI / 2);
      [1, 2, 3].forEach(function (k) { part(hd, new THREE.TorusGeometry(0.028, 0.009, 4, 8), 0x8b9899, p.x - sx * 0.07, p.y - 0.05 - k * 0.045, p.z, k % 2 ? Math.PI / 2 : 0, 0); });
    });
    if (T.specs && head) {
      var gy = hp.y + (H - hp.y) * 0.42, gz = 0.105 * w;
      [-1, 1].forEach(function (sx) { part(head, new THREE.TorusGeometry(0.03, 0.007, 4, 12), 0x15191b, sx * 0.042, gy, gz); });
      part(head, new THREE.BoxGeometry(0.03, 0.008, 0.008), 0x15191b, 0, gy, gz);
    }
    if (T.mohawk && head) [0.09, 0.04, -0.01, -0.06, -0.11].forEach(function (z, i) { part(head, new THREE.ConeGeometry(0.03, i === 1 || i === 2 ? 0.16 : 0.12, 5), 0x8b9899, 0, H - 0.02, z); });
    if (T.tails && head) [-1, 1].forEach(function (sx) { part(head, new THREE.SphereGeometry(0.035, 8, 6).scale(1, 2.4, 1), HAIR_TEAL, sx * 0.1, H - 0.17, -0.06); });
  }
  // Outfits: mix parts of two bodies from the same pack (same skeleton) and cut trousers into shorts.
  function skinnedIn(root, name) { var out = []; root.traverse(function (o) { if (o.isSkinnedMesh && (o.name === name || (o.parent && o.parent.name === name))) out.push(o); }); return out; }
  function splitMesh(m, keep, nameA, nameB) {
    var g = m.geometry, idx = g.index.array, a = [], b = [], pos = g.attributes.position;
    for (var i = 0; i < idx.length; i += 3) { (keep(pos, idx[i], idx[i + 1], idx[i + 2]) ? a : b).push(idx[i], idx[i + 1], idx[i + 2]); }
    [[a, nameA], [b, nameB]].forEach(function (pr) {
      if (!pr[0].length) return;
      var ng = g.clone(); ng.setIndex(pr[0]); var mat = m.material.clone(); mat.name = pr[1];
      var nm = new THREE.SkinnedMesh(ng, mat); nm.name = m.name + '_' + pr[1]; nm.position.copy(m.position); nm.quaternion.copy(m.quaternion); nm.scale.copy(m.scale);
      m.parent.add(nm); nm.bind(m.skeleton, m.bindMatrix);
    });
    m.parent.remove(m);
  }
  // Cropped and puffed copies of a garment: drop triangles below a height (bind pose, world space) and push the rest out along the normals so it sits over what is underneath.
  function reshape(geo, sm, spec) {
    var g = geo.clone(), pos = g.attributes.position, nor = g.attributes.normal, v = new THREE.Vector3(), ys = new Float32Array(pos.count), lo = 1e9, hi = -1e9;
    GL[spec.from || 'W_Suit'].scene.updateMatrixWorld(true);
    for (var i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(sm.matrixWorld); ys[i] = v.y; lo = Math.min(lo, v.y); hi = Math.max(hi, v.y); }
    if (spec.crop) {
      var cut = lo + (hi - lo) * spec.crop, idx = g.index.array, keep = [];
      for (var t = 0; t < idx.length; t += 3) if ((ys[idx[t]] + ys[idx[t + 1]] + ys[idx[t + 2]]) / 3 > cut) keep.push(idx[t], idx[t + 1], idx[t + 2]);
      g.setIndex(keep);
    }
    if (spec.puff && nor) {
      g.computeBoundingBox(); var sz = g.boundingBox.getSize(new THREE.Vector3()), d = Math.max(sz.x, sz.y, sz.z) * spec.puff;
      for (var k = 0; k < pos.count; k++) pos.setXYZ(k, pos.getX(k) + nor.getX(k) * d, pos.getY(k) + nor.getY(k) * d, pos.getZ(k) + nor.getZ(k) * d);
      pos.needsUpdate = true;
    }
    return g;
  }
  function outfit(root, o) {
    var bones = {}; root.traverse(function (b) { if (b.isBone) bones[b.name] = b; });
    (o.drop || []).forEach(function (n) { skinnedIn(root, n).forEach(function (m) { m.parent.remove(m); }); });
    (o.take || []).forEach(function (n) {
      var spec = typeof n === 'string' ? { name: n } : n, src = skinnedIn(GL[spec.from || o.from].scene, spec.name), host = skinnedIn(root, o.host)[0];
      src.forEach(function (sm) {
        if (spec.keep && spec.keep.indexOf(sm.material.name) < 0) return;
        var mat = sm.material.clone(); mat.name = spec.as || sm.material.name; var geo = sm.geometry;
        if (spec.crop || spec.puff) geo = reshape(geo, sm, spec);
        var nm = new THREE.SkinnedMesh(geo, mat); nm.name = sm.name;
        var sk = new THREE.Skeleton(sm.skeleton.bones.map(function (b) { return bones[b.name]; }), sm.skeleton.boneInverses.map(function (m) { return m.clone(); }));
        host.parent.add(nm); nm.position.copy(host.position); nm.quaternion.copy(host.quaternion); nm.scale.copy(host.scale); nm.bind(sk, sm.bindMatrix.clone());
      });
    });
    // Shorts: triangles of the trousers below the cut become bare skin.
    root.updateMatrixWorld(true);
    if (o.shorts) skinnedIn(root, o.shorts.mesh).forEach(function (m) {
      // Height in the bind pose (the mesh's own axes need not be upright).
      var pos = m.geometry.attributes.position, v = new THREE.Vector3(), ys = new Float32Array(pos.count), lo = 1e9, hi = -1e9;
      for (var i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld); ys[i] = v.y; lo = Math.min(lo, v.y); hi = Math.max(hi, v.y); }
      var cut = lo + (hi - lo) * o.shorts.at;
      splitMesh(m, function (p2, a1, b1, c1) { return (ys[a1] + ys[b1] + ys[c1]) / 3 > cut; }, 'Jeans', 'Skin');
    });
  }
  // Akimbo: a second pistol in the left hand, placed as the mirror image of the right one relative to each hand.
  function mirrorGun(h, g2, gun, post) {
    var hb = {}; h.userData.root.traverse(function (o) { if (o.isBone) hb[o.name] = o; });
    var R = hb.HandR, L = hb.HandL, MX = new THREE.Matrix4().makeScale(-1, 1, 1), rel = new THREE.Matrix4(), m = new THREE.Matrix4(), inv = new THREE.Matrix4(), sc = new THREE.Vector3();
    h.add(g2); g2.matrixAutoUpdate = false;
    return function () {
      if (post) post();
      if (!R || !L) return;
      g2.visible = gun.visible;
      h.updateMatrixWorld(true);
      rel.copy(R.matrixWorld).invert().multiply(gun.matrixWorld);
      m.copy(L.matrixWorld).multiply(MX).multiply(rel).multiply(MX);
      inv.copy(h.matrixWorld).invert(); g2.matrix.copy(inv.multiply(m)); g2.matrixWorldNeedsUpdate = true;
    };
  }
  function build(typeKey, team) {
    var T = TYPES[typeKey], flash = { value: 0, col: { value: new THREE.Color(1.0, 0.95, 0.82) } }, h;
    if (T.body) {
      var inst = instance(T.body); if (T.outfit) outfit(inst.scene, T.outfit);
      h = prep(inst, T.body, { team: team, height: T.height, flash: flash, colours: T.colours ? T.colours(team) : null, noGlow: true });
      var rig = SkeletonUtils.clone(GL.Character.scene), box = new THREE.Box3(), meshes = [];
      rig.traverse(function (o) { if (o.isMesh) { o.visible = false; if (!hideSword(o, o.material.name || '')) meshes.push(o); } });
      h.add(rig); rig.updateMatrixWorld(true); meshes.forEach(function (m) { box.expandByObject(m); });
      rig.scale.multiplyScalar(T.height / (box.max.y - box.min.y)); rig.updateMatrixWorld(true);
      box.makeEmpty(); meshes.forEach(function (m) { box.expandByObject(m); });
      rig.position.x -= (box.max.x + box.min.x) / 2; rig.position.z -= (box.max.z + box.min.z) / 2; rig.position.y -= box.min.y;
      var gun = null, blades = null;
      if (T.gun) { gun = gunGroup(T, team, flash); h.add(gun); }
      if (T.blades) {
        blades = [['HandR', 'LowerArmR'], ['HandL', 'LowerArmL']].map(function (p) { var b = bladeGroup(flash, 0.72); h.add(b.g); return { g: b.g, axis: b.axis, hand: p[0], arm: p[1], off: 0.2 }; });
      }
      if (T.blade) { var bb = bladeGroup(flash, T.blade.len, T.blade.col); h.add(bb.g); blades = [{ g: bb.g, axis: bb.axis, hand: 'Hand' + T.blade.hand, arm: 'LowerArm' + T.blade.hand, off: T.blade.len * 0.42 }]; }
      if (T.wide) { h.userData.root.scale.x *= T.wide; h.userData.root.scale.z *= T.wide; }
      finish(h, flash, GL.Character.animations, rig);
      h.userData.post = makePoser(h, T, rig, gun, blades, makeRetarget(h, rig, h.userData.root, gun, blades));
      if (T.akimbo && gun) h.userData.post = mirrorGun(h, gunGroup(T, team, flash), gun, h.userData.post);
      if (gun) h.userData.muzzleW = new THREE.Vector3();
      h.userData.gun = gun;
      extras(h, T, team, flash);
    } else {
      h = prep(instance(T.model), T.model, { team: team, height: T.height, size: T.size, flash: flash, colours: T.colours ? T.colours(team) : null, hide: T.model === 'Character' ? hideSword : null });
      finish(h, flash, GL[T.model].animations);
    }
    return h;
  }
  function ring(team, hp, faint) {
    var col = team === 'you' ? VERD : BRASS, g = new THREE.Group(), pips = [];
    function flat(geo, c, y) { var m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: c, transparent: true, depthWrite: false })); m.rotation.x = -Math.PI / 2; m.position.y = y; g.add(m); return m; }
    flat(new THREE.RingGeometry(0.44, 0.63, 40), INK, 0.010);
    var band = flat(new THREE.RingGeometry(0.48, 0.58, 40), col, 0.014);
    var span = Math.min(0.34, 2.6 / Math.max(hp, 1)), start = -Math.PI / 2 - (hp * span) / 2;
    for (var i = 0; i < hp; i++) {
      flat(new THREE.RingGeometry(0.655, 0.805, 8, 1, start + i * span + 0.03, span - 0.06), INK, 0.010);
      pips.push(flat(new THREE.RingGeometry(0.68, 0.78, 8, 1, start + i * span + 0.05, span - 0.10), col, 0.014));
    }
    var sel = flat(new THREE.RingGeometry(0.56, 0.70, 40), BONE, 0.016); sel.visible = false;
    var pin = flat(new THREE.RingGeometry(0.30, 0.37, 6), BONE, 0.016); pin.visible = false;
    var mark = flat(new THREE.RingGeometry(0.16, 0.23, 4), BONE, 0.017); mark.visible = false;
    if (faint) { band.material.opacity = 0.35; pips.forEach(function (p) { p.material.opacity = 0.35; }); }
    g.userData = { pips: pips, col: col, band: band, sel: sel, pin: pin, mark: mark, faint: faint };
    return g;
  }
  var units = [], proxies = [], uid = 0, unseenTags = {};
  var proxyGeo = new THREE.CylinderGeometry(0.46, 0.46, 1.5, 8), proxyMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
  function setPips(u) {
    var hp = u.hp; if (u.T.decoy) { var sl = silOf(u.team); hp = sl ? sl.hp : u.hp; }
    u.ring.userData.pips.forEach(function (p, i) { p.material.color.setHex(i < hp ? u.ring.userData.col : 0x2a3231); });
    if (u.type === 'silence') miragesOf(u.team).forEach(setPips);
  }
  function silOf(team) { return units.filter(function (u) { return u.team === team && u.type === 'silence' && !u.dead; })[0] || null; }
  function miragesOf(team) { return units.filter(function (u) { return u.team === team && u.T.decoy && !u.dead; }); }
  // Status colours: Poison is acid green, Blinded is violet; pinned and braced show in bone and steel.
  var ST_COL = { bleed: 0xD9534F, poison: 0x9BC53D, blind: 0x9C84D6, pinned: BONE, brace: 0x8b9899, burn: 0xF09A4A, smoke: 0xB8C2C0 };
  function updateStatus(u) {
    if (!u.ring) return;
    var s = u.burn ? 'burn' : u.bleed > 0 ? 'bleed' : u.poison > 0 ? 'poison' : u.blind || u.deluded ? 'blind' : u.marked ? 'burn' : u.pinned ? 'pinned' : u.smoked ? 'smoke' : u.brace ? 'brace' : null, pin = u.ring.userData.pin;
    pin.visible = !!s; if (s) pin.material.color.setHex(ST_COL[s]);
    var mk2 = u.ring.userData.mark; mk2.visible = !!u.contract; if (u.contract) mk2.material.color.setHex(u.contract === 'you' ? VERD : BRASS);
  }
  function face(u, dx, dz) { if (dx || dz) u.holder.rotation.y = Math.atan2(dx, dz); }
  function faceTo(u, t) { face(u, t.hex.x - u.hex.x, t.hex.z - u.hex.z); }
  function faceDefault(u) {
    var foes = units.filter(function (o) { return o.team !== u.team && !o.dead; });
    foes.sort(function (a, b) { return hdist(a.hex, u.hex) - hdist(b.hex, u.hex); });
    if (foes.length) faceTo(u, foes[0]); else face(u, u.team === 'you' ? 1 : -1, 0);
  }
  // The kit's punch and kick wind up for half a second, but the hit lands 0.21 s in: start them later and faster so the blow lands with it.
  var CLIPFIX = { Punch_Right: { t0: 0.07, ts: 2.3 }, Punch_Left: { t0: 0.07, ts: 2.3 }, Kick_Right: { t0: 0.1, ts: 2.1 }, Kick_Left: { t0: 0.1, ts: 2.1 } };
  function play(u, name, once) {
    if (!name) return 0;
    var h = u.holder, c = h.userData.clips.filter(function (a) { return a.name.split('|').pop() === name; })[0]; if (!c) return 0;
    var a = h.userData.acts[name] || (h.userData.acts[name] = h.userData.mixer.clipAction(c));
    a.reset(); a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity); a.clampWhenFinished = !!once; a.enabled = true;
    var fx = CLIPFIX[name]; a.timeScale = fx ? fx.ts : 1; if (fx) a.time = fx.t0;
    if (h.userData.cur && h.userData.cur !== a) a.crossFadeFrom(h.userData.cur, 0.1, false);
    a.play(); h.userData.cur = a; return fx ? (c.duration - fx.t0) / fx.ts : c.duration;
  }
  function anim(u, key, once) {
    if (!u.T.anims) return 0;
    var n = u.T.anims[key], ud = u.holder.userData;
    ud.key = key;
    if (!n) { if (key === 'idle' && ud.cur) { ud.cur.stop(); ud.cur = null; } return 0; }
    return play(u, n, once);
  }
  function poolKey(typeKey, team) { return typeKey + '_' + team; }
  function takeHolder(typeKey, team) { var k = poolKey(typeKey, team); POOL[k] = POOL[k] || []; return POOL[k].pop() || build(typeKey, team); }
  function spawn(typeKey, team, hex, drop) {
    var key = poolKey(typeKey, team), h = takeHolder(typeKey, team);
    var T = TYPES[typeKey];
    var u = { id: ++uid, type: typeKey, T: T, team: team, hex: hex, hp: T.hp, max: T.hp, holder: h, poolKey: key, flash: h.userData.flash, moved: false, attacked: false, pinned: false, dead: false, kills: 0, poison: 0 };
    if (typeKey === 'post') u.hp = u.max = POST_HP;
    hex.unit = u; h.position.set(hex.x, 0, hex.z); h.scale.set(1, 1, 1); h.visible = true; face(u, team === 'you' ? 1 : -1, 0);
    u.ring = ring(team, typeKey === 'post' ? 0 : T.hp, T.decoy && team === 'you'); u.ring.position.set(hex.x, 0, hex.z); scene.add(u.ring); scene.add(h);
    u.proxy = new THREE.Mesh(proxyGeo, proxyMat); u.proxy.scale.y = Math.max(1, (T.height || 1.4) / 1.4); u.proxy.position.set(hex.x, 0.75 * u.proxy.scale.y, hex.z); u.proxy.userData.unit = u; scene.add(u.proxy); proxies.push(u.proxy);
    anim(u, 'idle'); units.push(u);
    if (drop) {
      h.position.y = 3;
      tween(0.26, function (k) { h.position.y = 3 * (1 - k * k); }).then(function () {
        h.position.y = 0; if (!calm) shake = Math.max(shake, 0.1);
        tween(0.34, function (k) { var s = 1 - 0.22 * Math.sin(k * Math.PI) * (1 - k); h.scale.set(2 - s, s, 2 - s); }).then(function () { h.scale.set(1, 1, 1); });
        ringFx(hex, BONE, 0.6, 1.1, 0.4);
      });
    }
    return u;
  }
  function ringFx(hex, col, r0, grow, dur) {
    var m = new THREE.Mesh(new THREE.RingGeometry(r0, r0 + 0.1, 32), new THREE.MeshBasicMaterial({ color: col, transparent: true, depthWrite: false })); m.rotation.x = -Math.PI / 2;
    m.position.set(hex.x, 0.02, hex.z); scene.add(m);
    tween(dur, function (k) { m.scale.setScalar(1 + k * grow); m.material.opacity = 0.85 * (1 - k); }).then(function () { scene.remove(m); });
  }
  function unitById(id) { return units.filter(function (u) { return u.id === id; })[0]; }
  function alive(team, withPost) { return units.filter(function (u) { return u.team === team && !u.dead && (withPost || u.type !== 'post'); }); }
  function other(team) { return team === 'you' ? 'foe' : 'you'; }
  function foesOf(team, withPost) { return alive(other(team), withPost); }

  var tracer = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 1), new THREE.MeshBasicMaterial({ color: BONE })); tracer.visible = false; scene.add(tracer);
  var flashStar = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), new THREE.MeshBasicMaterial({ color: 0xFFE7A8 })); flashStar.visible = false; scene.add(flashStar);
  var slash = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.72, 20, 1, -1.0, 2.0), new THREE.MeshBasicMaterial({ color: BONE, side: THREE.DoubleSide })); slash.visible = false; scene.add(slash);
  var lob = new THREE.Mesh(new THREE.OctahedronGeometry(0.09, 0), new THREE.MeshBasicMaterial({ color: 0x8b9899 })); lob.visible = false; scene.add(lob);
  function muzzleOf(u) { return new THREE.Vector3(u.holder.position.x, (u.T.muzzle || 0.8), u.holder.position.z); }
  function shot(from, to, heavy) {
    var mw = from.holder.userData.muzzleW, real = mw && mw.lengthSq() > 0 && !from.dead;
    var a = real ? mw.clone() : muzzleOf(from), b = muzzleOf(to); b.y = Math.max(0.6, b.y - 0.15);
    var dir = b.clone().sub(a).normalize(); if (!real) a.addScaledVector(dir, 0.5);
    tracer.position.copy(a).lerp(b, 0.5); tracer.lookAt(b); tracer.scale.set(heavy ? 2.6 : 1, heavy ? 2.6 : 1, a.distanceTo(b)); tracer.visible = true;
    flashStar.position.copy(a); flashStar.scale.setScalar(heavy ? 2.4 : 1.5); flashStar.visible = true;
    later(80, function () { tracer.visible = false; flashStar.visible = false; });
  }
  async function lobTo(from, hex, col) {
    var a = muzzleOf(from), b = new THREE.Vector3(hex.x, 0.3, hex.z); lob.material.color.setHex(col || 0x8b9899); lob.visible = true;
    await tween(0.42, function (k) { lob.position.lerpVectors(a, b, k); lob.position.y += Math.sin(k * Math.PI) * 1.6; lob.rotation.x += 0.3; });
    lob.visible = false;
  }
  function slashFx(from, to) {
    slash.position.set(to.hex.x, 0.85, to.hex.z); slash.lookAt(from.hex.x, 1.2, from.hex.z); slash.rotation.z += 0.6; slash.visible = true;
    later(110, function () { slash.visible = false; });
  }
  function hTop(u) { return (u.T.height || 1.4) + 0.35 + (u.T.hover || 0); }
  function damage(t, dmg, from, why) {
    if (t.dead) return false;
    // Acceptable Losses (Silas): the first time each turn he would take damage, one of his units next to him takes it instead.
    if (t.T.losses && dmg > 0 && !t.lossUsed) {
      var cover = alive(t.team).filter(function (a) { return a !== t && a.type !== 'post' && hdist(a.hex, t.hex) === 1; }).sort(function (a, b) { return b.hp - a.hp; })[0];
      if (cover) { t.lossUsed = true; log('acceptable losses: ' + tag(cover) + ' takes it for ' + tag(t)); later(150, function () { pop('ACCEPTABLE LOSSES', t.hex, hTop(t) + 0.5, 'word'); }); var res = damage(cover, dmg, from, why); if (cover.dead) die(cover); return res && false; }
    }
    if (t.T.decoy && dmg > 0) dmg = t.hp;
    var saved = dmg > 0 && dmg >= t.hp && real(t) && gotYourBack(t); if (saved) dmg = t.hp - 1;
    t.hp = Math.max(0, t.hp - dmg); setPips(t); log((from ? tag(from) : why || (t.type === 'post' ? 'empty deck' : 'poison')) + ' hits ' + tag(t) + ' for ' + dmg + ' -> hp ' + t.hp);
    if (saved) { log('GOT YOUR BACK saves ' + tag(t)); later(260, function () { pop('GOT YOUR BACK', t.hex, hTop(t) + 0.5, 'word'); }); }
    if (t.T.enraged && dmg > 0 && !t.enragedOn && t.hp > 0) { t.enragedOn = true; log('enraged ' + tag(t)); later(380, function () { pop('ENRAGED', t.hex, hTop(t) + 0.45, 'word burn'); }); }
    t.flash.value = 1; tween(0.22, function (k) { t.flash.value = 1 - k; });
    if (!t.T.fixed && from && from.hex) {
      var dx = t.hex.x - from.hex.x, dz = t.hex.z - from.hex.z, l = Math.hypot(dx, dz) || 1;
      tween(0.26, function (k) { var s = 0.14 * Math.sin(k * Math.PI); t.holder.position.x = t.hex.x + dx / l * s; t.holder.position.z = t.hex.z + dz / l * s; });
    }
    if (!(t.T.decoy && t.hp <= 0)) pop('−' + dmg, t.hex, hTop(t));
    if (!calm) shake = Math.max(shake, 0.14);
    if (t.hp <= 0) t.dead = true;
    if (t.T.anims && t.T.anims.hit && !t.dead) { anim(t, 'hit', true); later(520, function () { if (!t.dead) anim(t, 'idle'); }); }
    ui(); return true;
  }
  function heal(t, amt) {
    if (healBlocked(t)) { pop('NO HEALING', t.hex, hTop(t), 'word'); log('no healing for ' + tag(t) + ' (Silas)'); return; }
    if (t.bleed) { clearBleed(t); log('healing stops bleed on ' + tag(t)); }
    var got = Math.min(amt, t.max - t.hp); t.hp += got; setPips(t); ringFx(t.hex, VERD, 0.5, 0.6, 0.5); pop('+' + got, t.hex, hTop(t), 'heal');
    log('heals ' + tag(t) + ' +' + got + ' -> hp ' + t.hp); ui();
  }
  var impact = $('impact');
  async function die(u) {
    if (u.gone) return;
    u.gone = true; log('DIES ' + tag(u));
    if (u.type === 'silence') miragesOf(u.team).forEach(function (m) { m.dead = true; die(m); });
    if (u.type === 'post') { await wait(450); gameOver(u.team === 'foe'); return; }
    var k = proxies.indexOf(u.proxy); if (k >= 0) proxies.splice(k, 1); scene.remove(u.proxy);
    if (u.T.decoy) {
      pop('MIRAGE', u.hex, 1.9, 'word mirage');
      ringFx(u.hex, ST_COL.blind, 0.3, 1.2, 0.45); glitch([u], 0.4, 'out');
      await wait(480); scene.remove(u.ring); u.holder.visible = false; scene.remove(u.holder); u.hex.unit = null; return;
    }
    if (u.scent && u.scent.half === halfTurn && S[u.scent.team]) { var ss = S[u.scent.team]; u.scent = null; log('scent of blood draws 1'); draw(ss, 1); }
    if (u.marked && u.markCard) {
      var mc = u.markCard, ms = S[mc.team], mo = unitById(mc.owner); u.markCard = null;
      if (ms && mo && !mo.dead && ms.hand.length < HAND_MAX) { var rc = mk('markt', mo.id); ms.hand.push(rc); log('mark target returns'); if (ms === P) { syncHand(); flyIn(rc, screenOf(u.hex.x, 1, u.hex.z), true, 0); } else ui(); }
    }
    if (u.T.sister) {
      cutCards(u); if (u.contract) payContract(u); if (u.isLeader) retreat(u);
      if (S[u.team]) S[u.team].sisterNext = true; log('LITTLE SISTER leaves: +1 damage next turn for ' + u.team);
      pop('LITTLE SISTER', u.hex, hTop(u) + 0.3, 'word');
      await scamper(u); scene.remove(u.ring); u.holder.visible = false; scene.remove(u.holder); u.hex.unit = null; return;
    }
    if (!calm) { impact.style.display = 'block'; later(120, function () { impact.style.display = 'none'; }); }
    cutCards(u);
    if (u.contract) payContract(u);
    if (u.isLeader) retreat(u);
    if (!anim(u, 'death', true)) tween(0.3, function (q) { u.holder.scale.setScalar(1 - q * 0.95); });
    await wait(850); scene.remove(u.ring);
    await wait(250); u.holder.visible = false; scene.remove(u.holder); u.hex.unit = null;
  }

  // Moxie never dies on screen: a scared jump, then she scampers off and is gone.
  async function scamper(u) {
    anim(u, 'hit', true);
    var y0 = u.holder.position.y; await tween(0.34, function (k) { u.holder.position.y = y0 + Math.sin(k * Math.PI) * 0.6; });
    var foes = foesOf(u.team, true).sort(function (a, b) { return hdist(a.hex, u.hex) - hdist(b.hex, u.hex); }), dx = u.team === 'you' ? -1 : 1, dz = 0.4;
    if (foes.length) { dx = u.hex.x - foes[0].hex.x; dz = u.hex.z - foes[0].hex.z; }
    var l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l; face(u, dx, dz); anim(u, 'run');
    var sx = u.holder.position.x, sz = u.holder.position.z;
    await tween(0.5, function (k) { u.holder.position.x = sx + dx * 1.2 * k + Math.sin(k * 18) * 0.05; u.holder.position.z = sz + dz * 1.2 * k; u.holder.scale.setScalar(Math.max(0.02, 1 - k * k)); });
    ringFx({ x: sx + dx * 1.2, z: sz + dz * 1.2 }, BONE, 0.1, 0.8, 0.35);
  }
  // Glitch: her perception magic. Figures flicker violet and jump sideways; 'out' ends hidden, 'in' ends solid.
  var CREAM = new THREE.Color(1.0, 0.95, 0.82), GLITCH = new THREE.Color(0x9C84D6);
  function tint(u, on) { u.flash.col.value.copy(on ? GLITCH : CREAM); }
  function setGx(u, x) { var r = u.holder.userData.root; if (!r || r === u.holder) return; if (r.userData.bx === undefined) r.userData.bx = r.position.x; r.position.x = r.userData.bx + x; }
  function glitch(figs, dur, mode) {
    var last = -1;
    figs.forEach(function (f) { f.glitching = true; tint(f, true); });
    return tween(dur, function (k) {
      var step = Math.floor(k * dur / 0.045); if (step === last && k < 1) return; last = step;
      figs.forEach(function (f) {
        var on = mode === 'out' ? Math.random() > k * 0.95 : Math.random() < 0.2 + k * 0.9;
        f.holder.visible = k >= 1 ? mode !== 'out' : on;
        setGx(f, k >= 1 || calm ? 0 : (Math.random() - 0.5) * 0.24);
        f.flash.value = k >= 1 ? 0 : 0.35 + Math.random() * 0.45;
      });
    }).then(function () { figs.forEach(function (f) { setGx(f, 0); f.flash.value = 0; tint(f, false); f.glitching = false; }); });
  }
  function growIn(u) {
    if (!hiddenFromYou(u)) ringFx(u.hex, ST_COL.blind, 0.2, 1.4, 0.5); u.holder.visible = false;
    return glitch([u], 0.34, 'in');
  }
  function placeFig(u, h) { u.hex = h; h.unit = u; u.holder.position.set(h.x, 0, h.z); }
  // Silence and one of her Mirages trade places: both glitch out and back in.
  async function swapWith(sl, m) {
    var figs = [sl, m], a = sl.hex, b = m.hex, rot = sl.holder.rotation.y;
    figs.forEach(function (f) { if (!hiddenFromYou(f)) ringFx(f.hex, ST_COL.blind, 0.4, 1.4, 0.5); });
    await glitch(figs, 0.26, 'out');
    a.unit = null; b.unit = null; placeFig(sl, b); placeFig(m, a); if (sl.bleed && sl.bleedFrom === a) sl.bleedFrom = b; m.holder.rotation.y = rot;
    await glitch(figs, 0.3, 'in'); log('swap ' + tag(sl) + ' with mirage'); ui();
  }
  // Summon a Mirage on an empty hex within 2 of Silence (you choose), then she may swap places with it (you choose).
  async function mirageFlow(sl, h) {
    if (!sl || sl.dead) return;
    var sd = S[sl.team], opts = hexes.filter(function (x) { return freeTile(x) && hdist(x, sl.hex) <= 2; });
    if (!h) {
      if (!opts.length) return;
      if (sd === P && !autoYou) h = await askHex(opts, [], 'MIRAGE · TAP AN EMPTY HEX WITHIN 2');
      else { opts.sort(function (x, y) { return threatAt(x, sl) - threatAt(y, sl); }); h = opts[0]; }
    }
    var m = summonMirage(sl.team, h, sl.holder.rotation.y); log('mirage at ' + hexTag(h)); await wait(380);
    await trapCheck([m]); if (m.dead || sl.dead) return;
    var swap;
    if (sd === P && !autoYou) swap = (await askHex([m.hex], [sl.hex], 'MIRAGE · TAP IT TO SWAP, OR SILENCE TO STAY')) === m.hex;
    else swap = threatAt(m.hex, sl) < threatAt(sl.hex, sl);
    if (swap) { await swapWith(sl, m); await trapCheck([sl, m]); }
  }
  // A choice in the middle of an action: the listed hexes light up and the next tap on one of them answers.
  var asking = null, autoYou = false;
  function askHex(opts, keep, prompt) {
    return new Promise(function (res) { asking = { opts: opts, keep: keep || [], prompt: prompt, res: res }; refresh(); });
  }
  function summonMirage(team, h, rotY) {
    var d = spawn('decoy', team, h, false); d.holder.rotation.y = rotY || 0; setPips(d); growIn(d); return d;
  }
  // ---------- combat rules ----------
  var POST_HP = 12, LEADER_TURN = 3, RETURN_WAIT = [2, 3, 4];
  // Return wait: how many turns a leader stays in the post after dying (its nth death uses the nth number). Printed on the leader's card.
  function retWait(type, deaths) { var w = TYPES[type].ret || RETURN_WAIT; return w[Math.min(Math.max(deaths, 1) - 1, w.length - 1)]; }
  function retText(type) { var w = TYPES[type].ret || RETURN_WAIT; return '<div class="zret"><b>Return wait:</b> ' + (w.length > 1 ? w[0] + ' turns after its first death, then ' + w.slice(1).join(', then ') + '.' : w[0] + ' turns after every death.') + '</div>'; }
  function effRange(u) { return u.blind ? 1 : u.T.range; }
  // Single-target effects need to see the target. Area effects ignore sight.
  function canHit(fromHex, t, range, src) { var d = hdist(fromHex, t.hex); if (d > range || (t.smoked && d > 1)) return false; return sees(other(t.team), t); }
  // Unseen: a team sees it only while one of its units is next to it, one of its Scout Drones is within 2, or it has revealed itself by attacking without a kill.
  function sees(team, u, at) {
    if (!u || !u.T || !u.T.unseen || u.team === team || u.revealed) return true;
    var h = at || u.hex;
    return units.some(function (x) { return !x.dead && !x.gone && x.team === team && x.type !== 'post' && x.hex && (hdist(x.hex, h) === 1 || (x.T.spotter && hdist(x.hex, h) <= 2)); });
  }
  function hiddenFromYou(u) { return u.team !== 'you' && !u.dead && !sees('you', u); }
  function leaderHome(team) { var sd = S[team]; return !!sd && !sd.noLeader && !sd.leader.unit; }
  // Covering Fire (Sentinel's in-post bonus): while Sentinel is inside your post, your units within 3 hexes of it deal 1 more damage.
  function overwatch(u, fromHex) { return u.type !== 'post' && leaderHome(u.team) && S[u.team].leader.key === 'sentinel' && hdist(fromHex, S[u.team].postHex) <= 3 ? 1 : 0; }
  // Got Your Back: while Ivan is in your post, the first of your units that would die on an enemy turn survives on 1 health.
  // Once per trip home: spent until Ivan goes out and falls back into the post again.
  function gotYourBack(t) {
    var sd = S[t.team]; if (!sd || sd.gyb || !leaderHome(t.team) || sd.leader.key !== 'ivan' || phase !== other(t.team)) return false;
    sd.gyb = true; return true;
  }
  // Momentum: 1 more damage to units for every 3 hexes moved this turn since its last attack.
  function momentumOf(u, run) { return u.T.momentum ? Math.floor((run === undefined ? (u.run || 0) : run) / 3) : 0; }
  function ganged(u, t) { return alive(u.team).some(function (a) { return a !== u && hdist(a.hex, t.hex) === 1; }); }
  function presenceNear(t) { return alive(t.team).some(function (o) { return o !== t && hdist(o.hex, t.hex) === 1 && (o.type === 'sentinel' || (t.type === 'sentinel' && o.type !== 'post')); }); }
  // Brace and Presence each take 1 off a hit; Presence only off the first hit on that unit each turn.
  function reduce(t, d, commit) {
    if (t.type === 'post' || t.T.decoy || d <= 0) return Math.max(0, d);
    if (S[t.team] && S[t.team].rodTake) d += 1;
    if (t.marked) d += t.marked;
    if (t.brace) d -= 1;
    if (!t.presenceUsed && presenceNear(t)) { d -= 1; if (commit) { t.presenceUsed = true; pop('PRESENCE', t.hex, hTop(t) + 0.45, 'word'); } }
    return Math.max(0, d);
  }
  function attackPower(u, fromHex) {
    var sd = S[u.team];
    return u.T.atk + (u.kills || 0) + (u.rally || 0) + overwatch(u, fromHex || u.hex) + (u.enragedOn ? 1 : 0) + (sd && sd.rod ? 1 : 0) + (sd && sd.sister ? 1 : 0) + (u.T.loner && !alive(u.team).some(function (a) { return a !== u && hdist(a.hex, fromHex || u.hex) === 1; }) ? 1 : 0);
  }
  function calcAttack(u, t, fromHex, commit, run) {
    var d = attackPower(u, fromHex);
    if (u.aimed) { d += 1; if (commit) u.aimed = false; }
    if (u.rend) d += 1;
    if (u.maul && t.bleed > 0) d += 1;
    if (u.hollow && t.type !== 'post' && t.hp < t.max) d += 1;
    if (t.type !== 'post') d += momentumOf(u, run);
    if (u.T.gangup && ganged(u, t)) d += S[u.team].rumble ? 2 : 1;
    if (t.type !== 'post' && !t.T.decoy && phase === u.team && S[t.team] && !S[t.team].misUsed && postBonus(t.team, 'silence')) { d -= 1; if (commit) { S[t.team].misUsed = true; pop('MISDIRECTION', t.hex, hTop(t) + 0.45, 'word'); } }
    // Two-hit attackers (Vargokk, Mauler): bonuses go on the first hit; each hit is reduced on its own.
    if (u.T.hits > 1) { var hl = [reduce(t, d, commit)]; for (var hi = 1; hi < u.T.hits; hi++) hl.push(reduce(t, 1, commit)); if (commit) u.hitList = hl; return hl.reduce(function (a, b) { return a + b; }, 0); }
    if (commit) u.hitList = null;
    return reduce(t, d, commit);
  }
  async function strike(u, t, dmg) {
    lock(); faceTo(u, t); var splashed = [], hits = null, wasBleeding = t.bleed > 0;
    if (dmg === undefined || dmg === null) { dmg = calcAttack(u, t, u.hex, true); hits = u.hitList; u.hitList = null; }
    var rending = u.rend, landed = false; u.rend = false; u.run = 0; u.didAttack = true;
    // Sentinel's Covering Fire shows as a shot from your post at the same target.
    var owPost = !u.T.decoy && overwatch(u, u.hex) ? S[u.team].post : null;
    if (owPost && !owPost.dead) { log('covering fire +1 for ' + tag(u)); later(u.T.melee ? 120 : (u.T.anims ? 140 : 70) + 110, function () { shot(owPost, t, false); }); }
    if (u.T.melee) {
      anim(u, 'attack', true);
      var dx = t.hex.x - u.hex.x, dz = t.hex.z - u.hex.z, l = Math.hypot(dx, dz) || 1;
      tween(0.36, function (k) { var s = 0.45 * Math.sin(k * Math.PI); u.holder.position.x = u.hex.x + dx / l * s; u.holder.position.z = u.hex.z + dz / l * s; });
      await wait(210);
      if (hits) { for (var hx = 0; hx < hits.length && !t.dead; hx++) { if (hx) { await wait(170); anim(u, 'attack', true); } slashFx(u, t); if (damage(t, hits[hx], u)) { landed = true; hitBleed(u, t, hits[hx]); } } }
      else { slashFx(u, t); landed = damage(t, dmg, u); if (landed) hitBleed(u, t, dmg); }
    } else {
      anim(u, 'attack', true); await wait(u.T.anims ? 140 : 70);
      var at = t.hex; shot(u, t, !!u.T.splash); landed = damage(t, dmg, u); if (landed) hitBleed(u, t, dmg);
      if (u.T.splash) {
        splashed = alive(t.team, true).filter(function (o) { return o !== t && hdist(o.hex, at) <= 1; });
        ringFx(at, 0xFFE7A8, 0.5, 3.4, 0.45); if (!calm) shake = Math.max(shake, 0.24);
        splashed.forEach(function (o) { damage(o, reduce(o, u.T.splash, true), t); });
      }
    }
    if (landed && u.T.firestarter && !t.dead && t.type !== 'post') setBurn(t);
    // Hot Hands (Spike in your post): the first attack by one of your units each turn applies Burn.
    if (postBonus(u.team, 'spike') && !S[u.team].hotUsed && !u.T.decoy) { S[u.team].hotUsed = true; if (landed && !t.dead && t.type !== 'post') { log('hot hands'); setBurn(t); } }
    // Zogokk pins an enemy that was already Bleeding; Hold Them Down (Zogokk in your post) does it for the first such attack each turn.
    if (landed && wasBleeding && !t.dead && t.type !== 'post') {
      var pinIt = !!u.T.pinBleed;
      if (postBonus(u.team, 'zogokk') && !S[u.team].holdUsed) { S[u.team].holdUsed = true; pinIt = true; log('hold them down'); }
      if (pinIt && !t.pinned) { t.pinned = true; updateStatus(t); log('pins bleeding ' + tag(t)); later(320, function () { if (!t.dead) pop('PINNED', t.hex, hTop(t) + 0.45, 'word'); }); }
    }
    await wait(430); if (!u.dead) anim(u, 'idle');
    if (landed && rending && !t.dead && t.type !== 'post') await pushUnit(t, u.hex, 1, false);
    var all = [t].concat(splashed);
    for (var si = 0; si < all.length; si++) if (all[si].dead) {
      await die(all[si]); if (all[si].gone) onKill(u, all[si]);
      // Blood for Blood (Celine in their post): the enemy whose attack kills one of their units becomes Marked 2.
      if (all[si].gone && real(all[si]) && all[si].type !== 'post' && !u.dead && postBonus(all[si].team, 'celine')) { markUnit(u, all[si].team, 2); log('blood for blood marks ' + tag(u)); }
    }
    // Akimbo: the first attack each turn leaves her a second one; she may spend the rest of her movement between them.
    if (u.T.akimbo && !u.dead && u.attacked && phase !== 'over') {
      if (!u.akimboUsed) { u.akimboUsed = true; u.attacked = false; }
      else if (u.extraAtk > 0) { u.extraAtk--; u.attacked = false; }
    }
    // Unseen: an attack that does not kill its target reveals the attacker until its next turn.
    if (u.T.unseen && !u.dead && phase !== 'over' && !(t.gone && t.type !== 'post' && !t.T.decoy)) { if (!u.revealed) { u.revealed = true; pop('REVEALED', u.hex, hTop(u) + 0.45, 'word'); log('revealed ' + tag(u)); } }
    if (u.type === 'silence' && !u.dead && phase !== 'over' && all.some(function (x) { return x.gone && x.type !== 'post' && !x.T.decoy; })) await mirageFlow(u);
    unlock();
  }
  // The Veteran gets 1 more damage for every unit he kills.
  function credit(u, t) {
    if (u.type === 'veteran' && !u.dead && t.type !== 'post' && !t.T.decoy) { u.kills++; later(500, function () { pop('+1', u.hex, hTop(u) + 0.2, 'word'); }); log('veteran kills ' + u.kills); }
  }
  // Kill Streak: after a kill she becomes Braced and may move again; the first time each turn she may also attack again. Mirages do not count.
  function onKill(u, t) {
    credit(u, t);
    if (S[u.team] && S[u.team].noBrakes && !u.nbUsed && !u.dead && t.type !== 'post' && !t.T.decoy && u.T.move) {
      u.nbUsed = true; u.runLeft = Math.max(u.runLeft || 0, mv(u)); log('NO BRAKES ' + tag(u)); later(450, function () { pop('NO BRAKES', u.hex, hTop(u) + 0.3, 'word'); });
    }
    if (!u.T.streak || u.dead || t.type === 'post' || t.T.decoy) return;
    if (!u.streakUsed) { u.streakUsed = true; u.attacked = false; u.mvUsed = 0; u.runLeft = 0; } else u.runLeft = mv(u);
    u.brace = true; updateStatus(u);
    log('KILL STREAK ' + tag(u)); later(450, function () { pop('KILL STREAK', u.hex, hTop(u) + 0.3, 'word'); });
  }
  // Marked N: takes N more damage from every hit until the end of the marking side's next turn.
  var halfTurn = 0;
  function markUnit(t, by, n, card) {
    if (t.dead || t.type === 'post') return;
    t.marked = Math.max(t.marked || 0, n); t.markBy = by; t.markHalf = halfTurn; t.markCard = card || t.markCard || null; updateStatus(t);
    later(200, function () { if (!t.dead) pop('MARKED ' + t.marked, t.hex, hTop(t) + 0.45, 'word'); });
  }
  // Burn: at the start of its turn it takes 1, spreads Burn to every adjacent unit, then goes out.
  function setBurn(t) {
    if (t.dead || t.type === 'post' || t.burn || t.burnOut === turn + phase) return false;
    t.burn = true; updateStatus(t); log('burn on ' + tag(t)); later(200, function () { if (!t.dead) pop('BURN', t.hex, hTop(t) + 0.45, 'word burn'); }); return true;
  }
  // ---------- Bleed X: lit once the unit moves (or is moved) while Bleeding; resolves at the end of its owner's turn, then goes ----------
  function applyBleed(t, n) {
    if (!t || t.dead || t.type === 'post' || t.T.decoy || n <= 0) return;
    if (!t.bleed) { t.bleedFrom = t.hex; t.bleedMoved = false; }
    t.bleed = (t.bleed || 0) + n; updateStatus(t); log('bleed ' + n + ' on ' + tag(t) + ' -> ' + t.bleed);
    later(230, function () { if (!t.dead && !hiddenFromYou(t)) pop('BLEED ' + t.bleed, t.hex, hTop(t) + 0.45, 'word bleed'); });
  }
  function bleedLit(u) { return !!u.bleed && (!!u.bleedMoved || u.hex !== u.bleedFrom); }
  function clearBleed(u) { u.bleed = 0; u.bleedFrom = null; u.bleedMoved = false; updateStatus(u); }
  async function endBleed(sd) {
    var list = alive(sd.team).filter(function (u) { return u.bleed > 0; });
    for (var i = 0; i < list.length && phase !== 'over'; i++) {
      var u = list[i]; if (u.dead) continue;
      if (bleedLit(u)) { var n = u.bleed; clearBleed(u); ringFx(u.hex, ST_COL.bleed, 0.4, 0.8, 0.5); damage(u, n, null, 'bleed'); await wait(380); if (u.dead) await die(u); }
      else { log('bleed fades on ' + tag(u)); clearBleed(u); }
    }
  }
  // Claws: every hit applies Bleed 1. Vargokk: every time he deals damage.
  function hitBleed(u, t, dealt) {
    if (!u || !t || t.dead || t.type === 'post' || t.T.decoy) return;
    if (u.T.claws || (u.T.gutter && dealt > 0)) applyBleed(t, 1);
  }
  // Silas: enemies within 2 hexes of him cannot be healed.
  function healBlocked(t) { return alive(other(t.team)).some(function (s) { return s.T.noheal && !s.dead && hdist(s.hex, t.hex) <= 2; }); }
  function slideTo(u, h, dur) { var x0 = u.holder.position.x, z0 = u.holder.position.z; return tween(dur || 0.3, function (k) { u.holder.position.x = x0 + (h.x - x0) * k; u.holder.position.z = z0 + (h.z - z0) * k; }); }
  function relocate(u, h) { if (u.hex && u.hex.unit === u) u.hex.unit = null; u.hex = h; h.unit = u; if (u.bleed) u.bleedMoved = true; }
  // Hook: the first enemy along a straight line within 3 (his own units do not stop the chain; obstacles and anything else do).
  function hookTargets(o) {
    var out = [];
    DIRS.forEach(function (d) {
      for (var k = 1; k <= 3; k++) {
        var h = stepHex(o.hex, d, k); if (!h || h.kind !== 'tile' || h.block) break;
        var x = h.unit; if (!x || x.dead) continue;
        if (x.team === o.team) continue;
        if (sees(o.team, x) && !(x.smoked && k > 1)) out.push(x);
        break;
      }
    });
    return out;
  }
  function dashNext(o, t, n) {
    if (hdist(o.hex, t.hex) === 1) return { h: o.hex, path: [] };
    if (o.pinned) return null;
    var m = reach(o, n), best = null;
    m.forEach(function (p, h) { if (hdist(h, t.hex) !== 1) return; var path = pathTo(m, h, o.hex); if (!best || path.length < best.path.length) best = { h: h, path: path }; });
    return best;
  }
  // Gut and Reel: any enemy along a straight line within 3 of him; the chain passes over units, obstacles stop it.
  function reelTargets(o) {
    var out = [];
    DIRS.forEach(function (d) {
      for (var k = 1; k <= 3; k++) {
        var h = stepHex(o.hex, d, k); if (!h || h.kind !== 'tile' || h.block) break;
        var x = h.unit; if (x && !x.dead && x.team !== o.team && sees(o.team, x)) out.push(x);
      }
    });
    return out;
  }
  async function reelIn(o, t) {
    var d = dirFrom(o.hex, t.hex), k = hdist(o.hex, t.hex), line = [];
    for (var i = 1; i < k; i++) line.push(stepHex(o.hex, d, i));
    faceTo(o, t); anim(o, 'attack', true); await chainFx(o, t);
    var d1 = reduce(t, 1, true); damage(t, d1, o); hitBleed(o, t, d1); await wait(220);
    if (t.dead) { await die(t); if (t.gone) onKill(o, t); return; }
    if (k > 1) {
      var from0 = t.hex, slides = []; from0.unit = null; t.hex = null;
      for (var j = line.length - 1; j >= 0; j--) { var m = line[j].unit; if (!m || m.dead) continue; var to = j + 1 < line.length ? line[j + 1] : from0; line[j].unit = null; m.hex = to; to.unit = m; if (m.bleed) m.bleedMoved = true; log('reel moves ' + tag(m) + ' back'); slides.push(slideTo(m, to, 0.3)); }
      var land = line.length ? line[0] : stepHex(o.hex, d, 1); t.hex = land; land.unit = t; if (t.bleed) t.bleedMoved = true; log('reel pulls ' + tag(t)); anim(t, 'hit', true);
      slides.push(slideTo(t, land, 0.3)); await Promise.all(slides); if (!t.dead) faceDefault(t);
    }
    await wait(150); faceTo(o, t); anim(o, 'attack', true); await wait(200); slashFx(o, t);
    var d2 = reduce(t, 1, true); damage(t, d2, o); hitBleed(o, t, d2); await wait(400);
    if (t.dead) { await die(t); if (t.gone) onKill(o, t); }
  }
  function rdSpots(u) {
    var m = reach(u, 2), out = new Map();
    m.forEach(function (p, h) { if (foesOf(u.team).some(function (e) { return e.bleed > 0 && sees(u.team, e) && hdist(e.hex, h) === 1; })) out.set(h, p); });
    out.par = m.par; return out;
  }
  function fireHexes(team) { return hexes.filter(function (h) { return h.kind === 'tile' && !h.block && alive(team).some(function (a) { return real(a) && hdist(a.hex, h) <= 3; }); }); }
  function nearestOwn(team, h) { return alive(team).filter(real).sort(function (a, b) { return hdist(a.hex, h) - hdist(b.hex, h); })[0] || null; }
  // Sample: 1 damage, then one result at random, shown to both players.
  async function doSample(sd, t, src) {
    var unit = src && src.type !== 'post' ? src : null;
    ringFx(t.hex, ST_COL.poison, 0.3, 0.9, 0.5); if (unit) { faceTo(unit, t); anim(unit, 'attack', true); await wait(140); shot(unit, t); }
    damage(t, reduce(t, 1, true), unit, 'sample');
    var r = Math.floor(Math.random() * 3), word;
    if (r === 0) { word = 'SAMPLE · DRAW 1'; log('sample result: draw 1'); }
    else if (r === 1) { word = 'SAMPLE · +1 ENERGY'; sd.energy += 1; log('sample result: +1 energy'); }
    else { word = 'SAMPLE · POISON 1'; log('sample result: poison 1 on ' + tag(t)); if (!t.dead) { t.poison = (t.poison || 0) + 1; updateStatus(t); } }
    later(250, function () { pop(word, unit ? unit.hex : sd.postHex, (unit ? hTop(unit) : 2.0) + 0.5, 'word poison'); });
    if (r === 0) await draw(sd, 1);
    await wait(550); if (unit && !unit.dead) anim(unit, 'idle'); ui();
    if (t.dead) { await die(t); if (t.gone && unit) onKill(unit, t); }
  }
  // A choice between a few options (Breakthrough).
  function askChoice(title, opts) {
    return new Promise(function (res) {
      var box = $('choice'); box.querySelector('.ch').textContent = title; var row = box.querySelector('.cr'); row.innerHTML = '';
      opts.forEach(function (o) { var b = document.createElement('button'); b.type = 'button'; b.className = 'btn'; b.innerHTML = '<span>' + o[1] + '</span>'; b.addEventListener('click', function () { box.style.display = 'none'; log('CHOOSE ' + o[0]); res(o[0]); }); row.appendChild(b); });
      box.style.display = 'flex';
    });
  }
  // Push and Pull: a straight line along the hex direction closest to away from (or towards) a point, stopping at anything in the way.
  var DIRS = [[0, 2], [0, -2], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  function dirFrom(fromHex, toHex) {
    var vx = toHex.x - fromHex.x, vz = toHex.z - fromHex.z, best = null, bs = -1e9;
    DIRS.forEach(function (d) { var wx = d[1] * D / 2, wz = d[0] * ZR, s = (vx * wx + vz * wz) / (Math.hypot(wx, wz) || 1); if (s > bs) { bs = s; best = d; } });
    return best;
  }
  function stepHex(h, d, k) { return hexAt(h.r + d[0] * k, h.dx + d[1] * k); }
  function freeTile(h) { return !!h && h.kind === 'tile' && !h.block && !h.unit; }
  function linePath(t, d, n) {
    var path = [], bumped = false;
    for (var k = 1; k <= n; k++) {
      var h = stepHex(t.hex, d, k); if (!freeTile(h)) { bumped = true; break; }
      path.push(h); if (h.trap && h.trap.team !== t.team) break;
    }
    return { path: path, bumped: bumped };
  }
  // Pull: each step goes to a free hex closer to the puller (straightest first), so it uses its full reach wherever there is room.
  function pullPath(t, toHex, n) {
    var path = [], cur = t.hex;
    for (var k = 0; k < n; k++) {
      var dc = hdist(cur, toHex); if (dc <= 1) break;
      var opts = neighbours(cur).filter(function (h) { return freeTile(h) && hdist(h, toHex) < dc && path.indexOf(h) < 0; });
      if (!opts.length) break;
      opts.sort(function (a, b) { return Math.hypot(a.x - toHex.x, a.z - toHex.z) - Math.hypot(b.x - toHex.x, b.z - toHex.z); });
      cur = opts[0]; path.push(cur); if (cur.trap && cur.trap.team !== t.team) break;
    }
    return path;
  }
  async function pushUnit(t, srcHex, n, towards) {
    var d = towards ? dirFrom(t.hex, srcHex) : dirFrom(srcHex, t.hex), lp = linePath(t, d, n);
    if (lp.path.length) { log((towards ? 'pull ' : 'push ') + tag(t) + ' ' + lp.path.length); await moveUnit(t, lp.path[lp.path.length - 1], lp.path, 'hit', 0.1); }
    return lp;
  }
  // Hoverboard units glide over obstacles and past units, but must stop on a free hex. Enemy Tripwires are hidden, so paths ignore them (moving stops on one).
  function reach(u, steps) {
    var par = new Map(), q = [[u.hex, 0]], max = steps === undefined ? left(u) : steps; par.set(u.hex, null);
    while (q.length) {
      var cur = q.shift(); if (cur[1] >= max) continue;
      neighbours(cur[0]).forEach(function (n) { if (par.has(n) || n.kind !== 'tile' || (!(u.T.glide || u.jump) && (n.block || blocksMove(u, n.unit)))) return; par.set(n, cur[0]); q.push([n, cur[1] + 1]); });
    }
    var out = new Map(); par.forEach(function (p, h) { if (h !== u.hex && !h.block && !blocksMove(u, h.unit)) out.set(h, p); });
    out.par = par; return out;
  }
  // A hidden enemy does not show up in route planning: the mover only finds it by bumping into it.
  function blocksMove(u, x) { return !!x && x !== u && !(x.team !== u.team && x.T.unseen && !sees(u.team, x)); }
  function pathTo(map, hex, start) { var m = map.par || map, p = [], h = hex; while (h && h !== start) { p.unshift(h); h = m.get(h); } return p; }
  function spendMove(u, n) {
    u.lastSpend = n; if (n > 0) u.walked = true;
    var norm = Math.min(n, normalSteps(u)), extra = n - norm; u.lastDash = extra; if (extra > 0) u.dashLeft = Math.max(0, (u.dashLeft || 0) - extra);
    if (u.attacked) u.runLeft = Math.max(0, (u.runLeft || 0) - norm); else u.mvUsed = (u.mvUsed || 0) + norm; u.moved = true; u.run = (u.run || 0) + n;
  }
  async function moveUnit(u, hex, path, clip, stepTime) {
    // Bumping into a hidden enemy: stop on the hex before it and keep the unused movement.
    var spent = u.lastSpend; u.lastSpend = 0;
    for (var bi = 0; bi < path.length; bi++) {
      var bx = path[bi].unit; if (!bx || bx === u || bx.team === u.team || bx.dead) continue;
      if ((u.T.glide || u.jump) && bi < path.length - 1) continue;
      var keep = bi; while (keep > 0 && path[keep - 1].unit && path[keep - 1].unit !== u) keep--;
      var refund = path.length - keep; log('BUMP ' + tag(u) + ' into hidden ' + tag(bx));
      if (spent === path.length) { var rd = Math.min(refund, u.lastDash || 0), rn = refund - rd; u.dashLeft = (u.dashLeft || 0) + rd; if (u.attacked) u.runLeft = (u.runLeft || 0) + rn; else u.mvUsed = Math.max(0, (u.mvUsed || 0) - rn); u.run = Math.max(0, (u.run || 0) - refund); }
      path = path.slice(0, keep); hex = keep ? path[keep - 1] : u.hex; break;
    }
    if (!path.length) { pop('!', u.hex, hTop(u) + 0.3, 'word'); ui(); return u.hex; }
    for (var ti = 0; ti < path.length - 1; ti++) if (path[ti].trap && path[ti].trap.team !== u.team && !path[ti].unit) { path = path.slice(0, ti + 1); hex = path[ti]; break; }
    u.bleedPrev = u.bleedMoved; if (u.bleed) u.bleedMoved = true;
    log('move ' + tag(u) + ' -> ' + hexTag(hex)); lock(); u.hex.unit = null; u.hex = hex; hex.unit = u; anim(u, clip || 'run', clip === 'roll');
    var px = u.holder.position.x, pz = u.holder.position.z;
    for (var i = 0; i < path.length; i++) {
      var h = path[i], sx = px, sz = pz; face(u, h.x - sx, h.z - sz);
      await tween(stepTime || 0.22, function (k) { u.holder.position.x = sx + (h.x - sx) * k; u.holder.position.z = sz + (h.z - sz) * k; });
      px = h.x; pz = h.z;
      if (!h.unit || h === hex) {
        var w = watcher(u, h);
        if (w) {
          var was = hex; hex.unit = null; u.hex = h; h.unit = u;
          await overwatchShot(w, u);
          if (u.dead || u.gone || u.hex !== h) { anim(u, 'idle'); if (!u.dead) { u.holder.position.set(u.hex.x, 0, u.hex.z); faceDefault(u); } unlock(); return u.hex; }
          h.unit = null; u.hex = was; was.unit = u; anim(u, clip || 'run', clip === 'roll');
        }
      }
    }
    u.holder.position.set(hex.x, 0, hex.z); anim(u, 'idle'); faceDefault(u);
    if (hex.trap && hex.trap.team !== u.team) await springTrap(u, hex);
    unlock(); return hex;
  }
  // Overwatch (Sharpshooter): while it has not moved since its own turn began, it shoots the first enemy that comes within its range each turn (either side's), by any movement (walking, push, pull, throw).
  function watcher(u, h) {
    if (u.type === 'post') return null;
    return alive(other(u.team)).filter(function (s) { return s.T.overwatch && !s.dead && !s.walked && !s.owUsed && hdist(s.hex, h) <= s.T.range && sees(s.team, u, h); })
      .sort(function (a, b) { return hdist(a.hex, h) - hdist(b.hex, h); })[0] || null;
  }
  async function overwatchShot(s, t) {
    s.owUsed = true; undo = null; faceTo(s, t); anim(s, 'attack', true); await wait(s.T.anims ? 140 : 70);
    var dmg = calcAttack(s, t, s.hex, true); log('OVERWATCH ' + tag(s) + ' -> ' + tag(t));
    shot(s, t, false); pop('OVERWATCH', s.hex, hTop(s) + 0.45, 'word'); damage(t, dmg, s);
    await wait(430); if (!s.dead) anim(s, 'idle');
    if (t.dead) { await die(t); if (t.gone) onKill(s, t); }
  }
  // Tripwire: the first enemy to enter takes 2 and is Pinned (through its next turn if it walked in on its own turn).
  var traps = [], bombs = [];
  function clearTrap(h) { if (!h.trap) return; scene.remove(h.trap.mesh); traps.splice(traps.indexOf(h.trap), 1); h.trap = null; }
  // Any unit that arrives on an enemy Tripwire, by moving or by being placed there, sets it off.
  async function trapCheck(list) { for (var i = 0; i < list.length; i++) { var x = list[i]; if (x && !x.dead && !x.gone && x.hex && x.hex.trap && x.hex.trap.team !== x.team) await springTrap(x, x.hex); } }
  async function springTrap(u, h) {
    clearTrap(h); log('TRIPWIRE ' + tag(u)); ringFx(h, BONE, 0.3, 1.6, 0.4); pop('TRIPWIRE', h, hTop(u) + 0.4, 'word');
    damage(u, reduce(u, 2, true), null, 'tripwire');
    if (!u.dead) { u.pinned = true; if (phase === u.team) u.pinHold = true; updateStatus(u); }
    await wait(420); if (u.dead) await die(u);
  }
  function teamCol(team) { return team === 'you' ? VERD : BRASS; }
  function addTrap(h, team) {
    var g = new THREE.Group(), m = new THREE.MeshBasicMaterial({ color: teamCol(team) }), ink = new THREE.MeshBasicMaterial({ color: INK });
    var wire = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.03, 0.03), m); wire.position.y = 0.16; g.add(wire);
    [-0.55, 0.55].forEach(function (x) { var p = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.3, 0.07), ink); p.position.set(x, 0.15, 0); g.add(p); });
    g.rotation.y = 0.5; g.position.set(h.x, 0, h.z); g.visible = team === 'you'; scene.add(g); h.trap = { team: team, mesh: g }; traps.push(h.trap);
  }
  function addBomb(h, team) {
    var g = new THREE.Group(), body = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 0.16, 10), new THREE.MeshBasicMaterial({ color: 0x15191b }));
    body.position.y = 0.08; g.add(body);
    var light = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), new THREE.MeshBasicMaterial({ color: 0xF09A4A })); light.position.y = 0.19; g.add(light);
    g.position.set(h.x, 0, h.z); g.visible = team === 'you'; scene.add(g); var b = { team: team, hex: h, mesh: g, light: light }; h.bomb = b; bombs.push(b); return b;
  }
  // A charge going off: 2 damage to every unit on it or next to it. Its Detonator leaves the hand.
  async function explodeBomb(b) {
    if (bombs.indexOf(b) < 0) return;
    var hitB = units.filter(function (o) { return !o.dead && o.type !== 'post' && hdist(o.hex, b.hex) <= 1; });
    scene.remove(b.mesh); bombs.splice(bombs.indexOf(b), 1); b.hex.bomb = null; log('CHARGE explodes at ' + hexTag(b.hex));
    var sd = S[b.team]; if (sd) { sd.hand = sd.hand.filter(function (c) { return c.bomb !== b; }); if (sd === P) syncHand(); else ui(); }
    ringFx(b.hex, 0xFFE7A8, 0.5, 4.0, 0.5); ringFx(b.hex, ST_COL.burn, 0.3, 3.0, 0.6); if (!calm) shake = 0.3;
    hitB.forEach(function (o) { damage(o, reduce(o, 2, true), null, 'charge'); });
    await wait(500); for (var cj = 0; cj < hitB.length; cj++) if (hitB[cj].dead) await die(hitB[cj]);
  }

  // ---------- cards ----------
  var HEXP = '18,1 34.5,10.5 34.5,29.5 18,39 1.5,29.5 1.5,10.5';
  function ico(d, size) { return '<svg aria-hidden="true" width="' + (size || 16) + '" height="' + (size || 16) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + d + '</svg>'; }
  var ICON = {
    bleed: '<path d="M6 4l3 16M11.5 3l2 17M17 4l1 15"></path>',
    unit: '<circle cx="12" cy="7" r="3.5"></circle><path d="M5 21c0-4 3-7 7-7s7 3 7 7"></path>',
    hero: '<path d="M12 2l2.6 6.2 6.4.5-4.9 4.2 1.5 6.4L12 16l-5.6 3.3 1.5-6.4L3 8.7l6.4-.5z"></path>',
    skill: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"></path>',
    weapon: '<circle cx="12" cy="12" r="5"></circle><path d="M12 2v5M12 17v5M2 12h5M17 12h5"></path>',
    wait: '<path d="M6 2h12M6 22h12M7 2c0 6 10 6 10 10S7 16 7 22M17 2c0 6-10 6-10 10s10 4 10 10"></path>',
    atk: '<g color="#B8923C"><path d="M14.5 17.5L3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M19 21l2-2"></path></g>',
    hp: '<g color="#C9584E" fill="currentColor"><path d="M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.8 0-3 .5-4.5 2-1.5-1.5-2.7-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7z"></path></g>',
    move: '<g color="#6FCF8E" fill="currentColor"><path d="M7 4h5v8l6.5 2.6A3 3 0 0 1 20.5 17.4V20H4.5V4.5z"></path></g>',
    range: '<g color="#8FBFD0"><circle cx="12" cy="12" r="7"></circle><path d="M12 2v6M12 16v6M2 12h6M16 12h6"></path></g>',
    poison: '<path d="M12 3c3 4.5 6 7.6 6 11a6 6 0 0 1-12 0c0-3.4 3-6.5 6-11z"></path>',
    blind: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"></path><path d="M4 20L20 4"></path>',
    unseen: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"></path><circle cx="12" cy="12" r="2.5"></circle>',
    veiled: '<path d="M3 9c3-2 6-2 9 0s6 2 9 0M3 15c3-2 6-2 9 0s6 2 9 0"></path>',
    mirage: '<circle cx="8" cy="7" r="3"></circle><path d="M2 20c0-4 2.5-6.5 6-6.5s6 2.5 6 6.5"></path><circle cx="16" cy="7" r="3" stroke-dasharray="2 2"></circle><path d="M14 13.6c4 .3 8 2.6 8 6.4" stroke-dasharray="2 2"></path>',
    pinned: '<path d="M12 2v8M8 6l4 4 4-4M5 14h14M12 14v8"></path>',
    braced: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"></path><path d="M8 12h8"></path>',
    burn: '<path d="M12 2c1 4 5 6 5 11a5 5 0 0 1-10 0c0-2 1-3.5 2-4.5 0 2 1 3 2 3 0-3-1-6 1-9.5z"></path>',
    momentum: '<path d="M3 12h9M8 7l5 5-5 5M13 7l5 5-5 5"></path>',
    gang: '<circle cx="8" cy="8" r="3"></circle><circle cx="16" cy="8" r="3"></circle><path d="M2 20c0-3.5 2.5-6 6-6s6 2.5 6 6M10 20c0-3.5 2.5-6 6-6s6 2.5 6 6"></path>',
    rage: '<path d="M12 2l2 6 6-2-3 5 5 3-6 1 1 6-5-4-5 4 1-6-6-1 5-3-3-5 6 2z"></path>',
    push: '<circle cx="5" cy="12" r="2.5"></circle><path d="M10 12h11M17 8l4 4-4 4"></path>',
    pull: '<circle cx="19" cy="12" r="2.5"></circle><path d="M3 12h11M10 8l4 4-4 4"></path>'
  };
  // Status keywords in card text get their own colour, an underline and an icon, like Legends of Runeterra.
  // Every keyword has one fixed meaning: [word, definition, colour class, icon]. Card text marks them {like_this}.
  var KW = {
    bleed: ['Bleed', 'Bleed X: at the end of its turn, it takes X damage if it moved or was moved while Bleeding. Then Bleed is removed. Restoring health removes Bleed.', 'bleed', 'bleed'],
    claws: ['Claws', 'Each hit of this unit’s attacks applies {bleed} 1.', 'bleed', 'bleed'],
    poison: ['Poison', 'Poison X: at the start of its turn, it takes 1 damage. Then Poison drops by 1.', 'poison', 'poison'],
    blinded: ['Blinded', 'Range is 1 on its next turn.', 'blinded', 'blind'],
    pinned: ['Pinned', 'Cannot move on its next turn.', 'pinned', 'pinned'],
    braced: ['Braced', 'Takes 1 less damage from every hit until its next turn.', 'braced', 'braced'],
    unseen: ['Unseen', 'Invisible to enemies. They can see it only while one of their units is next to it, or one of their Scout Drones is within 2 hexes of it. Attacks and effects that pick a target need to see it; effects that hit an area hit it anyway. When it attacks and does not kill, enemies can see it until the start of your next turn. A unit that tries to move onto it stops next to it and keeps its unused {speed}.', 'unseen', 'unseen'],
    mirage: ['Mirage', 'A unit that copies Silence. Any hit destroys it, and that does not count as a kill or a death. It cannot be healed. It moves like her, cannot attack and is {unseen}. Enemies see it as Silence.', 'mirage', 'mirage'],
    momentum: ['Momentum', 'Deals 1 more damage to units (not posts) for every 3 hexes it has moved this turn since its last attack.', 'momentum', 'momentum'],
    gangup: ['Gang Up', 'Deals 1 more damage to an enemy that another of your units is next to.', 'gangup', 'gang'],
    enraged: ['Enraged', 'Once damaged, deals 1 more damage for the rest of the game.', 'enraged', 'rage'],
    burn: ['Burn', 'At the start of its turn it takes 1 damage and spreads Burn to every unit next to it, friend or foe. Then its own Burn goes out, and it cannot catch Burn again that turn.', 'burn', 'burn'],
    push: ['Push', 'Moves a unit in a straight line away, stopping at obstacles and units.', 'push', 'push'],
    pull: ['Pull', 'Moves a unit hex by hex towards the source, stepping round obstacles and units where there is room.', 'pull', 'pull'],
    speed: ['Speed', 'How many hexes a unit can move each turn. Once it has used all its attacks this turn, it cannot use Speed.', 'momentum', 'momentum'],
    refresh: ['Refresh', 'Refresh N: the unit gets back N attacks it has already used this turn. An attack not yet used is not refreshed.', 'momentum', 'momentum'],
    dash: ['Dash', 'Dash N: the unit moves up to N hexes now. It can Dash even after attacking, and it does not use up its {speed}. A {pinned} unit cannot Dash.', 'momentum', 'momentum'],
    swing: ['Swing', 'Swing N: the unit moves up to N hexes around the thing it hooked, staying the same distance from it. It can Swing even after attacking.', 'momentum', 'momentum'],
    gear: ['Gear', 'Attach to one of your units. It stays until that unit leaves the board. A unit cannot carry two of the same gear.', 'braced', 'braced'],
    smoked: ['Smoked', 'Until your next turn, it cannot be attacked from more than 1 hex away, and enemy units cannot target it with skills from more than 1 hex away.', 'blinded', 'blind'],
    marked: ['Marked', 'Marked N: takes N more damage from every hit until the end of the next turn of the side that marked it.', 'enraged', 'rage'],
    deluded: ['Deluded', 'On its next turn it can only attack the nearest unit, friend or foe.', 'blinded', 'blind'],
    overwatch: ['Overwatch', 'While it has not moved this turn or on your last turn, it shoots the first enemy that moves within its range, the moment that enemy steps in. Once per turn.', 'braced', 'blind']
  };
  function kwHtml(text) {
    return text.replace(/\{(\w+)\}/g, function (m, k) { var w = KW[k]; return '<span class="kw ' + w[2] + '">' + ico(ICON[w[3]], 12) + w[0] + '</span>'; });
  }
  // Keywords used in a text, plus any used inside their definitions, in order of first use.
  function kwList(text) {
    var out = [], q = [text];
    while (q.length) { q.shift().replace(/\{(\w+)\}/g, function (m, k) { if (out.indexOf(k) < 0) { out.push(k); q.push(KW[k][1]); } }); }
    return out;
  }
  function kwBox(text) { return kwList(text).map(function (k) { return '<div class="zkw">' + kwHtml('{' + k + '}') + ' ' + kwHtml(KW[k][1]) + '</div>'; }).join(''); }
  function plain(text) { return text.replace(/\{(\w+)\}/g, function (m, k) { return KW[k][0]; }); }
  var CARD = {
    sentinel: { name: 'Sentinel', cost: 5, kind: 'hero', unit: 'sentinel', type: 'HERO · MERCENARY', text: 'Ranged. <b>Presence:</b> while Sentinel is next to one of your units, he and each unit next to him take 1 less damage from their first hit each turn. Brings Aimed Shot and Rally.' },
    recruit: { name: 'Recruit', cost: 1, kind: 'unit', unit: 'recruit', type: 'UNIT · MERCENARY', text: 'Melee. Cheap muscle.' },
    hiredgun: { name: 'Hired Gun', cost: 1, kind: 'unit', unit: 'hiredgun', type: 'UNIT · MERCENARY', text: 'Ranged. Fast, but falls to a single hit.' },
    operator: { name: 'Operator', cost: 2, kind: 'unit', unit: 'operator', type: 'UNIT · MERCENARY', text: 'Ranged. Brings Suppress.' },
    breacher: { name: 'Pointman', cost: 3, kind: 'unit', unit: 'breacher', type: 'UNIT · MERCENARY', text: 'Melee. Built to take hits. Brings Take Point.' },
    medic: { name: 'Medic', cost: 3, kind: 'unit', unit: 'medic', type: 'UNIT · MERCENARY', text: 'Ranged. At the start of your turn, restores 1 health to each of your units next to it. Brings Field Dressing.' },
    demo: { name: 'Demolitionist', cost: 4, kind: 'unit', unit: 'demo', type: 'UNIT · MERCENARY', text: 'Ranged. Each shot also hits every enemy next to the target for 1. Brings Frag.' },
    veteran: { name: 'Veteran', cost: 6, kind: 'unit', unit: 'veteran', type: 'UNIT · ELITE', text: 'Ranged. Deals 1 more damage for every unit he has killed. Brings Old Tricks.' },
    sharpshooter: { name: 'Sharpshooter', cost: 5, kind: 'unit', unit: 'sharpshooter', type: 'UNIT · MERCENARY', text: 'Ranged, long reach. Cannot attack on the turn it is deployed, or after it moves. {overwatch}.' },
    predator: { name: 'Predator', cost: 4, kind: 'hero', unit: 'predator', type: 'HERO · MERCENARY', text: 'Ranged. <b>Hit and Run:</b> after she attacks, she can {dash} 1. Brings Double Tap and Gas Grenade.' },
    silence: { name: 'Silence', cost: 2, kind: 'hero', unit: 'silence', type: 'HERO · MERCENARY', text: 'Melee. {unseen}. When deployed, also deploy a {mirage} in your deployment zone. When Silence kills a unit, summon a {mirage} on an empty hex within 2 hexes of her; she may swap places with it. When she dies, her Mirages are destroyed. Brings Mirage and Blind.' },
    resupply: { name: 'Resupply', cost: 2, kind: 'skill', art: 'post', type: 'SKILL · BASE', foot: 'FROM YOUR POST', text: 'Draw 2 cards.', hint: 'RESUPPLY · TAP YOUR POST TO DRAW 2' },
    patch: { name: 'Patch Up', cost: 1, kind: 'skill', art: 'post', type: 'SKILL · BASE', foot: 'FROM YOUR POST', text: 'Restore 2 health to one of your units within 6 hexes of your post, or 1 to your post.', hint: 'PATCH UP · TAP A WOUNDED UNIT' },
    covering: { name: 'Turret Burst', cost: 1, kind: 'skill', art: 'post', type: 'SKILL · BASE', foot: 'FROM YOUR POST', text: 'Your post shoots an enemy within 5 hexes of it for 2 damage.', hint: 'TURRET BURST · TAP AN ENEMY WITHIN 5 OF YOUR POST' },
    barrage: { name: 'Barrage', cost: 3, kind: 'skill', art: 'post', type: 'SKILL · BASE', foot: 'FROM YOUR POST', text: 'Your post deals 1 damage to every enemy within 3 hexes of it.', hint: 'BARRAGE · TAP YOUR POST' },
    reinforce: { name: 'Reinforcements', cost: 4, kind: 'skill', art: 'recruit', type: 'SKILL · BASE', foot: 'FROM YOUR POST', text: 'Deploy 2 Recruits on empty hexes next to your post.', hint: 'REINFORCEMENTS · TAP YOUR POST' },
    march: { name: 'Forced March', cost: 2, kind: 'skill', art: 'post', type: 'SKILL · BASE', foot: 'FROM YOUR POST', text: 'Each of your units can {dash} 1 at any point this turn.', hint: 'FORCED MARCH · TAP YOUR POST' },
    contract: { name: 'Contract', cost: 2, kind: 'skill', art: 'post', type: 'SKILL · CONTRACT', foot: 'FROM YOUR POST', text: 'Mark an enemy unit. When it dies, gain 1 energy and draw a card.', hint: 'CONTRACT · TAP AN ENEMY UNIT' },
    suppress: { name: 'Suppress', cost: 0, kind: 'skill', art: 'operator', type: 'SKILL · OPERATOR', foot: 'FROM ITS OPERATOR', text: 'Its Operator applies {pinned} to an enemy within 3 hexes.', hint: 'SUPPRESS · TAP AN ENEMY TO PIN IT' },
    brace: { name: 'Take Point', cost: 1, kind: 'skill', art: 'breacher', type: 'SKILL · POINTMAN', foot: 'FROM ITS POINTMAN', hexTarget: true, text: 'Its Pointman can {dash} 1, then becomes {braced}.', hint: 'TAKE POINT · TAP ITS POINTMAN OR A HEX NEXT TO IT' },
    dressing: { name: 'Field Dressing', cost: 1, kind: 'skill', art: 'medic', type: 'SKILL · MEDIC', foot: 'FROM ITS MEDIC', text: 'Its Medic restores 2 health to one of your units next to it.', hint: 'FIELD DRESSING · TAP A WOUNDED UNIT NEXT TO IT' },
    frag: { name: 'Frag', cost: 2, kind: 'skill', art: 'demo', type: 'SKILL · DEMOLITIONIST', foot: 'FROM ITS DEMOLITIONIST', text: 'Its Demolitionist throws a grenade at a hex within 3 hexes. An enemy on that hex takes 2 damage and every enemy next to it takes 1.', hexTarget: true, hint: 'FRAG · TAP A HEX WITHIN 3' },
    oldtricks: { name: 'Old Tricks', cost: 2, kind: 'skill', art: 'veteran', type: 'SKILL · VETERAN', foot: 'FROM ITS VETERAN', text: 'Its Veteran attacks an enemy in range, then restores 2 of his own health.', hint: 'OLD TRICKS · TAP AN ENEMY IN RANGE' },
    aimed: { name: 'Aimed Shot', cost: 1, kind: 'skill', art: 'sentinel', type: 'SKILL · SENTINEL', foot: 'FROM SENTINEL', text: 'Sentinel’s next attack this turn deals 1 more damage.', hint: 'AIMED SHOT · TAP SENTINEL' },
    rally: { name: 'Rally', cost: 2, kind: 'skill', art: 'sentinel', type: 'SKILL · SENTINEL', foot: 'FROM SENTINEL', text: 'Your units next to Sentinel deal 1 more damage this turn.', hint: 'RALLY · TAP SENTINEL' },
    charge: { name: 'Lead the Charge', cost: 5, kind: 'skill', art: 'sentinel', type: 'SKILL · LEADER', foot: 'FROM SENTINEL', text: 'Each of your units gets {refresh} 1.', hint: 'LEAD THE CHARGE · TAP SENTINEL' },
    doubletap: { name: 'Double Tap', cost: 1, kind: 'skill', art: 'predator', type: 'SKILL · PREDATOR', foot: 'FROM PREDATOR', text: 'Predator gets {refresh} 1.', hint: 'DOUBLE TAP · TAP PREDATOR' },
    gas: { name: 'Gas Grenade', cost: 2, kind: 'skill', art: 'predator', type: 'SKILL · PREDATOR', foot: 'FROM PREDATOR', text: 'Predator throws gas at a hex within 2 hexes. Every enemy on that hex or next to it takes 1 damage and gets {poison} 2.', hexTarget: true, hint: 'GAS GRENADE · TAP A HEX WITHIN 2' },
    mirage: { name: 'Mirage', cost: 1, kind: 'skill', art: 'silence', type: 'SKILL · SILENCE', foot: 'FROM SILENCE', hexTarget: true, text: 'Summon a {mirage} on an empty hex within 2 hexes of Silence. She may swap places with it.', hint: 'MIRAGE · TAP AN EMPTY HEX' },
    blind: { name: 'Blind', cost: 1, kind: 'skill', art: 'silence', type: 'SKILL · SILENCE', foot: 'FROM SILENCE', text: 'Apply {blinded} to an enemy within 2 hexes of Silence.', hint: 'BLIND · TAP AN ENEMY WITHIN 2' },
    markt: { name: 'Mark Target', cost: 1, kind: 'skill', art: 'predator', type: 'SKILL · LEADER', foot: 'FROM PREDATOR', text: 'An enemy unit within 3 hexes of Predator becomes {marked} 1. If it dies while Marked, return Mark Target to your hand.', hint: 'MARK TARGET · TAP AN ENEMY WITHIN 3' },
    delusion: { name: 'Mass Delusion', cost: 3, kind: 'skill', art: 'silence', type: 'SKILL · LEADER', foot: 'FROM SILENCE', text: 'Every enemy unit within 2 hexes of Silence gets {blinded} and {deluded}.', hint: 'MASS DELUSION · TAP SILENCE' },
    // ---------- Skarrian Gangs ----------
    ivan: { name: 'Ivan', cost: 5, kind: 'hero', unit: 'ivan', type: 'HERO · GANGS', faction: 'SKARRIAN GANGS', text: 'Melee. <b>Drive-By:</b> can attack partway through a move and use the rest of his {speed} after it; glides over obstacles and past units. {momentum}. Brings Burnout and Cut Through.' },
    celine: { name: 'Celine', cost: 6, kind: 'hero', unit: 'celine', type: 'HERO · GANGS', faction: 'SKARRIAN GANGS', text: 'Melee. {momentum}. <b>Kill Streak:</b> when she kills a unit she becomes {braced} and can {dash} up to her {speed}; the first time each turn she may also attack again. Brings Boosters and Spin Kick.' },
    hayato: { name: 'Hayato', cost: 4, kind: 'hero', unit: 'hayato', type: 'HERO · GANGS', faction: 'SKARRIAN GANGS', text: 'Melee. {gangup}. <b>Gravity Well:</b> an enemy that starts its turn next to him is {pinned}. Brings Pull and Repulse.' },
    spike: { name: 'Spike', cost: 3, kind: 'hero', unit: 'spike', type: 'HERO · GANGS', faction: 'SKARRIAN GANGS', text: 'Ranged. <b>Firestarter:</b> his attacks apply {burn}. Brings Molotov and Charge.' },
    moxie: { name: 'Moxie', cost: 1, kind: 'hero', unit: 'moxie', type: 'HERO · GANGS', faction: 'SKARRIAN GANGS', text: 'Does not attack. <b>Little Sister:</b> when she dies, your units deal 1 more damage on your next turn. Brings Lucky Find and Tune-Up.' },
    punk: { name: 'Punk', cost: 1, kind: 'unit', unit: 'punk', type: 'UNIT · GANGS', faction: 'SKARRIAN GANGS', text: 'Melee. {gangup}.' },
    lookout: { name: 'Lookout', cost: 1, kind: 'unit', unit: 'lookout', type: 'UNIT · GANGS', faction: 'SKARRIAN GANGS', text: 'Ranged. Fast, but falls to a single hit.' },
    bruiser: { name: 'Bruiser', cost: 2, kind: 'unit', unit: 'bruiser', type: 'UNIT · GANGS', faction: 'SKARRIAN GANGS', text: 'Melee. {gangup}. Brings Shove.' },
    slinger: { name: 'Slinger', cost: 2, kind: 'unit', unit: 'slinger', type: 'UNIT · GANGS', faction: 'SKARRIAN GANGS', text: 'Ranged. Brings Potshot.' },
    rider: { name: 'Rider', cost: 3, kind: 'unit', unit: 'rider', type: 'UNIT · GANGS', faction: 'SKARRIAN GANGS', text: 'Melee. Rides a board. {momentum}. Brings Nitro.' },
    skbrawler: { name: 'Skarrian Brawler', cost: 4, kind: 'unit', unit: 'skbrawler', type: 'UNIT · SKARRIAN', faction: 'SKARRIAN GANGS', text: 'Melee. {claws}. Brings Rake.' },
    skwrecker: { name: 'Skarrian Wrecker', cost: 5, kind: 'unit', unit: 'skwrecker', type: 'UNIT · SKARRIAN', faction: 'SKARRIAN GANGS', text: 'Melee. {claws}. {enraged}. Brings Throw.' },
    shakedown: { name: 'Shakedown', cost: 1, kind: 'skill', art: 'post', type: 'SKILL · BASE', faction: 'SKARRIAN GANGS', foot: 'FROM YOUR POST', text: 'Your enemy has 1 less energy on their next turn. You have 1 more on yours.', hint: 'SHAKEDOWN · TAP YOUR POST' },
    bloodties: { name: 'Blood Ties', cost: 1, kind: 'skill', art: 'post', type: 'SKILL · BASE', faction: 'SKARRIAN GANGS', foot: 'FROM YOUR POST', text: 'Draw a random one of Ivan, Celine and Moxie still in your deck. If none are left, draw 1 card.', hint: 'BLOOD TIES · TAP YOUR POST' },
    tripwire: { name: 'Tripwire', cost: 1, kind: 'skill', art: 'post', type: 'SKILL · BASE', faction: 'SKARRIAN GANGS', foot: 'FROM YOUR CREW', hexTarget: true, text: 'Set a hidden trap on an empty hex next to one of your units. The first enemy unit to move onto it or be placed on it takes 2 damage and is {pinned}.', hint: 'TRIPWIRE · TAP AN EMPTY HEX NEXT TO YOUR UNIT' },
    detonate: { name: 'Detonator', cost: 1, kind: 'skill', art: 'spike', type: 'SKILL · SPIKE', faction: 'SKARRIAN GANGS', foot: 'FROM YOUR CHARGE', hexTarget: true, text: 'Your Charge explodes now.', hint: 'DETONATOR · TAP YOUR CHARGE' },
    stitchup: { name: 'Stitch Up', cost: 1, kind: 'skill', art: 'post', type: 'SKILL · BASE', faction: 'SKARRIAN GANGS', foot: 'FROM YOUR POST', text: 'Restore 2 health to one of your units within 6 hexes of your post.', hint: 'STITCH UP · TAP A WOUNDED UNIT' },
    rumble: { name: 'Rumble', cost: 1, kind: 'skill', art: 'post', type: 'SKILL · BASE', faction: 'SKARRIAN GANGS', foot: 'FROM YOUR POST', text: 'This turn {gangup} gives 2 more damage instead of 1.', hint: 'RUMBLE · TAP YOUR POST' },
    payday: { name: 'Payday', cost: 2, kind: 'skill', art: 'post', type: 'SKILL · BASE', faction: 'SKARRIAN GANGS', foot: 'FROM YOUR POST', text: 'Draw 2 cards.', hint: 'PAYDAY · TAP YOUR POST TO DRAW 2' },
    ambush: { name: 'Ambush', cost: 3, kind: 'skill', art: 'punk', type: 'SKILL · BASE', faction: 'SKARRIAN GANGS', foot: 'FROM YOUR POST', text: 'Deploy 2 Punks next to an enemy unit within 4 hexes of your post.', hint: 'AMBUSH · TAP AN ENEMY WITHIN 4 OF YOUR POST' },
    burnout: { name: 'Burnout', cost: 1, kind: 'skill', art: 'ivan', type: 'SKILL · IVAN', faction: 'SKARRIAN GANGS', foot: 'FROM IVAN', text: 'Ivan gets +2 {speed} this turn.', hint: 'BURNOUT · TAP IVAN' },
    cutthrough: { name: 'Cut Through', cost: 2, kind: 'skill', art: 'ivan', type: 'SKILL · IVAN', faction: 'SKARRIAN GANGS', foot: 'FROM IVAN', hexTarget: true, text: 'Ivan can {dash} 3 in a straight line, over anything in the way, dealing 1 damage to every enemy unit he passes. Counts for {momentum}.', hint: 'CUT THROUGH · TAP A HEX IN A STRAIGHT LINE' },
    rideordie: { name: 'Ride or Die', cost: 4, kind: 'skill', art: 'ivan', type: 'SKILL · LEADER', faction: 'SKARRIAN GANGS', foot: 'FROM IVAN', text: 'This turn your units get +1 {speed} and deal 1 more damage. Until your next turn they take 1 more damage.', hint: 'RIDE OR DIE · TAP IVAN' },
    nobrakes: { name: 'No Brakes', cost: 4, kind: 'skill', art: 'celine', type: 'SKILL · LEADER', faction: 'SKARRIAN GANGS', foot: 'FROM CELINE', text: 'This turn, the first time each of your units kills a unit, it can {dash} up to its {speed}.', hint: 'NO BRAKES · TAP CELINE' },
    singularity: { name: 'Singularity', cost: 4, kind: 'skill', art: 'hayato', type: 'SKILL · LEADER', faction: 'SKARRIAN GANGS', foot: 'FROM HAYATO', text: '{pull} every enemy unit within 3 hexes of Hayato up to 2 hexes towards him. Then each of them is {pinned}.', hint: 'SINGULARITY · TAP HAYATO' },
    burndown: { name: 'Burn It Down', cost: 4, kind: 'skill', art: 'spike', type: 'SKILL · LEADER', faction: 'SKARRIAN GANGS', foot: 'FROM SPIKE', text: 'Every enemy unit with {burn} takes 2 damage and spreads Burn to every unit next to it.', hint: 'BURN IT DOWN · TAP SPIKE' },
    pitstop: { name: 'Pit Stop', cost: 3, kind: 'skill', art: 'moxie', type: 'SKILL · LEADER', faction: 'SKARRIAN GANGS', foot: 'FROM MOXIE', text: 'Your units within 2 hexes of Moxie restore 2 health and get +1 {speed} this turn.', hint: 'PIT STOP · TAP MOXIE' },
    boosters: { name: 'Boosters', cost: 1, kind: 'skill', art: 'celine', type: 'SKILL · CELINE', faction: 'SKARRIAN GANGS', foot: 'FROM CELINE', hexTarget: true, text: 'Celine can {dash} 3 in a straight line. Counts for {momentum}.', hint: 'BOOSTERS · TAP A HEX IN A STRAIGHT LINE' },
    spinkick: { name: 'Spin Kick', cost: 1, kind: 'skill', art: 'celine', type: 'SKILL · CELINE', faction: 'SKARRIAN GANGS', foot: 'FROM CELINE', text: 'Celine deals 1 damage plus her {momentum} damage to every enemy next to her. This uses up her Momentum.', hint: 'SPIN KICK · TAP CELINE' },
    pull: { name: 'Pull', cost: 1, kind: 'skill', art: 'hayato', type: 'SKILL · HAYATO', faction: 'SKARRIAN GANGS', foot: 'FROM HAYATO', text: '{pull} an enemy within 3 hexes of Hayato up to 2 hexes towards him.', hint: 'PULL · TAP AN ENEMY WITHIN 3' },
    repulse: { name: 'Repulse', cost: 2, kind: 'skill', art: 'hayato', type: 'SKILL · HAYATO', faction: 'SKARRIAN GANGS', foot: 'FROM HAYATO', text: '{push} every enemy next to Hayato 2 hexes. Any that hits an obstacle, a unit or the board edge takes 1 damage.', hint: 'REPULSE · TAP HAYATO' },
    molotov: { name: 'Molotov', cost: 1, kind: 'skill', art: 'spike', type: 'SKILL · SPIKE', faction: 'SKARRIAN GANGS', foot: 'FROM SPIKE', text: 'Spike throws a bottle at a hex within 3 hexes. Every unit on that hex or next to it gets {burn}.', hexTarget: true, hint: 'MOLOTOV · TAP A HEX WITHIN 3' },
    bomb: { name: 'Charge', cost: 2, kind: 'skill', art: 'spike', type: 'SKILL · SPIKE', faction: 'SKARRIAN GANGS', foot: 'FROM SPIKE', hexTarget: true, text: 'Spike places a hidden charge on an empty hex within 2. At the start of your next turn it explodes for 2 damage to every unit on it or next to it. Gives you a Detonator.', hint: 'CHARGE · TAP AN EMPTY HEX WITHIN 2' },
    luckyfind: { name: 'Lucky Find', cost: 1, kind: 'skill', art: 'moxie', type: 'SKILL · MOXIE', faction: 'SKARRIAN GANGS', foot: 'FROM MOXIE', text: 'Draw 2 cards.', hint: 'LUCKY FIND · TAP MOXIE' },
    tuneup: { name: 'Tune-Up', cost: 1, kind: 'skill', art: 'moxie', type: 'SKILL · MOXIE', faction: 'SKARRIAN GANGS', foot: 'FROM MOXIE', text: 'One of your units within 2 hexes of Moxie gets +2 {speed} this turn and becomes {braced}.', hint: 'TUNE-UP · TAP ONE OF YOUR UNITS WITHIN 2' },
    shove: { name: 'Shove', cost: 1, kind: 'skill', art: 'bruiser', type: 'SKILL · BRUISER', faction: 'SKARRIAN GANGS', foot: 'FROM ITS BRUISER', text: '{push} an enemy next to its Bruiser 2 hexes.', hint: 'SHOVE · TAP AN ENEMY NEXT TO IT' },
    potshot: { name: 'Potshot', cost: 1, kind: 'skill', art: 'slinger', type: 'SKILL · SLINGER', faction: 'SKARRIAN GANGS', foot: 'FROM ITS SLINGER', text: 'Its Slinger deals 1 damage to an enemy within 3 hexes.', hint: 'POTSHOT · TAP AN ENEMY WITHIN 3' },
    nitro: { name: 'Nitro', cost: 1, kind: 'skill', art: 'rider', type: 'SKILL · RIDER', faction: 'SKARRIAN GANGS', foot: 'FROM ITS RIDER', text: 'Its Rider gets +2 {speed} this turn.', hint: 'NITRO · TAP ITS RIDER' },
    rend: { name: 'Rake', cost: 1, kind: 'skill', art: 'skbrawler', type: 'SKILL · BRAWLER', faction: 'SKARRIAN GANGS', foot: 'FROM ITS BRAWLER', text: 'Its Brawler’s next attack this turn deals 1 more damage and {push}es the target 1 hex.', hint: 'RAKE · TAP ITS BRAWLER' },
    throw: { name: 'Throw', cost: 2, kind: 'skill', art: 'skwrecker', type: 'SKILL · WRECKER', faction: 'SKARRIAN GANGS', foot: 'FROM ITS WRECKER', text: 'Its Wrecker throws an enemy next to it up to 3 hexes straight away, over anything in the way. It and every unit next to where it lands take 1 damage.', hint: 'THROW · TAP AN ENEMY NEXT TO IT' },
    // ---------- Koshkul Syndicate ----------
    skprowler: { name: 'Skarrian Prowler', cost: 2, kind: 'unit', unit: 'skprowler', type: 'UNIT · SKARRIAN', faction: 'SKARRIAN GANGS', text: 'Melee. {claws}.' },
    skmauler: { name: 'Skarrian Mauler', cost: 3, kind: 'unit', unit: 'skmauler', type: 'UNIT · SKARRIAN', faction: 'SKARRIAN GANGS', text: 'Melee. Its attacks hit twice for 1. {claws}. Brings Maul.' },
    maul: { name: 'Maul', cost: 1, kind: 'skill', art: 'skmauler', type: 'SKILL · MAULER', faction: 'SKARRIAN GANGS', foot: 'FROM ITS MAULER', text: 'This turn its Mauler deals 1 more damage to {bleed}ing enemies.', hint: 'MAUL · TAP ITS MAULER' },
    vargokk: { name: 'Vargokk Koshkul', cost: 6, kind: 'hero', unit: 'vargokk', type: 'HERO · KOSHKUL', faction: 'SKARRIAN GANGS', text: 'Melee. His attacks hit twice for 1. Each time he deals damage, apply {bleed} 1. Brings Hook and Rip Out.' },
    hook: { name: 'Hook', cost: 2, kind: 'skill', art: 'vargokk', type: 'SKILL · VARGOKK', faction: 'SKARRIAN GANGS', foot: 'FROM VARGOKK', text: 'Throw the chain in a straight line up to 3 hexes. The first enemy it reaches takes 1 damage and is {pull}ed 1. Then Vargokk {dash}es next to it and deals 1 damage.', hint: 'HOOK · TAP AN ENEMY IN A STRAIGHT LINE' },
    ripout: { name: 'Rip Out', cost: 2, kind: 'skill', art: 'vargokk', type: 'SKILL · VARGOKK', faction: 'SKARRIAN GANGS', foot: 'FROM VARGOKK', text: 'An enemy next to Vargokk takes damage equal to its {bleed}. Remove its Bleed.', hint: 'RIP OUT · TAP A BLEEDING ENEMY NEXT TO HIM' },
    gutreel: { name: 'Gut and Reel', cost: 5, kind: 'skill', art: 'vargokk', type: 'SKILL · LEADER', faction: 'SKARRIAN GANGS', foot: 'FROM VARGOKK', hexTarget: true, text: 'Once each time he is deployed. Leap to a hex next to Vargokk, swapping places with any unit on it. Deal 1 damage to every enemy next to him. Then choose an enemy in a straight line within 3 hexes: deal 1 damage and {pull} it next to him. Units in its way are moved back 1 behind it. Then deal 1 damage to it.', hint: 'GUT AND REEL · TAP A HEX NEXT TO VARGOKK' },
    zogokk: { name: 'Zogokk Koshkul', cost: 3, kind: 'hero', unit: 'zogokk', type: 'HERO · KOSHKUL', faction: 'SKARRIAN GANGS', text: 'Melee. {claws}. When he attacks an enemy that is already {bleed}ing, it becomes {pinned}. Brings Shackle and Pounce.' },
    shackle: { name: 'Shackle', cost: 1, kind: 'skill', art: 'zogokk', type: 'SKILL · ZOGOKK', faction: 'SKARRIAN GANGS', foot: 'FROM ZOGOKK', text: 'An enemy next to Zogokk becomes {pinned}.', hint: 'SHACKLE · TAP AN ENEMY NEXT TO HIM' },
    pounce: { name: 'Pounce', cost: 3, kind: 'skill', art: 'zogokk', type: 'SKILL · ZOGOKK', faction: 'SKARRIAN GANGS', foot: 'FROM ZOGOKK', text: 'Zogokk {dash}es up to 2 hexes to a hex next to a {bleed}ing enemy and attacks it. This does not use his attack.', hint: 'POUNCE · TAP A BLEEDING ENEMY' },
    rundown: { name: 'Run Them Down', cost: 4, kind: 'skill', art: 'zogokk', type: 'SKILL · LEADER', faction: 'SKARRIAN GANGS', foot: 'FROM ZOGOKK', text: 'This turn, each of your units can {dash} 2 to a hex next to a {bleed}ing enemy.', hint: 'RUN THEM DOWN · TAP ZOGOKK' },
    silas: { name: 'Silas Reiss', cost: 2, kind: 'hero', unit: 'silas', type: 'HERO · KOSHKUL', faction: 'SKARRIAN GANGS', text: 'Ranged. <b>Acceptable Losses:</b> the first time each turn he would take damage, one of your units next to him takes it instead. Enemies within 2 hexes of him cannot be healed. Brings Dose and Sample.' },
    dose: { name: 'Dose', cost: 1, kind: 'skill', art: 'silas', type: 'SKILL · SILAS', faction: 'SKARRIAN GANGS', foot: 'FROM SILAS', text: 'One of your units next to Silas gets +1 damage and +1 {speed} this turn, then takes 1 damage.', hint: 'DOSE · TAP ONE OF YOUR UNITS NEXT TO HIM' },
    sample: { name: 'Sample', cost: 0, kind: 'skill', art: 'silas', type: 'SKILL · SILAS', faction: 'SKARRIAN GANGS', foot: 'FROM SILAS', text: 'A unit within 2 hexes of Silas takes 1 damage. Then one of these happens at random: draw 1 card, gain 1 energy, or that unit gains {poison} 1.', hint: 'SAMPLE · TAP A UNIT WITHIN 2' },
    breakthrough: { name: 'Breakthrough', cost: 3, kind: 'skill', art: 'silas', type: 'SKILL · LEADER', faction: 'SKARRIAN GANGS', foot: 'FROM SILAS', text: 'Choose one: draw 2 cards, gain 2 energy, or every enemy within 2 hexes of Silas gains {poison} 2.', hint: 'BREAKTHROUGH · TAP SILAS' },
    openwounds: { name: 'Open Wounds', cost: 2, kind: 'skill', art: 'skprowler', type: 'SKILL · BASE', faction: 'SKARRIAN GANGS', foot: 'FROM YOUR POST', text: 'Every {bleed}ing enemy gains Bleed 1.', hint: 'OPEN WOUNDS · TAP YOUR POST' },
    sedative: { name: 'Sedative Dart', cost: 1, kind: 'skill', art: 'silas', type: 'SKILL · TRICK', faction: 'SKARRIAN GANGS', foot: 'FROM ONE OF YOUR UNITS', text: 'An enemy within 3 hexes of one of your units gains {poison} 1 and becomes {pinned}.', hint: 'SEDATIVE DART · TAP AN ENEMY WITHIN 3 OF YOUR UNITS' },
    firebomb: { name: 'Firebomb', cost: 2, kind: 'skill', art: 'punk', type: 'SKILL · TRICK', faction: 'SKARRIAN GANGS', foot: 'FROM ONE OF YOUR UNITS', hexTarget: true, text: 'Throw at a hex within 3 hexes of one of your units. Every unit on that hex or next to it gets {burn}.', hint: 'FIREBOMB · TAP A HEX WITHIN 3 OF YOUR UNITS' },
    // ---------- Wanderers ----------
    chae: { name: 'Chae', cost: 7, kind: 'hero', unit: 'chae', type: 'HERO · WANDERER', faction: 'WANDERER · GANGS', text: 'Ranged. <b>Akimbo:</b> has 2 attacks each turn. She can move between them. Brings Grapple Swing and Ricochet.' },
    raptor: { name: 'Raptor', cost: 1, kind: 'unit', unit: 'raptor', type: 'UNIT · WANDERER', faction: 'WANDERER', text: 'Melee. Fast.' },
    drifter: { name: 'Drifter', cost: 3, kind: 'unit', unit: 'drifter', type: 'UNIT · WANDERER', faction: 'WANDERER', text: 'Ranged. Deals 1 more damage while none of your other units is next to it.' },
    drone: { name: 'Scout Drone', cost: 1, kind: 'unit', unit: 'drone', type: 'UNIT · WANDERER', faction: 'WANDERER', text: 'Flies. Does not attack. Your units can see {unseen} enemies within 2 hexes of it. Grapple Swing can hook it.' },
    swing: { name: 'Grapple Swing', cost: 1, kind: 'skill', art: 'chae', type: 'SKILL · CHAE', faction: 'WANDERER', foot: 'FROM CHAE', hexTarget: true, text: 'Chae hooks an obstacle, a post or a Scout Drone within 3 hexes and can {swing} 4 around it. For every 2 hexes of this Swing, she shoots the nearest enemy in range for 1 damage. If a shot kills a unit, return Grapple Swing to your hand.', hint: 'GRAPPLE SWING · TAP SOMETHING TO HOOK' },
    ricochet: { name: 'Ricochet', cost: 2, kind: 'skill', art: 'chae', type: 'SKILL · CHAE', faction: 'WANDERER', foot: 'FROM CHAE', text: 'Chae shoots an enemy unit in range for her attack damage. It bounces to the nearest enemy unit within 2 hexes that it has not hit yet, for 1 less damage, until the damage reaches 0.', hint: 'RICOCHET · TAP AN ENEMY UNIT IN RANGE' },
    bulletstorm: { name: 'Bullet Storm', cost: 6, kind: 'skill', art: 'chae', type: 'SKILL · LEADER', faction: 'WANDERER', foot: 'FROM CHAE', text: 'Costs 1 less for each of these Chae has done this turn: moved, attacked, Grapple Swing, Ricochet. She spins and deals her attack damage twice to every enemy unit in range.', hint: 'BULLET STORM · TAP CHAE' },
    reload: { name: 'Reload', cost: 2, kind: 'skill', art: 'chae', type: 'SKILL · LEADER', faction: 'WANDERER', foot: 'FROM CHAE', text: 'Chae loses every status and gets {refresh} 1. Put a Grapple Swing and a Ricochet into your hand.', hint: 'RELOAD · TAP CHAE' },
    hollow: { name: 'Hollow Points', cost: 1, kind: 'skill', art: 'drifter', type: 'GEAR · WANDERER', faction: 'WANDERER', foot: 'ON ONE OF YOUR UNITS', gear: true, text: '{gear}. The unit deals 1 more damage to damaged enemy units.', hint: 'HOLLOW POINTS · TAP ONE OF YOUR UNITS' },
    armour: { name: 'Light Armour', cost: 2, kind: 'skill', art: 'drifter', type: 'GEAR · WANDERER', faction: 'WANDERER', foot: 'ON ONE OF YOUR UNITS', gear: true, text: '{gear}. The unit gets 2 more health.', hint: 'LIGHT ARMOUR · TAP ONE OF YOUR UNITS' },
    jumppack: { name: 'Jump Pack', cost: 1, kind: 'skill', art: 'drifter', type: 'GEAR · WANDERER', faction: 'WANDERER', foot: 'ON ONE OF YOUR UNITS', gear: true, text: '{gear}. The unit gets +1 {speed} and moves over obstacles and units.', hint: 'JUMP PACK · TAP ONE OF YOUR UNITS' },
    secondwind: { name: 'Second Wind', cost: 2, kind: 'skill', art: 'post', type: 'SKILL · BASE', faction: 'WANDERER', foot: 'FROM YOUR POST', text: 'Play only while your leader is waiting to return. Its return wait is 1 shorter. Your post takes 3 damage.', hint: 'SECOND WIND · TAP YOUR POST' },
    travellight: { name: 'Travel Light', cost: 1, kind: 'skill', art: 'post', type: 'SKILL · BASE', faction: 'WANDERER', foot: 'FROM YOUR POST', text: 'Draw 1 card. If you have fewer units on the board than your enemy, also draw a unit card from your deck, or 1 more card if your deck has no unit cards.', hint: 'TRAVEL LIGHT · TAP YOUR POST' },
    smoke: { name: 'Smoke Out', cost: 1, kind: 'skill', art: 'post', type: 'SKILL · TRICK', faction: 'WANDERER', foot: 'ON ONE OF YOUR UNITS', text: 'One of your units becomes {smoked}.', hint: 'SMOKE OUT · TAP ONE OF YOUR UNITS' },
    onmyown: { name: 'On My Own', cost: 2, kind: 'skill', art: 'drifter', type: 'SKILL · TRICK', faction: 'WANDERER', foot: 'ON ONE OF YOUR UNITS', text: 'Choose one of your units with none of your other units within 2 hexes. It can {dash} up to its {speed}.', hint: 'ON MY OWN · TAP A LONE UNIT' },
    laylow: { name: 'Lay Low', cost: 3, kind: 'skill', art: 'post', type: 'SKILL · TRICK', faction: 'WANDERER', foot: 'ON ONE OF YOUR UNITS', text: 'Return one of your units to your hand with 2 health restored. It loses its gear and statuses, and you cannot play it again this turn. A leader goes back into your post for half its return wait, rounded up.', hint: 'LAY LOW · TAP ONE OF YOUR UNITS' },
  };
  var SKILLS = { operator: ['suppress'], breacher: ['brace'], medic: ['dressing'], demo: ['frag'], veteran: ['oldtricks'], sentinel: ['aimed', 'rally'], predator: ['doubletap', 'gas'], silence: ['mirage', 'blind'],
    ivan: ['burnout', 'cutthrough'], celine: ['boosters', 'spinkick'], hayato: ['pull', 'repulse'], spike: ['molotov', 'bomb'], moxie: ['luckyfind', 'tuneup'], bruiser: ['shove'], slinger: ['potshot'], rider: ['nitro'], skbrawler: ['rend'], skwrecker: ['throw'], skmauler: ['maul'], vargokk: ['hook', 'ripout'], zogokk: ['shackle', 'pounce'], silas: ['dose', 'sample'], chae: ['swing', 'ricochet'] };
  var LEADER_SKILL = { sentinel: 'charge', ivan: 'rideordie', chae: ['bulletstorm', 'reload'], predator: 'markt', silence: 'delusion', celine: 'nobrakes', hayato: 'singularity', spike: 'burndown', moxie: 'pitstop', vargokk: 'gutreel', zogokk: 'rundown', silas: 'breakthrough' };
  // What a hero gets only as your leader: its in-post bonus (while it is inside your post). Any hero can lead.
  var POST_BONUS = {
    sentinel: ['Covering Fire', 'your units within 3 hexes of your post deal 1 more damage.'],
    ivan: ['Got Your Back', 'the first of your units that would die on an enemy turn survives on 1 health. This works once each time he goes back into your post.'],
    chae: null,
    predator: ['Scent of Blood', 'at the start of your turn the enemy unit you can see with the lowest health (nearest your post on a tie, never a Mirage) becomes {marked} 1. If it dies that turn, draw 1 card.'],
    silence: ['Misdirection', 'the first attack on one of your units each enemy turn deals 1 less damage.'],
    celine: ['Blood for Blood', 'an enemy unit whose attack kills one of your units becomes {marked} 2.'],
    hayato: ['Lift', 'your units get +1 {speed} on the turn they are deployed.'],
    spike: ['Hot Hands', 'the first attack by one of your units each turn applies {burn}.'],
    moxie: ['Scrap Pile', 'the first skill card you play each turn costs 1 less.'],
    vargokk: ['Reeled In', 'at the start of your turn, he attacks the nearest enemy within 4 hexes of your post with his chain: it takes 1 damage, is {pull}ed 1 towards the post and becomes {pinned}.'],
    zogokk: ['Hold Them Down', 'the first time each turn one of your units attacks a {bleed}ing enemy, it becomes {pinned}.'],
    silas: ['Observation', 'at the start of your turn, Sample a random enemy within 4 hexes of your post: it takes 1 damage, then at random you draw 1 card, gain 1 energy, or it gains {poison} 1.']
  };
  // The leader text a hero card shows when it is your leader (and in the library).
  function leaderText(k) {
    var T = TYPES[k], pb = POST_BONUS[k], ls = leaderSkills(k).map(function (x) { return CARD[x].name; });
    return '<b>As leader:</b> ready on turn ' + (T.lead || LEADER_TURN) + '. ' + (pb ? '<b>' + pb[0] + ':</b> while ' + (/^(predator|silence|celine|moxie|chae)$/.test(k) ? 'she' : 'he') + ' is in your post, ' + pb[1] + ' ' : 'No in-post bonus. ') + (ls.length ? 'Also brings ' + ls.join(' and ') + '.' : '');
  }
  function postBonus(team, k) { var sd = S[team]; return !!sd && !sd.noLeader && !sd.leader.unit && sd.leader.key === k; }
  function leaderSkills(type) { var l = LEADER_SKILL[type]; return !l ? [] : Array.isArray(l) ? l : [l]; }
  var HAND_MAX = 10;
  var DECK = ['recruit', 'recruit', 'recruit', 'hiredgun', 'hiredgun', 'silence', 'operator', 'operator', 'operator', 'breacher', 'breacher', 'medic', 'medic', 'predator', 'demo', 'demo', 'sharpshooter', 'sharpshooter', 'veteran', 'resupply', 'resupply', 'patch', 'patch', 'contract', 'contract', 'covering', 'covering', 'barrage', 'reinforce', 'march'];
  var DECK_GANG = ['moxie', 'spike', 'hayato', 'celine', 'punk', 'punk', 'punk', 'lookout', 'lookout', 'bruiser', 'bruiser', 'bruiser', 'slinger', 'slinger', 'rider', 'rider', 'skbrawler', 'skbrawler', 'skwrecker', 'skwrecker',
    'shakedown', 'shakedown', 'bloodties', 'bloodties', 'tripwire', 'tripwire', 'rumble', 'rumble', 'payday', 'ambush'];
  // Wanderer leader deck: Chae is the only hero. She is Wanderer and Gangs, so Gang cards come in, and Mercenary units through their trait.
  var DECK_WAND = ['raptor', 'raptor', 'raptor', 'drone', 'drone', 'drifter', 'drifter', 'hollow', 'hollow', 'armour', 'armour', 'jumppack', 'travellight', 'travellight', 'smoke', 'smoke', 'onmyown', 'laylow', 'secondwind',
    'punk', 'punk', 'rider', 'rider', 'skbrawler', 'tripwire', 'tripwire', 'shakedown', 'breacher', 'medic', 'sharpshooter'];
  var DECK_KOSH = ['zogokk', 'silas', 'punk', 'punk', 'punk', 'lookout', 'lookout', 'bruiser', 'bruiser', 'skprowler', 'skprowler', 'skprowler', 'skbrawler', 'skbrawler', 'skmauler', 'skmauler', 'skwrecker',
    'slinger', 'slinger', 'tripwire', 'tripwire', 'firebomb', 'firebomb', 'sedative', 'sedative', 'openwounds', 'openwounds', 'shakedown', 'ambush', 'payday'];
  // Each side picks a faction deck; the leader comes with it. The choice is kept on this device.
  var FACTIONS = { merc: { name: 'MERCENARY', leader: 'sentinel', deck: DECK }, gang: { name: 'SKARRIAN GANGS', leader: 'ivan', deck: DECK_GANG }, wand: { name: 'WANDERER', leader: 'chae', deck: DECK_WAND }, kosh: { name: 'KOSHKUL SYNDICATE', leader: 'vargokk', deck: DECK_KOSH } };
  // ---------- decks: the three starters plus your own, saved on this device ----------
  var STARTER_NAME = { merc: 'SENTINEL MERCS', gang: 'IVAN GANG', wand: 'CHAE SOLO', kosh: 'KOSHKUL SYNDICATE' };
  var STARTERS = Object.keys(FACTIONS).map(function (k) { return { id: k, name: STARTER_NAME[k] || FACTIONS[k].name, leader: FACTIONS[k].leader, cards: FACTIONS[k].deck.slice(), starter: true }; });
  var MY_DECKS = [];
  try { MY_DECKS = JSON.parse(window.localStorage.getItem('mercDemoMyDecks') || '[]').filter(function (d) { return d && d.id && CARD[d.leader] && Array.isArray(d.cards); }); } catch (e) { MY_DECKS = []; }
  function saveMyDecks() { try { window.localStorage.setItem('mercDemoMyDecks', JSON.stringify(MY_DECKS)); } catch (e) {} }
  function allDecks() { return STARTERS.concat(MY_DECKS); }
  function deckById(id) { return allDecks().filter(function (d) { return d.id === id; })[0] || null; }
  var PICK = { you: 'merc', foe: 'merc' };
  try { var savedPick = JSON.parse(window.localStorage.getItem('mercDemoDecks') || 'null'); if (savedPick && deckById(savedPick.you) && deckById(savedPick.foe)) PICK = savedPick; } catch (e) {}
  // Factions of a card: merc (no faction named), gang, wand. Chae is Wanderer and Gangs.
  function facsOf(k) { var f = CARD[k].faction || 'MERCENARY'; return f.split(' · ').map(function (x) { return /GANG/.test(x) ? 'gang' : /WANDER/.test(x) ? 'wand' : 'merc'; }); }
  var FAC_NAME = { merc: 'MERCENARY', gang: 'GANGS', wand: 'WANDERER' };
  var DECK_SIZE = 30, MAX_COPIES = 3, MAIN_MIN = 20, UNLOCK = 5, MERC_UNITS = 3;
  var NOT_DECKABLE = ['detonate', 'stitchup'];
  // Cards you can put in a deck: units, heroes, and skills not brought by a unit or a leader.
  function deckable(k) {
    var d = CARD[k]; if (!d || NOT_DECKABLE.indexOf(k) >= 0) return false;
    if (d.kind === 'unit' || d.kind === 'hero') return true;
    var owned = false; Object.keys(SKILLS).forEach(function (u) { if (SKILLS[u].indexOf(k) >= 0) owned = true; }); Object.keys(LEADER_SKILL).forEach(function (u) { if (leaderSkills(u).indexOf(k) >= 0) owned = true; });
    return !owned;
  }
  function heroOk(k) { return CARD[k] && CARD[k].kind === 'hero'; }
  // Deckbuilding rules. Returns the first broken rule in words, or null.
  function deckProblem(dk) {
    if (!heroOk(dk.leader)) return 'PICK A LEADER';
    var main = facsOf(dk.leader), counts = {}, n = dk.cards.length;
    for (var i = 0; i < n; i++) { var k = dk.cards[i]; if (!deckable(k)) return (CARD[k] ? CARD[k].name.toUpperCase() : k) + ' CANNOT GO IN A DECK'; counts[k] = (counts[k] || 0) + 1; }
    if (counts[dk.leader]) return 'YOUR LEADER CANNOT ALSO BE IN THE DECK';
    var keys = Object.keys(counts);
    for (var j = 0; j < keys.length; j++) { var lim = CARD[keys[j]].kind === 'hero' ? 1 : MAX_COPIES; if (counts[keys[j]] > lim) return 'AT MOST ' + lim + ' ' + (lim === 1 ? 'COPY' : 'COPIES') + ' OF ' + CARD[keys[j]].name.toUpperCase(); }
    var heroes = dk.cards.filter(function (k) { return CARD[k].kind === 'hero'; });
    if (main.indexOf('wand') >= 0 && heroes.length) return 'A WANDERER LEADER TAKES NO OTHER HEROES';
    var inMain = function (k) { return facsOf(k).some(function (f) { return main.indexOf(f) >= 0; }); };
    var mainN = dk.cards.filter(inMain).length;
    var off = {}; dk.cards.forEach(function (k) { if (inMain(k) || CARD[k].kind === 'hero') return; var f = facsOf(k)[0]; (off[f] = off[f] || []).push(k); });
    var facs = Object.keys(off);
    for (var fi = 0; fi < facs.length; fi++) {
      var f = facs[fi], list = off[f], unlock = heroes.filter(function (h) { return facsOf(h).indexOf(f) >= 0; }).length * UNLOCK;
      var trait = f === 'merc' ? Math.min(MERC_UNITS, list.filter(function (k) { return CARD[k].kind === 'unit'; }).length) : 0;
      if (list.length - trait > unlock) return (f === 'merc' ? 'TOO MANY ' + FAC_NAME[f] + ' CARDS: ' + MERC_UNITS + ' UNITS FREE, ' : 'TOO MANY ' + FAC_NAME[f] + ' CARDS: ') + UNLOCK + ' PER ' + FAC_NAME[f] + ' HERO';
    }
    if (n !== DECK_SIZE) return n + '/' + DECK_SIZE + ' CARDS';
    if (mainN < MAIN_MIN) return 'AT LEAST ' + MAIN_MIN + ' CARDS FROM ' + main.map(function (f) { return FAC_NAME[f]; }).join(' OR ');
    return null;
  }
  Object.keys(CARD).forEach(function (k) { var d = CARD[k]; if (d.unit && !d.hint) d.hint = d.name.toUpperCase() + ' · TAP A LIT HEX NEAR YOUR POST'; });
  var PORTRAIT = {};
  var CARD_BACK = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 420"><rect x="0" y="0" width="300" height="420" fill="#14181C"></rect><ellipse cx="90" cy="120" rx="150" ry="110" fill="#1C2228" opacity="0.7"></ellipse><ellipse cx="230" cy="330" rx="130" ry="100" fill="#0D1013" opacity="0.6"></ellipse><g><path d="M30 60 L30 150 L52 172 L52 210" fill="none" stroke="#2E3740" stroke-width="3"></path><path d="M60 30 L128 30 L150 52" fill="none" stroke="#2E3740" stroke-width="3"></path><path d="M44 44 L78 78 L78 150 L88 162" fill="none" stroke="#3A444E" stroke-width="2"></path><path d="M96 66 L132 66 L150 84" fill="none" stroke="#252C33" stroke-width="2"></path><circle cx="30" cy="60" r="3" fill="#56626E"></circle><circle cx="60" cy="30" r="3" fill="#56626E"></circle><circle cx="44" cy="44" r="3.5" fill="#6A747E"></circle><circle cx="78" cy="150" r="2.5" fill="#56626E"></circle><rect x="24" y="96" width="12" height="3" fill="#56626E"></rect><rect x="24" y="104" width="12" height="3" fill="#56626E"></rect><polygon points="20,20 46,20 20,46" fill="#3A444E"></polygon></g><g transform="translate(300,0) scale(-1,1)"><path d="M30 60 L30 150 L52 172 L52 210" fill="none" stroke="#2E3740" stroke-width="3"></path><path d="M60 30 L128 30 L150 52" fill="none" stroke="#2E3740" stroke-width="3"></path><path d="M44 44 L78 78 L78 150 L88 162" fill="none" stroke="#3A444E" stroke-width="2"></path><path d="M96 66 L132 66 L150 84" fill="none" stroke="#252C33" stroke-width="2"></path><circle cx="30" cy="60" r="3" fill="#56626E"></circle><circle cx="60" cy="30" r="3" fill="#56626E"></circle><circle cx="44" cy="44" r="3.5" fill="#6A747E"></circle><circle cx="78" cy="150" r="2.5" fill="#56626E"></circle><rect x="24" y="96" width="12" height="3" fill="#56626E"></rect><rect x="24" y="104" width="12" height="3" fill="#56626E"></rect><polygon points="20,20 46,20 20,46" fill="#3A444E"></polygon></g><g transform="rotate(180 150 210)"><path d="M30 60 L30 150 L52 172 L52 210" fill="none" stroke="#2E3740" stroke-width="3"></path><path d="M60 30 L128 30 L150 52" fill="none" stroke="#2E3740" stroke-width="3"></path><path d="M44 44 L78 78 L78 150 L88 162" fill="none" stroke="#3A444E" stroke-width="2"></path><path d="M96 66 L132 66 L150 84" fill="none" stroke="#252C33" stroke-width="2"></path><circle cx="30" cy="60" r="3" fill="#56626E"></circle><circle cx="60" cy="30" r="3" fill="#56626E"></circle><circle cx="44" cy="44" r="3.5" fill="#6A747E"></circle><circle cx="78" cy="150" r="2.5" fill="#56626E"></circle><rect x="24" y="96" width="12" height="3" fill="#56626E"></rect><rect x="24" y="104" width="12" height="3" fill="#56626E"></rect><polygon points="20,20 46,20 20,46" fill="#3A444E"></polygon></g><g transform="translate(0,420) scale(1,-1)"><path d="M30 60 L30 150 L52 172 L52 210" fill="none" stroke="#2E3740" stroke-width="3"></path><path d="M60 30 L128 30 L150 52" fill="none" stroke="#2E3740" stroke-width="3"></path><path d="M44 44 L78 78 L78 150 L88 162" fill="none" stroke="#3A444E" stroke-width="2"></path><path d="M96 66 L132 66 L150 84" fill="none" stroke="#252C33" stroke-width="2"></path><circle cx="30" cy="60" r="3" fill="#56626E"></circle><circle cx="60" cy="30" r="3" fill="#56626E"></circle><circle cx="44" cy="44" r="3.5" fill="#6A747E"></circle><circle cx="78" cy="150" r="2.5" fill="#56626E"></circle><rect x="24" y="96" width="12" height="3" fill="#56626E"></rect><rect x="24" y="104" width="12" height="3" fill="#56626E"></rect><polygon points="20,20 46,20 20,46" fill="#3A444E"></polygon></g><rect x="5" y="5" width="290" height="410" rx="16" fill="none" stroke="#4A5662" stroke-width="6"></rect><rect x="14" y="14" width="272" height="392" rx="9" fill="none" stroke="#0B0D0F" stroke-width="2"></rect><g><polygon points="150,96 172,108 150,120 128,108" fill="#1E242A" stroke="#56626E" stroke-width="2"></polygon><rect x="138" y="72" width="5" height="5" fill="#8FBFD0" opacity="0.7"></rect><rect x="147.5" y="72" width="5" height="5" fill="#8FBFD0" opacity="0.7"></rect><rect x="157" y="72" width="5" height="5" fill="#8FBFD0" opacity="0.35"></rect></g><g transform="rotate(180 150 210)"><polygon points="150,96 172,108 150,120 128,108" fill="#1E242A" stroke="#56626E" stroke-width="2"></polygon><rect x="138" y="72" width="5" height="5" fill="#8FBFD0" opacity="0.7"></rect><rect x="147.5" y="72" width="5" height="5" fill="#8FBFD0" opacity="0.7"></rect><rect x="157" y="72" width="5" height="5" fill="#8FBFD0" opacity="0.35"></rect></g><polygon points="226,166 226,254 150,298 74,254 74,166 150,122" fill="none" stroke="#2E3740" stroke-width="2"></polygon><polygon points="217.5,171 217.5,249 150,288 82.5,249 82.5,171 150,132" fill="#090B0E" stroke="#7C8792" stroke-width="3.5"></polygon><polygon points="208,176.5 208,243.5 150,277 92,243.5 92,176.5 150,143" fill="none" stroke="#252C33" stroke-width="1.5"></polygon><g><path d="M146 270 C112 256 100 222 122 200 C134 188 136 176 130 162 C152 176 158 200 146 220 C138 234 140 254 146 270 Z" fill="none" stroke="#FFFFFF" stroke-width="22" stroke-linejoin="round" opacity="0.06"></path><path d="M146 270 C112 256 100 222 122 200 C134 188 136 176 130 162 C152 176 158 200 146 220 C138 234 140 254 146 270 Z" fill="none" stroke="#FFFFFF" stroke-width="14" stroke-linejoin="round" opacity="0.1"></path><path d="M146 270 C112 256 100 222 122 200 C134 188 136 176 130 162 C152 176 158 200 146 220 C138 234 140 254 146 270 Z" fill="none" stroke="#FFFFFF" stroke-width="8" stroke-linejoin="round" opacity="0.16"></path><path d="M146 270 C112 256 100 222 122 200 C134 188 136 176 130 162 C152 176 158 200 146 220 C138 234 140 254 146 270 Z" fill="none" stroke="#FFFFFF" stroke-width="4" stroke-linejoin="round" opacity="0.3"></path><path d="M146 270 C112 256 100 222 122 200 C134 188 136 176 130 162 C152 176 158 200 146 220 C138 234 140 254 146 270 Z" fill="#FFFFFF"></path><path d="M136 252 C124 240 120 222 130 208" fill="none" stroke="#14181C" stroke-width="2" opacity="0.35"></path></g><g transform="rotate(180 150 210)"><path d="M146 270 C112 256 100 222 122 200 C134 188 136 176 130 162 C152 176 158 200 146 220 C138 234 140 254 146 270 Z" fill="none" stroke="#D2222D" stroke-width="22" stroke-linejoin="round" opacity="0.06"></path><path d="M146 270 C112 256 100 222 122 200 C134 188 136 176 130 162 C152 176 158 200 146 220 C138 234 140 254 146 270 Z" fill="none" stroke="#D2222D" stroke-width="14" stroke-linejoin="round" opacity="0.1"></path><path d="M146 270 C112 256 100 222 122 200 C134 188 136 176 130 162 C152 176 158 200 146 220 C138 234 140 254 146 270 Z" fill="none" stroke="#D2222D" stroke-width="8" stroke-linejoin="round" opacity="0.16"></path><path d="M146 270 C112 256 100 222 122 200 C134 188 136 176 130 162 C152 176 158 200 146 220 C138 234 140 254 146 270 Z" fill="none" stroke="#D2222D" stroke-width="4" stroke-linejoin="round" opacity="0.3"></path><path d="M146 270 C112 256 100 222 122 200 C134 188 136 176 130 162 C152 176 158 200 146 220 C138 234 140 254 146 270 Z" fill="#D2222D"></path><path d="M136 252 C124 240 120 222 130 208" fill="none" stroke="#14181C" stroke-width="2" opacity="0.35"></path></g><line x1="77.7" y1="227.5" x2="108.6" y2="226.1" stroke="#C9D2DA" stroke-width="1.2" opacity="0.11"></line><line x1="179.1" y1="371.9" x2="207.9" y2="374.9" stroke="#C9D2DA" stroke-width="0.6" opacity="0.16"></line><line x1="141.8" y1="343.2" x2="173.9" y2="346.9" stroke="#C9D2DA" stroke-width="0.6" opacity="0.08"></line><line x1="53.8" y1="378.6" x2="62.4" y2="378.5" stroke="#C9D2DA" stroke-width="0.6" opacity="0.07"></line><line x1="276.3" y1="28.9" x2="309.3" y2="50.2" stroke="#C9D2DA" stroke-width="0.8" opacity="0.10"></line><line x1="210.4" y1="360.0" x2="248.7" y2="379.5" stroke="#C9D2DA" stroke-width="0.8" opacity="0.13"></line><line x1="171.2" y1="393.8" x2="191.4" y2="385.3" stroke="#C9D2DA" stroke-width="0.6" opacity="0.06"></line><line x1="71.9" y1="394.3" x2="103.7" y2="396.1" stroke="#C9D2DA" stroke-width="0.8" opacity="0.10"></line><line x1="242.0" y1="239.3" x2="265.1" y2="244.0" stroke="#C9D2DA" stroke-width="0.6" opacity="0.15"></line><line x1="200.2" y1="379.9" x2="235.6" y2="408.7" stroke="#C9D2DA" stroke-width="1.2" opacity="0.13"></line><line x1="204.8" y1="141.3" x2="233.9" y2="147.5" stroke="#C9D2DA" stroke-width="0.6" opacity="0.13"></line><line x1="70.3" y1="341.3" x2="88.5" y2="346.2" stroke="#C9D2DA" stroke-width="0.6" opacity="0.10"></line><line x1="188.3" y1="203.5" x2="198.8" y2="202.6" stroke="#C9D2DA" stroke-width="0.6" opacity="0.05"></line><line x1="129.9" y1="176.4" x2="158.2" y2="163.7" stroke="#C9D2DA" stroke-width="0.6" opacity="0.09"></line><line x1="173.8" y1="230.1" x2="187.0" y2="243.3" stroke="#C9D2DA" stroke-width="0.6" opacity="0.16"></line><line x1="97.5" y1="42.5" x2="106.3" y2="45.2" stroke="#C9D2DA" stroke-width="0.6" opacity="0.16"></line><line x1="92.5" y1="116.3" x2="133.5" y2="135.3" stroke="#C9D2DA" stroke-width="0.8" opacity="0.08"></line><line x1="276.6" y1="367.1" x2="302.1" y2="366.2" stroke="#C9D2DA" stroke-width="1.2" opacity="0.09"></line><line x1="251.2" y1="281.7" x2="291.8" y2="262.3" stroke="#C9D2DA" stroke-width="1.2" opacity="0.08"></line><line x1="187.1" y1="295.4" x2="204.1" y2="313.1" stroke="#C9D2DA" stroke-width="0.8" opacity="0.11"></line><line x1="163.4" y1="16.5" x2="193.4" y2="17.2" stroke="#C9D2DA" stroke-width="0.6" opacity="0.09"></line><line x1="174.6" y1="64.8" x2="194.0" y2="71.9" stroke="#C9D2DA" stroke-width="0.8" opacity="0.12"></line><line x1="109.3" y1="292.0" x2="117.0" y2="296.2" stroke="#C9D2DA" stroke-width="0.6" opacity="0.16"></line><line x1="17.9" y1="158.2" x2="36.1" y2="164.7" stroke="#C9D2DA" stroke-width="1.2" opacity="0.09"></line><line x1="112.5" y1="135.8" x2="143.1" y2="134.4" stroke="#C9D2DA" stroke-width="0.8" opacity="0.14"></line><line x1="40.9" y1="334.0" x2="63.2" y2="359.7" stroke="#C9D2DA" stroke-width="0.6" opacity="0.08"></line><polygon points="-1.0,67.0 8.0,65.0 10.0,72.0 2.0,75.0" fill="#0B0D0F" ></polygon><polygon points="2.0,69.0 7.0,68.0 7.0,71.0" fill="#8A939B" opacity="0.5"></polygon><polygon points="291.0,147.0 300.0,145.0 302.0,152.0 294.0,155.0" fill="#0B0D0F" ></polygon><polygon points="294.0,149.0 299.0,148.0 299.0,151.0" fill="#8A939B" opacity="0.5"></polygon><polygon points="115.0,0.0 124.0,-2.0 126.0,5.0 118.0,8.0" fill="#0B0D0F" ></polygon><polygon points="118.0,2.0 123.0,1.0 123.0,4.0" fill="#8A939B" opacity="0.5"></polygon><polygon points="205.0,414.0 214.0,412.0 216.0,419.0 208.0,422.0" fill="#0B0D0F" ></polygon><polygon points="208.0,416.0 213.0,415.0 213.0,418.0" fill="#8A939B" opacity="0.5"></polygon><polygon points="-2.0,327.0 7.0,325.0 9.0,332.0 1.0,335.0" fill="#0B0D0F" ></polygon><polygon points="1.0,329.0 6.0,328.0 6.0,331.0" fill="#8A939B" opacity="0.5"></polygon><polygon points="292.0,297.0 301.0,295.0 303.0,302.0 295.0,305.0" fill="#0B0D0F" ></polygon><polygon points="295.0,299.0 300.0,298.0 300.0,301.0" fill="#8A939B" opacity="0.5"></polygon><polygon points="55.0,413.0 64.0,411.0 66.0,418.0 58.0,421.0" fill="#0B0D0F" ></polygon><polygon points="58.0,415.0 63.0,414.0 63.0,417.0" fill="#8A939B" opacity="0.5"></polygon><polygon points="245.0,1.0 254.0,-1.0 256.0,6.0 248.0,9.0" fill="#0B0D0F" ></polygon><polygon points="248.0,3.0 253.0,2.0 253.0,5.0" fill="#8A939B" opacity="0.5"></polygon></svg>';
  document.documentElement.style.setProperty('--back', 'url("data:image/svg+xml,' + encodeURIComponent(CARD_BACK) + '")');

  // ---------- the two sides: identical rules, one played by you and one by the AI ----------
  var S = {}, P = null, F = null;
  function newSide(team, postHex) { var dk = TUT ? tutSide(team) : deckById(PICK[team]) || STARTERS[0]; return { noLeader: !!(TUT && TUT[team === 'you' ? 'you' : 'foe'].noLeader), team: team, fac: dk.id, deckDef: dk, postHex: postHex, post: null, hand: [], deck: [], energy: 0, max: 0, bonus: 0, malus: 0, drawn: false, leader: { key: dk.leader, avail: TYPES[dk.leader].lead || LEADER_TURN, unit: null, deaths: 0 } }; }
  var LC = { id: 'L', key: 'sentinel', leader: true };
  var undo = null;
  function doUndo() {
    if (!undo || phase !== 'you' || busy) return; var u = undo.u, h = undo.from, ur = undo.run; undo = null;
    if (u.dead || u.attacked || h.unit) return ui();
    log('UNDO move ' + tag(u) + ' back to ' + hexTag(h)); u.hex.unit = null; u.hex = h; h.unit = u; u.holder.position.set(h.x, 0, h.z); faceDefault(u); u.bleedMoved = !!u.bleedPrev; u.moved = false; u.mvUsed = 0; u.run = ur || 0;
    select({ unit: u }); ui();
  }
  var cid = 0, turn = 0, phase = 'load', sel = null, busy = 0, promptToken = 0, els = {};
  var handEl = $('hand'), zoomEl = $('zoom'), fxEl = $('fx'), pileEl = $('pile');
  function mk(key, owner) { return { id: ++cid, key: key, owner: owner || null }; }
  // Bullet Storm costs 1 less for each different thing Chae has done this turn.
  function costOf(c) {
    if (c.leader) return 0; var d = CARD[c.key], cost = d.cost;
    if (c.key === 'bulletstorm') { var o = ownerOf(c); if (o) cost = Math.max(0, d.cost - [o.walked, o.didAttack, o.didSwing, o.didRico].filter(Boolean).length); }
    // Scrap Pile (Moxie in your post): the first skill card you play each turn costs 1 less.
    var sd = P && P.hand.indexOf(c) >= 0 ? P : F && F.hand.indexOf(c) >= 0 ? F : null;
    if (sd && d.kind === 'skill' && !sd.scrapUsed && postBonus(sd.team, 'moxie')) cost = Math.max(0, cost - 1);
    return cost;
  }
  function leaderState(sd) { return sd.noLeader ? 'none' : sd.leader.unit ? 'out' : turn >= sd.leader.avail ? 'ready' : 'wait'; }
  function costHex(n) { return '<div class="cost"><svg viewBox="0 0 36 40" aria-hidden="true"><polygon points="' + HEXP + '" fill="#0F1317" stroke="#8FBFD0" stroke-width="2.5"></polygon></svg><b>' + n + '</b></div>'; }
  function artOf(d) { var p = PORTRAIT[d.unit || d.art]; return p ? ' style="background-image:url(' + p + ')"' : ''; }
  function facesHtml(c) {
    var d = CARD[c.key];
    return '<div class="in"><div class="face front"><div class="hd">' + costHex(c.leader ? 0 : d.cost) + '<div class="kind">' + ico(ICON[d.kind], 18) + '<i class="wt"></i></div></div><div class="nm">' + d.name +
      '</div><div class="art"' + artOf(d) + '></div><div class="bar"></div></div><div class="face back"></div></div>';
  }
  function cardEl(c) {
    var d = CARD[c.key], b = document.createElement('button'); b.type = 'button'; b.className = 'card ' + d.kind + (c.leader ? ' leader' : ''); b.dataset.id = c.id;
    b.setAttribute('aria-label', d.name + ', ' + d.kind + ' card, cost ' + (c.leader ? 0 : d.cost) + '. ' + plain(d.text).replace(/<[^>]+>/g, ''));
    b.innerHTML = facesHtml(c);
    // Hold a card in hand to read the whole card, even when it can't be played; letting go keeps it open until the next tap.
    var hold = null, held = false;
    b.addEventListener('pointerdown', function (e) { held = false; var x0 = e.clientX, y0 = e.clientY; clearTimeout(hold); hold = setTimeout(function () { held = true; if (sel && sel.card !== c) select(null); showZoom(c); inspecting = 'card'; zoomEl.style.pointerEvents = 'none'; log('HOLD ' + c.key); }, 420); b.onpointermove = function (m) { if (Math.hypot(m.clientX - x0, m.clientY - y0) > 10) clearTimeout(hold); }; });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (ev) { b.addEventListener(ev, function () { clearTimeout(hold); }); });
    b.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    // With a mouse, hovering shows the full card the same way.
    b.addEventListener('pointerenter', function (e) { if (e.pointerType !== 'mouse' || (sel && sel.card) || busy) return; showZoom(c); inspecting = 'card'; zoomEl.style.pointerEvents = 'none'; });
    b.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse' && inspecting === 'card' && zoomId === c.id) hideZoom(); });
    b.addEventListener('click', function () { if (held) { held = false; return; } if (inspecting === 'card') hideZoom(); tapCard(c); });
    return b;
  }
  var gen = 0;
  function wa(el, frames, opts) {
    if (calm || !el.animate) return Promise.resolve();
    var g = gen, live = function () { return g === gen ? null : new Promise(function () {}); };
    try { return el.animate(frames, opts).finished.then(live, live); } catch (e) { return Promise.resolve(); }
  }
  function centre(el) { var r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }
  function shown() { return (P && leaderState(P) !== 'out' && leaderState(P) !== 'none' ? [LC] : []).concat(P ? P.hand : []); }
  function syncHand() {
    var list = shown(), keep = {}; list.forEach(function (c) { keep[c.id] = 1; });
    Object.keys(els).forEach(function (id) { if (!keep[id] && !els[id].classList.contains('cut')) { els[id].remove(); delete els[id]; } });
    var fresh = [];
    list.forEach(function (c, i) {
      if (!els[c.id]) { els[c.id] = cardEl(c); fresh.push(c); }
      if (handEl.children[i] !== els[c.id]) handEl.insertBefore(els[c.id], handEl.children[i] || null);
    });
    layoutHand(); ui(); return fresh;
  }
  // Spread the hand over the room it has; rerun when the buttons beside it change width (Undo showing or hiding).
  function layoutHand() {
    var n = Math.max(1, handEl.children.length), cw = handEl.firstElementChild ? handEl.firstElementChild.offsetWidth : 80;
    var gap = Math.min(2, Math.floor((handEl.clientWidth - n * cw) / (2 * n)));
    Array.prototype.forEach.call(handEl.children, function (b) { b.style.margin = '0 ' + gap + 'px'; });
    Array.prototype.forEach.call(handEl.children, function (b, i) {
      var nm = b.querySelector('.nm'), fs = 14, vis = i < n - 1 ? cw + 2 * gap : cw;
      nm.style.fontSize = ''; nm.style.maxWidth = Math.max(30, vis - 10) + 'px';
      while (nm.scrollWidth > nm.clientWidth + 1 && fs > 9.5) { fs -= 0.5; nm.style.fontSize = fs + 'px'; }
    });
  }
  function flyIn(c, from, flip, delay) {
    var el = els[c.id]; if (!el) return Promise.resolve();
    var to = centre(el), dx = from[0] - to[0], dy = from[1] - to[1], o = { duration: 440, delay: delay || 0, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' };
    if (flip) wa(el.firstElementChild, [{ transform: 'rotateY(180deg)' }, { transform: 'rotateY(0deg)' }], o);
    return wa(el, [{ transform: 'translate(' + dx + 'px,' + dy + 'px) scale(' + (flip ? 0.58 : 0.3) + ')' }, { transform: 'none' }], o);
  }
  function flyCard(c, from, to, o) {
    var el = document.createElement('div'); el.className = 'fly ' + CARD[c.key].kind + (o.foe ? ' foe' : ''); el.innerHTML = facesHtml(c); fxEl.appendChild(el);
    var t = { duration: o.duration || 420, easing: 'cubic-bezier(.4,0,.6,1)', fill: 'forwards' };
    if (o.flipToBack) wa(el.firstElementChild, [{ transform: 'rotateY(0deg)' }, { transform: 'rotateY(180deg)' }], t);
    if (o.back) el.firstElementChild.style.transform = 'rotateY(180deg)';
    var frames = o.frames || [{ transform: 'translate(' + from[0] + 'px,' + from[1] + 'px) scale(' + (o.s0 || 1) + ')', opacity: 1 },
      { transform: 'translate(' + to[0] + 'px,' + to[1] + 'px) scale(' + (o.s1 || 1) + ')', opacity: o.fade ? 0 : 1, filter: o.fade ? 'blur(3px) brightness(2)' : 'none' }];
    return wa(el, frames, t).then(function () { el.remove(); });
  }
  function burstAt(p) {
    if (calm) return;
    for (var i = 0; i < 12; i++) {
      var e = document.createElement('div'); e.className = 'pt'; fxEl.appendChild(e);
      var a = Math.random() * Math.PI * 2, r = 18 + Math.random() * 34;
      (function (e) { wa(e, [{ transform: 'translate(' + p[0] + 'px,' + p[1] + 'px)', opacity: 1 }, { transform: 'translate(' + (p[0] + Math.cos(a) * r) + 'px,' + (p[1] + Math.sin(a) * r - 10) + 'px)', opacity: 0 }], { duration: 360, easing: 'ease-out', fill: 'forwards' }).then(function () { e.remove(); }); })(e);
    }
  }
  function pilePulse() { wa(pileEl, [{ transform: 'scale(1)' }, { transform: 'scale(1.12)' }, { transform: 'scale(1)' }], { duration: 220 }); }
  var zoomId = null;
  function zoomHtml(c, foe) {
    var d = CARD[c.key], T = d.unit ? TYPES[d.unit] : null, ztext = d.text + (c.leader && d.kind === 'hero' ? ' ' + leaderText(c.key) : '');
    var foot = T ? '<div class="zstats">' + [['atk', T.atk], ['hp', T.hp], ['move', T.move], ['range', T.range]].map(function (s) { return '<div>' + ico(ICON[s[0]], 13) + '<span>' + s[1] + '</span></div>'; }).join('') + '</div>'
      : '<div class="zfoot">' + (foe ? d.foot.replace('YOUR', 'ITS') : d.foot) + '</div>';
    return '<div class="zhd">' + costHex(c.leader ? 0 : d.cost) + '<div class="znm">' + d.name + '</div></div><div class="zart"' + artOf(d) + '></div><div class="ztype">' + ico(ICON[d.kind], 14) + d.type +
      '</div><div class="zrules">' + kwHtml(ztext) + (c.leader && d.unit ? retText(d.unit) : '') + kwBox(ztext) + '</div>' + foot;
  }
  function fitZoomText(el) {
    ['.znm', '.ztype'].forEach(function (s) {
      var e = el.querySelector(s), fs = parseFloat(getComputedStyle(e).fontSize);
      while (e.scrollWidth > e.clientWidth + 1 && fs > 9) { fs -= 0.5; e.style.fontSize = fs + 'px'; e.style.letterSpacing = '.04em'; }
    });
    var r = el.querySelector('.zrules'), rs = parseFloat(getComputedStyle(r).fontSize), art = el.querySelector('.zart');
    while (art.clientHeight < 28 && rs > 9) { rs -= 0.5; r.style.fontSize = rs + 'px'; }
  }
  function zoomSize() {
    var W = window.innerWidth, H = window.innerHeight, zw = Math.min(236, Math.round(W * 0.42)), zh = Math.round(zw * 1.4);
    if (zh > H - 58) { zh = H - 58; zw = Math.round(zh / 1.4); }
    return [zw, zh];
  }
  // The enlarged card docks in whichever corner hides the fewest lit hexes, so the board stays tappable.
  function showZoom(c) {
    zoomId = c.id;
    var d = CARD[c.key], W = window.innerWidth, H = window.innerHeight, zs = zoomSize(), zw = zs[0], zh = zs[1];
    var hudTop = $('bottom').getBoundingClientRect().top, yTop = Math.min($('top').getBoundingClientRect().bottom + 4, H - 6 - zh);
    var yBot = hudTop - 8 - zh >= yTop ? hudTop - 8 - zh : H - 6 - zh;
    var el = els[c.id], slot = el ? centre(el) : [W / 2, H], lit = [];
    hexes.forEach(function (h) { if (h.hl === 'move' || h.hl === 'target') lit.push(screenOf(h.x, 0.3, h.z).concat(1)); });
    alive('foe', true).forEach(function (u) { if (!u.hex.hl) lit.push(screenOf(u.hex.x, 0.6, u.hex.z).concat(0.2)); });
    var best = null, bestScore = 1e9;
    [[8, yBot], [W - zw - 8, yBot], [8, yTop], [W - zw - 8, yTop]].forEach(function (q) {
      var n = 0; lit.forEach(function (p) { if (p[0] > q[0] - 26 && p[0] < q[0] + zw + 26 && p[1] > q[1] - 26 && p[1] < q[1] + zh + 26) n += p[2]; });
      var score = n + Math.hypot(q[0] + zw / 2 - slot[0], q[1] + zh / 2 - slot[1]) / 1e5;
      if (score < bestScore) { bestScore = score; best = q; }
    });
    zoomEl.className = 'zc ' + d.kind; zoomEl.style.setProperty('--u', (zw / 236).toFixed(3));
    zoomEl.style.width = zw + 'px'; zoomEl.style.height = zh + 'px'; zoomEl.style.left = best[0] + 'px'; zoomEl.style.top = best[1] + 'px'; zoomEl.style.bottom = 'auto';
    zoomEl.innerHTML = zoomHtml(c); zoomEl.style.display = 'flex'; fitZoomText(zoomEl);
    wa(zoomEl, [{ transform: 'translate(' + (slot[0] - best[0] - zw / 2) + 'px,' + (slot[1] - best[1] - zh / 2) + 'px) scale(.3)', opacity: 0.4 }, { transform: 'none', opacity: 1 }], { duration: 180, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }
  function hideZoom() { zoomId = null; inspecting = null; zoomEl.style.display = 'none'; zoomEl.style.pointerEvents = ''; }
  zoomEl.addEventListener('click', function () { if (inspecting) return hideZoom(); if (!busy) select(null); });
  // Hold a unit to see its card: what it is, what it does now, and every keyword on it. A Mirage looks like Silence to the other side.
  var inspecting = null;
  function statusKeys(u) {
    var src = u.T.decoy ? silOf(u.team) : u, k = [];
    if (u.pinned) k.push('pinned'); if (u.bleed > 0) k.push('bleed'); if (u.poison > 0) k.push('poison'); if (u.burn) k.push('burn'); if (u.blind) k.push('blinded'); if (u.deluded) k.push('deluded'); if (u.marked) k.push('marked'); if (u.smoked) k.push('smoked'); if (u.brace) k.push('braced');
    return k;
  }
  function inspectHtml(u) {
    var own = u.team === 'you', mine = u.T.decoy && own, key = u.T.decoy ? 'silence' : u.type, d = CARD[key], sl = u.T.decoy ? silOf(u.team) : null;
    var name = mine ? 'Mirage' : d.name, type = mine ? 'SUMMONED · SILENCE' : d.type, cost = mine || u.isLeader ? 0 : d.cost;
    var text = mine ? KW.mirage[1] : d.text + (u.isLeader && d.kind === 'hero' ? ' ' + leaderText(key) : ''), st = statusKeys(u), extra = [];
    if (u.aimed) extra.push('Next attack deals 1 more.'); if (u.rally) extra.push('+' + u.rally + ' damage this turn.'); if (u.kills) extra.push(u.kills + (u.kills === 1 ? ' kill.' : ' kills.'));
    if (u.contract) extra.push('Under ' + (u.contract === 'you' ? 'your' : 'enemy') + ' contract.');
    if (momentumOf(u) > 0) extra.push('Momentum +' + momentumOf(u) + '.'); if (u.enragedOn) extra.push('Enraged: +1 damage.'); if (u.rend) extra.push('Rend ready.');
    var hp = u.T.decoy && !mine ? (sl ? sl.hp : 2) : (mine ? 1 : u.hp), max = u.T.decoy ? 2 : u.max;
    if (mine) max = 1;
    var atk = u.T.decoy ? (mine ? 0 : TYPES.silence.atk + overwatch(u, u.hex)) : attackPower(u), rng = u.T.decoy && !mine ? 1 : effRange(u);
    var foot = '<div class="zstats">' + [['atk', atk], ['hp', hp + '/' + max], ['move', mv(u)], ['range', rng]].map(function (s) { return '<div>' + ico(ICON[s[0]], 13) + '<span>' + s[1] + '</span></div>'; }).join('') + '</div>';
    var stLine = st.length ? '<div class="zst">' + st.map(function (k) { return kwHtml('{' + k + '}'); }).join(' ') + '</div>' : '';
    var gear = (u.gear || []).map(function (g) { return '<div class="zgear"><b>' + CARD[g].name + ':</b> ' + kwHtml(CARD[g].text.replace('{gear}. ', '')) + '</div>'; }).join('');
    var all = text + ' ' + st.map(function (k) { return '{' + k + '}'; }).join(' ') + (gear ? ' {gear} ' + (u.gear || []).map(function (g) { return CARD[g].text; }).join(' ') : '');
    var kb = kwBox(all);
    return '<div class="zhd">' + costHex(cost) + '<div class="znm">' + name + '</div><div class="ztype">' + ico(ICON[mine ? 'unit' : d.kind], 14) + type + '</div></div>' +
      '<div class="ibody"><div class="icol"><div class="zrules">' + stLine + kwHtml(text) + (extra.length ? ' ' + extra.join(' ') : '') + gear + (u.isLeader ? retText(u.type) : '') + '</div>' + foot + '</div>' + (kb ? '<div class="icol ikw">' + kb + '</div>' : '') + '</div>';
  }
  function showInspect(u) {
    if (!u || u.dead || u.type === 'post') return;
    var W = window.innerWidth, H = window.innerHeight, sp = screenOf(u.holder.position.x, 0.7, u.holder.position.z);
    var html = inspectHtml(u), wide = html.indexOf('ikw') >= 0, zw = Math.min(W - 16, wide ? 500 : 280), top = $('top').getBoundingClientRect().bottom + 4, maxH = H - top - 6;
    var d = CARD[u.T.decoy ? 'silence' : u.type];
    zoomEl.className = 'zc insp ' + (u.T.decoy && u.team === 'you' ? 'unit' : d.kind) + (u.team === 'foe' ? ' foeunit' : ''); zoomEl.style.setProperty('--u', '0.8');
    zoomEl.style.width = zw + 'px'; zoomEl.style.height = 'auto'; zoomEl.style.maxHeight = maxH + 'px'; zoomEl.style.top = top + 'px'; zoomEl.style.bottom = 'auto';
    zoomEl.style.left = (wide ? (W - zw) / 2 : (sp[0] < W / 2 ? W - zw - 8 : 8)) + 'px';
    zoomEl.innerHTML = html; zoomEl.style.display = 'flex'; zoomId = 'U' + u.id; inspecting = u;
    var fs = 13; zoomEl.querySelectorAll('.zrules,.ikw').forEach(function (e) { e.style.fontSize = fs + 'px'; });
    while (zoomEl.scrollHeight > maxH + 1 && fs > 9) { fs -= 0.5; zoomEl.querySelectorAll('.zrules,.ikw').forEach(function (e) { e.style.fontSize = fs + 'px'; }); }
    wa(zoomEl, [{ transform: 'scale(.6)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 160, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }
  // An enemy card is shown big in the top corner of the enemy's side, then flies to where it takes effect.
  var foeZoom = $('foeZoom');
  async function foeReveal(c, to) {
    var zs = zoomSize(), zw = Math.round(zs[0] * 0.8), zh = Math.round(zs[1] * 0.8), W = window.innerWidth;
    var x = W - zw - 8, y = Math.min($('top').getBoundingClientRect().bottom + 4, window.innerHeight - zh - 6);
    foeZoom.className = 'zc foe ' + CARD[c.key].kind; foeZoom.style.setProperty('--u', (zw / 236).toFixed(3));
    foeZoom.style.width = zw + 'px'; foeZoom.style.height = zh + 'px'; foeZoom.style.left = x + 'px'; foeZoom.style.top = y + 'px';
    foeZoom.innerHTML = zoomHtml(c, true); foeZoom.style.display = 'flex'; fitZoomText(foeZoom);
    await wa(foeZoom, [{ transform: 'translateX(40px) scale(.6)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 200, easing: 'cubic-bezier(.2,.8,.2,1)' });
    await wait(calm ? 900 : 1100);
    var fc = centre(foeZoom);
    await wa(foeZoom, [{ transform: 'none', opacity: 1 }, { transform: 'translate(' + (to[0] - fc[0]) + 'px,' + (to[1] - fc[1]) + 'px) scale(.2) rotate(-9deg)', opacity: 0.85 }], { duration: 280, easing: 'ease-in', fill: 'forwards' });
    foeZoom.getAnimations && foeZoom.getAnimations().forEach(function (a) { a.cancel(); });
    foeZoom.style.display = 'none'; burstAt(to);
  }
  async function playFx(c, to) {
    var el = els[c.id], from = el ? centre(el) : [window.innerWidth / 2, window.innerHeight - 60];
    if (zoomEl.style.display === 'flex') {
      var zc = centre(zoomEl);
      await wa(zoomEl, [{ transform: 'none', opacity: 1 }, { transform: 'translate(' + (to[0] - zc[0]) + 'px,' + (to[1] - zc[1]) + 'px) scale(.2) rotate(9deg)', opacity: 0.85 }], { duration: 260, easing: 'ease-in', fill: 'forwards' });
      zoomEl.getAnimations && zoomEl.getAnimations().forEach(function (a) { a.cancel(); });
      hideZoom();
    } else await flyCard(c, from, to, { s1: 0.5, duration: 260 });
    burstAt(to);
  }
  function cells() {
    var el = $('cells'), s = '';
    for (var i = 0; i < P.max; i++) {
      var on = i < P.energy;
      s += '<svg aria-hidden="true" width="18" height="20" viewBox="0 0 36 40" style="left:' + (i * 10) + 'px;top:' + ((i % 2) * 14) + 'px' + (on ? ';filter:drop-shadow(0 0 3px rgba(143,191,208,.6))' : '') +
        '"><polygon points="' + HEXP + '" fill="' + (on ? '#8FBFD0' : '#0B0E10') + '" stroke="' + (on ? '#C9E2EC' : '#3A444E') + '" stroke-width="3"></polygon></svg>';
    }
    el.innerHTML = s; el.style.width = (P.max * 10 + 10) + 'px';
  }
  function segs(id, hp, max) { var s = ''; for (var i = 0; i < max; i++) s += '<i' + (i < hp ? ' class="on"' : '') + '></i>'; $(id).innerHTML = s; }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function lock() { busy++; ui(); }
  function unlock() { busy = Math.max(0, busy - 1); ui(); if (!busy && phase === 'you') { if (sel && sel.unit && (sel.unit.dead || (sel.unit.attacked && !stepsFor(sel.unit)))) sel = null; refresh(); tutCheck(); } }
  function ui() {
    var t = $('turn'); t.textContent = phase === 'load' ? 'LOADING' : 'TURN ' + pad(Math.max(turn, 1)); t.className = phase === 'foe' ? 'foe' : '';
    if (!P) return;
    $('en').textContent = P.energy; $('enOf').textContent = '/' + P.max; $('deckN').textContent = P.deck.length; cells();
    if (P.post) { $('hpYou').textContent = P.post.hp; segs('segYou', P.post.hp, P.post.max); }
    if (F && F.post) { $('hpFoe').textContent = F.post.hp; segs('segFoe', F.post.hp, F.post.max); $('foeHand').textContent = F.hand.length; }
    $('bEnd').disabled = phase !== 'you' || busy > 0;
    var bu = $('bUndo'); if (bu) { var was = bu.style.display; bu.style.display = undo && phase === 'you' && !busy && !undo.u.dead && !undo.u.attacked && !undo.from.unit ? '' : 'none'; if (was !== bu.style.display) layoutHand(); }
    P.hand.forEach(function (c) { var b = els[c.id]; if (!b) return; b.classList.toggle('sel', !!(sel && sel.card === c)); b.classList.toggle('no', !!(costOf(c) > P.energy || phase !== 'you' || (c.wait && turn < c.wait))); var cb = b.querySelector('.cost b'); if (cb && !c.leader) cb.textContent = costOf(c); });
    var lb = els.L;
    if (lb) {
      var ls = leaderState(P); lb.classList.toggle('sel', !!(sel && sel.card === LC)); lb.classList.toggle('no', ls !== 'ready' || phase !== 'you'); lb.classList.toggle('waiting', ls === 'wait');
      lb.querySelector('.wt').textContent = ls === 'wait' ? P.leader.avail - turn : '';
    }
    $('postYouL').classList.toggle('on', leaderHome('you')); $('postFoeL').classList.toggle('on', leaderHome('foe'));
  }
  function setPrompt(text) { promptToken++; $('promptText').textContent = text; }
  function flashPrompt(text, ms) { lastFlash = text; setPrompt(text); var tk = promptToken; later(ms || 1500, function () { if (tk === promptToken) setPrompt(defaultPrompt()); }); }
  function statLine(u) {
    if (u.type === 'post') return (u.team === 'you' ? 'YOUR POST' : 'ENEMY POST') + ' · HP ' + u.hp + '/' + u.max + (leaderHome(u.team) ? ' · ' + TYPES[S[u.team].leader.key].name.toUpperCase() + ' INSIDE' : '');
    if (u.T.decoy && u.team === 'you') return 'MIRAGE';
    var sl = u.T.decoy ? silOf(u.team) : null, hp = u.T.decoy ? (sl ? sl.hp : 2) : u.hp, atk = u.T.decoy ? TYPES.silence.atk + overwatch(u, u.hex) : attackPower(u);
    var st = [u.pinned && 'PINNED', u.bleed > 0 && ('BLEED ' + u.bleed + (bleedLit(u) ? ' · WILL HIT' : '')), u.poison > 0 && ('POISON ' + u.poison), u.burn && 'BURNING', u.blind && 'BLINDED', u.brace && 'BRACED', u.aimed && 'AIMED', u.contract && 'CONTRACT', u.enragedOn && 'ENRAGED', u.smoked && 'SMOKED', momentumOf(u) > 0 && 'MOMENTUM +' + momentumOf(u)].concat((u.gear || []).map(function (g) { return CARD[g].name.toUpperCase(); })).filter(Boolean);
    return u.T.name.toUpperCase() + ' · HP ' + hp + '/' + u.max + ' · ATK ' + atk + ' · SPEED ' + mv(u) + ' · RANGE ' + effRange(u) + (st.length ? ' · ' + st.join(' · ') : '');
  }
  function defaultPrompt() {
    if (asking) return asking.prompt;
    if (phase === 'foe') return 'ENEMY MOVE';
    if (phase === 'over') return 'DEMO OVER';
    if (sel && sel.card && sel.card.key === 'onmyown') return sel.dasher ? 'ON MY OWN · TAP WHERE TO DASH' : 'ON MY OWN · TAP A LONE UNIT';
    if (sel && sel.card && sel.card.key === 'swing') return sel.anchor ? 'GRAPPLE SWING · TAP WHERE TO LAND' : 'GRAPPLE SWING · TAP SOMETHING TO HOOK';
    if (sel && sel.card) return sel.spot ? 'SILENCE · TAP A HEX FOR HER MIRAGE' : CARD[sel.card.key].hint;
    if (sel && sel.unit && sel.unit.T.decoy) return 'MIRAGE · TAP A HEX TO MOVE';
    if (sel && sel.unit && !sel.unit.T.atk) return sel.unit.T.name.toUpperCase() + ' · TAP A HEX TO MOVE';
    if (sel && sel.unit) return sel.unit.T.name.toUpperCase() + ' · ' + (sel.unit.attacked ? 'TAP A HEX TO STEP AWAY' : (sel.unit.T.steady && sel.unit.fresh) ? 'TAP A HEX TO MOVE' : !canMove(sel.unit) ? 'TAP AN ENEMY TO ATTACK' : 'TAP A HEX TO MOVE OR AN ENEMY TO ATTACK');
    return 'YOUR MOVE · TAP A CARD OR A UNIT';
  }
  // ---------- what each card can target ----------
  function mirageHexes(h0) { return deployHexes(P).filter(function (h) { return h !== h0; }); }
  function deployHexes(sd) { return hexes.filter(function (h) { return h.kind === 'tile' && !h.block && (!h.unit || (h.unit.team !== sd.team && !sees(sd.team, h.unit))) && hdist(h, sd.postHex) <= 3; }); }
  // Placing a unit on a hidden enemy's hex: it lands on the nearest empty hex next to that enemy instead.
  function landHex(sd, h) {
    if (!h.unit) return h;
    var n = neighbours(h).filter(freeTile).sort(function (a, b) { return hdist(a, sd.postHex) - hdist(b, sd.postHex); })[0];
    if (!n) n = hexes.filter(function (x) { return freeTile(x) && hdist(x, sd.postHex) <= 3; }).sort(function (a, b) { return hdist(a, h) - hdist(b, h); })[0];
    log('BUMP deploy at ' + hexTag(h) + ' -> ' + (n ? hexTag(n) : 'none')); return n || null;
  }
  // Thrown blasts pick a hex, not a unit: any open tile in range, or the enemy post. Area effects need no sight.
  function blastHexes(o, range) { var ep = S[other(o.team)].postHex; return hexes.filter(function (h) { return h !== o.hex && hdist(h, o.hex) <= range && ((h.kind === 'tile' && !h.block) || h === ep); }); }
  function unitsAt(h, d) { return units.filter(function (u) { return !u.dead && u.hex && hdist(u.hex, h) <= d; }); }
  function ownerOf(c) { var o = unitById(c.owner); return o && !o.dead ? o : null; }
  function real(u) { return u.type !== 'post' && !u.T.decoy; }
  function postFree(sd) { var o = sd === S.you ? S.foe : S.you; return hexes.filter(function (h) { return h.kind === 'tile' && !h.block && !h.unit && hdist(h, sd.postHex) === 1; }).sort(function (a, b) { return hdist(a, o.postHex) - hdist(b, o.postHex); }); }
  function targetsFor(sd, c) {
    var o = ownerOf(c), team = sd.team;
    switch (c.key) {
      case 'resupply': return sd.deck.length && sd.post ? [sd.post] : [];
      case 'patch': return alive(team, true).filter(function (u) { return !u.T.decoy && u.hp < u.max && (u.type === 'post' || hdist(u.hex, sd.postHex) <= 6); });
      case 'reinforce': return sd.post && postFree(sd).length ? [sd.post] : [];
      case 'march': return sd.post && !sd.march && alive(team).some(function (a) { return a.T.move && !a.pinned; }) ? [sd.post] : [];
      case 'covering': return sd.post ? foesOf(team, true).filter(function (u) { return canHit(sd.postHex, u, 5, sd.post); }) : [];
      case 'barrage': return sd.post && foesOf(team, true).some(function (u) { return hdist(u.hex, sd.postHex) <= 3; }) ? [sd.post] : [];
      case 'contract': return foesOf(team).filter(function (u) { return u.contract !== team && sees(team, u); });
      case 'suppress': return o ? foesOf(team).filter(function (u) { return canHit(o.hex, u, 3, o) && !u.pinned; }) : [];
      case 'brace': return o && !o.brace ? [o.hex].concat(o.pinned ? [] : neighbours(o.hex).filter(function (h) { return h.kind === 'tile' && !h.block && !h.unit; })) : [];
      case 'dressing': return o ? alive(team).filter(function (u) { return u !== o && real(u) && u.hp < u.max && hdist(u.hex, o.hex) === 1; }) : [];
      case 'frag': return o ? blastHexes(o, 3) : [];
      case 'oldtricks': return o ? foesOf(team, true).filter(function (u) { return canHit(o.hex, u, effRange(o), o); }) : [];
      case 'aimed': return o && !o.attacked && !o.aimed ? [o] : [];
      case 'rally': return o && alive(team).some(function (a) { return a !== o && hdist(a.hex, o.hex) === 1; }) ? [o] : [];
      case 'charge': return o && alive(team).some(function (a) { return a.didAttack && !a.dead; }) ? [o] : [];
      case 'doubletap': return o && o.attacked ? [o] : [];
      case 'gas': return o ? blastHexes(o, 2) : [];
      case 'mirage': return o ? hexes.filter(function (h) { return h.kind === 'tile' && !h.block && !h.unit && hdist(h, o.hex) <= 2; }) : [];
      case 'blind': return o ? foesOf(team).filter(function (u) { return !u.blind && canHit(o.hex, u, 2, o); }) : [];
      case 'shakedown': return sd.post ? [sd.post] : [];
      case 'rumble': return sd.post && !sd.rumble ? [sd.post] : [];
      case 'payday': return sd.deck.length && sd.post ? [sd.post] : [];
      case 'bloodties': return sd.deck.length && sd.post ? [sd.post] : [];
      case 'tripwire': return hexes.filter(function (h) { return freeTile(h) && !h.trap && !h.bomb && alive(team).some(function (a) { return hdist(a.hex, h) === 1; }); });
      case 'detonate': return c.bomb && bombs.indexOf(c.bomb) >= 0 ? [c.bomb.hex] : [];
      case 'stitchup': return alive(team).filter(function (u) { return real(u) && u.hp < u.max && hdist(u.hex, sd.postHex) <= 6; });
      case 'ambush': return foesOf(team).filter(function (u) { return hdist(u.hex, sd.postHex) <= 4 && sees(team, u) && neighbours(u.hex).some(freeTile); });
      case 'burnout': case 'nitro': return o && canGo(o) ? [o] : [];
      case 'cutthrough': return o && !o.pinned ? lineHexes(o, 3, true) : [];
      case 'rideordie': return o && !sd.rod ? [o] : [];
      case 'markt': return o ? foesOf(team).filter(function (u) { return canHit(o.hex, u, 3, o) && !(u.marked && u.markCard); }) : [];
      case 'delusion': return o && foesOf(team).some(function (e) { return hdist(e.hex, o.hex) <= 2 && !e.deluded; }) ? [o] : [];
      case 'nobrakes': return o && !sd.noBrakes ? [o] : [];
      case 'singularity': return o && foesOf(team).some(function (e) { return hdist(e.hex, o.hex) <= 3; }) ? [o] : [];
      case 'burndown': return o && foesOf(team).some(function (e) { return e.burn; }) ? [o] : [];
      case 'pitstop': return o ? [o] : [];
      case 'boosters': return o && !o.pinned ? lineHexes(o, 3, false) : [];
      case 'spinkick': return o && foesOf(team).some(function (e) { return hdist(e.hex, o.hex) === 1; }) ? [o] : [];
      case 'pull': return o ? foesOf(team).filter(function (u) { return canHit(o.hex, u, 3, o) && hdist(u.hex, o.hex) > 1; }) : [];
      case 'repulse': return o && foesOf(team).some(function (e) { return hdist(e.hex, o.hex) === 1; }) ? [o] : [];
      case 'molotov': return o ? blastHexes(o, 3) : [];
      case 'bomb': return o ? hexes.filter(function (h) { return freeTile(h) && !h.bomb && hdist(h, o.hex) <= 2; }) : [];
      case 'luckyfind': return o && sd.deck.length ? [o] : [];
      case 'tuneup': return o ? alive(team).filter(function (u) { return u !== o && u.T.move && hdist(u.hex, o.hex) <= 2; }) : [];
      case 'shove': return o ? foesOf(team).filter(function (u) { return canHit(o.hex, u, 1, o); }) : [];
      case 'potshot': return o ? foesOf(team, true).filter(function (u) { return canHit(o.hex, u, 3, o); }) : [];
      case 'rend': return o && !o.attacked && !o.rend ? [o] : [];
      case 'throw': return o ? foesOf(team).filter(function (u) { return canHit(o.hex, u, 1, o) && throwSpot(o, u); }) : [];
      case 'maul': return o && !o.attacked && !o.maul ? [o] : [];
      case 'hook': return o ? hookTargets(o) : [];
      case 'ripout': return o ? foesOf(team).filter(function (u) { return u.bleed > 0 && hdist(u.hex, o.hex) === 1 && sees(team, u); }) : [];
      case 'gutreel': return o && !o.gutUsed && !o.pinned ? neighbours(o.hex).filter(function (h) { return h.kind === 'tile' && !h.block; }) : [];
      case 'shackle': return o ? foesOf(team).filter(function (u) { return hdist(u.hex, o.hex) === 1 && !u.pinned && sees(team, u); }) : [];
      case 'pounce': return o ? foesOf(team).filter(function (u) { return u.bleed > 0 && sees(team, u) && !!dashNext(o, u, 2); }) : [];
      case 'rundown': return o && !sd.rundown ? [o] : [];
      case 'dose': return o ? alive(team).filter(function (u) { return real(u) && hdist(u.hex, o.hex) === 1; }) : [];
      case 'sample': return o ? units.filter(function (u) { return !u.dead && u !== o && u.type !== 'post' && u.hex && hdist(u.hex, o.hex) <= 2 && (u.team === team || sees(team, u)); }) : [];
      case 'breakthrough': return o ? [o] : [];
      case 'openwounds': return sd.post && foesOf(team).some(function (e) { return e.bleed > 0; }) ? [sd.post] : [];
      case 'sedative': return foesOf(team).filter(function (u) { return sees(team, u) && alive(team).some(function (a) { return real(a) && hdist(a.hex, u.hex) <= 3; }); });
      case 'firebomb': return fireHexes(team);
      case 'swing': return o && !o.pinned ? Array.from(swingSpots(o).keys()) : [];
      case 'ricochet': return o ? foesOf(team).filter(function (u) { return canHit(o.hex, u, effRange(o), o); }) : [];
      case 'bulletstorm': return o && foesOf(team).some(function (u) { return hdist(u.hex, o.hex) <= effRange(o) && sees(team, u); }) ? [o] : [];
      case 'reload': return o ? [o] : [];
      case 'hollow': case 'armour': case 'jumppack': return alive(team).filter(function (u) { return (u.gear || []).indexOf(c.key) < 0; });
      case 'travellight': return sd.deck.length && sd.post ? [sd.post] : [];
      case 'secondwind': return sd.post && sd.leader.away && leaderState(sd) === 'wait' ? [sd.post] : [];
      case 'smoke': return alive(team).filter(function (u) { return !u.smoked; });
      case 'onmyown': return alive(team).filter(function (u) { return u.T.move && !u.pinned && lone(u, 2) && dashSpots(u).size; });
      case 'laylow': return alive(team);
    }
    return [];
  }
  // Straight lines from a unit: free hexes up to n away along each of the six directions. Gliders pass over anything.
  function lineHexes(o, n, glide) {
    var out = [];
    DIRS.forEach(function (d) {
      for (var k = 1; k <= n; k++) {
        var h = stepHex(o.hex, d, k); if (!h || h.kind !== 'tile') break;
        if (h.block || h.unit) { if (glide) continue; break; }
        out.push(h);
      }
    });
    return out;
  }
  // No other unit of yours (Mirages count) within n hexes.
  // Dash up to its Speed: every hex it could reach with its full Speed from where it stands.
  function dashSpots(u) { return reach(u, mv(u)); }
  // Why On My Own has no target, named exactly.
  function omoWhy() {
    var lonely = alive(P.team).filter(function (u) { return u.T.move && lone(u, 2); });
    if (!lonely.length) return 'NO UNIT OF YOURS IS ALONE';
    if (lonely.every(function (u) { return u.pinned; })) return lonely.length > 1 ? 'YOUR LONE UNITS ARE PINNED' : tag2(lonely[0]) + ' IS PINNED';
    return 'NO FREE HEX TO DASH TO';
  }
  function tag2(u) { return (u.T.name || u.type).toUpperCase(); }
  function lone(u, n) { return !alive(u.team).some(function (a) { return a !== u && hdist(a.hex, u.hex) <= n; }); }
  // Swing: hook anything within 3 (a unit, an obstacle or a post) and swing round it, keeping the same distance, to a free hex. Shortest swing wins.
  var SWING_MAX = 4;
  function swingAnchors(o) { return hexes.filter(function (h) { var d = hdist(h, o.hex); return d >= 1 && d <= 3 && (h.block || (h.unit && h.unit !== o && (h.unit.type === 'post' || h.unit.T.hookable))) && anchorSpots(o, h).size; }); }
  function swingSpots(o) {
    var out = new Map();
    swingAnchors(o).forEach(function (a) { anchorSpots(o, a).forEach(function (v, h) { var old = out.get(h); if (!old || v.path.length < old.path.length) out.set(h, v); }); });
    return out;
  }
  function anchorSpots(o, a) {
    var out = new Map();
    (function () {
      var d = hdist(a, o.hex), par = new Map(), q = [o.hex]; par.set(o.hex, null);
      while (q.length) {
        var cur = q.shift();
        neighbours(cur).forEach(function (n) { if (par.has(n) || n.kind !== 'tile' || hdist(n, a) !== d) return; par.set(n, cur); q.push(n); });
      }
      par.forEach(function (pp, h) {
        if (h === o.hex || !freeTile(h)) return;
        var path = pathTo(par, h, o.hex); if (path.length > SWING_MAX) return;
        out.set(h, { anchor: a, path: path });
      });
    })();
    return out;
  }
  function reRing(u) {
    var faint = u.ring.userData.faint, sv = u.ring.userData.sel.visible; scene.remove(u.ring);
    u.ring = ring(u.team, u.max, faint); u.ring.position.set(u.holder.position.x, 0, u.holder.position.z); u.ring.userData.sel.visible = sv; scene.add(u.ring); setPips(u); updateStatus(u);
  }
  function nearestFoe(u, h, withPost) {
    return foesOf(u.team, withPost).filter(function (t) { return canHit(h, t, effRange(u), u); }).sort(function (a, b) { return hdist(a.hex, h) - hdist(b.hex, h) || a.hp - b.hp; })[0] || null;
  }
  // Ricochet: the chain of hits from the first target, each to the nearest unhit enemy unit within 2, 1 less each time.
  function ricoChain(o, t) {
    var out = [], d = attackPower(o, o.hex), cur = t;
    while (cur && d > 0) {
      out.push({ t: cur, d: d }); d--; var last = cur;
      cur = foesOf(o.team).filter(function (e) { return out.every(function (x) { return x.t !== e; }) && canHit(last.hex, e, 2, o); }).sort(function (a, b) { return hdist(a.hex, last.hex) - hdist(b.hex, last.hex); })[0];
    }
    return out;
  }
  // Lay Low: the unit leaves the board without dying; a leader goes back into the post.
  async function liftOff(u) {
    var sd = S[u.team]; u.dead = true; u.gone = true; u.bleed = 0; log('LAY LOW ' + tag(u));
    cutCards(u);
    if (u.type === 'silence') miragesOf(u.team).forEach(function (m) { m.dead = true; die(m); });
    var k = proxies.indexOf(u.proxy); if (k >= 0) proxies.splice(k, 1); scene.remove(u.proxy);
    ringFx(u.hex, BONE, 0.3, 1.2, 0.45); pop('LAY LOW', u.hex, hTop(u), 'word');
    var y0 = u.holder.position.y;
    await tween(0.4, function (q) { u.holder.position.y = y0 + q * 0.8; u.holder.scale.setScalar(Math.max(0.02, 1 - q)); });
    scene.remove(u.ring); u.holder.visible = false; scene.remove(u.holder); u.hex.unit = null;
    if (u.T.decoy) return;
    var hp = Math.min(u.T.hp, u.hp + 2);
    if (u.isLeader) {
      sd.leader.unit = null; sd.gyb = false; sd.leader.away = true; sd.leader.avail = turn + Math.ceil(retWait(u.type, sd.leader.deaths + 1) / 2); sd.leader.hp = hp;
      ringFx(sd.postHex, sd.team === 'you' ? VERD : BRASS, 0.6, 1.2, 0.6); log('leader back in post, out again on turn ' + sd.leader.avail);
      if (sd === P) syncHand(); else ui(); return;
    }
    var c = mk(u.cardKey || u.type); c.hp = hp; c.wait = turn + 1;
    if (sd.hand.length < HAND_MAX) { sd.hand.push(c); if (sd === P) { syncHand(); flyIn(c, screenOf(u.hex.x, 1, u.hex.z), false, 0); } else ui(); }
    else { sd.deck.splice(Math.floor(Math.random() * (sd.deck.length + 1)), 0, c); ui(); }
  }
  var chainLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), new THREE.LineBasicMaterial({ color: 0xCDD5D5 })); chainLine.visible = false; chainLine.frustumCulled = false; scene.add(chainLine);
  async function chainFx(o, t, fromPos) {
    var a = fromPos || new THREE.Vector3(o.holder.position.x, 1.1, o.holder.position.z), b = new THREE.Vector3(t.holder.position.x, 0.9, t.holder.position.z), p = chainLine.geometry.attributes.position;
    chainLine.visible = true;
    await tween(0.22, function (k) { p.setXYZ(0, a.x, a.y, a.z); p.setXYZ(1, a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, a.z + (b.z - a.z) * k); p.needsUpdate = true; });
    later(280, function () { chainLine.visible = false; });
  }
  var rope = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), new THREE.LineBasicMaterial({ color: BONE })); rope.visible = false; rope.frustumCulled = false; scene.add(rope);
  function lineTo(a, b) { var k = hdist(a, b), dr = (b.r - a.r) / k, dd = (b.dx - a.dx) / k, p = []; for (var i = 1; i <= k; i++) p.push(hexAt(a.r + dr * i, a.dx + dd * i)); return p; }
  // Throw: straight away from the Wrecker, over anything, to the farthest free hex up to 3 away.
  function throwSpot(o, t) { var d = dirFrom(o.hex, t.hex), last = null; for (var k = 1; k <= 3; k++) { var h = stepHex(t.hex, d, k); if (!h) break; if (freeTile(h)) last = h; } return last; }
  // A unit can still use extra movement: not Pinned, and either it hasn't attacked or it may keep moving after attacking.
  // Speed only helps before attacking, except Drive-By, which keeps using its Speed after an attack.
  function canGo(u) { return !!u.T.move && !u.pinned && (!u.attacked || !!u.T.driveby); }
  function boost(t, n) { t.bonusMove = (t.bonusMove || 0) + n; if (t.attacked && t.T.driveby) t.runLeft += n; }
  // Hayato's gravity: black rings with a pale bone rim.
  function gravFx(h, out) { ringFx(h, INK, out ? 0.4 : 1.6, out ? 2.6 : -0.7, 0.5); ringFx(h, BONE, out ? 0.5 : 1.7, out ? 2.6 : -0.7, 0.5); }
  var NO_TARGET = { resupply: 'YOUR DECK IS EMPTY', patch: 'NOTHING NEAR YOUR POST IS DAMAGED', contract: 'NO ENEMY UNIT TO MARK', covering: 'NO ENEMY WITHIN 5 OF YOUR POST', reinforce: 'NO FREE HEX NEXT TO YOUR POST', march: 'ALREADY PLAYED THIS TURN', barrage: 'NO ENEMY WITHIN 3 OF YOUR POST', suppress: 'NO ENEMY WITHIN 3 OF ITS OPERATOR', brace: 'ITS POINTMAN IS ALREADY BRACED',
    dressing: 'NO WOUNDED ALLY NEXT TO ITS MEDIC', frag: 'NO ENEMY WITHIN 3 OF ITS DEMOLITIONIST', oldtricks: 'NO ENEMY IN ITS VETERAN’S RANGE', aimed: 'SENTINEL HAS ALREADY ATTACKED', rally: 'NO ALLY NEXT TO SENTINEL',
    charge: 'NO UNIT HAS ATTACKED YET', doubletap: 'PREDATOR HAS NOT ATTACKED YET', gas: 'NO ENEMY WITHIN 2 OF PREDATOR', mirage: 'NO FREE HEX NEAR SILENCE', blind: 'NO ENEMY WITHIN 2 OF SILENCE',
    rumble: 'ALREADY RUMBLING', payday: 'YOUR DECK IS EMPTY', bloodties: 'YOUR DECK IS EMPTY', tripwire: 'NO EMPTY HEX NEXT TO YOUR UNITS', stitchup: 'NOTHING NEAR YOUR POST IS DAMAGED', ambush: 'NO ENEMY WITHIN 4 OF YOUR POST', burnout: 'IVAN CANNOT USE SPEED NOW', nitro: 'ITS RIDER CANNOT USE SPEED NOW', detonate: 'THE CHARGE HAS GONE OFF',
    cutthrough: 'NO CLEAR LINE FOR IVAN', rideordie: 'ALREADY RIDING', markt: 'NO ENEMY WITHIN 3 OF PREDATOR', delusion: 'NO ENEMY WITHIN 2 OF SILENCE', nobrakes: 'ALREADY PLAYED THIS TURN', singularity: 'NO ENEMY WITHIN 3 OF HAYATO', burndown: 'NO ENEMY IS BURNING', pitstop: 'MOXIE IS NOT ON THE BOARD', boosters: 'NO CLEAR LINE FOR CELINE', spinkick: 'NO ENEMY NEXT TO CELINE', pull: 'NO ENEMY WITHIN 3 OF HAYATO', repulse: 'NO ENEMY NEXT TO HAYATO',
    molotov: 'NO ENEMY WITHIN 3 OF SPIKE', bomb: 'NO EMPTY HEX NEAR SPIKE', luckyfind: 'YOUR DECK IS EMPTY', tuneup: 'NO ALLY WITHIN 2 OF MOXIE', shove: 'NO ENEMY NEXT TO ITS BRUISER', potshot: 'NO ENEMY WITHIN 3 OF ITS SLINGER', rend: 'ITS BRAWLER HAS ALREADY ATTACKED',
    throw: 'NO ENEMY NEXT TO ITS WRECKER', swing: 'NOTHING FOR CHAE TO HOOK', ricochet: 'NO ENEMY UNIT IN CHAE’S RANGE', bulletstorm: 'NO ENEMY UNIT IN CHAE’S RANGE',
    hollow: 'ALL YOUR UNITS HAVE HOLLOW POINTS', armour: 'ALL YOUR UNITS HAVE LIGHT ARMOUR', jumppack: 'ALL YOUR UNITS HAVE A JUMP PACK', travellight: 'YOUR DECK IS EMPTY', smoke: 'NO UNIT TO SMOKE', onmyown: 'NO UNIT OF YOURS IS ALONE', laylow: 'NO UNIT TO LAY LOW', secondwind: 'YOUR LEADER IS NOT WAITING',
    maul: 'ITS MAULER HAS ALREADY ATTACKED', hook: 'NO ENEMY IN A STRAIGHT LINE WITHIN 3', ripout: 'NO BLEEDING ENEMY NEXT TO VARGOKK', gutreel: 'ONCE EACH TIME HE IS DEPLOYED', shackle: 'NO ENEMY NEXT TO ZOGOKK', pounce: 'NO BLEEDING ENEMY IN REACH', rundown: 'ALREADY PLAYED THIS TURN', dose: 'NO ALLY NEXT TO SILAS', sample: 'NO UNIT WITHIN 2 OF SILAS', breakthrough: 'SILAS IS NOT ON THE BOARD', openwounds: 'NO ENEMY IS BLEEDING', sedative: 'NO ENEMY WITHIN 3 OF YOUR UNITS', firebomb: 'NO HEX WITHIN 3 OF YOUR UNITS' };
  function friendlyCard(key) { return ['resupply', 'barrage', 'reinforce', 'march', 'patch', 'brace', 'dressing', 'aimed', 'rally', 'charge', 'doubletap', 'mirage', 'shakedown', 'rumble', 'payday', 'bloodties', 'tripwire', 'detonate', 'stitchup', 'burnout', 'nitro', 'cutthrough', 'rideordie', 'boosters', 'spinkick', 'repulse', 'bomb', 'luckyfind', 'tuneup', 'rend', 'swing', 'bulletstorm', 'reload', 'hollow', 'armour', 'jumppack', 'travellight', 'smoke', 'onmyown', 'laylow', 'secondwind', 'delusion', 'nobrakes', 'singularity', 'burndown', 'pitstop', 'maul', 'gutreel', 'rundown', 'dose', 'breakthrough', 'openwounds', 'firebomb'].indexOf(key) >= 0; }
  function unitTargets(u) { return u.attacked || !u.T.atk || (u.T.steady && (u.moved || u.fresh)) ? [] : (u.deluded ? deludedTargets(u, u.hex) : foesOf(u.team, true)).filter(function (t) { return canHit(u.hex, t, effRange(u), u); }); }
  // Deluded: it can only attack the nearest unit (friend or foe) that it can see. Posts are not units.
  function deludedTargets(u, h) {
    var all = units.filter(function (x) { return !x.dead && x !== u && x.type !== 'post' && sees(u.team, x); }), near = 1e9;
    all.forEach(function (x) { near = Math.min(near, hdist(x.hex, h)); });
    return all.filter(function (x) { return hdist(x.hex, h) === near; });
  }
  // Movement is a budget for the turn: a unit may split it into several moves before it attacks.
  function mv(u) { if (!u.T.move) return 0; var sd = S[u.team]; return u.T.move + (sd && sd.rod ? 1 : 0) + (u.bonusMove || 0) + (u.jump ? 1 : 0); }
  function left(u) { return Math.max(0, mv(u) - (u.mvUsed || 0)); }
  // Forced March gives each unit a Dash 1 it can use at any point this turn, on top of its Speed (spent after its Speed or post-attack move).
  function normalSteps(u) { return u.attacked ? (u.runLeft || 0) : left(u); }
  function stepsFor(u) { return normalSteps(u) + (u.dashLeft || 0); }
  function canMove(u) { return !!u.T.move && !u.pinned && stepsFor(u) > 0; }
  function refresh() {
    clearHL(); units.forEach(function (u) { u.ring.userData.sel.visible = false; });
    if (asking) { asking.opts.forEach(function (h) { setHL(h, 'move'); }); asking.keep.forEach(function (h) { setHL(h, 'own'); }); }
    else if (phase === 'you' && sel) {
      if (sel.card) {
        var c = sel.card, d = CARD[c.key];
        if (d.unit && sel.spot) { setHL(sel.spot, 'own'); mirageHexes(sel.spot).forEach(function (h) { setHL(h, 'move'); }); }
        else if (d.unit) deployHexes(P).forEach(function (h) { setHL(h, 'move'); });
        else if (c.key === 'onmyown') {
          if (sel.dasher) { setHL(sel.dasher.hex, 'own'); dashSpots(sel.dasher).forEach(function (v, h) { setHL(h, 'move'); }); }
          else targetsFor(P, c).forEach(function (u) { setHL(u.hex, 'move'); });
        }
        else if (c.key === 'swing' && ownerOf(c)) {
          if (sel.anchor) { setHL(sel.anchor, 'own'); anchorSpots(ownerOf(c), sel.anchor).forEach(function (v, h) { setHL(h, 'move'); shotPips(h, Math.floor(v.path.length / 2)); }); }
          else swingAnchors(ownerOf(c)).forEach(function (h) { setHL(h, 'target'); });
          ownerOf(c).ring.userData.sel.visible = true;
        }
        else {
          targetsFor(P, c).forEach(function (u) { var h = u.hex || u; setHL(h, friendlyCard(c.key) ? 'move' : 'target'); });
          var o = ownerOf(c); if (o) o.ring.userData.sel.visible = true; else if (d.art === 'post' && !P.postHex.hl) setHL(P.postHex, 'own');
        }
      } else if (sel.unit) {
        var u = sel.unit; u.ring.userData.sel.visible = true;
        var hot = u.bleed && !bleedLit(u);
        if (canMove(u)) { sel.reach = reach(u, stepsFor(u)); sel.reach.forEach(function (par, h) { setHL(h, 'move'); if (hot) { h.fill.material.color.setHex(ST_COL.bleed); h.mark.material.color.setHex(ST_COL.bleed); } }); } else sel.reach = null;
        sel.rd = P.rundown && u.rdAvail && !u.pinned ? rdSpots(u) : null;
        if (sel.rd) sel.rd.forEach(function (par, h) { if (!h.hl) { setHL(h, 'move'); if (hot) { h.fill.material.color.setHex(ST_COL.bleed); h.mark.material.color.setHex(ST_COL.bleed); } } });
        var tg = unitTargets(u); tg.forEach(function (t) { setHL(t.hex, 'target'); });
      }
    }
    units.forEach(function (u) { if (u.team === 'you' && u.type !== 'post') u.ring.userData.band.material.opacity = (u.attacked && !stepsFor(u)) || u.T.decoy ? 0.35 : 1; });
    if (sel && sel.card && phase === 'you') { if (zoomId !== sel.card.id) showZoom(sel.card); } else if (!inspecting) hideZoom();
    setPrompt(defaultPrompt()); ui();
  }
  function select(s) { var same = s && sel && s.card && sel.card === s.card; sel = s; if (!same) hideZoom(); refresh(); }
  // Taps are recorded too (TAP lines), so a game review shows cards looked at or refused, not only cards played.
  function tapCard(c) {
    if (phase !== 'you' || busy) return;
    if (!tutLets(c.leader ? 'leader' : 'card:' + c.key) && !(sel && sel.card === c)) { tutNudge(); return; }
    var r = tapCard2(c); log('TAP ' + c.key + (sel && sel.card === c ? ' (selected)' : ' -> ' + (lastFlash || 'deselected'))); lastFlash = ''; return r;
  }
  var lastFlash = '';
  function tapCard2(c) {
    if (sel && sel.card === c) return select(null);
    var d = CARD[c.key];
    if (c.leader) {
      var ls = leaderState(P);
      if (ls === 'wait') { select(null); return flashPrompt(CARD[P.leader.key].name.toUpperCase() + ' · READY ON TURN ' + P.leader.avail, 2200); }
      if (!deployHexes(P).length) { select(null); return flashPrompt('NO FREE HEX NEAR YOUR POST', 2200); }
      return select({ card: c });
    }
    if (c.wait && turn < c.wait) { select(null); return flashPrompt(d.name.toUpperCase() + ' · BACK NEXT TURN', 2200); }
    if (costOf(c) > P.energy) { select(null); return flashPrompt('NOT ENOUGH ENERGY · ' + d.name.toUpperCase() + ' COSTS ' + costOf(c)); }
    if (d.unit ? !deployHexes(P).length : !targetsFor(P, c).length) { select(null); return flashPrompt(d.unit ? 'NO FREE HEX NEAR YOUR POST' : c.key === 'march' && !P.march ? 'NO UNIT CAN DASH' : c.key === 'onmyown' ? omoWhy() : NO_TARGET[c.key], 2200); }
    select({ card: c });
  }
  async function spend(c, to) {
    sel = null; clearHL(); units.forEach(function (u) { u.ring.userData.sel.visible = false; });
    await playFx(c, to);
    if (!c.leader) P.hand.splice(P.hand.indexOf(c), 1);
    syncHand(); setPrompt(defaultPrompt());
  }
  async function pay(sd, c, to) {
    // the unit whose skill this is gestures as it is played (any later attack or wave clip takes over)
    var ow = c.owner && ownerOf(c);
    if (ow && ow.T.anims && ow.T.anims.cast && ow.holder.userData.key === 'idle') { anim(ow, 'cast', true); later(950, function () { if (!ow.dead && ow.holder.userData.key === 'cast') anim(ow, 'idle'); }); }
    if (sd.team === 'you') undo = null;
    var cost = costOf(c); sd.energy -= cost; if (CARD[c.key].kind === 'skill' && postBonus(sd.team, 'moxie')) sd.scrapUsed = true;
    log((sd.team === 'you' ? 'PLAY ' : 'AI PLAYS ') + c.key + ' (' + cost + ') energy left ' + sd.energy);
    if (sd.team === 'you') await spend(c, to);
    else { var i = sd.hand.indexOf(c); if (i >= 0) sd.hand.splice(i, 1); ui(); await foeReveal(c, to); }
  }
  function cutCards(u) {
    var sd = S[u.team]; if (!sd) return;
    var inDeck = sd.deck.filter(function (c) { return c.owner === u.id; });
    sd.deck = sd.deck.filter(function (c) { return c.owner !== u.id; });
    var gone = sd.hand.filter(function (c) { return c.owner === u.id; });
    sd.hand = sd.hand.filter(function (c) { return c.owner !== u.id; });
    if (sd !== P) { ui(); return; }
    if (inDeck.length) { var pc = centre(pileEl); flyCard(inDeck[0], pc, [pc[0], pc[1] - 70], { back: true, fade: true, s0: 0.6, s1: 0.7, duration: 520 }); }
    if (!gone.length && !inDeck.length) return;
    gone.forEach(function (c) { if (els[c.id]) els[c.id].classList.add('cut'); });
    pop('SKILL CARDS CUT', u.hex, 2.3, 'word');
    if (sel && sel.card && sel.card.owner === u.id) { sel = null; hideZoom(); }
    later(520, function () { gone.forEach(function (c) { if (els[c.id]) { els[c.id].remove(); delete els[c.id]; } }); syncHand(); });
    ui();
  }
  // A leader who falls goes back into the post; Covering Fire comes back at once and he can be sent out again after 2, then 3, then 4 turns.
  function retreat(u) {
    var sd = S[u.team]; sd.leader.unit = null; sd.leader.deaths++; sd.gyb = false;
    sd.leader.away = true; sd.leader.avail = turn + retWait(u.type, sd.leader.deaths);
    log('LEADER RETREATS ' + tag(u) + ' back on turn ' + sd.leader.avail);
    pop('RETREATS', u.hex, 2.5, 'word'); ringFx(sd.postHex, sd.team === 'you' ? VERD : BRASS, 0.6, 1.2, 0.6);
    if (sd === P) later(900, syncHand); else ui();
  }
  function payContract(u) {
    var sd = S[u.contract]; if (!sd) return;
    if (phase === sd.team) sd.energy += 1; else sd.bonus += 1;
    log('CONTRACT PAID to ' + sd.team);
    pop('CONTRACT PAID', u.hex, 2.9, 'word'); draw(sd, 1); ui();
  }
  function grant(sd, u) {
    var list = (SKILLS[u.type] || []).slice(), from = screenOf(u.hex.x, 1.0, u.hex.z), toHand = [];
    function intoDeck(c) { sd.deck.splice(Math.floor(Math.random() * (sd.deck.length + 1)), 0, c); }
    list.forEach(function (sk) {
      var a = mk(sk, u.id), b = mk(sk, u.id);
      if (sd.hand.length < HAND_MAX) { sd.hand.push(a); toHand.push(a); } else intoDeck(a);
      intoDeck(b);
      if (sd === P) flyCard(b, from, centre(pileEl), { s0: 0.3, s1: 0.58, flipToBack: true, duration: 460 }).then(function () { pilePulse(); ui(); });
    });
    if (u.isLeader) leaderSkills(u.type).forEach(function (k) { var l = mk(k, u.id); if (sd.hand.length < HAND_MAX) { sd.hand.push(l); toHand.push(l); } else intoDeck(l); });
    if (sd === P && toHand.length) {
      syncHand();
      toHand.forEach(function (c, i) { els[c.id].classList.add('new'); flyIn(c, from, false, i * 140); later(1600, function () { if (els[c.id]) els[c.id].classList.remove('new'); }); });
    }
    ui();
  }
  async function deploy(sd, c, hex, mhex) {
    hex = landHex(sd, hex); if (!hex) return; if (mhex) { mhex = mhex === hex ? null : landHex(sd, mhex); if (mhex === hex) mhex = null; }
    lock(); await pay(sd, c, screenOf(hex.x, 0.4, hex.z));
    var type = CARD[c.key].unit, u = spawn(type, sd.team, hex, type !== 'silence'), dc = null; u.fresh = true;
    if (type === 'silence') {
      if (!mhex) {
        var spots = deployHexes(sd).filter(function (h) { return h !== hex; });
        spots.sort(function (a, b) { return threatAt(a, u) - threatAt(b, u) || hdist(b, hex) - hdist(a, hex); });
        mhex = spots[0];
      }
      if (mhex) {
        dc = spawn('decoy', sd.team, mhex, false); setPips(dc);
        log('free mirage at ' + hexTag(dc.hex)); growIn(dc);
      }
      growIn(u);
    }
    u.cardKey = c.leader ? null : c.key;
    if (c.hp) { u.hp = Math.min(u.max, c.hp); setPips(u); }
    if (c.leader && sd.leader.hp) { u.hp = Math.min(u.max, sd.leader.hp); sd.leader.hp = 0; setPips(u); }
    if (postBonus(sd.team, 'hayato') && !c.leader && u.T.move) { u.bonusMove = (u.bonusMove || 0) + 1; log('lift +1 speed ' + tag(u)); later(600, function () { pop('LIFT +1', u.hex, hTop(u) + 0.3, 'word'); }); }
    if (c.leader) { sd.leader.unit = u; u.isLeader = true; log('LEADER DEPLOYS ' + tag(u)); }
    else log('deploys ' + tag(u));
    await wait(520); faceDefault(u); if (dc) dc.holder.rotation.y = u.holder.rotation.y; grant(sd, u);
    await wait(SKILLS[type] ? 480 : 200); await trapCheck([u, dc]); unlock();
    return u;
  }
  function from(o, sd) { return o ? screenOf(o.hex.x, 1.0, o.hex.z) : screenOf(sd.postHex.x, 1.0, sd.postHex.z); }
  function wordAt(u, text) { pop(text, u.hex, hTop(u), 'word'); }
  var CAST = {
    resupply: async function (sd, c) { lock(); await pay(sd, c, from(null, sd)); ringFx(sd.postHex, VERD, 0.6, 0.8, 0.5); await draw(sd, 2); unlock(); },
    patch: async function (sd, c, t) { lock(); await pay(sd, c, from(t, sd)); heal(t, t.type === 'post' ? 1 : 2); await wait(450); unlock(); },
    reinforce: async function (sd, c) {
      lock(); await pay(sd, c, from(null, sd));
      var spots = postFree(sd).slice(0, 2);
      for (var i = 0; i < spots.length; i++) { var r = spawn('recruit', sd.team, spots[i], true); r.fresh = true; log('reinforcement ' + tag(r)); await wait(260); faceDefault(r); await trapCheck([r]); }
      await wait(300); unlock();
    },
    march: async function (sd, c) {
      lock(); await pay(sd, c, from(null, sd)); sd.march = true; log('forced march');
      ringFx(sd.postHex, sd.team === 'you' ? VERD : BRASS, 0.6, 3.6, 0.6);
      alive(sd.team).forEach(function (a) { if (a.T.move) { a.dashLeft = (a.dashLeft || 0) + 1; pop('DASH 1', a.hex, hTop(a), 'word'); } });
      await wait(450); ui(); unlock();
    },
    covering: async function (sd, c, t) {
      var p = sd.post; lock(); await pay(sd, c, from(null, sd));
      for (var i = 0; i < 2; i++) { shot(p, t, true); await wait(120); }
      log('covering fire on ' + tag(t)); damage(t, reduce(t, 2, true), p); await wait(450); if (t.dead) await die(t); unlock();
    },
    barrage: async function (sd, c) {
      var p = sd.post; lock(); await pay(sd, c, from(null, sd));
      var hit = foesOf(sd.team, true).filter(function (u) { return hdist(u.hex, sd.postHex) <= 3; });
      ringFx(sd.postHex, 0xFFE7A8, 0.5, 4.4, 0.6); if (!calm) shake = 0.22;
      for (var i = 0; i < hit.length; i++) { shot(p, hit[i]); await wait(90); }
      log('barrage hits ' + hit.length); hit.forEach(function (u) { damage(u, reduce(u, 1, true), p); });
      await wait(500); for (var j = 0; j < hit.length; j++) if (hit[j].dead) await die(hit[j]);
      unlock();
    },
    contract: async function (sd, c, t) { lock(); await pay(sd, c, from(t, sd)); t.contract = sd.team; updateStatus(t); pop('CONTRACT', t.hex, hTop(t), 'word'); log('contract on ' + tag(t)); await wait(500); unlock(); },
    suppress: async function (sd, c, t) {
      var o = ownerOf(c); lock(); await pay(sd, c, from(o, sd));
      faceTo(o, t); anim(o, 'attack', true);
      for (var i = 0; i < 3; i++) { await wait(110); shot(o, t); t.flash.value = 0.8; tween(0.15, function (k) { t.flash.value = 0.8 * (1 - k); }); }
      t.pinned = true; updateStatus(t); wordAt(t, 'PINNED'); log('pins ' + tag(t));
      await wait(380); anim(o, 'idle'); unlock();
    },
    brace: async function (sd, c, h) {
      var t = ownerOf(c); lock(); await pay(sd, c, from(t, sd));
      if (h !== t.hex) await moveUnit(t, h, [h]);
      t.brace = true; updateStatus(t); ringFx(t.hex, 0x8b9899, 0.5, 0.5, 0.5); wordAt(t, 'BRACED'); await wait(450); unlock(); },
    dressing: async function (sd, c, t) { var o = ownerOf(c); lock(); await pay(sd, c, from(o, sd)); faceTo(o, t); heal(t, 2); await wait(450); unlock(); },
    frag: async function (sd, c, t) {
      var o = ownerOf(c), h = t; lock(); await pay(sd, c, from(o, sd)); faceTo(o, { hex: h }); anim(o, 'attack', true);
      await lobTo(o, h); log('frag at ' + hexTag(h)); var hit = unitsAt(h, 1).filter(function (u) { return u.team !== sd.team; });
      ringFx(h, 0xFFE7A8, 0.5, 3.4, 0.45); if (!calm) shake = 0.26;
      hit.forEach(function (u) { damage(u, reduce(u, u.hex === h ? 2 : 1, true), o); });
      await wait(520); if (!o.dead) anim(o, 'idle');
      var all = hit; for (var j = 0; j < all.length; j++) if (all[j].dead) await die(all[j]);
      unlock();
    },
    oldtricks: async function (sd, c, t) {
      var o = ownerOf(c); lock(); await pay(sd, c, from(o, sd)); await strike(o, t);
      if (!o.dead) heal(o, 2); await wait(400); unlock();
    },
    aimed: async function (sd, c, t) { lock(); await pay(sd, c, from(t, sd)); t.aimed = true; ringFx(t.hex, BONE, 0.3, 0.9, 0.5); wordAt(t, 'AIMED SHOT'); await wait(450); unlock(); },
    rally: async function (sd, c, t) {
      lock(); await pay(sd, c, from(t, sd)); ringFx(t.hex, sd.team === 'you' ? VERD : BRASS, 0.6, 2.2, 0.6); wordAt(t, 'RALLY');
      alive(sd.team).forEach(function (a) { if (a !== t && hdist(a.hex, t.hex) === 1) { a.rally = (a.rally || 0) + 1; pop('+1', a.hex, hTop(a), 'word'); } });
      await wait(500); unlock();
    },
    charge: async function (sd, c, t) {
      lock(); await pay(sd, c, from(t, sd)); ringFx(t.hex, sd.team === 'you' ? VERD : BRASS, 0.6, 3.6, 0.7); wordAt(t, 'LEAD THE CHARGE'); if (!calm) shake = 0.2;
      alive(sd.team).forEach(function (a) { if (a.attacked) { a.attacked = false; a.runLeft = 0; } else if (a.didAttack) a.extraAtk = (a.extraAtk || 0) + 1; });
      await wait(600); unlock();
    },
    doubletap: async function (sd, c, t) { lock(); await pay(sd, c, from(t, sd)); t.attacked = false; t.runLeft = 0; wordAt(t, 'DOUBLE TAP'); await wait(400); unlock(); },
    gas: async function (sd, c, t) {
      var o = ownerOf(c), h = t; lock(); await pay(sd, c, from(o, sd)); faceTo(o, { hex: h });
      await lobTo(o, h, ST_COL.poison); log('gas at ' + hexTag(h)); var hit = unitsAt(h, 1).filter(function (u) { return u.team !== sd.team; });
      ringFx(h, ST_COL.poison, 0.5, 3.0, 0.7);
      hit.forEach(function (u) { damage(u, reduce(u, 1, true), o); if (u.type !== 'post' && !u.dead) { u.poison = (u.poison || 0) + 2; updateStatus(u); later(250, function () { pop('POISON 2', u.hex, hTop(u) + 0.45, 'word poison'); }); } });
      await wait(650); for (var j = 0; j < hit.length; j++) if (hit[j].dead) await die(hit[j]);
      unlock();
    },
    mirage: async function (sd, c, h) {
      var o = ownerOf(c); lock(); await pay(sd, c, screenOf(h.x, 0.4, h.z));
      await mirageFlow(o, h); await wait(200); unlock();
    },
    blind: async function (sd, c, t) {
      var o = ownerOf(c); lock(); await pay(sd, c, from(o, sd)); faceTo(o, t); ringFx(t.hex, ST_COL.blind, 0.3, 1.0, 0.5);
      t.blind = true; updateStatus(t); pop('BLINDED', t.hex, hTop(t), 'word blinded'); log('blinds ' + tag(t)); await wait(450); unlock();
    }
    ,
    // ---------- Koshkul Syndicate ----------
    maul: async function (sd, c, t) { lock(); await pay(sd, c, from(t, sd)); t.maul = true; ringFx(t.hex, ST_COL.bleed, 0.3, 0.9, 0.5); wordAt(t, 'MAUL'); await wait(400); unlock(); },
    hook: async function (sd, c, t) {
      var o = ownerOf(c); lock(); await pay(sd, c, from(o, sd)); faceTo(o, t); anim(o, 'attack', true);
      await chainFx(o, t); log('hook ' + tag(t));
      var d1 = reduce(t, 1, true); damage(t, d1, o); hitBleed(o, t, d1); await wait(200);
      if (!t.dead) await pushUnit(t, o.hex, 1, true);
      if (!t.dead && !o.dead && hdist(o.hex, t.hex) > 1) { var dd = dashNext(o, t, 3); if (dd && dd.path.length) { log('hook dash ' + tag(o)); await moveUnit(o, dd.h, dd.path, 'run', 0.12); } }
      if (!t.dead && !o.dead && hdist(o.hex, t.hex) === 1) { faceTo(o, t); anim(o, 'attack', true); await wait(200); slashFx(o, t); var d2 = reduce(t, 1, true); damage(t, d2, o); hitBleed(o, t, d2); }
      await wait(420); if (!o.dead) { anim(o, 'idle'); faceDefault(o); }
      if (t.dead) { await die(t); if (t.gone) onKill(o, t); }
      unlock();
    },
    ripout: async function (sd, c, t) {
      var o = ownerOf(c); lock(); await pay(sd, c, from(o, sd)); faceTo(o, t); anim(o, 'attack', true); await wait(220);
      var n = t.bleed || 0; slashFx(o, t); wordAt(t, 'RIP OUT'); log('rip out ' + tag(t) + ' bleed ' + n);
      damage(t, reduce(t, n, true), o); clearBleed(t);
      await wait(450); if (!o.dead) anim(o, 'idle');
      if (t.dead) { await die(t); if (t.gone) onKill(o, t); }
      unlock();
    },
    gutreel: async function (sd, c, h) {
      var o = ownerOf(c); lock(); await pay(sd, c, screenOf(h.x, 0.4, h.z)); o.gutUsed = true; log('gut and reel leap to ' + hexTag(h));
      var a = o.hex, sw = h.unit && h.unit !== o ? h.unit : null;
      if (sw) { log('gut and reel swaps ' + tag(sw)); h.unit = null; }
      a.unit = null; o.hex = h; h.unit = o; if (o.bleed) o.bleedMoved = true;
      if (sw) { sw.hex = a; a.unit = sw; if (sw.bleed) sw.bleedMoved = true; }
      anim(o, 'run'); var ox = a.x, oz = a.z;
      await tween(0.32, function (k) { o.holder.position.x = ox + (h.x - ox) * k; o.holder.position.z = oz + (h.z - oz) * k; o.holder.position.y = Math.sin(k * Math.PI) * 0.9; if (sw) { sw.holder.position.x = h.x + (ox - h.x) * k; sw.holder.position.z = h.z + (oz - h.z) * k; } });
      o.holder.position.y = 0; anim(o, 'attack', true); if (!calm) shake = 0.2; if (sw && !sw.dead) faceDefault(sw);
      var r0 = o.holder.rotation.y; tween(0.4, function (k) { o.holder.rotation.y = r0 + k * Math.PI * 2; });
      ringFx(o.hex, BONE, 0.5, 1.6, 0.4); wordAt(o, 'GUT AND REEL');
      var near = foesOf(sd.team).filter(function (e) { return hdist(e.hex, o.hex) === 1; });
      near.forEach(function (e) { slashFx(o, e); var dd = reduce(e, 1, true); damage(e, dd, o); hitBleed(o, e, dd); });
      await wait(500);
      for (var j = 0; j < near.length; j++) if (near[j].dead) { await die(near[j]); if (near[j].gone) onKill(o, near[j]); }
      if (o.dead || phase === 'over') { unlock(); return; }
      var opts = reelTargets(o), t = null;
      if (opts.length) {
        if (sd === P && !autoYou) { var th = await askHex(opts.map(function (x) { return x.hex; }), [], 'GUT AND REEL · TAP AN ENEMY IN A STRAIGHT LINE'); t = th && th.unit; }
        else t = opts.slice().sort(function (x, y) { return kills(y, reduce(y, 1, false) * 2) - kills(x, reduce(x, 1, false) * 2); })[0];
        if (t && !t.dead && t.team !== sd.team) await reelIn(o, t);
      }
      if (!o.dead) { anim(o, 'idle'); faceDefault(o); } unlock();
    },
    shackle: async function (sd, c, t) {
      var o = ownerOf(c); lock(); await pay(sd, c, from(o, sd)); faceTo(o, t); anim(o, 'attack', true); await wait(220);
      t.pinned = true; updateStatus(t); ringFx(t.hex, 0x8b9899, 0.3, 0.8, 0.5); wordAt(t, 'SHACKLED'); log('shackle pins ' + tag(t));
      await wait(400); if (!o.dead) anim(o, 'idle'); unlock();
    },
    pounce: async function (sd, c, t) {
      var o = ownerOf(c), dd = dashNext(o, t, 2); lock(); await pay(sd, c, from(o, sd));
      if (dd && dd.path.length) { log('pounce dash ' + tag(o)); await moveUnit(o, dd.h, dd.path, 'run', 0.12); }
      if (!o.dead && !t.dead && hdist(o.hex, t.hex) === 1) { wordAt(o, 'POUNCE'); log('pounce ' + tag(o) + ' -> ' + tag(t)); await strike(o, t); }
      unlock();
    },
    rundown: async function (sd, c, t) {
      lock(); await pay(sd, c, from(t, sd)); sd.rundown = true; alive(sd.team).forEach(function (a) { a.rdAvail = true; });
      ringFx(t.hex, teamCol(sd.team), 0.6, 3.0, 0.6); wordAt(t, 'RUN THEM DOWN'); log('run them down'); await wait(450); ui(); unlock();
    },
    dose: async function (sd, c, t) {
      var o = ownerOf(c); lock(); await pay(sd, c, from(o, sd)); faceTo(o, t); ringFx(t.hex, ST_COL.poison, 0.4, 0.8, 0.5); wordAt(t, 'DOSE');
      t.rally = (t.rally || 0) + 1; boost(t, 1); log('dose ' + tag(t)); await wait(350);
      damage(t, 1, null, 'dose'); await wait(350); if (t.dead) await die(t); ui(); unlock();
    },
    sample: async function (sd, c, t) { var o = ownerOf(c); lock(); await pay(sd, c, from(o, sd)); log('sample ' + tag(t)); await doSample(sd, t, o); unlock(); },
    breakthrough: async function (sd, c, t) {
      lock(); await pay(sd, c, from(t, sd)); wordAt(t, 'BREAKTHROUGH'); ringFx(t.hex, ST_COL.poison, 0.6, 2.6, 0.6);
      var near = foesOf(sd.team).filter(function (e) { return hdist(e.hex, t.hex) <= 2; }), pick;
      if (sd === P && !autoYou) pick = await askChoice('BREAKTHROUGH', [['draw', 'DRAW 2 CARDS'], ['energy', 'GAIN 2 ENERGY'], ['poison', 'POISON 2 WITHIN 2']]);
      else { var seenN = near.filter(function (e) { return sees(sd.team, e) && real(e); }).length; pick = seenN >= 2 ? 'poison' : sd.hand.length <= 3 && sd.deck.length ? 'draw' : 'energy'; }
      log('breakthrough: ' + pick);
      if (pick === 'draw') await draw(sd, 2);
      else if (pick === 'energy') { sd.energy += 2; pop('+2 ENERGY', sd.postHex, 2.2, 'word'); }
      else near.forEach(function (e) { if (e.type === 'post') return; e.poison = (e.poison || 0) + 2; updateStatus(e); if (!hiddenFromYou(e)) pop('POISON 2', e.hex, hTop(e) + 0.45, 'word poison'); log('breakthrough poisons ' + tag(e)); });
      await wait(450); ui(); unlock();
    },
    openwounds: async function (sd, c) {
      lock(); await pay(sd, c, from(null, sd)); log('open wounds');
      foesOf(sd.team).filter(function (e) { return e.bleed > 0; }).forEach(function (e) { ringFx(e.hex, ST_COL.bleed, 0.3, 0.9, 0.5); applyBleed(e, 1); });
      await wait(500); unlock();
    },
    sedative: async function (sd, c, t) {
      var o = nearestOwn(sd.team, t.hex); lock(); await pay(sd, c, from(o, sd));
      if (o) { faceTo(o, t); shot(o, t); } await wait(150);
      t.poison = (t.poison || 0) + 1; t.pinned = true; updateStatus(t); ringFx(t.hex, ST_COL.poison, 0.3, 0.8, 0.5); if (!hiddenFromYou(t)) wordAt(t, 'SEDATED'); log('sedative on ' + tag(t));
      await wait(400); unlock();
    },
    firebomb: async function (sd, c, h) {
      var o = nearestOwn(sd.team, h); lock(); await pay(sd, c, from(o, sd));
      if (o) { faceTo(o, { hex: h }); anim(o, 'attack', true); await lobTo(o, h, ST_COL.burn); }
      log('firebomb at ' + hexTag(h)); ringFx(h, ST_COL.burn, 0.5, 2.6, 0.6);
      unitsAt(h, 1).filter(function (x) { return x.type !== 'post'; }).forEach(setBurn);
      await wait(500); if (o && !o.dead) anim(o, 'idle'); unlock();
    },
    // ---------- Skarrian Gangs ----------
    shakedown: async function (sd, c) {
      lock(); await pay(sd, c, from(null, sd)); var o = S[other(sd.team)]; sd.bonus += 1; o.malus = (o.malus || 0) + 1; log('shakedown');
      pop('+1', sd.postHex, 2.0, 'word'); pop('−1', o.postHex, 2.0, 'word'); ringFx(o.postHex, GANG_PINK, 0.6, 1.2, 0.5); await wait(450); ui(); unlock();
    },
    // Tripwire and Charge are hidden: the opponent sees the card played, never where.
    tripwire: async function (sd, c, h) { var me = sd === P; lock(); await pay(sd, c, me ? screenOf(h.x, 0.4, h.z) : from(null, sd)); addTrap(h, sd.team); if (me) ringFx(h, BONE, 0.3, 0.8, 0.4); log('tripwire at ' + hexTag(h)); await wait(350); unlock(); },
    detonate: async function (sd, c, h) { lock(); await pay(sd, c, from(null, sd)); var b = c.bomb; if (b && b.team === 'foe') b.mesh.visible = true; await explodeBomb(b); unlock(); },
    stitchup: async function (sd, c, t) { lock(); await pay(sd, c, from(t, sd)); heal(t, 2); await wait(450); unlock(); },
    rumble: async function (sd, c) {
      lock(); await pay(sd, c, from(null, sd)); sd.rumble = true; log('rumble'); ringFx(sd.postHex, GANG_PINK, 0.6, 3.6, 0.6);
      alive(sd.team).forEach(function (a) { if (a.T.gangup) pop('RUMBLE', a.hex, hTop(a), 'word'); }); await wait(450); ui(); unlock();
    },
    bloodties: async function (sd, c) {
      lock(); await pay(sd, c, from(null, sd)); ringFx(sd.postHex, GANG_PINK, 0.6, 0.8, 0.5);
      var fam = sd.deck.filter(function (x) { return FAMILY.indexOf(x.key) >= 0; });
      if (fam.length) { var pick = fam[Math.floor(Math.random() * fam.length)]; log('blood ties draws ' + pick.key); await drawCard(sd, pick); }
      else { log('blood ties: no family left'); await draw(sd, 1); }
      unlock();
    },
    payday: async function (sd, c) { lock(); await pay(sd, c, from(null, sd)); ringFx(sd.postHex, VERD, 0.6, 0.8, 0.5); await draw(sd, 2); unlock(); },
    ambush: async function (sd, c, t) {
      lock(); await pay(sd, c, from(t, sd));
      var spots = neighbours(t.hex).filter(freeTile).sort(function (a, b) { return hdist(a, sd.postHex) - hdist(b, sd.postHex); }).slice(0, 2);
      for (var i = 0; i < spots.length; i++) { var r = spawn('punk', sd.team, spots[i], true); r.fresh = true; log('ambush ' + tag(r)); await wait(260); faceDefault(r); await trapCheck([r]); }
      await wait(300); unlock();
    },
    burnout: async function (sd, c, t) { lock(); await pay(sd, c, from(t, sd)); boost(t, 2); wordAt(t, '+2 SPEED'); await wait(400); ui(); unlock(); },
    nitro: async function (sd, c, t) { lock(); await pay(sd, c, from(t, sd)); boost(t, 2); wordAt(t, '+2 SPEED'); await wait(400); ui(); unlock(); },
    cutthrough: async function (sd, c, h) {
      var o = ownerOf(c); lock(); await pay(sd, c, from(o, sd));
      var path = lineTo(o.hex, h), hit = path.map(function (p) { return p.unit; }).filter(function (x) { return x && x.team !== o.team && x.type !== 'post'; });
      o.moved = true; o.run = (o.run || 0) + path.length; anim(o, 'attack', true);
      await moveUnit(o, h, path, 'attack', 0.09);
      var endI = path.indexOf(o.hex); hit = hit.filter(function (x) { return path.indexOf(x.hex) < endI; });
      hit.forEach(function (x) { slashFx(o, x); damage(x, reduce(x, 1, true), o); });
      await wait(450); for (var j = 0; j < hit.length; j++) if (hit[j].dead) { await die(hit[j]); if (hit[j].gone) onKill(o, hit[j]); }
      unlock();
    },
    rideordie: async function (sd, c, t) {
      lock(); await pay(sd, c, from(t, sd)); sd.rod = true; sd.rodTake = true; log('ride or die');
      ringFx(t.hex, teamCol(sd.team), 0.6, 3.6, 0.7); wordAt(t, 'RIDE OR DIE'); if (!calm) shake = 0.2;
      alive(sd.team).forEach(function (a) { if (a !== t) pop('+1', a.hex, hTop(a), 'word'); if (a.attacked && a.T.driveby) a.runLeft += 1; });
      await wait(550); ui(); unlock();
    },
    markt: async function (sd, c, t) {
      var o = ownerOf(c); lock(); await pay(sd, c, from(o, sd)); faceTo(o, t); markUnit(t, sd.team, 1, { team: sd.team, owner: o.id }); ringFx(t.hex, ST_COL.burn, 0.3, 0.9, 0.5); log('mark target ' + tag(t)); await wait(450); unlock();
    },
    delusion: async function (sd, c, t) {
      lock(); await pay(sd, c, from(t, sd)); ringFx(t.hex, ST_COL.blind, 0.6, 3.0, 0.7); wordAt(t, 'MASS DELUSION');
      var hit = foesOf(sd.team).filter(function (e) { return hdist(e.hex, t.hex) <= 2; });
      hit.forEach(function (e) { e.blind = true; e.deluded = true; updateStatus(e); if (!hiddenFromYou(e)) pop('DELUDED', e.hex, hTop(e), 'word blinded'); log('deludes ' + tag(e)); });
      await wait(550); unlock();
    },
    nobrakes: async function (sd, c, t) { lock(); await pay(sd, c, from(t, sd)); sd.noBrakes = true; log('no brakes'); ringFx(t.hex, teamCol(sd.team), 0.6, 3.0, 0.6); wordAt(t, 'NO BRAKES'); await wait(450); ui(); unlock(); },
    singularity: async function (sd, c, t) {
      lock(); await pay(sd, c, from(t, sd)); gravFx(t.hex); wordAt(t, 'SINGULARITY'); if (!calm) shake = 0.22;
      var hit = foesOf(sd.team).filter(function (e) { return hdist(e.hex, t.hex) <= 3; }).sort(function (a, b) { return hdist(a.hex, t.hex) - hdist(b.hex, t.hex); });
      for (var i = 0; i < hit.length; i++) { var e = hit[i]; if (e.dead) continue; var pp = pullPath(e, t.hex, 2); if (pp.length) { log('pull ' + tag(e) + ' ' + pp.length); await moveUnit(e, pp[pp.length - 1], pp, 'hit', 0.08); } }
      hit.forEach(function (e) { if (!e.dead) { e.pinned = true; updateStatus(e); pop('PINNED', e.hex, hTop(e), 'word'); log('singularity pins ' + tag(e)); } });
      await wait(400); unlock();
    },
    burndown: async function (sd, c, t) {
      lock(); await pay(sd, c, from(t, sd)); wordAt(t, 'BURN IT DOWN');
      var hot = foesOf(sd.team).filter(function (e) { return e.burn; });
      hot.forEach(function (e) { ringFx(e.hex, ST_COL.burn, 0.4, 1.6, 0.5); damage(e, reduce(e, 2, true), t); });
      hot.forEach(function (e) { units.filter(function (x) { return !x.dead && x !== e && x.type !== 'post' && hdist(x.hex, e.hex) === 1; }).forEach(setBurn); });
      await wait(550); for (var j = 0; j < hot.length; j++) if (hot[j].dead) await die(hot[j]);
      unlock();
    },
    pitstop: async function (sd, c, t) {
      lock(); await pay(sd, c, from(t, sd)); ringFx(t.hex, VERD, 0.6, 3.0, 0.6); wordAt(t, 'PIT STOP');
      alive(sd.team).filter(function (a) { return hdist(a.hex, t.hex) <= 2; }).forEach(function (a) { if (real(a) && a.hp < a.max) heal(a, 2); if (a.T.move) { a.bonusMove = (a.bonusMove || 0) + 1; if (a.attacked && a.T.driveby) a.runLeft += 1; } });
      await wait(500); ui(); unlock();
    },
    boosters: async function (sd, c, h) {
      var o = ownerOf(c); lock(); await pay(sd, c, from(o, sd)); var path = lineTo(o.hex, h);
      o.moved = true; o.run = (o.run || 0) + path.length; ringFx(o.hex, GANG_PINK, 0.3, 0.8, 0.4);
      await moveUnit(o, h, path, 'run', 0.1); await wait(200); unlock();
    },
    spinkick: async function (sd, c, t) {
      lock(); await pay(sd, c, from(t, sd)); var dmg = 1 + momentumOf(t); t.run = 0;
      var hit = foesOf(sd.team).filter(function (e) { return hdist(e.hex, t.hex) === 1; });
      anim(t, 'kick', true); ringFx(t.hex, BONE, 0.5, 1.6, 0.4); await wait(260);
      log('spin kick for ' + dmg); hit.forEach(function (e) { slashFx(t, e); damage(e, reduce(e, dmg, true), t); });
      await wait(500); if (!t.dead) anim(t, 'idle');
      for (var j = 0; j < hit.length; j++) if (hit[j].dead) { await die(hit[j]); if (hit[j].gone) onKill(t, hit[j]); }
      unlock();
    },
    pull: async function (sd, c, t) {
      var o = ownerOf(c); lock(); await pay(sd, c, from(o, sd)); faceTo(o, t); gravFx(t.hex);
      var pp = pullPath(t, o.hex, 2); if (pp.length) { log('pull ' + tag(t) + ' ' + pp.length); await moveUnit(t, pp[pp.length - 1], pp, 'hit', 0.1); }
      await wait(250); unlock();
    },
    repulse: async function (sd, c, t) {
      lock(); await pay(sd, c, from(t, sd)); gravFx(t.hex, true);
      var hit = foesOf(sd.team).filter(function (e) { return hdist(e.hex, t.hex) === 1; }).sort(function (a, b) { return hdist(b.hex, t.hex) - hdist(a.hex, t.hex); });
      var bumped = [];
      for (var i = 0; i < hit.length; i++) { var lp = await pushUnit(hit[i], t.hex, 2, false); if (lp.bumped && !hit[i].dead) bumped.push(hit[i]); }
      bumped.forEach(function (e) { damage(e, reduce(e, 1, true), t); });
      await wait(400); for (var j = 0; j < bumped.length; j++) if (bumped[j].dead) await die(bumped[j]);
      unlock();
    },
    molotov: async function (sd, c, t) {
      var o = ownerOf(c), h = t; lock(); await pay(sd, c, from(o, sd)); faceTo(o, { hex: h }); anim(o, 'attack', true);
      await lobTo(o, h, ST_COL.burn); log('molotov at ' + hexTag(h)); ringFx(h, ST_COL.burn, 0.5, 2.6, 0.6);
      unitsAt(h, 1).filter(function (x) { return x.type !== 'post'; }).forEach(setBurn);
      await wait(500); if (!o.dead) anim(o, 'idle'); unlock();
    },
    bomb: async function (sd, c, h) {
      var o = ownerOf(c), me = sd === P; lock(); await pay(sd, c, me ? screenOf(h.x, 0.4, h.z) : from(o, sd));
      if (me) { faceTo(o, { hex: h }); await lobTo(o, h, 0x15191b); }
      var b = addBomb(h, sd.team); log('charge at ' + hexTag(h)); if (me) ringFx(h, ST_COL.burn, 0.3, 0.8, 0.4);
      if (sd.hand.length < HAND_MAX) { var dc = mk('detonate'); dc.bomb = b; sd.hand.push(dc); if (me) { syncHand(); flyIn(dc, from(o, sd), true, 0); } else ui(); }
      await wait(300); unlock();
    },
    luckyfind: async function (sd, c, t) { lock(); await pay(sd, c, from(t, sd)); anim(t, 'wave', true); wordAt(t, 'LUCKY FIND'); await draw(sd, 2); await wait(300); if (!t.dead) anim(t, 'idle'); unlock(); },
    tuneup: async function (sd, c, t) {
      var o = ownerOf(c); lock(); await pay(sd, c, from(o, sd)); faceTo(o, t); anim(o, 'wave', true);
      boost(t, 2); t.brace = true; updateStatus(t); ringFx(t.hex, 0x8b9899, 0.5, 0.5, 0.5); wordAt(t, 'TUNED UP'); await wait(450); if (!o.dead) anim(o, 'idle'); ui(); unlock();
    },
    shove: async function (sd, c, t) {
      var o = ownerOf(c); lock(); await pay(sd, c, from(o, sd)); faceTo(o, t); anim(o, 'attack', true); await wait(200);
      await pushUnit(t, o.hex, 2, false); if (!o.dead) anim(o, 'idle'); unlock();
    },
    potshot: async function (sd, c, t) {
      var o = ownerOf(c); lock(); await pay(sd, c, from(o, sd)); faceTo(o, t); anim(o, 'attack', true); await wait(140);
      shot(o, t); damage(t, reduce(t, 1, true), o); await wait(450); if (!o.dead) anim(o, 'idle'); if (t.dead) { await die(t); if (t.gone) onKill(o, t); } unlock();
    },
    rend: async function (sd, c, t) { lock(); await pay(sd, c, from(t, sd)); t.rend = true; ringFx(t.hex, SKAR, 0.3, 0.9, 0.5); wordAt(t, 'RAKE'); await wait(400); unlock(); },
    throw: async function (sd, c, t) {
      var o = ownerOf(c), land = throwSpot(o, t); lock(); await pay(sd, c, from(o, sd)); faceTo(o, t); anim(o, 'attack', true); await wait(220);
      log('throw ' + tag(t) + ' -> ' + hexTag(land));
      var a = t.hex; a.unit = null; t.hex = land; land.unit = t; if (t.bleed) t.bleedMoved = true; anim(t, 'hit', true);
      await tween(0.45, function (k) { t.holder.position.x = a.x + (land.x - a.x) * k; t.holder.position.z = a.z + (land.z - a.z) * k; t.holder.position.y = Math.sin(k * Math.PI) * 1.6; t.holder.rotation.z = k * Math.PI * 2; });
      t.holder.position.set(land.x, 0, land.z); t.holder.rotation.z = 0; ringFx(land, BONE, 0.5, 2.4, 0.4); if (!calm) shake = 0.25;
      var tw = watcher(t, land); if (tw) await overwatchShot(tw, t);
      var hit = (t.dead ? [] : [t]).concat(units.filter(function (x) { return !x.dead && x !== t && x.type !== 'post' && hdist(x.hex, land) === 1; }));
      hit.forEach(function (x) { damage(x, reduce(x, 1, true), o); });
      await wait(450); if (!o.dead) anim(o, 'idle'); faceDefault(t);
      for (var j = 0; j < hit.length; j++) if (hit[j].dead) { await die(hit[j]); if (hit[j].gone) onKill(o, hit[j]); }
      if (!t.dead && land.trap && land.trap.team !== t.team) await springTrap(t, land);
      unlock();
    },
    swing: async function (sd, c, dest) {
      var o = ownerOf(c), sp = (c.anchor && anchorSpots(o, c.anchor).get(dest)) || swingSpots(o).get(dest), a = sp.anchor, path = sp.path, start = o.hex, killed = false, dead = [];
      lock(); await pay(sd, c, from(o, sd)); log('swing ' + tag(o) + ' round ' + hexTag(a) + ' -> ' + hexTag(dest));
      start.unit = null; o.hex = dest; dest.unit = o; if (o.bleed) o.bleedMoved = true; o.didSwing = true; anim(o, 'run');
      var ay = a.unit ? Math.min(1.2, hTop(a.unit) - 0.4) : 1.0, pts = rope.geometry.attributes.position;
      function ropeAt() { pts.setXYZ(0, o.holder.position.x, 0.95 + o.holder.position.y, o.holder.position.z); pts.setXYZ(1, a.x, ay, a.z); pts.needsUpdate = true; }
      rope.visible = true; ropeAt();
      var px = start.x, pz = start.z;
      for (var i = 0; i < path.length; i++) {
        var h = path[i], sx = px, sz = pz; face(o, h.x - sx, h.z - sz);
        await tween(0.16, function (k) { o.holder.position.x = sx + (h.x - sx) * k; o.holder.position.z = sz + (h.z - sz) * k; o.holder.position.y = 0.35 * Math.sin(((i + k) / path.length) * Math.PI); ropeAt(); });
        px = h.x; pz = h.z;
        if ((i + 1) % 2 === 0) {
          var t = nearestFoe(o, h, true);
          if (t) { face(o, t.hex.x - h.x, t.hex.z - h.z); shot(o, t); damage(t, reduce(t, 1, true), o); if (t.dead) { dead.push(t); if (real(t)) killed = true; } }
        }
      }
      rope.visible = false; o.holder.position.set(dest.x, 0, dest.z); anim(o, 'idle'); faceDefault(o); ringFx(dest, BONE, 0.4, 0.8, 0.35);
      for (var j = 0; j < dead.length; j++) { await die(dead[j]); if (dead[j].gone) onKill(o, dead[j]); }
      if (killed && !o.dead && phase !== 'over' && sd.hand.length < HAND_MAX) {
        var back = mk('swing', o.id); sd.hand.push(back); log('swing returns');
        if (sd === P) { syncHand(); flyIn(back, from(o, sd), false, 0); } else ui();
      }
      var w = !o.dead && watcher(o, dest); if (w) await overwatchShot(w, o);
      if (!o.dead && dest.trap && dest.trap.team !== o.team) await springTrap(o, dest);
      unlock();
    },
    ricochet: async function (sd, c, t) {
      var o = ownerOf(c), chain = ricoChain(o, t), prev = o; lock(); await pay(sd, c, from(o, sd)); faceTo(o, t); anim(o, 'attack', true); o.didRico = true;
      for (var i = 0; i < chain.length; i++) {
        var x = chain[i]; await wait(i ? 130 : 140); shot(prev, x.t); damage(x.t, reduce(x.t, x.d, true), o); prev = x.t;
      }
      await wait(430); if (!o.dead) anim(o, 'idle');
      for (var j = 0; j < chain.length; j++) if (chain[j].t.dead) { await die(chain[j].t); if (chain[j].t.gone) onKill(o, chain[j].t); }
      unlock();
    },
    bulletstorm: async function (sd, c, o) {
      lock(); await pay(sd, c, from(o, sd));
      var hit = foesOf(sd.team).filter(function (e) { return hdist(e.hex, o.hex) <= effRange(o); }), dmg = attackPower(o, o.hex), r0 = o.holder.rotation.y;
      log('bullet storm for ' + dmg + ' x2 on ' + hit.length); anim(o, 'attack');
      ringFx(o.hex, 0xFFE7A8, 0.5, 2.6, 0.6);
      await tween(0.9, function (k) { o.holder.rotation.y = r0 + k * Math.PI * 4; });
      // Two volleys, clearly apart: every enemy in range is hit once, then again (a unit killed by the first volley is not shot again).
      for (var n = 0; n < 2; n++) {
        if (n) { log('bullet storm second volley'); wordAt(o, 'SECOND VOLLEY'); await tween(0.35, function (k) { o.holder.rotation.y = r0 + Math.PI * 4 + k * Math.PI * 2; }); }
        for (var i = 0; i < hit.length; i++) { if (hit[i].dead) continue; shot(o, hit[i], n === 1); damage(hit[i], reduce(hit[i], dmg, true), o); await wait(140); }
        await wait(350);
      }
      await wait(400); if (!o.dead) { anim(o, 'idle'); faceDefault(o); }
      for (var j = 0; j < hit.length; j++) if (hit[j].dead) { await die(hit[j]); if (hit[j].gone) onKill(o, hit[j]); }
      unlock();
    },
    reload: async function (sd, c, o) {
      lock(); await pay(sd, c, from(o, sd));
      o.pinned = false; o.pinHold = false; o.burn = false; o.poison = 0; o.blind = false; updateStatus(o);
      if (o.attacked) o.attacked = false; else if (o.didAttack) o.extraAtk = (o.extraAtk || 0) + 1;   // nothing to reload before her first shot
      ringFx(o.hex, BONE, 0.4, 1.0, 0.45); wordAt(o, 'RELOAD'); log('reload ' + tag(o));
      var got = [];
      ['swing', 'ricochet'].forEach(function (k) { if (sd.hand.length < HAND_MAX) { var n = mk(k, o.id); sd.hand.push(n); got.push(n); } });
      if (sd === P) { syncHand(); got.forEach(function (n, i) { flyIn(n, from(o, sd), false, i * 140); }); } else ui();
      await wait(450); unlock();
    },
    hollow: async function (sd, c, t) { await gearUp(sd, c, t, function () { t.hollow = true; }); },
    armour: async function (sd, c, t) { await gearUp(sd, c, t, function () { t.max += 2; t.hp += 2; reRing(t); }); },
    jumppack: async function (sd, c, t) { await gearUp(sd, c, t, function () { t.jump = true; }); },
    secondwind: async function (sd, c) {
      lock(); await pay(sd, c, from(null, sd));
      sd.leader.avail -= 1; ringFx(sd.postHex, VERD, 0.6, 0.8, 0.5); log('second wind: leader back on turn ' + sd.leader.avail);
      pop('SECOND WIND', sd.postHex, 2.2, 'word'); damage(sd.post, 3, null, 'second wind'); await wait(500);
      if (sd.post.dead) { await die(sd.post); unlock(); return; }
      syncHand(); unlock();
    },
    travellight: async function (sd, c) {
      lock(); await pay(sd, c, from(null, sd));
      var behind = alive(sd.team).length < alive(other(sd.team)).length;
      ringFx(sd.postHex, VERD, 0.6, 0.8, 0.5); log('travel light draws 1' + (behind ? ' + a unit' : '')); await draw(sd, 1);
      if (behind) {
        var uc = sd.deck.filter(function (x) { var k = CARD[x.key].kind; return k === 'unit' || k === 'hero'; })[0];
        if (uc) { log('travel light draws unit ' + uc.key); await drawCard(sd, uc); } else { log('travel light: no unit card left'); await draw(sd, 1); }
      }
      unlock();
    },
    smoke: async function (sd, c, t) {
      lock(); await pay(sd, c, from(t, sd)); t.smoked = true; updateStatus(t); ringFx(t.hex, ST_COL.smoke, 0.3, 1.6, 0.7); wordAt(t, 'SMOKED'); log('smoked ' + tag(t)); await wait(450); unlock();
    },
    onmyown: async function (sd, c, t) {
      var m = dashSpots(t), dest = c.dest && m.has(c.dest) ? c.dest : aiDashDest(t).h; lock(); await pay(sd, c, from(t, sd));
      ringFx(t.hex, BONE, 0.4, 1.0, 0.45); wordAt(t, 'ON MY OWN'); log('on my own ' + tag(t) + ' dash -> ' + (dest ? hexTag(dest) : 'stays'));
      if (dest && dest !== t.hex) { var path = pathTo(m, dest, t.hex); t.moved = true; t.walked = true; t.run = (t.run || 0) + path.length; await moveUnit(t, dest, path, 'run', 0.12); }
      await wait(250); ui(); unlock();
    },
    laylow: async function (sd, c, t) { lock(); await pay(sd, c, from(t, sd)); await liftOff(t); await wait(250); unlock(); }

  };
  async function gearUp(sd, c, t, fn) {
    lock(); await pay(sd, c, from(t, sd)); (t.gear = t.gear || []).push(c.key); fn();
    ringFx(t.hex, 0x8b9899, 0.4, 0.9, 0.45); wordAt(t, CARD[c.key].name.toUpperCase()); log('gear ' + c.key + ' on ' + tag(t)); await wait(420); ui(); unlock();
  }
  async function playCard(sd, c, t) {
    if (CARD[c.key].unit) return deploy(sd, c, t);
    log((sd.team === 'you' ? '' : 'AI ') + c.key + (c.owner ? ' by ' + tag(ownerOf(c)) : '') + ' on ' + (t.hex ? tag(t) : hexTag(t)));
    return CAST[c.key](sd, c, t);
  }
  function tapBoard(p) {
    if (inspecting) { hideZoom(); return; }
    if (asking) { if (p.hex && (asking.opts.indexOf(p.hex) >= 0 || asking.keep.indexOf(p.hex) >= 0)) { var ak = asking; asking = null; log('CHOOSE ' + hexTag(p.hex)); clearHL(); ak.res(p.hex); } return; }
    if (phase !== 'you' || busy) return;
    if (!(sel && sel.card) && !tutLets('unit')) { tutNudge(); return; }
    var hex = p.hex, unit = p.unit || (hex && hex.unit) || null; if (unit && !hex) hex = unit.hex;
    if (sel && hex && hex.hl === 'move' && !tutHexOk(hex)) { tutNudge(); return; }
    if (unit && (unit.dead || hiddenFromYou(unit))) unit = null;
    if (sel && sel.card) {
      var c = sel.card, d = CARD[c.key];
      if (d.unit) {
        if (hex && hex.hl === 'move') {
          if (d.unit === 'silence' && !sel.spot) { if (!mirageHexes(hex).length) return deploy(P, c, hex); sel.spot = hex; return refresh(); }
          return sel.spot ? deploy(P, c, sel.spot, hex) : deploy(P, c, hex);
        }
      }
      else if (c.key === 'onmyown') {
        if (!sel.dasher && unit && targetsFor(P, c).indexOf(unit) >= 0) { sel.dasher = unit; log('DASHER ' + tag(unit)); return refresh(); }
        if (sel.dasher) {
          if (hex && dashSpots(sel.dasher).has(hex)) { c.dest = hex; return playCard(P, c, sel.dasher); }
          log('UNPICK ' + tag(sel.dasher)); sel.dasher = null; return refresh();
        }
      }
      else if (c.key === 'swing') {
        var so = ownerOf(c);
        if (so && !sel.anchor && hex && swingAnchors(so).indexOf(hex) >= 0) { sel.anchor = hex; log('ANCHOR ' + hexTag(hex)); return refresh(); }
        if (so && sel.anchor) {
          if (hex && anchorSpots(so, sel.anchor).has(hex)) { c.anchor = sel.anchor; return playCard(P, c, hex); }
          log('UNHOOK ' + hexTag(sel.anchor)); sel.anchor = null; return refresh();
        }
      }
      else if (d.hexTarget) { if (hex && hex.hl && targetsFor(P, c).indexOf(hex) >= 0) return playCard(P, c, hex); }
      else if (unit && hex.hl && hex.hl !== 'own' && targetsFor(P, c).indexOf(unit) >= 0) return playCard(P, c, unit);
      log('CANCEL ' + c.key + (hex ? ' at ' + hexTag(hex) : '')); select(null); if (unit) flashPrompt(statLine(unit), 2600); return;
    }
    if (sel && sel.unit) {
      var u = sel.unit;
      if (unit && (unit.team === 'foe' || (u.deluded && unit !== u)) && hex.hl === 'target') {
        undo = null; u.attacked = true; u.moved = true; log('ATTACK ' + tag(u) + ' -> ' + tag(unit));
        if (u.T.hitrun) u.runLeft = 1; if (u.T.driveby) u.runLeft = left(u);
        return strike(u, unit).then(function () { if (u.T.akimbo && !u.attacked && !u.dead && phase === 'you') select({ unit: u }); });
      }
      if (hex && hex.hl === 'move' && sel.rd && sel.rd.has(hex) && !(sel.reach && sel.reach.has(hex))) { var rp = pathTo(sel.rd, hex, u.hex); u.rdAvail = false; undo = null; log('RUN THEM DOWN ' + tag(u)); return moveUnit(u, hex, rp).then(function () { if (sel && sel.unit === u) refresh(); ui(); }); }
      if (hex && hex.hl === 'move' && sel.reach && sel.reach.has(hex)) { var path = pathTo(sel.reach, hex, u.hex); undo = u.attacked || u.moved ? null : { u: u, from: u.hex, run: u.run || 0 }; spendMove(u, path.length); return moveUnit(u, hex, path).then(function () { if (sel && sel.unit === u) refresh(); ui(); }); }
      if (unit && unit.team === 'you' && unit !== u && unit.type !== 'post' && (!unit.attacked || stepsFor(unit))) return select({ unit: unit });
      select(null); if (unit && unit !== u) flashPrompt(statLine(unit), 2600); return;
    }
    if (unit && unit.team === 'you' && unit.type !== 'post') {
      if (unit.attacked && !stepsFor(unit) && !(P.rundown && unit.rdAvail)) return flashPrompt(statLine(unit) + ' · DONE THIS TURN', 2600);
      return select({ unit: unit });
    }
    if (unit) flashPrompt(statLine(unit), 2600);
  }
  // Blood Ties' family: Ivan, Celine and Moxie.
  var FAMILY = ['ivan', 'celine', 'moxie'];
  // Draw one chosen card from the deck (stays in the deck if your hand is full).
  async function drawCard(sd, c) {
    if (sd.hand.length >= HAND_MAX) return null;
    sd.deck.splice(sd.deck.indexOf(c), 1); sd.hand.push(c);
    if (sd !== P) { ui(); return c; }
    syncHand(); flyIn(c, centre(pileEl), true, 0); await wait(610); return c;
  }
  async function draw(sd, n) {
    var got = [];
    var dry = 0;
    for (var i = 0; i < n; i++) { if (!sd.deck.length) dry++; else if (sd.hand.length < HAND_MAX) { var c = sd.deck.shift(); sd.hand.push(c); got.push(c); } }
    // Drawing from an empty deck hurts your own post: 1, then 2, then 3...
    for (var dj = 0; dj < dry && sd.post && !sd.post.dead && phase !== 'over'; dj++) {
      sd.fatigue = (sd.fatigue || 0) + 1; log((sd === P ? '' : 'AI ') + 'empty deck: post takes ' + sd.fatigue);
      pop('EMPTY DECK', sd.postHex, 2.2, 'word'); damage(sd.post, sd.fatigue, null); await wait(500); if (sd.post.dead) { await die(sd.post); return got; }
    }
    if (sd !== P) { ui(); return got; }
    var pc = centre(pileEl); syncHand();
    got.forEach(function (c, i) { flyIn(c, pc, true, i * 170); });
    if (got.length) await wait(440 + got.length * 170);
    return got;
  }
  // ---------- turns: you go first each round, then the AI; both sides follow the same rules ----------
  async function beginTurn(sd) {
    phase = sd.team; if (sd.team === 'you') turn++;
    sd.max = Math.min(turn, 8); sd.energy = Math.max(0, sd.max + sd.bonus - (sd.malus || 0)); if (TUT && sd === F && TUT.foe.cap) sd.energy = Math.min(sd.energy, TUT.foe.cap); sd.bonus = 0; sd.malus = 0;
    units.forEach(function (u) { u.presenceUsed = false; u.owUsed = false; u.lossUsed = false; u.rdAvail = false; }); sd.holdUsed = false; sd.rundown = false; sd.march = false; sd.rod = false; sd.rodTake = false; sd.rumble = false; undo = null;
    sd.sister = !!sd.sisterNext; sd.sisterNext = false; halfTurn++;
    sd.scrapUsed = false; sd.hotUsed = false; sd.noBrakes = false; S[other(sd.team)].misUsed = false;
    alive(sd.team).forEach(function (u) { u.moved = false; u.attacked = false; u.runLeft = 0; u.mvUsed = 0; u.bonusMove = 0; u.run = 0; u.streakUsed = false; u.nbUsed = false; u.dashLeft = 0; u.lastDash = 0; u.brace = false; u.fresh = false; u.smoked = false; u.revealed = false; u.akimboUsed = false; u.walked = false; u.didAttack = false; u.didSwing = false; u.didRico = false; u.extraAtk = 0; updateStatus(u); });
    ui();
    if (sd.sister) { pop('LITTLE SISTER +1', sd.postHex, 2.4, 'word'); log('little sister: +1 damage this turn'); }
    var sick = alive(sd.team).filter(function (u) { return u.poison > 0; });
    for (var i = 0; i < sick.length; i++) {
      var u = sick[i]; if (u.dead) continue; u.poison--; ringFx(u.hex, ST_COL.poison, 0.4, 0.8, 0.5); damage(u, 1, null); updateStatus(u); await wait(380); if (u.dead) await die(u);
    }
    // Burn: each burning unit takes 1, spreads Burn to its neighbours, then goes out.
    var hot = alive(sd.team).filter(function (u) { return u.burn; }), stamp = turn + sd.team;
    for (var bi = 0; bi < hot.length && phase !== 'over'; bi++) {
      var bu = hot[bi]; if (bu.dead || !bu.burn) continue;
      var near = units.filter(function (o) { return !o.dead && o !== bu && o.type !== 'post' && hdist(o.hex, bu.hex) === 1; });
      bu.burn = false; bu.burnOut = stamp; ringFx(bu.hex, ST_COL.burn, 0.4, 1.4, 0.5); damage(bu, 1, null, 'burn'); updateStatus(bu);
      near.forEach(function (o) { if (o.burnOut !== stamp) setBurn(o); });
      await wait(400); if (bu.dead) await die(bu);
    }
    // Spike's charges go off at the start of his side's next turn.
    var mine = bombs.filter(function (b) { return b.team === sd.team; });
    for (var ci = 0; ci < mine.length && phase !== 'over'; ci++) await explodeBomb(mine[ci]);
    // Gravity Well: an enemy that starts its turn next to Hayato is Pinned.
    alive(other(sd.team)).filter(function (h) { return h.T.gravity; }).forEach(function (hy) {
      alive(sd.team).forEach(function (e) { if (!e.dead && !e.pinned && hdist(e.hex, hy.hex) === 1) { e.pinned = true; updateStatus(e); gravFx(e.hex); pop('PINNED', e.hex, hTop(e), 'word'); log('gravity well pins ' + tag(e)); } });
    });
    // Medic: at the start of your turn, restores 1 health to each adjacent ally.
    var medics = alive(sd.team).filter(function (u) { return u.type === 'medic'; });
    for (var mi = 0; mi < medics.length && phase !== 'over'; mi++) {
      var md = medics[mi], pals = alive(sd.team).filter(function (a) { return a !== md && real(a) && a.hp < a.max && hdist(a.hex, md.hex) === 1; });
      pals.forEach(function (a) { heal(a, 1); }); if (pals.length) await wait(380);
    }
    var before = sd.hand.length, n = sd.drawn ? 1 : (sd.team === 'you' ? 4 : 5); sd.drawn = true;
    await draw(sd, n);
    // Scent of Blood (Predator in your post): the lowest-health enemy unit you can see becomes Marked 1; ties go to the one nearest your post.
    if (postBonus(sd.team, 'predator') && phase !== 'over') {
      var prey = foesOf(sd.team).filter(function (e) { return sees(sd.team, e) && !e.T.decoy; }).sort(function (a, b) { return a.hp - b.hp || hdist(a.hex, sd.postHex) - hdist(b.hex, sd.postHex); })[0];
      if (prey) { markUnit(prey, sd.team, 1); prey.scent = { team: sd.team, half: halfTurn }; log('scent of blood marks ' + tag(prey)); await wait(400); }
    }
    // Reeled In (Vargokk in your post): his chain hits the nearest enemy within 4 of the post: 1 damage (Bleed 1), Pull 1 towards the post, Pinned.
    if (postBonus(sd.team, 'vargokk') && phase !== 'over') {
      var prey2 = foesOf(sd.team).filter(function (e) { return sees(sd.team, e) && hdist(e.hex, sd.postHex) <= 4; }).sort(function (a, b) { return hdist(a.hex, sd.postHex) - hdist(b.hex, sd.postHex) || a.hp - b.hp; })[0];
      if (prey2) {
        log('reeled in ' + tag(prey2)); await chainFx(sd.post, prey2, new THREE.Vector3(sd.postHex.x, 1.3, sd.postHex.z)); pop('REELED IN', prey2.hex, hTop(prey2) + 0.45, 'word');
        var rd2 = reduce(prey2, 1, true); damage(prey2, rd2, sd.post); if (rd2 > 0 && !prey2.dead) applyBleed(prey2, 1);
        if (!prey2.dead) await pushUnit(prey2, sd.postHex, 1, true);
        if (!prey2.dead) { prey2.pinned = true; updateStatus(prey2); }
        await wait(350); if (prey2.dead) await die(prey2);
      }
    }
    // Observation (Silas in your post): Sample a random enemy within 4 of the post.
    if (postBonus(sd.team, 'silas') && phase !== 'over') {
      var cand = foesOf(sd.team).filter(function (e) { return sees(sd.team, e) && hdist(e.hex, sd.postHex) <= 4; });
      if (cand.length) { var sv = cand[Math.floor(Math.random() * cand.length)]; log('observation samples ' + tag(sv)); pop('OBSERVATION', sd.postHex, 2.2, 'word'); await doSample(sd, sv, sd.post); }
    }
    if (sd.drawn && sd.hand.length === before) log((sd.team === 'you' ? '' : 'AI ') + 'no draw (' + (sd.deck.length ? 'hand full' : 'deck empty') + ')');
    log((sd.team === 'you' ? 'START' : 'AI START') + ' energy ' + sd.energy + '/' + sd.max + ' leader ' + leaderState(sd) + ' hand [' + sd.hand.map(function (c) { return c.key; }).join(', ') + '] deck ' + sd.deck.length + ' posts you ' + P.post.hp + ' enemy ' + F.post.hp);
    if (sd.team === 'you') log('board ' + units.filter(function (u) { return !u.dead && u.type !== 'post'; }).map(function (u) { return tag(u) + ' hp' + u.hp; }).join(', '));
  }
  function endTurn(sd) {
    units.forEach(function (u) { if (u.marked && u.markBy === sd.team && u.markHalf < halfTurn) { u.marked = 0; u.markCard = null; updateStatus(u); } });
    alive(sd.team).forEach(function (u) { u.pinned = !!u.pinHold; u.pinHold = false; u.blind = false; u.deluded = false; u.aimed = false; u.rend = false; u.maul = false; u.rally = 0; u.runLeft = 0; updateStatus(u); });
  }
  async function startPlayerTurn() {
    lock(); select(null); await beginTurn(P); syncHand(); unlock(); saveRec(); await tutCheck();
  }
  async function foeTurn() {
    lock(); select(null); endTurn(P); await endBleed(P); if (phase === 'over') { unlock(); return; } await wait(350);
    await beginTurn(F);
    if (phase !== 'over') { var fsc = TUT && TUT.foeScript && TUT.foeScript[turn]; if (fsc) await fsc(); if (!(TUT && TUT.foeHold && turn <= TUT.foeHold)) await aiPlay(F); }
    if (phase !== 'over') { endTurn(F); await endBleed(F); await wait(300); }
    if (phase !== 'over') await startPlayerTurn();
    unlock();
  }

  // ---------- the AI: plays the same deck by the same rules, choosing each play by scoring the options ----------
  // It cannot tell a Mirage decoy from the real Silence, so it treats decoys as real.
  function unitValue(u) { if (u.type === 'post') return 20; if (u.isLeader) return 7; return (u.T.cost || 1) + 1 + (u.kills || 0); }
  function threatAt(h, u) {
    var s = 0; foesOf(u.team).forEach(function (t) { if (t.T.atk && sees(u.team, t) && hdist(t.hex, h) <= (t.T.move || 0) + t.T.range) s += t.T.atk; }); return s;
  }
  function attackValue(u, t, fromHex, run) {
    var d = calcAttack(u, t, fromHex, false, run); if (d <= 0) return 0.05;
    if (t.type === 'post') return d * 1.6 + (d >= t.hp ? 100 : 0) + (aiLethal ? 60 : 0);
    var v = Math.min(d, t.hp) * 0.8 + (d >= t.hp ? unitValue(t) + 1 : 0.15 * unitValue(t));
    if (t.contract === u.team && d >= t.hp) v += 2;
    if (hdist(t.hex, S[u.team].postHex) <= 2) v += 1.5;   // clear attackers off our own post first
    if (u.T.splash) foesOf(u.team, true).forEach(function (o) { if (o !== t && hdist(o.hex, t.hex) === 1) v += o.hp <= 1 ? unitValue(o) : 0.7; });
    return v;
  }
  // Steps from each hex to the nearest hex this unit could attack from; held hexes cost extra, so units route round a blocked lane.
  function goal(u) {
    var things = foesOf(u.team, true), d = new Map(), pen = function (h) { return h.unit && h.unit !== u ? 2 : 0; };
    var tiles = hexes.filter(function (h) { return h.kind === 'tile' && !h.block; });
    tiles.forEach(function (h) { d.set(h, things.some(function (p) { return canHit(h, p, u.T.range, u); }) ? pen(h) : 1e6); });
    for (var pass = 0, changed = true; changed && pass < 40; pass++) {
      changed = false;
      tiles.forEach(function (h) { neighbours(h).forEach(function (n) { if (d.has(n) && d.get(n) + 1 + pen(h) < d.get(h)) { d.set(h, d.get(n) + 1 + pen(h)); changed = true; } }); });
    }
    return d;
  }
  function bestHit(u, fromHex, run) {
    var tv = 0, tg = null;
    var dl = u.deluded ? deludedTargets(u, fromHex) : null;
    foesOf(u.team, true).forEach(function (t) { if (!canHit(fromHex, t, effRange(u), u) || (dl && dl.indexOf(t) < 0)) return; var v = attackValue(u, t, fromHex, run); if (u.T.unseen && calcAttack(u, t, fromHex, false) < t.hp) v *= 0.5; if (v > tv) { tv = v; tg = t; } });
    return { v: tv, t: tg };
  }
  // A Mirage drifts like Silence would, toward the fight but away from threats, with a little noise so the two cannot be told apart.
  async function aiMirage(u) {
    if (u.dead || u.gone || !canMove(u) || phase === 'over') return;
    var m = reach(u, stepsFor(u)), f = goal(u), best = u.hex, bs = -1e9, opts = [u.hex]; m.forEach(function (par, h) { opts.push(h); });
    opts.forEach(function (h) { var dist = f.get(h); if (dist === undefined || dist > 1e5) dist = 30; var sc = -Math.abs(dist - 1) * 0.3 - threatAt(h, u) * 0.12 + Math.random() * 0.8; if (sc > bs) { bs = sc; best = h; } });
    if (best !== u.hex) { var mp = pathTo(m, best, u.hex); spendMove(u, mp.length); await moveUnit(u, best, mp); }
  }
  async function aiUnit(u, depth) {
    if (u.T.decoy) return aiMirage(u);
    if (u.T.sister) return aiMoxie(u);
    if (u.T.spotter) return aiDrone(u);
    if (u.dead || u.gone || u.attacked || !real(u) || !u.T.atk || phase === 'over') return;
    if (u.T.steady && (u.moved || u.fresh)) return;
    var m = canMove(u) ? reach(u, stepsFor(u)) : null, opts = [u.hex], f = goal(u), best = null, bs = -1e9;
    if (m) m.forEach(function (par, h) { opts.push(h); });
    var rdm = S[u.team].rundown && u.rdAvail && !u.pinned ? rdSpots(u) : null;
    if (rdm) rdm.forEach(function (par, h) { if (opts.indexOf(h) < 0) opts.push(h); });
    var bleedy = u.bleed && !bleedLit(u) ? u.bleed : 0;
    var fragile = (!u.T.melee || u.hp <= 2) && !u.T.driveby && !u.T.hitrun;
    opts.forEach(function (h) {
      var steps = h === u.hex ? 0 : m && m.has(h) ? pathTo(m, h, u.hex).length : 0;
      var hit = u.T.steady && h !== u.hex ? { v: 0, t: null } : bestHit(u, h, (u.run || 0) + steps), dist = f.get(h); if (dist === undefined || dist > 1e5) dist = 30;
      var sc = hit.v * 3 - dist * 0.3 - threatAt(h, u) * (fragile ? 0.2 : 0.05) + (h === u.hex ? 0.01 : 0);
      if (u.isLeader) sc -= threatAt(h, u) * 0.15;
      if (bleedy && h !== u.hex) sc -= bleedy >= u.hp ? 50 : bleedy * 0.9;
      if (sc > bs) { bs = sc; best = { h: h, t: hit.t }; }
    });
    if (!best) return;
    if (best.h !== u.hex) {
      if (m && m.has(best.h)) { var p = pathTo(m, best.h, u.hex); spendMove(u, p.length); await moveUnit(u, best.h, p); }
      else if (rdm && rdm.has(best.h)) { u.rdAvail = false; log('AI RUN THEM DOWN ' + tag(u)); await moveUnit(u, best.h, pathTo(rdm, best.h, u.hex)); }
    }
    if (u.dead) return;
    if (best.t && !best.t.dead && phase !== 'over' && !(u.T.steady && best.h !== u.hex) && canHit(u.hex, best.t, effRange(u), u)) {
      if (u.T.hitrun) u.runLeft = 1; if (u.T.driveby) u.runLeft = left(u);
      u.attacked = true; u.moved = true; log('AI ATTACK ' + tag(u) + ' -> ' + tag(best.t)); await strike(u, best.t);
      if (u.dead || phase === 'over') return;
      if (!u.attacked && (depth || 0) < 3) return aiUnit(u, (depth || 0) + 1);
      if (stepsFor(u) > 0 && !u.pinned) await aiStep(u);
    }
  }
  // After attacking, a unit that may still move (Hit and Run, Drive-By, Kill Streak) steps to the hex the fewest enemies can reach.
  async function aiStep(u) {
    var m = reach(u, stepsFor(u)), best = u.hex, bs = threatAt(u.hex, u) - 0.5;
    m.forEach(function (par, h) { var s = threatAt(h, u) + hdist(h, S[u.team].postHex) * 0.01; if (s < bs) { bs = s; best = h; } });
    if (best !== u.hex) { var p = pathTo(m, best, u.hex); spendMove(u, p.length); await moveUnit(u, best, p); }
    u.runLeft = 0;
  }
  // Moxie stays close to her crew and out of reach.
  async function aiMoxie(u) {
    if (u.dead || u.gone || !canMove(u) || phase === 'over') return;
    var m = reach(u, stepsFor(u)), best = u.hex, bs = -1e9, opts = [u.hex]; m.forEach(function (par, h) { opts.push(h); });
    opts.forEach(function (h) {
      var pals = alive(u.team).filter(function (a) { return a !== u && real(a) && hdist(a.hex, h) <= 2; }).length;
      var sc = -threatAt(h, u) * 0.6 + Math.min(pals, 3) * 0.5 - hdist(h, S[u.team].postHex) * 0.03 + (h === u.hex ? 0.05 : 0);
      if (sc > bs) { bs = sc; best = h; }
    });
    if (best !== u.hex) { var p = pathTo(m, best, u.hex); spendMove(u, p.length); await moveUnit(u, best, p); }
  }
  // A Scout Drone flies next to an enemy Unseen unit if it can, else keeps near its own units, just behind the front.
  async function aiDrone(u) {
    if (u.dead || u.gone || !canMove(u) || phase === 'over') return;
    var m = reach(u, stepsFor(u)), best = u.hex, bs = -1e9, opts = [u.hex]; m.forEach(function (par, h) { opts.push(h); });
    var hidden = foesOf(u.team).filter(function (t) { return t.T.unseen && sees(u.team, t); });
    opts.forEach(function (h) {
      var sc = hidden.some(function (t) { return hdist(t.hex, h) === 1; }) ? 3 : 0;
      var pals = alive(u.team).filter(function (a) { return a !== u && real(a) && hdist(a.hex, h) <= 2; }).length;
      sc += Math.min(pals, 2) * 0.4 - threatAt(h, u) * 0.3 + (h === u.hex ? 0.05 : 0);
      if (sc > bs) { bs = sc; best = h; }
    });
    if (best !== u.hex) { var p = pathTo(m, best, u.hex); spendMove(u, p.length); await moveUnit(u, best, p); }
  }
  // On My Own for the AI: Dash to where it can hit hardest if it has not attacked, otherwise to the safest hex.
  function aiDashDest(t) {
    var m = dashSpots(t), best = null, bv = 0, here = threatAt(t.hex, t);
    m.forEach(function (p, h) {
      var v = !t.attacked && t.T.atk && !(t.T.steady) ? bestHit(t, h).v * 0.6 - (bestHit(t, t.hex).v + (canMove(t) ? 0.5 : 0)) : 0;
      if (t.attacked || !t.T.atk) v = here >= t.hp ? (here - threatAt(h, t)) * 0.3 : 0;
      if (v > bv) { bv = v; best = h; }
    });
    return { h: best, v: best ? bv : 0 };
  }
  // Lethal check: if the units that can still act could bring the enemy post to 0 this turn, every one of them goes for it.
  var aiLethal = false;
  function postDamage(u, post) {
    if (u.dead || u.gone || u.attacked || !real(u) || !u.T.atk || u.pinned && !canHit(u.hex, post, effRange(u), u)) return 0;
    var m = canMove(u) && !(u.T.steady) ? reach(u, stepsFor(u)) : null, best = 0, opts = [u.hex];
    if (u.T.steady && (u.moved || u.fresh)) return 0;
    if (m) m.forEach(function (par, h) { opts.push(h); });
    opts.forEach(function (h) { if (!canHit(h, post, effRange(u), u)) return; var steps = h === u.hex ? 0 : pathTo(m, h, u.hex).length; best = Math.max(best, calcAttack(u, post, h, false, (u.run || 0) + steps)); });
    return best;
  }
  async function aiUnits(sd) {
    var post = foesOf(sd.team, true).filter(function (t) { return t.type === 'post'; })[0], sum = 0;
    if (post) alive(sd.team).forEach(function (u) { sum += postDamage(u, post); });
    aiLethal = !!post && sum >= post.hp; if (aiLethal) log('AI LETHAL on post (' + sum + ' vs ' + post.hp + ')');
    try { await aiUnitsRun(sd); } finally { aiLethal = false; }
  }
  async function aiUnitsRun(sd) {
    var list = alive(sd.team).filter(function (u) { return (real(u) && !u.attacked) || (u.T.decoy && canMove(u)); }), rank = new Map();
    list.forEach(function (u) { var d = goal(u).get(u.hex); rank.set(u, (d === undefined ? 99 : d) + (u.T.melee ? 0.5 : 0) + (u.T.unseen ? Math.random() * 2 : 0)); });
    list.sort(function (a, b) { return rank.get(a) - rank.get(b); });
    for (var i = 0; i < list.length && phase !== 'over'; i++) { await aiUnit(list[i]); await wait(160); }
  }
  function aiDeployHex(sd, type) {
    var T = TYPES[type], best = null, bs = -1e9;
    deployHexes(sd).forEach(function (h) {
      var near = 99; foesOf(sd.team, true).forEach(function (t) { near = Math.min(near, hdist(h, t.hex)); });
      var s = -near + (foesOf(sd.team, true).some(function (t) { return canHit(h, t, T.range); }) ? 3 : 0);
      if (!T.melee) s -= threatAt(h, { team: sd.team }) * 0.15;
      if (s > bs) { bs = s; best = h; }
    });
    return best;
  }
  function reachableFoe(u, extra) { return foesOf(u.team, true).some(function (t) { return hdist(t.hex, u.hex) <= (canMove(u) || extra ? stepsFor(u) + (extra || 0) : 0) + effRange(u); }); }
  function kills(e, dmg) { return Math.min(dmg, e.hp) * 0.8 + (dmg >= e.hp ? unitValue(e) : 0); }
  function aiOptions(sd) {
    var out = [], hand = sd.hand.slice();
    if (leaderState(sd) === 'ready') hand.unshift(sd === P ? LC : LCF);
    hand.forEach(function (c) {
      var d = CARD[c.key], cost = costOf(c); if (cost > sd.energy || (c.wait && turn < c.wait)) return;
      if (d.unit) { var h = aiDeployHex(sd, d.unit); if (h) out.push({ c: c, t: h, s: c.leader ? 6 : 1.2 + cost * 0.9 }); return; }
      var ts = targetsFor(sd, c), o = ownerOf(c); if (!ts.length) return;
      function add(t, s) { out.push({ c: c, t: t, s: s }); }
      ts.forEach(function (t) {
        switch (c.key) {
          case 'resupply': add(t, sd.hand.length <= 3 ? 2.2 : 0.7); break;
          case 'patch': add(t, t.type === 'post' ? (t.hp <= 8 ? 0.9 : 0.4) : Math.min(2, t.max - t.hp) * (0.4 + unitValue(t) / 10)); break;
          case 'contract': add(t, t.hp <= 2 ? 1.5 : 0.35); break;
          case 'reinforce': add(t, 2.6 + (foesOf(sd.team).some(function (e) { return hdist(e.hex, sd.postHex) <= 3; }) ? 1 : 0)); break;
          case 'march': add(t, alive(sd.team).filter(function (a) { return real(a) && a.T.move && !a.pinned && !reachableFoe(a) && reachableFoe(a, 1); }).length * 0.9 + alive(sd.team).filter(function (a) { return real(a) && a.T.move && !a.pinned; }).length * 0.1 - 0.4); break;
          case 'covering': var cd = reduce(t, 2, false); add(t, Math.min(cd, t.hp) * 0.8 + (cd >= t.hp ? unitValue(t) : 0) + (hdist(t.hex, sd.postHex) <= 3 ? 0.4 : 0)); break;
          case 'barrage': var bs2 = 0; foesOf(sd.team, true).forEach(function (e) { if (hdist(e.hex, sd.postHex) > 3) return; var bd = reduce(e, 1, false); bs2 += Math.min(bd, e.hp) * 0.8 + (bd >= e.hp ? unitValue(e) : 0); }); add(t, bs2 - 0.6); break;
          case 'suppress': add(t, (t.T.move ? 0.5 : 0) + (t.T.melee ? 0.4 : 0) + (hdist(t.hex, sd.postHex) <= 4 ? 0.4 : 0) + unitValue(t) * 0.05); break;
          case 'brace': var near2 = 99; foesOf(sd.team).forEach(function (e) { near2 = Math.min(near2, hdist(e.hex, t)); }); add(t, (threatAt(o.hex, o) >= 2 ? 1.3 : 0.2) + (t !== o.hex && !o.moved ? 0 : 0) - near2 * 0.02); break;
          case 'dressing': add(t, Math.min(2, t.max - t.hp) * 0.7); break;
          case 'frag': case 'gas':
            var s = 0, big = c.key === 'frag' ? 2 : 1;
            foesOf(sd.team, true).forEach(function (e) { if (e.type !== 'post' && !sees(sd.team, e)) return; var dd = hdist(e.hex, t); if (dd > 1) return; var dmg = reduce(e, dd === 0 ? big : 1, false); if (e.type === 'post') { s += dmg * 1.4; return; } s += Math.min(dmg, e.hp) * 0.8 + (dmg >= e.hp ? unitValue(e) : 0) + (c.key === 'gas' && dmg < e.hp ? 0.9 : 0); });
            add(t, s); break;
          case 'oldtricks': add(t, attackValue(o, t, o.hex) + Math.min(2, o.max - o.hp) * 0.5); break;
          case 'aimed': add(t, reachableFoe(o) ? 1.2 : 0); break;
          case 'rally': var n = alive(sd.team).filter(function (a) { return a !== o && real(a) && !a.attacked && hdist(a.hex, o.hex) === 1 && reachableFoe(a); }).length; add(t, n * 0.9); break;
          case 'charge': var n2 = alive(sd.team).filter(function (a) { return a.attacked && real(a) && bestHit(a, a.hex).t; }).length; add(t, n2 * 1.5); break;
          case 'doubletap': add(t, bestHit(o, o.hex).v); break;
          case 'mirage':
            var nf = 99; foesOf(sd.team).forEach(function (e) { nf = Math.min(nf, hdist(e.hex, t)); });
            var nm = miragesOf(sd.team).length;
            add(t, nm < 3 ? 0.9 - nf * 0.03 : 0.2); break;
          case 'blind': add(t, (t.T.range >= 2 ? 1.2 : 0.4) + (hdist(t.hex, o.hex) <= 2 ? 0.3 : 0)); break;
          case 'shakedown': add(t, 0.65); break;
          case 'rumble': add(t, alive(sd.team).filter(function (a) { return a.T.gangup && !a.attacked && reachableFoe(a); }).length * 0.6 - 0.3); break;
          case 'payday': case 'luckyfind': add(t, sd.hand.length <= 3 ? 2.2 : 0.7); break;
          case 'bloodties': add(t, sd.deck.some(function (x) { return FAMILY.indexOf(x.key) >= 0; }) ? 1.6 : 0.4); break;
          case 'stitchup': add(t, Math.min(2, t.max - t.hp) * (0.4 + unitValue(t) / 10)); break;
          case 'ambush': add(t, 2.2 + (hdist(t.hex, sd.postHex) <= 3 ? 0.8 : 0) + unitValue(t) * 0.05); break;
          case 'detonate': var dm = 0; units.forEach(function (x) { if (x.dead || x.type === 'post' || hdist(x.hex, t) > 1) return; dm += x.team === sd.team ? -1 : (x.hp <= reduce(x, 2, false) ? 1.4 : 0.5); }); add(t, dm - 0.4); break;
          case 'tripwire':
            if (traps.filter(function (x) { return x.team === sd.team; }).length >= 2) break;
            var nt = 99; foesOf(sd.team).forEach(function (e) { nt = Math.min(nt, hdist(e.hex, t)); }); add(t, nt < 99 ? 0.95 - nt * 0.06 : 0); break;
          case 'burnout': case 'nitro': add(t, !o.attacked && !reachableFoe(o) && reachableFoe(o, 2) ? 1.1 : 0); break;
          case 'markt': add(t, alive(sd.team).filter(function (a) { return real(a) && a.T.atk && !a.attacked && hdist(a.hex, t.hex) <= stepsFor(a) + effRange(a); }).length * 0.7 + (t.hp <= 3 ? 0.4 : 0)); break;
          case 'delusion': add(t, foesOf(sd.team).filter(function (e) { return hdist(e.hex, t.hex) <= 2; }).reduce(function (a, e) { return a + 0.6 + (e.T.atk || 0) * 0.3; }, 0)); break;
          case 'nobrakes': add(t, alive(sd.team).filter(function (a) { return real(a) && !a.attacked && bestHit(a, a.hex).t; }).length * 0.6 - 0.4); break;
          case 'singularity': add(t, foesOf(sd.team).filter(function (e) { return hdist(e.hex, t.hex) <= 3; }).length * 0.9 - 0.3); break;
          case 'burndown': add(t, foesOf(sd.team).filter(function (e) { return e.burn; }).reduce(function (a, e) { return a + kills(e, reduce(e, 2, false)); }, 0)); break;
          case 'pitstop': add(t, alive(sd.team).filter(function (a) { return hdist(a.hex, t.hex) <= 2 && real(a); }).reduce(function (a, x) { return a + Math.min(2, x.max - x.hp) * 0.5 + 0.15; }, 0)); break;
          case 'rideordie': add(t, alive(sd.team).filter(function (a) { return real(a) && a.T.atk && !a.attacked && reachableFoe(a, 1); }).length * 0.7 - 0.8); break;
          case 'cutthrough':
            var cs = 0; lineTo(o.hex, t).forEach(function (p) { var x = p.unit; if (x && x.team !== sd.team && x.type !== 'post') cs += kills(x, reduce(x, 1, false)); });
            if (!o.attacked) cs += bestHit(o, t, (o.run || 0) + hdist(o.hex, t)).v * 0.4; add(t, cs - threatAt(t, o) * 0.05); break;
          case 'boosters': add(t, !o.attacked && !bestHit(o, o.hex).t ? bestHit(o, t, (o.run || 0) + hdist(o.hex, t)).v * 0.5 : 0); break;
          case 'spinkick': var sk = 0, md = 1 + momentumOf(o); foesOf(sd.team).forEach(function (e) { if (hdist(e.hex, o.hex) === 1) sk += kills(e, reduce(e, md, false)); }); add(t, sk); break;
          case 'pull': var pp2 = pullPath(t, o.hex, 2), end = pp2.length ? pp2[pp2.length - 1] : t.hex; add(t, hdist(end, o.hex) === 1 ? 0.9 + unitValue(t) * 0.05 : 0.2); break;
          case 'repulse': var rs = 0; foesOf(sd.team).forEach(function (e) { if (hdist(e.hex, o.hex) !== 1) return; rs += 0.4 + (linePath(e, dirFrom(o.hex, e.hex), 2).bumped ? kills(e, reduce(e, 1, false)) : 0); }); add(t, rs); break;
          case 'molotov': var ms = 0; units.forEach(function (x) { if (x.dead || x.type === 'post' || x.burn || hdist(x.hex, t) > 1 || (x.team !== sd.team && !sees(sd.team, x))) return; ms += x.team === sd.team ? -0.9 : 0.6; }); add(t, ms); break;
          case 'bomb': var bm = 0; units.forEach(function (x) { if (x.dead || x.type === 'post' || hdist(x.hex, t) > 1) return; bm += x.team === sd.team ? -0.9 : (x.pinned ? 1.0 : 0.5); }); add(t, bm); break;
          case 'tuneup': add(t, !t.attacked && !reachableFoe(t) && reachableFoe(t, 2) ? 1.1 : (threatAt(t.hex, t) >= 2 && !t.brace ? 0.8 : 0)); break;
          case 'shove': add(t, (hdist(t.hex, sd.postHex) <= 3 ? 1 : 0.2) + (t.T.melee ? 0.2 : 0)); break;
          case 'potshot': var pd = reduce(t, 1, false); add(t, t.type === 'post' ? pd * 1.4 : kills(t, pd)); break;
          case 'rend': add(t, reachableFoe(o) ? 1.0 : 0); break;
          case 'throw':
            var land = throwSpot(o, t), ts2 = kills(t, reduce(t, 1, false));
            units.forEach(function (x) { if (x.dead || x === t || x.type === 'post' || hdist(x.hex, land) !== 1) return; ts2 += x.team === sd.team ? -0.9 : kills(x, reduce(x, 1, false)); });
            add(t, ts2 + 0.3); break;
          case 'maul': add(t, reachableFoe(o) && foesOf(sd.team).some(function (e) { return e.bleed > 0 && hdist(e.hex, o.hex) <= stepsFor(o) + 1; }) ? 1.0 : 0); break;
          case 'hook': add(t, kills(t, reduce(t, 1, false) * 2) + 0.4 + (t.T.range >= 2 ? 0.3 : 0)); break;
          case 'ripout': add(t, kills(t, reduce(t, t.bleed, false)) - 0.2); break;
          case 'gutreel':
            var gs = 0; foesOf(sd.team).forEach(function (e) { if (hdist(e.hex, t) === 1 && sees(sd.team, e)) gs += kills(e, reduce(e, 1, false)); });
            var gb = 0; DIRS.forEach(function (d) { for (var k = 1; k <= 3; k++) { var hh = stepHex(t, d, k); if (!hh || hh.kind !== 'tile' || hh.block) break; var x = hh.unit; if (x && x.team !== sd.team && sees(sd.team, x)) gb = Math.max(gb, kills(x, reduce(x, 1, false) * 2)); } });
            add(t, gs + gb - 1.6 - threatAt(t, o) * 0.05); break;
          case 'shackle': add(t, 0.45 + (t.T.melee ? 0.3 : 0) + (hdist(t.hex, sd.postHex) <= 4 ? 0.3 : 0)); break;
          case 'pounce': var pdd = dashNext(o, t, 2); add(t, pdd ? attackValue(o, t, pdd.h) + 0.2 : 0); break;
          case 'rundown': add(t, alive(sd.team).filter(function (a) { return real(a) && a.T.atk && !a.attacked && rdSpots(a).size && !bestHit(a, a.hex).t; }).length * 0.9 - 0.8); break;
          case 'dose': add(t, t.hp >= 2 && !t.attacked && t.T.atk && reachableFoe(t, 1) ? 0.8 : 0); break;
          case 'sample': add(t, t.team === sd.team ? (t.hp >= 3 ? 0.15 : -1) : kills(t, reduce(t, 1, false)) + 0.3); break;
          case 'breakthrough': add(t, 1.4); break;
          case 'openwounds': add(t, foesOf(sd.team).filter(function (e) { return e.bleed > 0; }).length * 0.6 - 0.3); break;
          case 'sedative': add(t, 0.5 + (t.T.melee ? 0.2 : 0) + (hdist(t.hex, sd.postHex) <= 4 ? 0.4 : 0) + (t.pinned ? -0.5 : 0)); break;
          case 'firebomb': var fs = 0; units.forEach(function (x) { if (x.dead || x.type === 'post' || x.burn || hdist(x.hex, t) > 1 || (x.team !== sd.team && !sees(sd.team, x))) return; fs += x.team === sd.team ? -0.9 : 0.55; }); add(t, fs - 0.3); break;
          case 'swing':
            var sw = swingSpots(o).get(t), sv = 0, hp2 = new Map();
            sw.path.forEach(function (h, i) { if ((i + 1) % 2) return; var e = nearestFoe(o, h, true); if (!e) return; var left2 = hp2.has(e) ? hp2.get(e) : e.hp; if (left2 <= 0) return; var dd = reduce(e, 1, false); hp2.set(e, left2 - dd); sv += e.type === 'post' ? dd * 1.4 : (dd >= left2 ? unitValue(e) + 0.8 : 0.8); });
            if (!o.attacked) sv += Math.max(0, bestHit(o, t).v - bestHit(o, o.hex).v) * 0.5;
            add(t, sv - threatAt(t, o) * 0.06 + (threatAt(o.hex, o) > threatAt(t, o) ? 0.3 : 0)); break;
          case 'ricochet': var rv = 0; ricoChain(o, t).forEach(function (x) { rv += kills(x.t, reduce(x.t, x.d, false)); }); add(t, rv); break;
          case 'bulletstorm': var bv = 0, bd2 = attackPower(o, o.hex); foesOf(sd.team).forEach(function (e) { if (canHit(o.hex, e, effRange(o), o)) bv += kills(e, reduce(e, bd2, false) * 2); }); add(t, bv - costOf(c) * 0.3); break;
          case 'reload': add(t, (o.attacked && bestHit(o, o.hex).t ? bestHit(o, o.hex).v * 0.8 : 0) + (o.pinned || o.burn || o.poison || o.blind ? 0.6 : 0)); break;
          case 'hollow': add(t, t.T.atk ? 0.7 + t.T.atk * 0.1 : 0); break;
          case 'armour': add(t, t.T.atk || t.isLeader ? 0.9 + unitValue(t) * 0.05 : 0.2); break;
          case 'jumppack': add(t, t.T.move && !t.T.glide && t.T.atk ? 0.75 : 0); break;
          case 'secondwind': add(t, sd.post.hp > 6 && sd.leader.avail - turn >= 1 ? 1.2 : 0); break;
          case 'travellight': add(t, alive(sd.team).length < alive(other(sd.team)).length ? 1.6 : (sd.hand.length <= 3 ? 1.1 : 0.4)); break;
          case 'smoke': add(t, threatAt(t.hex, t) >= 2 ? 0.7 + unitValue(t) * 0.06 : 0); break;
          case 'onmyown': var od = aiDashDest(t); add(t, od.v); break;
          case 'laylow': add(t, t.hp <= 2 && threatAt(t.hex, t) >= t.hp && (t.isLeader || unitValue(t) >= 3) ? (t.isLeader ? 1.6 : 1.0) : 0); break;
        }
      });
    });
    return out;
  }
  var LCF = { id: 'LF', key: 'sentinel', leader: true };
  async function aiCards(sd) {
    for (var it = 0; it < 24 && phase !== 'over'; it++) {
      var opts = aiOptions(sd), best = null;
      opts.forEach(function (o) { if (!best || o.s > best.s) best = o; });
      if (!best || best.s < 0.6) return;
      await playCard(sd, best.c, best.t); await wait(200);
    }
  }
  async function aiPlay(sd) {
    await wait(300);
    for (var round = 0; round < 3 && phase !== 'over'; round++) { await aiCards(sd); await aiUnits(sd); }
    if (phase !== 'over') await aiCards(sd);
  }
  function gameOver(won) {
    if (rec) { log(won ? 'VICTORY' : 'DEFEAT'); rec.result = won ? 'won' : 'lost'; saveRec(); }
    phase = 'over'; clearHL(); sel = null; hideZoom(); setPrompt(defaultPrompt()); ui();
    if (TUT) { if (won) { tutDone[TUT.n] = 1; try { window.localStorage.setItem('mercDemoTut', JSON.stringify(tutDone)); } catch (e) {} } tutBeat(won ? 'win' : 'lose').then(function () { overShow(won); }); return; }
    overShow(won);
  }
  function overShow(won) {
    $('overText').textContent = won ? 'VICTORY' : 'DEFEAT'; $('over').className = won ? '' : 'lost'; $('over').style.display = 'flex';
  }
  // ---------- tutorial: a short Mercenary story told in missions (Predator teaches, Sentinel answers) ----------
  // Each mission sets both sides' decks, the post health and the lines. The basics missions (1, 2, 4) run a fixed
  // script of steps: a step either talks (with a highlight and the card or unit read-out shown), waits for your turn,
  // or asks for one action and only lets that action through. The real battles (3, 5) use free beats instead: a beat
  // fires once, the first time its condition holds on your turn. seen(re) checks the game log so far.
  var TUT = null, tutLog = [], tutFired = {}, tutDone = {};
  try { tutDone = JSON.parse(window.localStorage.getItem('mercDemoTut') || '{}') || {}; } catch (e) { tutDone = {}; }
  var SAY = { p: ['predator', 'PREDATOR'], s: ['sentinel', 'SENTINEL'], q: ['silence', 'SILENCE'] };
  function seen(re) { return tutLog.some(function (l) { return re.test(l); }); }
  function inHand(k) { return P.hand.some(function (c) { return c.key === k; }); }
  function mineOf(t) { return alive('you').filter(function (u) { return u.type === t; })[0] || null; }
  function foeWith(fn) { return alive('foe').filter(function (u) { return !hiddenFromYou(u) && fn(u); })[0] || null; }
  // Mission 1 places everything on fixed spots worked out from the board: A (front of your deploy zone, middle row),
  // B (one step forward from A), E (2 from A, so in Hired Gun range of A, and next to B), O (deploy hex beside A), E2 (3 from O).
  var tutRt = {};
  function freeTile(h) { return h && h.kind === 'tile' && !h.block && !h.unit && !h.trap; }
  function m1Spot(k) {
    if (tutRt[k]) return tutRt[k];
    var fp = F.postHex, yp = P.postHex, best = function (list, f) { list.sort(function (a, b) { return f(a) - f(b); }); return list[0] || null; };
    var tiles = hexes.filter(freeTile), rec = mineOf('recruit');
    if (k === 'A') tutRt.A = best(tiles.filter(function (h) { return hdist(h, yp) === 3; }), function (h) { return hdist(h, fp) * 10 + Math.abs(h.r - yp.r); });
    if (k === 'B') tutRt.B = best(tiles.filter(function (h) { return hdist(h, m1Spot('A')) === 1; }), function (h) { return hdist(h, fp) * 10 + Math.abs(h.r - yp.r); });
    if (k === 'E') tutRt.E = best(tiles.filter(function (h) { return hdist(h, m1Spot('A')) === 2 && (!rec || hdist(h, rec.hex) === 1); }), function (h) { return hdist(h, fp); }) || best(tiles.filter(function (h) { return hdist(h, m1Spot('A')) === 2; }), function (h) { return hdist(h, fp); });
    if (k === 'O') tutRt.O = best(tiles.filter(function (h) { return hdist(h, yp) <= 3; }), function (h) { return hdist(h, m1Spot('A')) * 10 + hdist(h, fp); });
    if (k === 'E2') tutRt.E2 = best(tiles.filter(function (h) { return hdist(h, m1Spot('O')) === 3 && hdist(h, yp) > 3; }), function (h) { return hdist(h, fp); });
    return tutRt[k];
  }
  // The sim drops a Recruit on a hex as if it had played the card.
  async function simDrop(h) { if (!h || h.unit) return; F.energy += CARD.recruit.cost; await deploy(F, mk('recruit'), h); }
  function tutHexOk(h) { if (!tutCur || window.__tutFree) return true; if (tutCur.nomove && sel && sel.unit) return false; if (tutCur.at) return h === tutCur.at(); return true; }
  var ALL = ['card', 'leader', 'unit', 'end'];
  var MISSIONS = [
    { n: 1, name: 'SIMULATION', sub: 'THE BASICS',
      you: { leader: 'sentinel', noLeader: true, post: 12, cards: ['recruit', 'hiredgun', 'recruit', 'operator', 'recruit', 'hiredgun', 'breacher', 'medic', 'operator', 'recruit'] },
      // A slow sim: at most 2 energy a turn, a short deck, and on standby for its first two turns,
      // when it only places the targets the lessons need, where they need them.
      foe: { leader: 'sentinel', noLeader: true, post: 6, cap: 2, cards: ['recruit', 'hiredgun', 'recruit', 'recruit', 'hiredgun', 'recruit', 'recruit', 'recruit'] },
      foeHold: 2,
      foeScript: { 1: function () { return simDrop(m1Spot('E')); }, 2: function () { return simDrop(m1Spot('E2')); } },
      steps: [
        { turn: 1 },
        { hl: 'en', say: [['p', "This is your energy. Every card costs energy."], ['p', "You get 1 more each turn, up to 8. Today you have 1."]] },
        { hl: 'card:recruit', zoom: 'recruit', say: [['p', "This is a Recruit. Its cost is in the hex: 1."], ['p', "Underneath are its attack, health, speed and range."]] },
        { hl: 'at', at: function () { return m1Spot('A'); }, task: "Tap the Recruit, then the marked hex.", allow: ['card:recruit'], until: /^deploys Y\.recruit/ },
        { hl: 'unit:recruit', insp: 'unit:recruit', say: [['p', "Hold any unit to read it, like this."], ['p', "Sword is attack. Heart is health. Boot is speed: how far it moves. Crosshair is range."]] },
        { hl: 'at', at: function () { return m1Spot('B'); }, task: "Tap your Recruit, then the marked hex to move it.", allow: ['unit'], until: /^move Y\.recruit/ },
        { hl: 'end', say: [['p', "You're out of energy. End your turn, and the sim takes its own."]] },
        { hl: 'end', task: "Tap END TURN.", allow: ['end'], until: /^END TURN/ },
        { turn: 2 },
        { hl: 'bar:foe', say: [['p', "Up there is their post. Break it and the sim ends."], ['s', "And if they break mine?"], ['p', "Then you're out. Theirs is weak today."]] },
        { hl: 'foe', task: "The sim placed a target. Hold it to read it.", allow: [], until: /^INSPECT E\./, skip: function () { return !foeWith(function () { return true; }); } },
        { hl: 'card:hiredgun', zoom: 'hiredgun', say: [['p', "A Hired Gun. It shoots from 2 hexes away and it's fast."], ['p', "But it has 1 health. Keep it behind your Recruits."]] },
        { hl: 'at', at: function () { return m1Spot('A'); }, task: "Deploy the Hired Gun on the marked hex.", allow: ['card:hiredgun'], until: /^deploys Y\.hiredgun/ },
        { hl: 'foe', say: [['p', "That target is 2 hexes from your Hired Gun. Range 2, so it can shoot from where it stands."], ['p', "Tap a unit and every enemy it can hit lights up red. Tap a red one to attack."]], skip: function () { return !foeWith(function () { return true; }); } },
        { hl: 'unit:hiredgun', task: "Tap the Hired Gun, then the red target.", allow: ['unit'], nomove: true, until: /^ATTACK Y\.hiredgun/, skip: function () { return !mineOf('hiredgun') || !foeWith(function () { return true; }); } },
        { hl: 'unit:recruit', say: [['p', "Recruits are melee: range 1. They have to stand next to what they hit."], ['p', "Yours already is. Finish the job."]], skip: function () { return !foeWith(function () { return true; }); } },
        { hl: 'unit:recruit', task: "Tap the Recruit, then the red target.", allow: ['unit'], nomove: true, until: /^ATTACK Y\.recruit/, skip: function () { return !mineOf('recruit') || !foeWith(function () { return true; }); } },
        { hl: 'end', say: [['p', "Each unit can move once and attack once a turn. Move first, then attack, if you need to get in range."]] },
        { hl: 'end', task: "Tap END TURN.", allow: ['end'], until: /^END TURN/ },
        { turn: 3 },
        { hl: 'card:operator', zoom: 'operator', say: [['p', "An Operator. Some units bring skill cards when they deploy."], ['p', "This one brings Suppress."]] },
        { hl: 'at', at: function () { return m1Spot('O'); }, task: "Deploy the Operator on the marked hex.", allow: ['card:operator'], until: /^deploys Y\.operator/ },
        { hl: 'card:suppress', zoom: 'suppress', say: [['p', "Suppress Pins an enemy, so it can't move on its turn. This one costs nothing."], ['p', "Underlined words are keywords. Hold any card to read it, keywords and all."]] },
        { hl: 'foe', task: "Play Suppress on the enemy within 3 hexes of the Operator.", allow: ['card:suppress'], until: /PLAYS? suppress/, skip: function () { var c = P.hand.filter(function (x) { return x.key === 'suppress'; })[0]; return !c || !targetsFor(P, c).length; } },
        { say: [['p', "From here the sim fights back for real. Break their post."]] }
      ],
      beats: [
        { when: 'intro', say: [['p', "So you're the new one. Sentinel, right?"], ['s', "That's me."], ['p', "I'm Predator. Before you take a real contract, you run the sim."], ['s', "A test."], ['p', "A warm-up. Nothing in here bleeds. Show me you can command a squad."]] },
        { when: 'win', say: [['p', "Not bad for a first run."], ['s', "It was easy."], ['p', "It was meant to be. Next time, you lead."]] },
        { when: 'lose', say: [['p', "You're out. That's what the sim is for."], ['p', "Run it again."]] }
      ] },
    { n: 2, name: 'SIMULATION', sub: 'LEADING',
      you: { leader: 'sentinel', post: 12, cards: ['recruit', 'hiredgun', 'operator', 'recruit', 'predator', 'medic', 'breacher', 'covering', 'recruit', 'operator', 'patch', 'hiredgun', 'demo', 'resupply'] },
      foe: { leader: 'sentinel', noLeader: true, post: 10, cards: ['recruit', 'recruit', 'hiredgun', 'operator', 'recruit', 'breacher', 'hiredgun', 'recruit', 'operator', 'recruit', 'breacher', 'recruit', 'hiredgun', 'recruit'] },
      steps: [
        { turn: 1 },
        { hl: 'leader', zoom: 'leader', say: [['p', "This card is you. You're the leader, so you start inside our post."], ['p', "While you stay in there, the post gets your bonus: Covering Fire. Our units near it deal 1 more."]] },
        { hl: 'leader', say: [['p', "A leader is free, but you're ready on turn 3. Until then, the squad holds."]] },
        { hl: 'end', task: "Deploy a unit, then tap END TURN.", allow: ['card', 'unit', 'end'], until: /^END TURN/ },
        { turn: 2 },
        { hl: 'card:predator', zoom: 'predator', say: [['p', "That card is me. I'm a hero: one of a kind, so there's only one of me in your deck."], ['p', "I cost 4. Bring me in when you can."]] },
        { hl: 'end', task: "Play your turn, then tap END TURN.", allow: ['card', 'unit', 'end'], until: /^END TURN/ },
        { turn: 3 },
        { hl: 'leader', say: [['p', "Turn 3. You're ready."], ['p', "Step out and the post loses Covering Fire, but you fight and bring your skills."]] },
        { hl: 'leader', task: "Tap your card, then a lit hex to step out.", allow: ['leader'], until: /^LEADER DEPLOYS Y\./ },
        { hl: 'unit:sentinel', insp: 'unit:sentinel', say: [['p', "Presence: next to our units, you and they take 1 less from the first hit each turn."], ['s', "Stay close. Understood."]] },
        { hl: 'card:aimed', zoom: 'aimed', say: [['p', "You brought skill cards. Aimed Shot: your next attack deals 1 more."]] },
        { hl: 'card:rally', zoom: 'rally', say: [['p', "Rally: our units next to you deal 1 more this turn."]] },
        { hl: 'card:charge', zoom: 'charge', say: [['p', "Lead the Charge only comes with a leader. Every unit gets Refresh 1: one more attack."]] },
        { say: [['s', "And if I fall?"], ['p', "Then you go back into the post and wait. Your card shows how long. Then step out again."]] },
        { hl: 'end', task: "Play your turn, then tap END TURN.", allow: ALL, until: /^END TURN/ },
        { turn: 4 },
        { hl: 'card:predator', task: "4 energy. Bring me in.", allow: ['card:predator'], until: /^deploys Y\.predator/, skip: function () { return !inHand('predator'); } },
        { hl: 'unit:predator', insp: 'unit:predator', say: [['p', "Hit and Run: after I attack, I can Dash 1. Shoot, then step back."]] },
        { hl: 'card:doubletap', zoom: 'doubletap', say: [['p', "Double Tap gives me Refresh 1. Once I've attacked, I can attack again."]] },
        { hl: 'card:gas', zoom: 'gas', say: [['p', "Gas Grenade: everything it hits takes 1 and gets Poison 2."], ['p', "Poison 2: at the start of their turn they take 1, then it drops to Poison 1."], ['p', "Next turn they take 1 more, and it's gone. Healing doesn't cure it."]] },
        { hl: 'end', task: "Play your turn, then tap END TURN.", allow: ALL, until: /^END TURN/ },
        { turn: 5 },
        { hl: 'card:gas', task: "Throw the Gas Grenade at enemies within 2 of me.", allow: ALL, until: /PLAYS? gas/, turns: 3, skip: function () { return !inHand('gas'); } },
        { say: [['p', "That's leading. The rest is yours."]] }
      ],
      beats: [
        { when: 'intro', say: [['p', "Today you lead."], ['s', "Lead what, exactly?"], ['p', "Your squad. The sim's ready."]] },
        { when: function () { return seen(/LEADER RETREATS Y\./); }, hl: 'leader', say: [['p', "You're down. Back in the post, and Covering Fire is back with you."], ['p', "Wait it out, then step out again."]] },
        { when: 'win', say: [['p', "You lead like someone who's done it before."], ['s', "Something like that."], ['p', "Keep your secrets. We have a real contract next."]] },
        { when: 'lose', say: [['p', "They broke the post. A leader has to watch home too."], ['p', "Again."]] }
      ] },
    { n: 3, name: 'FIRST CONTACT', sub: 'THE HOLDING SITE', shuffle: true,
      you: { leader: 'sentinel', post: 12, cards: ['recruit', 'recruit', 'recruit', 'hiredgun', 'hiredgun', 'operator', 'operator', 'breacher', 'breacher', 'medic', 'medic', 'predator', 'demo', 'covering', 'covering', 'patch', 'patch', 'resupply', 'sharpshooter', 'contract'] },
      foe: { leader: 'vargokk', post: 12, cards: ['punk', 'punk', 'punk', 'lookout', 'lookout', 'skprowler', 'skprowler', 'skprowler', 'skbrawler', 'skbrawler', 'bruiser', 'bruiser', 'slinger', 'firebomb', 'firebomb', 'tripwire', 'shakedown', 'payday', 'openwounds', 'sedative'] },
      beats: [
        { when: 'intro', say: [['p', "This one's real. A holding site on the edge of the docks."], ['p', "The Koshkul Syndicate. They take people with magic in them, test them, and sell the ones that last."], ['s', "Who's in there?"], ['p', "We don't know yet. That's why we're going in."]] },
        { when: function () { return turn === 1; }, hl: 'deck', say: [['p', "No sim this time. Your deck is shuffled, so nobody knows what comes next."]] },
        { when: function () { return foeWith(function (u) { return u.T.gangup; }); }, hl: 'foe:gangup', insp: 'foe:gangup', say: [['p', "Gang Up. They deal 1 more to anyone another of theirs is standing next to."], ['p', "Don't let them crowd one of ours."]] },
        { when: function () { return foeWith(function (u) { return u.T.claws; }); }, hl: 'foe:claws', insp: 'foe:claws', say: [['p', "Skarrians. Claws: every hit leaves Bleed."]] },
        { when: function () { return alive('you').some(function (u) { return u.bleed > 0; }); }, hl: 'bleed', insp: 'bleed', say: [['p', "That drop is Bleed. If that unit moves, or gets moved, it takes the damage at the end of your turn."], ['p', "Then the Bleed is gone. Keep it still this turn, or heal it. Any healing cures it."], ['p', "Dim drop: safe. Lit drop: it's going to hurt."]] },
        { when: function () { return units.some(function (u) { return !u.dead && u.burn && !hiddenFromYou(u); }); }, hl: 'burn', insp: 'burn', say: [['p', "Fire. Burn hurts at the start of its turn, then spreads to everyone next to it. Theirs and ours."], ['p', "Spread out, or it'll run through the squad."]] },
        { when: function () { return foeWith(function (u) { return u.type === 'vargokk'; }); }, hl: 'foe:vargokk', insp: 'foe:vargokk', say: [['s', "Big one coming out of the post."], ['p', "Vargokk Koshkul. He runs this place."], ['p', "His knives hit twice, and every hit Bleeds. That chain drags you in. Don't line up for it."]] },
        { when: function () { return seen(/AI PLAYS gutreel/); }, say: [['s', "What was that?"], ['p', "Gut and Reel. He only gets it once each time he comes out. Make him pay for it."]] },
        { when: function () { return seen(/LEADER RETREATS E\./); }, hl: 'bar:foe', say: [['p', "He's down. Back in his post, for now."], ['p', "Now hit the post."]] },
        { when: 'win', say: [['p', "Post's down. Sweep the cells."], ['s', "Predator. Over here."], ['s', "She's alive. Barely."], ['p', "Then we carry her. Where's Vargokk?"], ['s', "Gone. Out the back while we fought."], ['p', "He'll want her back."], ['s', "Let him try."]] },
        { when: 'lose', say: [['p', "Pull back. We're done here today."], ['s', "There are people in there."], ['p', "Then we come back and do it right."]] }
      ] },
    { n: 4, name: 'SIMULATION', sub: 'SILENCE',
      you: { leader: 'silence', post: 12, cards: ['recruit', 'hiredgun', 'operator', 'recruit', 'medic', 'hiredgun', 'breacher', 'covering', 'operator', 'recruit', 'patch', 'resupply'] },
      foe: { leader: 'sentinel', noLeader: true, post: 8, cards: ['recruit', 'hiredgun', 'recruit', 'operator', 'recruit', 'hiredgun', 'breacher', 'recruit', 'operator', 'recruit', 'hiredgun', 'recruit'] },
      steps: [
        { turn: 1 },
        { hl: 'leader', zoom: 'leader', say: [['p', "You lead this one, and you're ready from turn 1."], ['p', "While you stay in the post, Misdirection: the first attack on our units each enemy turn deals 1 less."]] },
        { hl: 'leader', task: "Step out: tap your card, a lit hex, then a hex for your Mirage.", allow: ['leader'], until: /^LEADER DEPLOYS Y\.silence/ },
        { hl: 'unit:silence', insp: 'unit:silence', say: [['s', "Where did she go?"], ['p', "Unseen. Enemies can only see her while one of theirs is next to her."], ['p', "If she attacks and doesn't kill, they can see her until your next turn."]] },
        { hl: 'unit:decoy', insp: 'unit:decoy', say: [['p', "And that's a Mirage. To them it looks just like her. Any hit destroys it."], ['p', "Every kill she makes summons a new one, and she can swap places with it."]] },
        { hl: 'card:mirage', zoom: 'mirage', say: [['p', "Mirage does the same on demand: a new copy within 2, and a swap if you want it."]] },
        { hl: 'card:blind', zoom: 'blind', say: [['p', "Blind: on its next turn, that enemy can only attack what's right next to it."]] },
        { hl: 'card:delusion', zoom: 'delusion', say: [['p', "Mass Delusion only comes with a leader. Every enemy near her is Blinded and Deluded."], ['p', "Deluded units attack the nearest unit they can see, friend or not."]] },
        { hl: 'end', task: "Play your turn, then tap END TURN.", allow: ALL, until: /^END TURN/ },
        { turn: 2 },
        { say: [['q', "...I know what to do."], ['p', "Then show me."]] }
      ],
      beats: [
        { when: 'intro', say: [['p', "She's awake. What do we call you?"], ['q', "...Silence."], ['s', "You're safe now, Silence. Nobody here is going to test you."], ['p', "Except me. If you want to stay, you run the sim like the rest of us."]] },
        { when: 'win', say: [['q', "...Was that right?"], ['p', "That was right."], ['s', "Welcome to the mercs, Silence."]] },
        { when: 'lose', say: [['p', "They found you. Strike, then disappear."], ['q', "Again."]] }
      ] },
    { n: 5, name: 'FULL BATTLE', sub: 'KOSHKUL', shuffle: true,
      you: { leader: 'sentinel', post: 12, cards: DECK.slice() },
      foe: { leader: 'vargokk', post: 15, cards: DECK_KOSH.slice() },
      beats: [
        { when: 'intro', say: [['q', "He's coming for me."], ['p', "He's coming for all of us. The whole Koshkul crew, and his brother with them."], ['s', "Then we finish it here."], ['q', "Let me fight."], ['p', "You're in the deck. Full squad, full contract. Nobody holds back."]] },
        { when: function () { return foeWith(function (u) { return u.type === 'zogokk'; }); }, hl: 'foe:zogokk', insp: 'foe:zogokk', say: [['p', "Zogokk. Vargokk's brother."], ['p', "When he hits something that's already Bleeding, it's Pinned. Keep the wounded away from him."]] },
        { when: function () { return foeWith(function (u) { return u.type === 'silas'; }); }, hl: 'foe:silas', insp: 'foe:silas', say: [['q', "...Him."], ['p', "Silas Reiss. He ran the tests."], ['p', "Near him nothing heals, and the first hit on him each turn lands on whoever's next to him."]] },
        { when: function () { return seen(/deploys Y\.silence/); }, hl: 'unit:silence', say: [['q', "This time, I choose who gets hurt."]] },
        { when: function () { return foeWith(function (u) { return u.type === 'vargokk'; }); }, hl: 'foe:vargokk', insp: 'foe:vargokk', say: [['s', "There he is."], ['p', "Same knives, same chain. And this time he's angry."]] },
        { when: function () { return seen(/LEADER RETREATS E\.vargokk/); }, hl: 'bar:foe', say: [['p', "Vargokk's down. Break the post before he's back."]] },
        { when: 'win', map: true, say: [['p', "It's over. Vargokk's beaten, and the Koshkul Syndicate is finished here."], ['s', "This isn't all of them."], ['p', "No. Koshkul was one crew. The buyers, the labs, the other gangs: there are more out there."], ['q', "Then we find them."], ['q', "All of them. In due time."]] },
        { when: 'lose', say: [['p', "Fall back. Get her out first."], ['q', "No. Not again."], ['s', "We regroup. Then we come back for him."]] }
      ] }
  ];
  function tutSide(team) { var m = TUT[team === 'you' ? 'you' : 'foe']; return { id: 'tut' + TUT.n + team, name: 'MISSION ' + TUT.n, leader: m.leader, cards: m.cards.slice(), starter: true }; }
  // ---- what a step points at: a DOM element (cards, buttons, post bars) or a spot on the board (units, posts) ----
  function tutCard(k) { if (k === 'leader') return LC; return P.hand.filter(function (c) { return c.key === k; })[0] || null; }
  function tutUnit(spec) {
    if (!spec) return null; var p = spec.split(':');
    if (p[0] === 'unit') return mineOf(p[1]);
    if (p[0] === 'foe') return p[1] ? foeWith(function (u) { return u.type === p[1] || !!u.T[p[1]]; }) : foeWith(function () { return true; });
    if (p[0] === 'bleed') return alive('you').filter(function (u) { return u.bleed > 0; })[0] || null;
    if (p[0] === 'burn') return units.filter(function (u) { return !u.dead && u.burn && !hiddenFromYou(u); })[0] || null;
    if (p[0] === 'post') return (p[1] === 'you' ? P : F).post;
    return null;
  }
  function tutTarget(spec) {
    if (!spec) return null; var p = spec.split(':');
    if (p[0] === 'at') { var ah = tutCur && tutCur.at && tutCur.at(); return ah ? { h: ah } : null; }
    if (p[0] === 'en') return { el: $('en').parentNode.parentNode };
    if (p[0] === 'end') return { el: $('bEnd') };
    if (p[0] === 'deck') return { el: $('pile') };
    if (p[0] === 'bar') return { el: document.querySelector('#top .post.' + (p[1] === 'you' ? 'you' : 'foe')) };
    if (p[0] === 'leader') return els.L ? { el: els.L } : null;
    if (p[0] === 'card') { var c = tutCard(p[1]); return c && els[c.id] ? { el: els[c.id] } : null; }
    var u = tutUnit(spec); return u ? { u: u } : null;
  }
  var spotEl = document.createElement('div'); spotEl.id = 'spot'; document.body.appendChild(spotEl);
  var spotOn = null, spotLoop = false;
  function spot(spec, soft) { spotOn = spec ? { spec: spec, soft: !!soft } : null; spotEl.className = soft ? 'soft' : ''; if (!spotOn) spotEl.style.display = 'none'; else if (!spotLoop) { spotLoop = true; spotFrame(); } }
  function spotFrame() {
    if (!spotOn) { spotLoop = false; spotEl.style.display = 'none'; return; }
    var t = tutTarget(spotOn.spec);
    if (!t) { spotEl.style.display = 'none'; } else {
      var x, y, w, h;
      if (t.el) { var r = t.el.getBoundingClientRect(); x = r.left - 4; y = r.top - 4; w = r.width + 8; h = r.height + 8; spotEl.classList.remove('round'); }
      else if (t.h) { var hs = screenOf(t.h.x, 0.1, t.h.z), dd = 64; x = hs[0] - dd / 2; y = hs[1] - dd * 0.4; w = dd; h = dd * 0.8; spotEl.classList.add('round'); }
      else { var u = t.u, s = screenOf(u.holder.position.x, (u.T.height || 1.4) * 0.5, u.holder.position.z), d = u.type === 'post' ? 90 : 74; x = s[0] - d / 2; y = s[1] - d / 2 - 4; w = d; h = d + 8; spotEl.classList.add('round'); }
      spotEl.style.display = 'block'; spotEl.style.left = x + 'px'; spotEl.style.top = y + 'px'; spotEl.style.width = w + 'px'; spotEl.style.height = h + 'px';
    }
    requestAnimationFrame(spotFrame);
  }
  // Talk panel: portrait, name and one line; tap anywhere to go on. Waits for any line already showing.
  // It sits at the top when what it explains is low on the screen, and beside an open card read-out.
  var talkQ = Promise.resolve(), talking = 0;
  function placeTalk(box) {
    var top = false, H = window.innerHeight, W = window.innerWidth;
    if (spotOn) { var t = tutTarget(spotOn.spec), r = t && t.el ? t.el.getBoundingClientRect() : null, cy = r ? r.top + r.height / 2 : t && t.u ? screenOf(t.u.holder.position.x, 0.7, t.u.holder.position.z)[1] : t && t.h ? screenOf(t.h.x, 0, t.h.z)[1] : 0; top = cy > H * 0.4; } else top = box.classList.contains('task');
    if (box.classList.contains('task')) top = true; box.classList.toggle('top', top);
    var pl = 10, pr = 10;
    if (zoomEl.style.display === 'flex') { var zl = parseFloat(zoomEl.style.left) || 0, zw = zoomEl.offsetWidth; if (zl + zw / 2 < W / 2) pl = zl + zw + 10; else pr = W - zl + 10; }
    if (W - pl - pr < 300) { pl = 10; pr = 10; } box.style.paddingLeft = pl + 'px'; box.style.paddingRight = pr + 'px';
  }
  function say(lines) {
    talking++;
    talkQ = talkQ.then(function () { return new Promise(function (res) {
      var box = $('talk'), i = 0;
      function show() {
        var l = lines[i], who = SAY[l[0]]; box.querySelector('.tp').style.backgroundImage = PORTRAIT[who[0]] ? 'url(' + PORTRAIT[who[0]] + ')' : '';
        box.querySelector('.tn').textContent = who[1]; box.querySelector('.tt').textContent = l[1]; box.className = 'on ' + l[0] + (spotOn ? ' nodim' : ''); placeTalk(box);
      }
      function next(e) { e.preventDefault(); e.stopPropagation(); i++; if (i < lines.length) return show(); box.className = ''; box.removeEventListener('pointerup', next); talking--; res(); }
      box.addEventListener('pointerup', next); show();
    }); });
    return talkQ;
  }
  // A step's read-out: a card zoom or a unit's inspect panel, raised above the spotlight's dimming.
  function tutShow(b) {
    if (b.zoom) { var c = tutCard(b.zoom); if (c) { showZoom(c); inspecting = 'tut'; zoomEl.style.pointerEvents = 'none'; zoomEl.style.zIndex = 7; } }
    else if (b.insp) { var u = tutUnit(b.insp); if (u) { showInspect(u); tutNarrow(); inspecting = 'tut'; zoomEl.style.pointerEvents = 'none'; zoomEl.style.zIndex = 7; } }
  }
  // In the tutorial a unit's read-out is the narrow one (no keyword column), docked left, so Predator's line fits beside it.
  function tutNarrow() {
    var kw = zoomEl.querySelector('.ikw'); if (kw) kw.remove();
    var W = window.innerWidth, zw = Math.min(280, Math.round(W * 0.4)); zoomEl.style.width = zw + 'px'; zoomEl.style.left = '8px';
  }
  function tutHide(b) { if ((b.zoom || b.insp) && inspecting === 'tut') { hideZoom(); } zoomEl.style.zIndex = ''; }
  function sayBeat(b) { if (b.hl) spot(b.hl); tutShow(b); return say(b.say).then(function () { tutHide(b); spot(null); }); }
  // Gate: while a step asks for one action, other taps are refused and the request gives a nudge.
  var tutGate = null, tutTok = 0, tutCur = null;
  function tutLets(tok) { return !tutGate || window.__tutFree || tutGate.indexOf(tok) >= 0 || (tok.indexOf('card:') === 0 && tutGate.indexOf('card') >= 0); }
  function tutNudge() { var b = $('talk'); b.classList.remove('nudge'); void b.offsetWidth; b.classList.add('nudge'); }
  function tutIdle() { return phase === 'you' && !busy && !talking && !asking; }
  function until(tok, fn) { return new Promise(function (res) { (function poll() { if (tok !== tutTok) return; if (fn()) return res(); setTimeout(poll, 150); })(); }); }
  function taskShow(st, on) {
    var box = $('talk');
    if (!on) { if (box.classList.contains('task')) box.className = ''; return; }
    box.querySelector('.tp').style.backgroundImage = PORTRAIT.predator ? 'url(' + PORTRAIT.predator + ')' : '';
    box.querySelector('.tn').textContent = 'PREDATOR'; box.querySelector('.tt').textContent = st.task;
    if (!box.classList.contains('task')) { box.className = 'on p task'; } placeTalk(box);
  }
  async function tutRun(tok) {
    var steps = TUT.steps, i = 0;
    while (TUT && tok === tutTok && i < steps.length) {
      var st = steps[i];
      if (st.turn) { await until(tok, function () { return turn >= st.turn && tutIdle(); }); }
      else {
        await until(tok, tutIdle); if (tok !== tutTok) return;
        if (!(st.skip && st.skip())) {
          if (st.say) { log('TUTORIAL step ' + i); await sayBeat(st); }
          else if (st.task) {
            log('TUTORIAL task ' + i); tutCur = st; var from = tutLog.length, t0 = turn; tutGate = st.allow; spot(st.hl, true);
            await until(tok, function () {
              var done = tutLog.slice(from).some(function (l) { return st.until.test(l); }) || (st.turns && turn >= t0 + st.turns) || phase === 'over' || (window.__tutFree && turn > t0);
              if (!done) { taskShow(st, phase === 'you' && !talking); if (spotOn) spotEl.style.visibility = phase === 'you' && !talking ? '' : 'hidden'; }
              return done;
            });
            tutGate = null; tutCur = null; spot(null); spotEl.style.visibility = ''; taskShow(st, false);
          }
        }
      }
      i++;
    }
    if (tok === tutTok) { tutGate = null; spot(null); }
  }
  function tutBeat(kind) {
    if (!TUT) return Promise.resolve();
    tutTok++; tutGate = null; spot(null); taskShow(null, false);
    var b = TUT.beats.filter(function (x, i) { x.i = i; return x.when === kind && !tutFired[i]; })[0];
    if (!b) return Promise.resolve(); tutFired[b.i] = true; log('TUTORIAL ' + kind);
    if (b.map) { $('gmap').style.display = 'flex'; return say(b.say).then(function () { $('gmap').style.display = 'none'; }); }
    return sayBeat(b);
  }
  function tutCheck() {
    if (!TUT || !tutIdle() || $('talk').classList.contains('task')) return Promise.resolve();
    var b = TUT.beats.filter(function (x, i) { x.i = i; return typeof x.when === 'function' && !tutFired[i]; }).filter(function (x) { try { return x.when(); } catch (e) { return false; } })[0];
    if (!b) return Promise.resolve(); tutFired[b.i] = true; log('TUTORIAL beat ' + b.i); return sayBeat(b).then(tutCheck);
  }
  function showTut() {
    var g = $('tutList'); g.innerHTML = '';
    MISSIONS.forEach(function (m) {
      var b = document.createElement('button'); b.type = 'button'; b.className = 'tm' + (m.soon ? ' soon' : '') + (tutDone[m.n] ? ' done' : '');
      b.innerHTML = '<b>' + m.n + '</b><span>' + m.name + '</span><i>' + m.sub + '</i>';
      if (!m.soon) b.addEventListener('click', function () { startTut(m); });
      g.appendChild(b);
    });
    $('tutPick').style.display = 'flex';
  }
  function startTut(m) { TUT = m; $('tutPick').style.display = 'none'; $('menu').style.display = 'none'; reset(); }
  function shuffle(a) { for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  function start() {
    S = { you: newSide('you', postYouHex), foe: newSide('foe', postFoeHex) }; P = S.you; F = S.foe;
    LC = { id: 'L', key: P.leader.key, leader: true }; LCF = { id: 'LF', key: F.leader.key, leader: true };
    P.post = spawn('post', 'you', postYouHex); F.post = spawn('post', 'foe', postFoeHex);
    [P, F].forEach(function (sd) { var cs = sd.deckDef.cards.map(function (k) { return mk(k); }); sd.deck = TUT && !TUT.shuffle ? cs : shuffle(cs); });
    if (TUT) { P.post.hp = P.post.max = TUT.you.post; F.post.hp = F.post.max = TUT.foe.post; setPips(P.post); setPips(F.post); }
    tutLog = []; tutFired = {}; tutRt = {}; turn = 0; busy = 0; newRec(); if (TUT) rec.decks = 'tutorial' + TUT.n; log('DECKS you ' + P.fac + ' vs enemy ' + F.fac);
    [P, F].forEach(function (sd) { if (!sd.deckDef.starter) log('DECKLIST ' + sd.team + ' "' + sd.deckDef.name + '" leader ' + sd.deckDef.leader + ': ' + sd.deckDef.cards.join(', ')); });
    syncHand(); if (TUT) { phase = 'you'; lock(); tutBeat('intro').then(function () { unlock(); startPlayerTurn(); if (TUT.steps) tutRun(tutTok); }); } else startPlayerTurn();
  }
  function reset() {
    gen++; tutTok++; tutGate = null; spot(null); $('talk').className = ''; talking = 0; talkQ = Promise.resolve(); if ($('gmap')) $('gmap').style.display = 'none'; timers.length = 0; tweens.length = 0; shake = 0; busy = 0; impact.style.display = 'none'; $('over').style.display = 'none'; foeZoom.style.display = 'none';
    pops.forEach(function (q) { q.el.remove(); }); pops.length = 0; tracer.visible = false; flashStar.visible = false; slash.visible = false; lob.visible = false;
    fxEl.innerHTML = ''; Object.keys(els).forEach(function (id) { els[id].remove(); }); els = {}; hideZoom();
    units.forEach(function (u) {
      if (u.bleedTag) { u.bleedTag.remove(); u.bleedTag = null; }
      scene.remove(u.holder); scene.remove(u.ring); scene.remove(u.proxy);
      u.holder.userData.mixer.stopAllAction(); u.holder.userData.cur = null; u.flash.value = 0; u.shimOn = false; u.glitching = false; tint(u, false); setGx(u, 0); u.holder.visible = true; u.holder.scale.set(1, 1, 1); u.holder.position.y = 0;
      u.dead = true; (POOL[u.poolKey] = POOL[u.poolKey] || []).push(u.holder);
    });
    if (rec && rec.result === 'playing') { log('RESET'); rec.result = 'reset'; saveRec(); }
    Object.keys(unseenTags).forEach(function (k) { unseenTags[k].remove(); delete unseenTags[k]; });
    traps.concat(bombs).forEach(function (b) { scene.remove(b.mesh); }); traps.length = 0; bombs.length = 0;
    units = []; proxies.length = 0; hexes.forEach(function (h) { h.unit = null; h.trap = null; h.bomb = null; }); sel = null; clearHL();
    start();
  }
  $('bEnd').addEventListener('click', function () { if (phase === 'you' && !busy && !tutLets('end')) return tutNudge(); if (phase === 'you' && !busy) { log('END TURN energy unused ' + P.energy + ' hand [' + P.hand.map(function (c) { return c.key; }).join(', ') + ']'); foeTurn(); } });
  // End game asks first, then leaves the battle for the start menu.
  if ($('bQuit')) $('bQuit').addEventListener('click', function () { if (phase !== 'load' && phase !== 'menu') $('quitAsk').style.display = 'flex'; });
  if ($('bQuitNo')) $('bQuitNo').addEventListener('click', function () { $('quitAsk').style.display = 'none'; });
  if ($('bQuitYes')) $('bQuitYes').addEventListener('click', function () {
    $('quitAsk').style.display = 'none';
    if (rec && rec.result === 'playing') { log('ENDED'); rec.result = 'ended'; saveRec(); }
    gen++; timers.length = 0; busy = 0; sel = null; clearHL(); hideZoom(); phase = 'menu'; ui(); showMenu();
  });
  $('bAgain').addEventListener('click', reset);
  // ---------- picking and gestures ----------
  var ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hitP = new THREE.Vector3();
  function pick(cx, cy) {
    ndc.set(cx / window.innerWidth * 2 - 1, -(cy / window.innerHeight) * 2 + 1); ray.setFromCamera(ndc, camera);
    var hits = ray.intersectObjects(proxies, false), out = { unit: null, hex: null };
    // When figures overlap on screen, take the one whose body centre is nearest the finger, not just the one in front.
    if (hits.length) {
      var bu = null, bdist = 1e9, cv = new THREE.Vector3();
      hits.forEach(function (hh) { var pu = hh.object.userData.unit; if (hiddenFromYou(pu)) return; cv.copy(hh.object.position).project(camera); var dd = Math.hypot((cv.x + 1) / 2 * window.innerWidth - cx, (1 - cv.y) / 2 * window.innerHeight - cy); if (dd < bdist) { bdist = dd; bu = pu; } });
      if (bu) { out.unit = bu; out.hex = bu.hex; }
    }
    if (ray.ray.intersectPlane(ground, hitP)) {
      var best = null, bd = 0.93;
      hexes.forEach(function (h) { var d = Math.hypot(h.x - hitP.x, h.z - hitP.z); if (d < bd) { bd = d; best = h; } });
      if (best && !out.unit) out.hex = best;
      if (best && out.unit && sel && best.hl && !out.hex.hl) { out.unit = null; out.hex = best; }
    }
    return out;
  }
  var ptrs = {}, gesture = null, last2 = null, sph = new THREE.Spherical(), offv = new THREE.Vector3();
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function orbitBy(dTheta, dPhi, scale) {
    offv.copy(camera.position).sub(controls.target); sph.setFromVector3(offv);
    sph.theta += dTheta; sph.phi = clamp(sph.phi + dPhi, controls.minPolarAngle, controls.maxPolarAngle);
    sph.radius = clamp(sph.radius * scale, controls.minDistance, controls.maxDistance);
    offv.setFromSpherical(sph); camera.position.copy(controls.target).add(offv); camera.lookAt(controls.target);
  }
  function twoFingers() {
    var ids = Object.keys(ptrs).filter(function (k) { return ptrs[k].touch; }); if (ids.length !== 2) return null;
    var a = ptrs[ids[0]], b = ptrs[ids[1]];
    return { d: Math.hypot(b.x - a.x, b.y - a.y) || 1, ang: Math.atan2(b.y - a.y, b.x - a.x), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
  }
  canvas.addEventListener('pointerdown', function (e) {
    ptrs[e.pointerId] = { x: e.clientX, y: e.clientY, touch: e.pointerType === 'touch' };
    if (Object.keys(ptrs).length === 1) {
      var g0 = gesture = { x: e.clientX, y: e.clientY, cx: e.clientX, cy: e.clientY, t: performance.now(), multi: false };
      g0.hold = setTimeout(function () {
        if (gesture !== g0 || g0.multi || Math.hypot(g0.cx - g0.x, g0.cy - g0.y) >= 10) return;
        var pk = pick(g0.x, g0.y); if (pk.unit && pk.unit.type !== 'post' && !pk.unit.dead) { g0.held = true; showInspect(pk.unit); log('INSPECT ' + tag(pk.unit)); }
      }, 420);
    } else if (gesture) gesture.multi = true;
    last2 = twoFingers();
  });
  canvas.addEventListener('pointermove', function (e) {
    var q = ptrs[e.pointerId]; if (!q) return; q.x = e.clientX; q.y = e.clientY; if (gesture) { gesture.cx = e.clientX; gesture.cy = e.clientY; }
    var cur = twoFingers(); if (!cur) { last2 = null; return; }
    if (last2) {
      var dAng = cur.ang - last2.ang; if (dAng > Math.PI) dAng -= 2 * Math.PI; if (dAng < -Math.PI) dAng += 2 * Math.PI;
      var k = Math.PI / Math.max(320, window.innerHeight);
      orbitBy(dAng - (cur.mx - last2.mx) * k, -(cur.my - last2.my) * k, last2.d / cur.d);
    }
    last2 = cur;
  });
  function pointerEnd(e) {
    if (!ptrs[e.pointerId]) return; delete ptrs[e.pointerId]; last2 = null;
    if (Object.keys(ptrs).length || !gesture) return;
    var g = gesture; gesture = null; clearTimeout(g.hold); if (g.held) return;
    if (e.type === 'pointerup' && !g.multi && Math.hypot(e.clientX - g.x, e.clientY - g.y) < 10 && performance.now() - g.t < 700) tapBoard(pick(e.clientX, e.clientY));
  }
  canvas.addEventListener('pointerup', pointerEnd); canvas.addEventListener('pointercancel', pointerEnd);

  // ---------- camera ----------
  var portrait = false, pitch = 0.6, fullDist = 14, defPos = new THREE.Vector3(), defTarget = new THREE.Vector3(0, 0.3, 0);
  var corners = [];
  [-1, 1].forEach(function (sx) { corners.push(new THREE.Vector3(sx * BX, 0, BZ), new THREE.Vector3(sx * BX, 0, -BZ), new THREE.Vector3(sx * BX, 1.55, -BZ), new THREE.Vector3(sx * BX, 1.55, 0)); });
  function place(d) {
    if (portrait) camera.position.set(-d * Math.cos(pitch), d * Math.sin(pitch), 0); else camera.position.set(0, d * Math.sin(pitch), d * Math.cos(pitch));
    camera.lookAt(defTarget); camera.updateMatrixWorld(true);
  }
  function bounds(list) {
    var b = { x0: 9, x1: -9, y0: 9, y1: -9 };
    list.forEach(function (c) { v3.copy(c).project(camera); b.x0 = Math.min(b.x0, v3.x); b.x1 = Math.max(b.x1, v3.x); b.y0 = Math.min(b.y0, v3.y); b.y1 = Math.max(b.y1, v3.y); });
    return b;
  }
  function solve(ok) { var lo = 3, hi = 120; for (var i = 0; i < 26; i++) { var d = (lo + hi) / 2; place(d); if (ok()) hi = d; else lo = d; } return hi; }
  function fit() {
    var W = window.innerWidth, H = window.innerHeight; if (!W || !H) return;
    renderer.setSize(W, H, false); renderer.getDrawingBufferSize(U.res.value);
    portrait = H > W * 1.05; var phone = Math.min(W, H) < 500; pitch = portrait ? 0.98 : phone ? 0.52 : 0.6;
    camera.aspect = W / H; camera.fov = portrait ? 40 : 32; camera.clearViewOffset(); camera.updateProjectionMatrix();
    var top = $('top').getBoundingClientRect().bottom - 6, bot = H - $('bottom').getBoundingClientRect().top - 10;
    var usable = Math.max(0.3, (H - top - bot) / H);
    var dW = solve(function () { var b = bounds(corners); return (b.x1 - b.x0) <= 1.95; }), dH = solve(function () { var b = bounds(corners); return (b.y1 - b.y0) <= 2 * usable * 0.98; });
    fullDist = Math.max(dW, dH);
    if (phone && !portrait) {
      // Phones held sideways: the two posts sit at mid-height and the view spans about 16 hex-widths, so tiles stay big; pan to reach the far and near rows.
      var spX = POSTX * D / 2 + 2.8, span = [new THREE.Vector3(-spX, 0, 0), new THREE.Vector3(spX, 0, 0)];
      place(solve(function () { var b = bounds(span); return (b.x1 - b.x0) <= 2; }));
      camera.setViewOffset(W, H, 0, Math.max(0, (bot - top) / 2), W, H); camera.updateProjectionMatrix();
    } else {
      place(portrait ? fullDist : fullDist * 0.9);
      var b = bounds(corners), cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
      camera.setViewOffset(W, H, cx * W / 2, ((bot - top) / H - cy) * H / 2, W, H); camera.updateProjectionMatrix();
    }
    defPos.copy(camera.position); controls.target.copy(defTarget); controls.minDistance = 3; controls.maxDistance = fullDist * 1.4; controls.update();
  }
  function resetView() {
    var p0 = camera.position.clone(), t0 = controls.target.clone();
    tween(0.3, function (k) { camera.position.lerpVectors(p0, defPos, k); controls.target.lerpVectors(t0, defTarget, k); });
  }
  // The card library opens over the battle, so the game in progress is kept.
  function openLib() {
    var ov = $('libOver'); if (!ov) return;
    if (!ov.firstChild) { var f = document.createElement('iframe'); f.src = 'library.html#embed'; f.title = 'Card library'; ov.appendChild(f); }
    ov.style.display = 'block'; window.__pause = true; try { ov.firstChild.contentWindow.__pause = false; } catch (e) {}
  }
  if ($('bLib')) $('bLib').addEventListener('click', openLib);
  window.__closeLib = function () { var ov = $('libOver'); if (ov) { ov.style.display = 'none'; try { ov.firstChild.contentWindow.__pause = true; } catch (e) {} } window.__pause = false; clock.getDelta(); };
  if ($('bUndo')) $('bUndo').addEventListener('click', doUndo);
  // Deck choice: each side picks a deck (the starters or your own). PLAY starts a new battle with them.
  var pickDraft = null;
  function dpMsg(t) { var m = $('dpMsg'); if (m) { m.textContent = t || ''; clearTimeout(dpMsg.t); if (t) dpMsg.t = setTimeout(function () { m.textContent = ''; }, 3500); } }
  function deckTile(dk, side) {
    var b = document.createElement('button'), bad = deckProblem(dk); b.type = 'button'; b.className = 'dtile' + (pickDraft[side] === dk.id ? ' on' : '') + (bad ? ' bad' : '');
    b.innerHTML = '<div class="ds"' + (PORTRAIT[dk.leader] ? ' style="background-image:url(' + PORTRAIT[dk.leader] + ')"' : '') + '></div><span class="dic">' + ico(ICON[dk.starter ? 'hero' : 'unit'], 16) + '</span><div class="dn"></div>';
    b.querySelector('.dn').textContent = dk.name;
    b.setAttribute('aria-label', dk.name + ', led by ' + CARD[dk.leader].name + (bad ? ', not playable: ' + bad : ''));
    b.addEventListener('click', function () { if (bad) return dpMsg(dk.name + ': ' + bad); pickDraft[side] = dk.id; showPick(); });
    return b;
  }
  function showPick() {
    [['you', 'dtYou'], ['foe', 'dtFoe']].forEach(function (r) {
      var row = $(r[1]); row.innerHTML = '';
      allDecks().forEach(function (dk) { row.appendChild(deckTile(dk, r[0])); });
      var add = document.createElement('button'); add.type = 'button'; add.className = 'dtile add'; add.setAttribute('aria-label', 'Import a deck file for ' + (r[0] === 'you' ? 'you' : 'the enemy'));
      add.innerHTML = '<div class="ds">+</div><div class="dn">IMPORT</div>'; add.addEventListener('click', function () { importSide = r[0]; $('deckFile').value = ''; $('deckFile').click(); }); row.appendChild(add);
    });
  }
  // Import: a deck file exported from the builder (JSON: name, leader, cards).
  var importSide = 'you';
  function importDeck(txt) {
    var o; try { o = JSON.parse(txt); } catch (e) { return dpMsg('NOT A DECK FILE'); }
    if (!o || !CARD[o.leader] || !Array.isArray(o.cards)) return dpMsg('NOT A DECK FILE');
    var cards = o.cards.filter(function (k) { return !!CARD[k]; }), dk = { id: 'c' + Date.now().toString(36), name: String(o.name || 'IMPORTED').toUpperCase().slice(0, 24), leader: o.leader, cards: cards };
    MY_DECKS.push(dk); saveMyDecks(); if (!deckProblem(dk)) pickDraft[importSide] = dk.id; showPick();
    var bad = deckProblem(dk); dpMsg(bad ? dk.name + ' IMPORTED, NOT PLAYABLE: ' + bad : dk.name + ' IMPORTED');
  }
  // Menu: PLAY opens the deck choice (you and the AI), CARD LIBRARY opens the library. After a battle: RETRY keeps the same decks, MENU goes back here.
  function showMenu() { $('over').style.display = 'none'; $('deckPick').style.display = 'none'; $('menu').style.display = 'flex'; }
  if ($('menu')) {
    $('bMenuPlay').addEventListener('click', function () { if (phase === 'load') return; pickDraft = { you: PICK.you, foe: PICK.foe }; if (!deckById(pickDraft.you) || deckProblem(deckById(pickDraft.you))) pickDraft.you = 'merc'; if (!deckById(pickDraft.foe) || deckProblem(deckById(pickDraft.foe))) pickDraft.foe = 'merc'; showPick(); $('deckPick').style.display = 'flex'; });
    $('bMenuLib').addEventListener('click', openLib);
    $('bMenuTut').addEventListener('click', function () { if (phase !== 'load') showTut(); });
    $('bTutBack').addEventListener('click', function () { $('tutPick').style.display = 'none'; });
    $('bDeckBack').addEventListener('click', function () { $('deckPick').style.display = 'none'; });
    $('bDeckGo').addEventListener('click', function () {
      PICK = pickDraft; try { window.localStorage.setItem('mercDemoDecks', JSON.stringify(PICK)); } catch (e) {}
      $('deckPick').style.display = 'none'; $('menu').style.display = 'none'; TUT = null; reset();
    });
    $('bDeckEdit').addEventListener('click', function () { openBuilder(deckById(pickDraft.you)); });
    $('bDeckNew').addEventListener('click', function () { openBuilder(null); });
    $('deckFile').addEventListener('change', function () { var f = this.files && this.files[0]; if (!f) return; var r = new FileReader(); r.onload = function () { importDeck(String(r.result)); }; r.readAsText(f); });
    $('bMenu').addEventListener('click', showMenu);
  }

  // ---------- deck builder: pick a leader, add and remove cards, save on this device, export to a file ----------
  var bd = null;   // { id (own deck being edited, or null for a new one), name, leader, cards, sel, tab }
  function openBuilder(dk) {
    bd = dk && !dk.starter ? { id: dk.id, name: dk.name, leader: dk.leader, cards: dk.cards.slice() } : dk ? { id: null, name: (dk.name + ' COPY').slice(0, 24), leader: dk.leader, cards: dk.cards.slice() } : { id: null, name: 'NEW DECK', leader: 'sentinel', cards: [] };
    bd.sel = bd.leader; bd.tab = 'all'; $('bbName').value = bd.name; $('builder').style.display = 'flex'; drawBuilder();
  }
  function bCount(k) { return bd.cards.filter(function (x) { return x === k; }).length; }
  // Why this card cannot be added right now, or null.
  function addProblem(k) {
    if (!deckable(k)) return CARD[k].name.toUpperCase() + ' CANNOT GO IN A DECK';
    if (k === bd.leader) return 'THIS IS YOUR LEADER';
    var lim = CARD[k].kind === 'hero' ? 1 : MAX_COPIES; if (bCount(k) >= lim) return 'AT MOST ' + lim + ' ' + (lim === 1 ? 'COPY' : 'COPIES');
    if (bd.cards.length >= DECK_SIZE) return 'THE DECK IS FULL';
    var p = deckProblem({ leader: bd.leader, cards: bd.cards.concat([k]) });
    return p && !/CARDS$|^AT LEAST/.test(p) ? p : null;
  }
  // Full card text for the builder; heroes also list every skill card they bring (leader-only ones marked).
  function bDetailHtml(sk) {
    var sd2 = CARD[sk], T = sd2.unit ? TYPES[sd2.unit] : null, txt = sd2.text + (sd2.kind === 'hero' ? ' ' + leaderText(sk) : '');
    var brings = sd2.kind === 'hero' ? (SKILLS[sd2.unit] || []).map(function (x) { return [x, false]; }).concat(leaderSkills(sk).map(function (x) { return [x, true]; })) : [];
    brings.forEach(function (b2) { txt += ' ' + CARD[b2[0]].text; });
    return '<div class="zhd">' + costHex(sd2.cost) + '<div class="znm">' + sd2.name + '</div><div class="ztype">' + ico(ICON[sd2.kind], 14) + sd2.type + '</div></div>' +
      '<div class="zrules">' + kwHtml(sd2.text) + (sd2.kind === 'hero' ? '<div class="zret">' + kwHtml(leaderText(sk)) + '</div>' : '') + '</div>' +
      (T ? '<div class="zstats">' + [['atk', T.atk], ['hp', T.hp], ['move', T.move], ['range', T.range]].map(function (s2) { return '<div>' + ico(ICON[s2[0]], 13) + '<span>' + s2[1] + '</span></div>'; }).join('') + '</div>' : '') +
      (brings.length ? '<div class="zrules bsk">' + brings.map(function (b2) { var c2 = CARD[b2[0]]; return '<div class="zkw"><b>' + c2.name + '</b> (' + c2.cost + (b2[1] ? ', leader only' : '') + '): ' + kwHtml(c2.text) + '</div>'; }).join('') + '</div>' : '') +
      '<div class="ikw">' + kwBox(txt) + '</div>';
  }
  function drawBuilder() {
    if (!bd) return;
    var prob = deckProblem({ leader: bd.leader, cards: bd.cards }), lc = CARD[bd.leader];
    $('bbLead').innerHTML = '<i' + (PORTRAIT[bd.leader] ? ' style="background-image:url(' + PORTRAIT[bd.leader] + ')"' : '') + '></i>LEADER · ' + lc.name.toUpperCase();
    $('bbCount').textContent = bd.cards.length + '/' + DECK_SIZE;
    var why = $('bbWhy'); why.textContent = prob || 'READY TO PLAY'; why.className = 'bWhy' + (prob ? '' : ' ok');
    $('bbDel').style.display = bd.id ? '' : 'none';
    var tabs = $('bbTabs'); tabs.innerHTML = '';
    [['all', 'ALL'], ['merc', 'MERC'], ['gang', 'GANGS'], ['wand', 'WANDERER']].forEach(function (t) { var b = document.createElement('button'); b.type = 'button'; b.textContent = t[1]; b.className = bd.tab === t[0] ? 'on' : ''; b.addEventListener('click', function () { bd.tab = t[0]; drawBuilder(); }); tabs.appendChild(b); });
    var pool = $('bbPool'), keep = pool.scrollTop; pool.innerHTML = '';
    Object.keys(CARD).filter(function (k) { return deckable(k) && (bd.tab === 'all' || facsOf(k).indexOf(bd.tab) >= 0); }).sort(function (a, b) { return CARD[a].cost - CARD[b].cost || (CARD[a].kind === 'hero') - (CARD[b].kind === 'hero'); }).forEach(function (k) {
      var d = CARD[k], b = document.createElement('button'), n = bCount(k); b.type = 'button'; b.className = 'card ' + d.kind + (bd.sel === k ? ' sel' : '') + (k !== bd.leader && addProblem(k) && !n ? ' off' : ''); b.dataset.key = k;
      b.setAttribute('aria-label', d.name + (n ? ', ' + n + ' in deck' : '')); b.innerHTML = facesHtml({ key: k }) + (n ? '<i class="cnt">' + n + '</i>' : '');
      b.addEventListener('click', function () { bd.sel = k; drawBuilder(); }); pool.appendChild(b);
    });
    pool.scrollTop = keep;
    var list = $('bbList'), lk = list.scrollTop; list.innerHTML = '';
    var uniq = []; bd.cards.forEach(function (k) { if (uniq.indexOf(k) < 0) uniq.push(k); });
    uniq.sort(function (a, b) { return CARD[a].cost - CARD[b].cost || CARD[a].name.localeCompare(CARD[b].name); });
    var row = function (k, n, extra) { var r = document.createElement('button'); r.type = 'button'; r.className = 'bl' + (CARD[k].kind === 'hero' ? ' hero' : '') + (bd.sel === k ? ' sel' : ''); r.innerHTML = '<b>' + (extra ? '★' : CARD[k].cost) + '</b><span></span><em>' + n + '</em>'; r.querySelector('span').textContent = CARD[k].name; r.addEventListener('click', function () { bd.sel = k; drawBuilder(); }); list.appendChild(r); };
    var hd = document.createElement('div'); hd.className = 'bh'; hd.textContent = 'LEADER'; list.appendChild(hd); row(bd.leader, '', true);
    var hd2 = document.createElement('div'); hd2.className = 'bh'; hd2.textContent = 'DECK'; list.appendChild(hd2);
    uniq.forEach(function (k) { row(k, '×' + bCount(k)); });
    list.scrollTop = lk;
    var det = $('bbCard'), sk = bd.sel; det.className = 'zc insp lcard ' + CARD[sk].kind; det.innerHTML = bDetailHtml(sk);
    var ap = sk === bd.leader ? 'THIS IS YOUR LEADER' : addProblem(sk);
    $('bbAdd').disabled = !!ap; $('bbRem').disabled = !bCount(sk);
    $('bbAdd').title = ap || '';
  }
  function bdFlash(t) { var w = $('bbWhy'); w.textContent = t; w.className = 'bWhy'; clearTimeout(bdFlash.t); bdFlash.t = setTimeout(drawBuilder, 2200); }
  function exportDeck() {
    var txt = JSON.stringify({ game: 'card-battler', v: 1, name: bd.name, leader: bd.leader, cards: bd.cards }, null, 1), fn = bd.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '.deck.json';
    var done = false;
    try { var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], { type: 'application/json' })); a.download = fn; document.body.appendChild(a); a.click(); a.remove(); done = true; } catch (e) {}
    try { if (navigator.clipboard) navigator.clipboard.writeText(txt).catch(function () {}); } catch (e) {}
    bdFlash(done ? 'EXPORTED ' + fn.toUpperCase() : 'COPIED THE DECK');
  }
  if ($('builder')) {
    $('bbBack').addEventListener('click', function () { $('builder').style.display = 'none'; bd = null; if ($('deckPick').style.display === 'flex') showPick(); });
    $('bbName').addEventListener('input', function () { bd.name = this.value.toUpperCase().slice(0, 24) || 'NEW DECK'; });
    $('bbAdd').addEventListener('click', function () { var k = bd.sel, p = k === bd.leader ? 'THIS IS YOUR LEADER' : addProblem(k); if (p) return bdFlash(p); bd.cards.push(k); drawBuilder(); });
    $('bbRem').addEventListener('click', function () { var i = bd.cards.lastIndexOf(bd.sel); if (i >= 0) { bd.cards.splice(i, 1); drawBuilder(); } });
    var leadPick = null;
    function drawLeaders() {
      var g = $('bbLeadGrid'); g.innerHTML = '';
      Object.keys(CARD).filter(heroOk).forEach(function (k) { var b = document.createElement('button'); b.type = 'button'; b.className = 'card hero' + (k === leadPick ? ' sel' : ''); b.innerHTML = facesHtml({ key: k }); b.setAttribute('aria-label', CARD[k].name);
        b.addEventListener('click', function () { leadPick = k; drawLeaders(); }); g.appendChild(b); });
      var det = $('bbLeadCard'); det.className = 'zc insp lcard hero'; det.innerHTML = bDetailHtml(leadPick);
      $('bbLeadGo').querySelector('span').textContent = leadPick === bd.leader ? 'KEEP ' + CARD[leadPick].name.toUpperCase() : 'LEAD WITH ' + CARD[leadPick].name.toUpperCase();
    }
    $('bbLead').addEventListener('click', function () { leadPick = bd.leader; drawLeaders(); $('bbLeaders').style.display = 'flex'; });
    $('bbLeadGo').addEventListener('click', function () { var k = leadPick; bd.leader = k; bd.sel = k; bd.cards = bd.cards.filter(function (x) { return x !== k; }); $('bbLeaders').style.display = 'none'; drawBuilder(); });
    $('bbLeadNo').addEventListener('click', function () { $('bbLeaders').style.display = 'none'; });
    $('bbLeaders').addEventListener('click', function (e) { if (e.target === this) this.style.display = 'none'; });
    $('bbExport').addEventListener('click', exportDeck);
    $('bbSave').addEventListener('click', function () {
      bd.name = ($('bbName').value || 'NEW DECK').toUpperCase().slice(0, 24);
      var dk = bd.id ? deckById(bd.id) : null;
      if (!dk) { dk = { id: 'c' + Date.now().toString(36) }; MY_DECKS.push(dk); bd.id = dk.id; }
      dk.name = bd.name; dk.leader = bd.leader; dk.cards = bd.cards.slice(); saveMyDecks();
      if (pickDraft && !deckProblem(dk)) pickDraft.you = dk.id;
      bdFlash(deckProblem(dk) ? 'SAVED · NOT PLAYABLE YET' : 'SAVED');
    });
    $('bbDel').addEventListener('click', function () {
      if (!bd.id) return; var del = $('bbDel');
      if (!del.dataset.sure) { del.dataset.sure = '1'; del.querySelector('span').textContent = 'SURE?'; setTimeout(function () { del.dataset.sure = ''; del.querySelector('span').textContent = 'DELETE'; }, 2500); return; }
      del.dataset.sure = ''; del.querySelector('span').textContent = 'DELETE';
      MY_DECKS = MY_DECKS.filter(function (d) { return d.id !== bd.id; }); saveMyDecks();
      if (pickDraft) { if (pickDraft.you === bd.id) pickDraft.you = 'merc'; if (pickDraft.foe === bd.id) pickDraft.foe = 'merc'; }
      $('builder').style.display = 'none'; bd = null; showPick();
    });
  }
  window.addEventListener('resize', function () { fit(); syncHand(); if (sel && sel.card) showZoom(sel.card); });

  // ---------- stand-in card art: an ink render of each unit ----------
  function portraits() {
    var size = 256, rt = new THREE.WebGLRenderTarget(size, size); rt.texture.colorSpace = THREE.SRGBColorSpace;
    var ps = new THREE.Scene(), pc = new THREE.PerspectiveCamera(30, 1, 0.1, 50), buf = new Uint8Array(size * size * 4);
    addLights(ps);
    var cv = document.createElement('canvas'); cv.width = cv.height = size; var ctx = cv.getContext('2d');
    var keepRes = U.res.value.clone(), keepPx = U.px.value, keepDot = U.dot.value; U.res.value.set(size, size); U.px.value = 2.6; U.dot.value = 4.5;
    Object.keys(TYPES).filter(function (k) { return k !== 'decoy'; }).map(function (k) { return [k, k === 'post' ? 'post_you' : poolKey(k, 'you'), k === 'post' ? 0x1b2a33 : 0x16302f]; }).forEach(function (p) {
      var h = POOL[p[1]] && POOL[p[1]][POOL[p[1]].length - 1]; if (!h) return;
      var T = TYPES[p[0]], hh = T.height || 1.25, u = { holder: h, T: T };
      ps.background = new THREE.Color(p[2]); ps.add(h); h.position.set(0, 0, 0); h.rotation.y = 0.55;
      if (T.anims) { play(u, T.anims.idle); h.userData.mixer.setTime(0.4); }
      if (h.userData.post) h.userData.post();
      if (T.anims && !T.size && !T.hover) { pc.position.set(0.2, hh * 0.8, hh * 1.9); pc.lookAt(0, hh * 0.66, 0); }
      else {
        ps.updateMatrixWorld(true);
        var bx = new THREE.Box3().setFromObject(h), sz = bx.getSize(new THREE.Vector3()), my = (bx.min.y + bx.max.y) / 2, dd = Math.max(sz.y / 0.5, sz.x / 0.85, sz.z / 0.85) * 1.87;
        pc.position.set(dd * 0.2, my + dd * 0.3, dd * 0.93); pc.lookAt(0, my, 0);
      }
      renderer.setRenderTarget(rt); renderer.render(ps, pc); renderer.readRenderTargetPixels(rt, 0, 0, size, size, buf); renderer.setRenderTarget(null);
      var img = ctx.createImageData(size, size);
      for (var y = 0; y < size; y++) img.data.set(buf.subarray((size - 1 - y) * size * 4, (size - y) * size * 4), y * size * 4);
      ctx.putImageData(img, 0, 0); PORTRAIT[p[0]] = cv.toDataURL('image/png');
      ps.remove(h); h.userData.mixer.stopAllAction(); h.userData.cur = null; h.rotation.y = 0;
    });
    U.res.value.copy(keepRes); U.px.value = keepPx; U.dot.value = keepDot; rt.dispose();
  }


  // ---------- card library (library.html): every card, what it does, and its figure with each animation ----------
  var LIB = !!window.LIBRARY, lib = null;
  var CLIP_NAME = { idle: 'Idle', run: 'Move', attack: 'Attack', hit: 'Hit', death: 'Death', roll: 'Roll', kick: 'Spin Kick', wave: 'Cheer', cast: 'Skill' };
  function library() {
    phase = 'lib'; controls.enabled = false; document.body.classList.add('lib');
    var ls = new THREE.Scene(); ls.background = new THREE.Color(0x0C1211); addLights(ls);
    var tile = new THREE.Mesh(new THREE.CylinderGeometry(1, 0.96, 0.16, 6), new THREE.MeshBasicMaterial({ color: 0x16302f })); tile.position.y = -0.08; ls.add(tile);
    var edge = new THREE.Mesh(new THREE.RingGeometry(0.92, 1, 6), new THREE.MeshBasicMaterial({ color: VERD, side: THREE.DoubleSide })); edge.rotation.x = -Math.PI / 2; edge.rotation.z = Math.PI / 6; edge.position.y = 0.005; ls.add(edge);
    var lc = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
    lib = { scene: ls, cam: lc, tile: tile, edge: edge, key: null, team: 'you', fig: null, u: null, rot: 0.5, cache: {}, back: 0 };
    var grid = $('libGrid'), det = $('libCard'), clips = $('libClips');
    Object.keys(CARD).forEach(function (k) {
      var d = CARD[k], b = document.createElement('button'); b.type = 'button'; b.className = 'card ' + d.kind; b.dataset.key = k;
      b.setAttribute('aria-label', d.name); b.innerHTML = facesHtml({ key: k });
      b.addEventListener('click', function () { libPick(k); }); grid.appendChild(b);
      var nm = b.querySelector('.nm'), fs = 14; nm.style.maxWidth = '64px'; while (nm.scrollWidth > nm.clientWidth + 1 && fs > 8) { fs -= 0.5; nm.style.fontSize = fs + 'px'; }
    });
    $('libTeam').addEventListener('click', function () { lib.team = lib.team === 'you' ? 'foe' : 'you'; $('libTeam').classList.toggle('foe', lib.team === 'foe'); libShow(lib.key, true); });
    var drag = null, view = $('libView');
    $('libBar').addEventListener('pointerdown', function (e) { e.stopPropagation(); });
    view.addEventListener('pointerdown', function (e) { drag = { x: e.clientX, r: lib.rot }; view.setPointerCapture(e.pointerId); });
    view.addEventListener('pointermove', function (e) { if (drag) lib.rot = drag.r + (e.clientX - drag.x) * 0.012; });
    view.addEventListener('pointerup', function () { drag = null; }); view.addEventListener('pointercancel', function () { drag = null; });
    var back = document.querySelector('#libBar a');
    if (back && /embed/.test(location.hash) && window.parent !== window) back.addEventListener('click', function (e) { e.preventDefault(); try { window.parent.__closeLib(); } catch (er) {} });
    libPick('sentinel');
  }
  function libFigKey(k) { var d = CARD[k]; return d.unit || d.art || null; }
  function libPick(k) {
    lib.key = k;
    Array.prototype.forEach.call($('libGrid').children, function (b) { b.classList.toggle('sel', b.dataset.key === k); });
    var d = CARD[k], T = d.unit ? TYPES[d.unit] : null, det = $('libCard');
    var foot = T ? '<div class="zstats">' + [['atk', T.atk], ['hp', T.hp], ['move', T.move], ['range', T.range]].map(function (s) { return '<div>' + ico(ICON[s[0]], 13) + '<span>' + s[1] + '</span></div>'; }).join('') + '</div>'
      : '<div class="zfoot">' + d.foot + '</div>';
    var brings = (SKILLS[d.unit] || []).concat(d.kind === 'hero' ? leaderSkills(k) : []);
    var bl = brings.length ? '<div class="lbring">' + brings.map(function (s) { return '<button type="button" class="lchip" data-k="' + s + '">' + ico(ICON.skill, 12) + CARD[s].name + '</button>'; }).join('') + '</div>' : '';
    var from = !T && d.art && d.art !== 'post' ? '<div class="lbring"><button type="button" class="lchip" data-k="' + d.art + '">' + ico(ICON[CARD[d.art].kind], 12) + CARD[d.art].name + '</button></div>' : '';
    var kb = kwBox(d.text + (d.kind === 'hero' ? ' ' + leaderText(k) : ''));
    det.className = 'zc insp lcard ' + d.kind;
    det.innerHTML = '<div class="zhd">' + costHex(d.cost) + '<div class="znm">' + d.name + '</div><div class="ztype">' + ico(ICON[d.kind], 14) + d.type + '</div></div>' +
      '<div class="lfac">' + ico(ICON.hero, 12) + 'FACTION · ' + (d.faction || 'MERCENARY') + '</div><div class="lscroll"><div class="zrules">' + kwHtml(d.text) + (d.kind === 'hero' ? '<div class="zret">' + kwHtml(leaderText(k)) + '</div>' + retText(k) : '') + '</div>' + foot + bl + from + (kb ? '<div class="ikw">' + kb + '</div>' : '') + '</div>';
    det.querySelectorAll('.lchip').forEach(function (b) { b.addEventListener('click', function () { libPick(b.dataset.k); var g = $('libGrid').querySelector('[data-key="' + b.dataset.k + '"]'); if (g) g.scrollIntoView({ block: 'nearest' }); }); });
    var nm = det.querySelector('.znm'), fs = 22; while (nm.scrollWidth > nm.clientWidth + 1 && fs > 12) { fs -= 0.5; nm.style.fontSize = fs + 'px'; }
    libShow(k === 'mirage' ? 'decoy' : libFigKey(k));
  }
  function libShow(fk, keep) {
    if (keep) fk = lib.figKey; lib.figKey = fk;
    if (lib.fig) { lib.scene.remove(lib.fig); lib.fig.userData.mixer.stopAllAction(); lib.fig.userData.cur = null; lib.fig = null; lib.u = null; }
    var clips = $('libClips'); clips.innerHTML = '';
    lib.edge.material.color.setHex(lib.team === 'you' ? VERD : BRASS);
    if (!fk) return;
    var ck = fk + '_' + lib.team, h = lib.cache[ck] || (lib.cache[ck] = build(fk, lib.team)), T = TYPES[fk];
    h.position.set(0, 0, 0); h.scale.set(1, 1, 1); h.visible = true; h.rotation.y = lib.rot; lib.scene.add(h); lib.fig = h;
    lib.u = { holder: h, T: T, flash: h.userData.flash };
    var hh = T.height || 1.4;
    if (T.anims) { lib.cam.position.set(0, hh * 0.72, hh * 2.35); lib.cam.lookAt(0, hh * 0.5, 0); }
    else { lib.scene.updateMatrixWorld(true); var bx = new THREE.Box3().setFromObject(h), sz = bx.getSize(new THREE.Vector3()), my = (bx.min.y + bx.max.y) / 2, dd = Math.max(sz.y, sz.x, sz.z) * 2.6; lib.cam.position.set(0, my + dd * 0.3, dd); lib.cam.lookAt(0, my, 0); }
    var names = h.userData.clips.map(function (c) { return c.name.split('|').pop(); }), used = [];
    if (T.anims) Object.keys(T.anims).forEach(function (k) { if (names.indexOf(T.anims[k]) >= 0) used.push([CLIP_NAME[k] || k, T.anims[k], k]); });
    var rest = names.filter(function (n) { return !used.some(function (u) { return u[1] === n; }); }).sort().map(function (n) { return [n.replace(/_/g, ' '), n]; });
    function chip(p, mine) {
      var b = document.createElement('button'); b.type = 'button'; b.className = 'lclip' + (mine ? ' mine' : ''); b.textContent = p[0]; b.title = p[1];
      b.addEventListener('click', function () { libPlay(p[1], b, p[2]); }); clips.appendChild(b);
    }
    used.forEach(function (p) { chip(p, true); }); rest.forEach(function (p) { chip(p, false); });
    if (T.anims) libIdle(); else if (names.length) play(lib.u, names[0]);
  }
  function libMove(on) { var ps = lib.fig && lib.fig.userData.pose; if (ps) ps.move = on; }
  function libIdle() { libMove(false); if (lib.u && lib.u.T.anims) play(lib.u, lib.u.T.anims.idle); $('libClips').querySelectorAll('.lclip').forEach(function (e) { e.classList.remove('on'); }); }
  function libPlay(name, b, key) {
    var u = lib.u; if (!u) return; var tok = ++lib.back;
    $('libClips').querySelectorAll('.lclip').forEach(function (e) { e.classList.toggle('on', e === b); });
    // Move loops for a few seconds; skaters and board riders move by the pose layer, whose clip is their idle
    var mv = key === 'run'; libMove(mv);
    var dur = play(u, name, !mv); if (mv) dur = Math.max(2.6, dur * 3);
    later(dur * 1000 + (/death/i.test(name) ? 900 : 150), function () { if (tok === lib.back && lib.u === u) libIdle(); });
  }
  function libFrame(dt) {
    var W = window.innerWidth, H = window.innerHeight, r = $('libView').getBoundingClientRect();
    if (lib.fig) { lib.fig.rotation.y = lib.rot; lib.fig.userData.mixer.update(dt); if (lib.u.T.hover) lib.fig.userData.root.position.y = lib.fig.userData.baseY + lib.u.T.hover; if (lib.fig.userData.post) lib.fig.userData.post(); }
    renderer.setScissorTest(false); renderer.setViewport(0, 0, W, H); renderer.setClearColor(0x070B0A, 1); renderer.clear();
    if (r.width < 4 || r.height < 4) return;
    var y = H - r.bottom, keep = U.res.value.clone();
    U.res.value.set(r.width * DPR, r.height * DPR);
    renderer.setViewport(r.left, y, r.width, r.height); renderer.setScissor(r.left, y, r.width, r.height); renderer.setScissorTest(true);
    lib.cam.aspect = r.width / r.height; lib.cam.updateProjectionMatrix();
    renderer.render(lib.scene, lib.cam);
    renderer.setScissorTest(false); U.res.value.copy(keep);
  }

  // ---------- load everything ----------
  function prop(file, size, list, team) {
    var h = prep(instance(file), file, { team: team, size: size, noCast: file === 'Fence' });
    list.forEach(function (p, i) { var o = i ? h.clone() : h; o.position.set(p[0], 0, p[1]); o.rotation.y = p[2] || 0; scene.add(o); });
  }
  var blocks = BIG ? [[hexAt(2, 2), 'Lootbox', 1.15, 0.3], [hexAt(4, -2), 'Computer_Large', 1.35, 2.6], [hexAt(0, -4), 'AC_Stacked', 1.25, 0.5], [hexAt(6, 4), 'Lootbox', 1.15, 1.9]]
    : [[hexAt(1, 1), 'Lootbox', 1.15, 0.3], [hexAt(3, -1), 'Computer_Large', 1.35, 2.6], [hexAt(0, -2), 'AC_Stacked', 1.25, 0.5]];
  blocks.forEach(function (b) { b[0].block = true; });
  var FILES = ['Character', 'Punk', 'Worker', 'Casual', 'Casual2', 'Swat', 'Suit', 'W_Soldier', 'W_SciFi', 'W_Suit', 'Katana', 'AR_1', 'AR_3', 'Pistol_1', 'Grenade_1', 'SMG_1', 'Sniper_1', 'Lootbox', 'Turret_Gun', 'Computer_Large', 'AC_Stacked', 'Fence', 'Light_Street_1', 'Antenna_1', 'W_Casual', 'Velociraptor', 'Enemy_Flying', 'W_Punk'];
  Promise.all(FILES.map(model)).then(function () {
    Object.keys(TYPES).forEach(function (k) { if (k !== 'post') ['you', 'foe'].forEach(function (t) { POOL[poolKey(k, t)] = [build(k, t)]; }); });
    POOL.post_you = [build('post', 'you')]; POOL.post_foe = [build('post', 'foe')];
    blocks.forEach(function (b) { prop(b[1], b[2], [[b[0].x, b[0].z, b[3]]]); });
    var fz = -BZ - 1.0, fences = []; for (var fx = -BX - 2.6; fx <= BX + 2.65; fx += 1.27) fences.push([fx, fz, 0]);
    prop('Fence', 1.3, fences); prop('Light_Street_1', 3.0, [[-4.4, fz + 0.3, 0], [4.4, fz + 0.3, 0]]);
    prop('AC_Stacked', 1.25, [[-BX - 1.0, -BZ + 0.6, 0.5], [BX + 1.2, BZ - 0.4, -0.8]]); prop('Antenna_1', 1.6, [[BX + 0.8, -BZ + 0.2, 0], [-BX - 0.9, BZ - 0.2, 0]]);
    fit(); portraits(); if (LIB) library(); else { phase = 'menu'; ui(); } window.__ready = true;
  }).catch(function (e) { fail('The 3D models could not be loaded.'); window.__err = String(e && e.stack || e); });

  window.__g = {
    give: function (k, ownerType) { var o = ownerType && alive('you').filter(function (u) { return u.type === ownerType; })[0]; P.hand.push(mk(k, o ? o.id : null)); syncHand(); },
    energy: function (n) { P.energy = n; P.max = Math.max(P.max, Math.min(n, 8)); ui(); },
    x: { model: model, THREE: THREE, POOL: POOL, GL: GL, TYPES: TYPES, play: play, addLights: addLights, renderer: renderer, U: U, GUNFIX: GUNFIX, build: build, scene: scene, camera: camera, S: function () { return S; }, spawn: spawn, hexAt: hexAt, addTrap: addTrap, units: function () { return units; } },
    rec: function () { return rec; },
    tut: function () { return { gate: tutGate, task: tutCur ? tutCur.task : null, hl: tutCur ? tutCur.hl : null, at: tutCur && tutCur.at && tutCur.at() ? [tutCur.at().r, tutCur.at().dx] : null, nomove: !!(tutCur && tutCur.nomove), spot: spotEl.style.display, talk: $('talk').className }; },
    pickAt: function (cx, cy) { var o = pick(cx, cy); return o.unit ? o.unit.type : (o.hex ? "hex " + o.hex.r + "," + o.hex.dx : null); },
    playHand: async function (key, r, dx) { var c = P.hand.filter(function (x) { return x.key === key; })[0]; if (!c) return 'NOT IN HAND'; var h = hexAt(r, dx), t = CARD[key].hexTarget ? h : h.unit; if (targetsFor(P, c).indexOf(t) < 0) return 'NOT A TARGET'; P.energy += CARD[key].cost; await playCard(P, c, t); return 'ok'; },
    bombsVisible: function () { return bombs.map(function (b) { return b.team + ':' + b.mesh.visible; }).concat(traps.map(function (t) { return 'trap ' + t.team + ':' + t.mesh.visible; })); },
    pick: function (y, f) { PICK = { you: y, foe: f }; reset(); return true; },
    decks: { problem: function (dk) { return deckProblem(dk); }, all: function () { return allDecks(); }, add: function (dk) { MY_DECKS.push(dk); saveMyDecks(); return dk.id; }, clear: function () { MY_DECKS = []; saveMyDecks(); }, deckable: function () { return Object.keys(CARD).filter(deckable); } },
    play: async function (key, ownerId, r, dx) {
      var c = mk(key, ownerId || null), h = r === null || r === undefined ? null : hexAt(r, dx), t = CARD[key].hexTarget ? h : h ? h.unit : P.post;
      if (targetsFor(P, c).indexOf(t) < 0) return 'NOT A TARGET';
      P.hand.push(c); P.energy += CARD[key].cost; await playCard(P, c, t); return 'ok';
    },
    u: function (id) { var u = unitById(id); return u ? { hex: u.hex.r + ',' + u.hex.dx, hp: u.hp, dead: !!u.dead, run: u.run || 0, runLeft: u.runLeft || 0, left: left(u), attacked: !!u.attacked, burn: !!u.burn, pinned: !!u.pinned, brace: !!u.brace, enraged: !!u.enragedOn } : null; },
    begin: async function (team) { lock(); await beginTurn(S[team]); unlock(); return true; },
    phase: function (p) { phase = p; },
    lib: function (k) { libPick(k); return lib.figKey; }, libClips: function () { return Array.prototype.map.call($('libClips').children, function (e) { return e.textContent; }); },
    flag: function (id, k, v) { var u = unitById(id); u[k] = v; updateStatus(u); refresh(); return true; },
    put: function (type, team, r, dx) { var u = spawn(type, team, hexAt(r, dx)); refresh(); return u.id; },
    hurt: async function (id, n) { var u = unitById(id); damage(u, n, null); if (u.dead) await die(u); return u.hex.r + ',' + u.hex.dx + ' hp' + u.hp; },
    strikeU: async function (a, b) { var u = unitById(a), t = unitById(b); u.attacked = true; await strike(u, t); return true; },
    canHitIds: function (a, b) { var u = unitById(a), t = unitById(b); return canHit(u.hex, t, effRange(u), u); },
    fresh: function (id) { unitById(id).fresh = true; },
    inspect: function (id) { showInspect(unitById(id)); return zoomEl.innerText; },
    leaderNow: function () { P.leader.avail = turn; syncHand(); },
    lit: function () { return hexes.filter(function (h) { return h.hl === 'move' || h.hl === 'target'; }).map(function (h) { return { r: h.r, dx: h.dx, hl: h.hl, d: hdist(h, postFoeHex), unit: h.unit ? h.unit.type : null, pips: h.pips.filter(function (p) { return p.visible; }).length }; }); },
    tap: function (r, dx) { var h = hexAt(r, dx); tapBoard({ hex: h, unit: h.unit }); },
    mine: function () { return alive('you').filter(function (u) { return !u.attacked; }).map(function (u) { return { r: u.hex.r, dx: u.hex.dx, moved: u.moved, type: u.type }; }); },
    hex: function (r, dx) { var h = hexAt(r, dx); return screenOf(h.x, 0, h.z); },
    unit: function (id) { var u = unitById(id); return screenOf(u.holder.position.x, 0.7, u.holder.position.z); },
    cam: function () { offv.copy(camera.position).sub(controls.target); sph.setFromVector3(offv); return { r: +sph.radius.toFixed(2), theta: +sph.theta.toFixed(3), phi: +sph.phi.toFixed(3), tx: +controls.target.x.toFixed(2), tz: +controls.target.z.toFixed(2) }; },
    // Test hook: the AI plays your side for one turn, then ends it.
    auto: async function () { if (phase !== 'you' || busy) return false; lock(); autoYou = true; try { await aiPlay(P); } finally { autoYou = false; } unlock(); if (phase === 'you') { log('END TURN (auto)'); foeTurn(); } return true; },
    state: function () { if (!P) return { phase: phase, busy: busy }; return { turn: turn, phase: phase, busy: busy, energy: P.energy, hand: P.hand.map(function (c) { return c.key + '#' + c.id; }), deck: P.deck.length, leader: leaderState(P), foeLeader: leaderState(F), foeHand: F.hand.length, foeDeck: F.deck.length, posts: [P.post.hp, F.post.hp],
      units: units.filter(function (u) { return !u.dead; }).map(function (u) { return (u.team === 'you' ? 'Y.' : 'E.') + u.type + '#' + u.id + '@' + u.hex.r + ',' + u.hex.dx + ' hp' + u.hp + (u.pinned ? ' pinned' : '') + (u.poison ? ' poison' + u.poison : '') + (u.blind ? ' blind' : '') + (u.veiled ? ' veiled' : '') + (u.kills ? ' k' + u.kills : ''); }) }; }
  };

  // ---------- frame loop ----------
  var clock = new THREE.Clock(), off = new THREE.Vector3();
  fit(); ui();
  function frame() {
    if (window.__pause) { requestAnimationFrame(frame); return; }
    var dt = Math.min(clock.getDelta(), 0.25), t = clock.elapsedTime, i;
    for (i = timers.length - 1; i >= 0; i--) { timers[i].t -= dt; if (timers[i].t <= 0) { var fn = timers[i].fn; timers.splice(i, 1); fn(); } }
    for (i = tweens.length - 1; i >= 0; i--) {
      var w = tweens[i]; if (!w) continue; w.t += dt; var k = Math.min(w.t / w.d, 1); w.fn(k);
      if (k >= 1) { var at = tweens.indexOf(w); if (at >= 0) tweens.splice(at, 1); w.done(); }
    }
    if (lib) { libFrame(dt); requestAnimationFrame(frame); return; }
    var su = sel && sel.unit && !sel.unit.dead && phase === 'you' ? sel.unit : null; selMark.visible = !!su;
    if (su) { selMark.position.set(su.holder.position.x, (su.T.height || 1.4) + 0.42 + (calm ? 0 : Math.sin(t * 4) * 0.07), su.holder.position.z); selMark.rotation.y = t * 1.2; }
    units.forEach(function (u) {
      var ud = u.holder.userData; ud.mixer.update(dt);
      if (ud.pose) { ud.pose.brace = !!u.brace; ud.pose.kneel = !!(u.T.overwatch && !u.moved && !u.owUsed && !u.dead); ud.pose.move = ud.key === 'run'; }
      if (u.T.hover) ud.root.position.y = ud.baseY + (u.dead ? 0 : u.T.hover + (u.lift || 0) + (calm ? 0 : Math.sin(t * 2.2 + u.id) * 0.06));
      if (ud.post) ud.post();
      u.ring.position.x = u.proxy.position.x = u.holder.position.x; u.ring.position.z = u.proxy.position.z = u.holder.position.z;
      var s = u.ring.userData.sel; if (s.visible && !calm) s.scale.setScalar(1 + Math.sin(t * 6) * 0.04);
      // Unseen: enemy figures you cannot see are not drawn; your own get a violet glitch while the enemy cannot see them.
      if (u.T.unseen && !u.gone) {
        var hid = u.team !== 'you' && !u.dead && !sees('you', u);
        if (hid) { u.holder.visible = false; u.ring.visible = false; u.wasHid = true; }
        else if (u.wasHid) { u.wasHid = false; u.ring.visible = true; if (!u.glitching) u.holder.visible = true; }
        u.shim = u.team === 'you' && !u.dead && !sees('foe', u);
      }
      if (u.shim && !u.dead && !u.glitching) {
        if (!u.shimOn) { u.shimOn = true; tint(u, true); }
        var ph = (t * 0.8 + u.id * 0.37) % 1, burst = !calm && ph < 0.14, st = Math.floor(t / 0.05);
        if (st !== u.shimStep) {
          u.shimStep = st;
          setGx(u, burst ? (Math.random() - 0.5) * 0.2 : 0);
          u.holder.visible = !burst || Math.random() > 0.3;
          u.flash.value = burst ? 0.45 + Math.random() * 0.3 : 0.28;
        }
      } else if (u.shimOn && !u.glitching) { u.shimOn = false; setGx(u, 0); tint(u, false); u.flash.value = 0; if (!u.dead) u.holder.visible = true; }
    });
    bombs.forEach(function (b) { b.light.visible = calm || Math.floor(t * 3) % 2 === 0; });
    if (!calm) hexes.forEach(function (h) { if (h.mark.visible) h.mark.material.opacity = h.hl === 'target' ? 0.75 + Math.sin(t * 7) * 0.25 : 0.9; });
    controls.update();
    var tx = Math.max(-BX, Math.min(BX, controls.target.x)), tz = Math.max(-BZ, Math.min(BZ, controls.target.z));
    if (tx !== controls.target.x || tz !== controls.target.z) { camera.position.x += tx - controls.target.x; camera.position.z += tz - controls.target.z; controls.target.x = tx; controls.target.z = tz; }
    var cd = camera.position.distanceTo(controls.target); scene.fog.near = cd + 8; scene.fog.far = cd + 40;
    if (shake > 0) { off.set((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake, 0); camera.position.add(off); shake = Math.max(0, shake - dt * 0.9); }
    renderer.render(scene, camera);
    if (off.lengthSq() > 0) { camera.position.sub(off); off.set(0, 0, 0); }
    units.forEach(function (u) {
      var show = u.bleed > 0 && !u.dead && u.holder.visible && phase !== 'menu';
      if (!show) { if (u.bleedTag) { u.bleedTag.remove(); u.bleedTag = null; } return; }
      var lit = bleedLit(u), key = u.bleed + (lit ? 'L' : 'S');
      if (!u.bleedTag) { u.bleedTag = document.createElement('div'); document.body.appendChild(u.bleedTag); u.bleedKey = ''; }
      if (u.bleedKey !== key) { u.bleedKey = key; u.bleedTag.className = 'bleedTag' + (lit ? ' lit' : ''); u.bleedTag.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5C9 7 6 10.5 6 14.5a6 6 0 0 0 12 0c0-4-3-7.5-6-12z"></path></svg><b>' + u.bleed + '</b>'; }
      v3.set(u.holder.position.x, hTop(u) - 0.05, u.holder.position.z).project(camera);
      u.bleedTag.style.left = ((v3.x * 0.5 + 0.5) * window.innerWidth + 16) + 'px'; u.bleedTag.style.top = ((-v3.y * 0.5 + 0.5) * window.innerHeight) + 'px';
    });
    for (i = pops.length - 1; i >= 0; i--) {
      var q = pops[i]; q.t += dt; v3.copy(q.p).project(camera);
      var x = (v3.x * 0.5 + 0.5) * window.innerWidth, y = (-v3.y * 0.5 + 0.5) * window.innerHeight - q.t * 40;
      var sc = q.t < 0.12 ? 0.6 + q.t / 0.12 * 0.7 : 1.3 - Math.min((q.t - 0.12) / 0.1, 1) * 0.3;
      q.el.style.transform = 'translate(' + x + 'px,' + y + 'px) translate(-50%,-50%) skewX(-10deg) scale(' + sc + ')';
      q.el.style.opacity = q.t > q.life - 0.25 ? Math.max(0, (q.life - q.t) / 0.25) : 1;
      if (q.t > q.life) { q.el.remove(); pops.splice(i, 1); }
    }
    requestAnimationFrame(frame);
  }
  frame();
})();
