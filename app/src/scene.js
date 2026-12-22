// 52 years of real monthly ranges as a space you can fly through.
// The beam is Isobar's range for each month, the pipe is the textbook range,
// and every dot is what the portfolio actually did (height is the return; width carries no data). Nothing in here is decorative data.
import * as THREE from 'three';

const DZ = 0.42, KY = 44;

export function createScene(canvas, points) {
  const n = points.length;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.setClearColor(0x04070c, 1);
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(46, 1, 0.1, 700);
  const uniforms = { uPx: { value: 1 }, uFocus: { value: 0 }, uGain: { value: 1 }, uFar: { value: 95 } };

  // ---- Isobar's range: a beam whose cross-section is that month's range ---
  // more points where the range is wide, so density on screen stays readable
  const per = points.map((p) => Math.round(Math.min(5200, 380 + 1500 * Math.pow((p[5] - p[4]) / 0.12, 2.1))));
  const N = per.reduce((a, b) => a + b, 0), pos = new Float32Array(N * 3), heat = new Float32Array(N), edge = new Float32Array(N);
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0, k = 0; i < n; i++) {
    const p = points[i], q = points[Math.min(n - 1, i + 1)];
    for (let j = 0; j < per[i]; j++, k++) {
      const f = rnd(), lo = p[4] + (q[4] - p[4]) * f, hi = p[5] + (q[5] - p[5]) * f;
      const half = (hi - lo) / 2 * KY, a = rnd() * 6.28318, shell = rnd() < 0.62, r = shell ? 0.93 + rnd() * 0.07 : Math.sqrt(rnd());
      pos[k * 3] = Math.cos(a) * r * half * 0.8;
      pos[k * 3 + 1] = (hi + lo) / 2 * KY + Math.sin(a) * r * half;
      pos[k * 3 + 2] = -(i + f) * DZ;
      heat[k] = Math.min(1, Math.max(0, (hi - lo - 0.07) / 0.2)); edge[k] = shell ? 1 : 0;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('heat', new THREE.BufferAttribute(heat, 1));
  g.setAttribute('edge', new THREE.BufferAttribute(edge, 1));
  const beam = new THREE.Points(g, new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `attribute float heat,edge; uniform float uPx,uFar,uGain; varying float vA; varying vec3 vC;
      void main(){ vec4 m=modelViewMatrix*vec4(position,1.); float d=-m.z; gl_Position=projectionMatrix*m;
      gl_PointSize=clamp(uPx*(42.+22.*heat)/d,1.15*uPx,3.6*uPx);
      vC=mix(vec3(.10,.27,.66),vec3(.66,.86,1.),smoothstep(0.,.8,heat));
      vA=uGain*mix(.17,.36,edge)*(.8+.75*heat)*smoothstep(uFar*2.,uFar*.1,d)*smoothstep(1.5,7.,d); }`,
    fragmentShader: `varying float vA; varying vec3 vC; void main(){ float r=length(gl_PointCoord-.5); if(r>.5)discard; gl_FragColor=vec4(vC,vA*smoothstep(.5,.15,r)); }`,
  }));
  beam.frustumCulled = false; scene.add(beam);

  // ---- textbook range: a pipe with the same construction ------------------
  const L = [], R = 40, ring = (i, a) => { const p = points[i], half = (p[3] - p[2]) / 2 * KY; return [Math.cos(a) * half * 0.8, (p[3] + p[2]) / 2 * KY + Math.sin(a) * half, -i * DZ]; };
  const fog = (hex, al) => new THREE.ShaderMaterial({ uniforms: { ...uniforms, uC: { value: new THREE.Color(hex) }, uA: { value: al } }, transparent: true, depthWrite: false,
    vertexShader: `varying float d; void main(){ vec4 m=modelViewMatrix*vec4(position,1.); d=-m.z; gl_Position=projectionMatrix*m; }`,
    fragmentShader: `uniform vec3 uC; uniform float uA,uFar; varying float d; void main(){ gl_FragColor=vec4(uC,uA*smoothstep(uFar*1.6,uFar*.1,d)*smoothstep(1.,6.,d)); }` });
  for (let i = 0; i < n; i += 4) for (let j = 0; j < R; j++) L.push(...ring(i, j / R * 6.28318), ...ring(i, (j + 1) / R * 6.28318));
  const lineOf = (arr, mat) => { const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3)); const o = new THREE.LineSegments(lg, mat); o.frustumCulled = false; scene.add(o); return o; };
  lineOf(L, fog('#ffffff', 0.3));
  const rails = []; for (const a of [Math.PI / 2, -Math.PI / 2, 0, Math.PI]) for (let i = 0; i < n - 1; i++) rails.push(...ring(i, a), ...ring(i + 1, a));
  lineOf(rails, fog('#ffffff', 0.62));

  // ---- what happened ------------------------------------------------------
  const at = (i) => new THREE.Vector3(0, points[i][1] * KY, -i * DZ);
  const rp = new Float32Array(n * 3), miss = new Float32Array(n), tails = [];
  for (let i = 0; i < n; i++) {
    const p = points[i], v = at(i); v.toArray(rp, i * 3);
    if (p[1] < p[2] || p[1] > p[3]) { miss[i] = 1; const e = (p[1] < p[2] ? p[2] : p[3]) * KY; for (const w of [-0.03, 0, 0.03]) tails.push(w, e, v.z, w, v.y, v.z); }
  }
  const rg = new THREE.BufferGeometry();
  rg.setAttribute('position', new THREE.BufferAttribute(rp, 3)); rg.setAttribute('miss', new THREE.BufferAttribute(miss, 1));
  const dots = new THREE.Points(rg, new THREE.ShaderMaterial({ uniforms, transparent: true, depthWrite: false, depthTest: false,
    vertexShader: `attribute float miss; uniform float uPx,uFar; varying float vM,vA; void main(){ vec4 m=modelViewMatrix*vec4(position,1.); float d=-m.z; gl_Position=projectionMatrix*m; vM=miss; gl_PointSize=clamp(uPx*mix(90.,560.,miss)/d,mix(1.4,5.,miss)*uPx,46.*uPx); vA=smoothstep(uFar*2.2,uFar*.2,d)*smoothstep(1.,5.,d); }`,
    fragmentShader: `varying float vM,vA; void main(){ float r=length(gl_PointCoord-.5); if(r>.5)discard; float core=smoothstep(mix(.42,.2,vM),mix(.3,.15,vM),r); float halo=smoothstep(.5,.08,r)*.42*vM; vec3 c=mix(vec3(.95,.98,1.),vec3(1.,.36,.2),vM); gl_FragColor=vec4(c,max(core*mix(.6,1.,vM),halo)*max(vA,.35*vM)); }` }));
  dots.renderOrder = 3; dots.frustumCulled = false; scene.add(dots);
  lineOf(tails, fog('#ff5c33', 1)).renderOrder = 2;

  // ---- camera: {m: month index, x, y, back, lx, ly, ahead, far} ------------
  let cur = null; const goal = {}; const v = new THREE.Vector3();
  let mx = 0, my = 0, smx = 0, smy = 0, W = 1, H = 1;
  function size() {
    W = canvas.clientWidth; H = canvas.clientHeight; const dpr = Math.min(2, devicePixelRatio || 1);
    renderer.setPixelRatio(dpr); renderer.setSize(W, H, false); cam.aspect = W / H; cam.fov = W < H ? 62 : 46; cam.updateProjectionMatrix(); uniforms.uPx.value = dpr * Math.max(0.75, H / 900);
  }
  size();
  return {
    n, size,
    pointer(x, y) { mx = x; my = y; },
    aim(o, snap) { Object.assign(goal, o); if (snap || !cur) cur = { ...goal }; },
    frame(dt) {
      const e = 1 - Math.exp(-dt * 3.4); let moving = 0;
      for (const key in goal) { const d = goal[key] - cur[key]; cur[key] += d * e; moving += Math.abs(d); }
      smx += (mx - smx) * e; smy += (my - smy) * e;
      const z = -cur.m * DZ;
      cam.position.set(cur.x + smx * 0.9, cur.y - smy * 0.5, z + cur.back);
      cam.lookAt(cur.lx, cur.ly, z - cur.ahead); uniforms.uFar.value = cur.far; uniforms.uGain.value = Math.min(1, 40 / Math.max(40, cur.x - 20 + 0));
      renderer.render(scene, cam);
      return moving > 0.002 || Math.abs(mx - smx) + Math.abs(my - smy) > 0.002;
    },
    month: () => cur.m,
    project(i, y) { v.copy(at(i)); if (y != null) v.y = y * KY; v.project(cam); return { x: (v.x + 1) / 2 * W, y: (1 - v.y) / 2 * H, ok: v.z < 1 }; },
    dispose() { renderer.dispose(); },
  };
}
