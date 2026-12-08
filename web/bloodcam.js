/* Last Drop Blood Cam: live red isolation on the GPU (WebGL), plus a tiny low-res mask that is read back
   to find red clusters, circle them and decide when to say "Blood detected!". It is a color filter, not a blood test. */
const BloodCam = (() => {
  const VS = `attribute vec2 a; varying vec2 vUv;
    void main(){ vUv = vec2(a.x*0.5+0.5, 0.5-a.y*0.5); gl_Position = vec4(a,0.0,1.0); }`;
  const FS = `precision mediump float;
    varying vec2 vUv; uniform sampler2D uTex; uniform vec2 uScale, uOff;
    uniform float uSat, uVmin, uHue, uMode, uMask;
    float redScore(vec3 c){
      float mx = max(c.r, max(c.g, c.b)); float mn = min(c.r, min(c.g, c.b)); float d = mx - mn;
      if (c.r < mx || d < 0.004) return 0.0;               // red has to be the strongest channel
      float sat = d / mx;
      float h = 60.0 * (c.g - c.b) / d;                     // hue in degrees, -60..60 around pure red
      float hs = h >= 0.0 ? 1.0 - smoothstep(uHue, uHue + 8.0, h)
                          : 1.0 - smoothstep(uHue * 0.8, uHue * 0.8 + 8.0, -h);
      return hs * smoothstep(uSat, uSat + 0.12, sat) * smoothstep(uVmin, uVmin + 0.06, mx);
    }
    void main(){
      vec3 c = texture2D(uTex, vUv * uScale + uOff).rgb;
      float s = redScore(c);
      if (uMask > 0.5) { gl_FragColor = vec4(s, 0.0, 0.0, 1.0); return; }
      float lum = dot(c, vec3(0.299, 0.587, 0.114));
      vec3 base;
      if (uMode < 0.5)      base = vec3(0.03 + lum * 0.10, 0.05 + lum * 0.16, 0.20 + lum * 0.95); // blue view
      else if (uMode < 1.5) base = vec3(lum * 0.9);                                           // gray view
      else                  base = mix(vec3(lum), c, 0.45) * 0.85;                            // muted color
      vec3 hot = vec3(1.0, 0.06, 0.04);
      gl_FragColor = vec4(mix(base, hot, clamp(s * 1.5, 0.0, 1.0)), 1.0);
    }`;

  const MODES = ["Blue view", "Gray view", "Muted color"];
  let st = null; // running state
  const opts = { mode: 0, sens: 0.55, dried: false, onState: null };

  function compile(gl, type, src) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }

  function params() {
    const s = opts.sens;
    let sat = 0.62 + (0.30 - 0.62) * s, vmin = 0.22 + (0.07 - 0.22) * s, hue = 10 + 12 * s;
    if (opts.dried) { sat *= 0.9; vmin *= 0.45; hue += 4; } // dried blood is darker, not more orange (brown leaves are)
    return { sat, vmin, hue, minBlob: Math.round(6 - 4 * s) };
  }

  async function start(video, canvas, overlay) {
    if (st) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia)
      throw new Error("This browser can't use the camera here. Open Last Drop over https, or use the Android app.");
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } }
    });
    video.srcObject = stream;
    await video.play();

    const gl = canvas.getContext("webgl", { antialias: false, premultipliedAlpha: false, preserveDrawingBuffer: false });
    if (!gl) { stream.getTracks().forEach(t => t.stop()); throw new Error("This device doesn't support WebGL, which the Blood Cam needs."); }
    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog); gl.useProgram(prog);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const aLoc = gl.getAttribLocation(prog, "a");
    gl.enableVertexAttribArray(aLoc); gl.vertexAttribPointer(aLoc, 2, gl.FLOAT, false, 0, 0);
    const U = n => gl.getUniformLocation(prog, n);
    const u = { tex: U("uTex"), scale: U("uScale"), off: U("uOff"), sat: U("uSat"), vmin: U("uVmin"), hue: U("uHue"), mode: U("uMode"), mask: U("uMask") };

    const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    // low-res mask target
    const fbo = gl.createFramebuffer(), ftex = gl.createTexture();
    st = { video, canvas, overlay, stream, gl, prog, u, tex, fbo, ftex, mw: 0, mh: 0, px: null, raf: 0, frame: 0,
           hist: [], detected: false, torch: false, blobs: [] };
    resize();
    st.onResize = () => resize();
    window.addEventListener("resize", st.onResize);
    loop();
  }

  function resize() {
    if (!st) return;
    const { canvas, overlay, gl } = st;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const w = Math.max(2, Math.round(canvas.clientWidth * dpr)), h = Math.max(2, Math.round(canvas.clientHeight * dpr));
    canvas.width = overlay.width = w; canvas.height = overlay.height = h;
    st.mw = 96; st.mh = Math.max(32, Math.round(96 * h / w));
    gl.bindTexture(gl.TEXTURE_2D, st.ftex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, st.mw, st.mh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, st.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, st.ftex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    st.px = new Uint8Array(st.mw * st.mh * 4);
  }

  function loop() {
    if (!st) return;
    st.raf = requestAnimationFrame(loop);
    const { gl, video, u, canvas } = st;
    if (video.readyState < 2 || !video.videoWidth) return;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, st.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, video);
    // cover-fit the video into the canvas (crop, never stretch)
    const va = video.videoWidth / video.videoHeight, ca = canvas.width / canvas.height;
    let sx = 1, sy = 1;
    if (va > ca) sx = ca / va; else sy = va / ca;
    const p = params();
    gl.uniform1i(u.tex, 0);
    gl.uniform2f(u.scale, sx, sy); gl.uniform2f(u.off, (1 - sx) / 2, (1 - sy) / 2);
    gl.uniform1f(u.sat, p.sat); gl.uniform1f(u.vmin, p.vmin); gl.uniform1f(u.hue, p.hue);
    gl.uniform1f(u.mode, opts.mode);

    if (st.frame++ % 2 === 0) { // analyse every other frame
      gl.bindFramebuffer(gl.FRAMEBUFFER, st.fbo);
      gl.viewport(0, 0, st.mw, st.mh);
      gl.uniform1f(u.mask, 1);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.readPixels(0, 0, st.mw, st.mh, gl.RGBA, gl.UNSIGNED_BYTE, st.px);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      analyse(p);
    }
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform1f(u.mask, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    drawOverlay();
  }

  // group red mask pixels into 6x6 cells, flood-fill neighbouring cells into blobs
  function analyse(p) {
    const { mw, mh, px } = st, C = 6, gw = Math.ceil(mw / C), gh = Math.ceil(mh / C);
    const cells = new Uint16Array(gw * gh);
    let total = 0;
    for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) {
      if (px[(y * mw + x) * 4] > 127) { cells[Math.floor(y / C) * gw + Math.floor(x / C)]++; total++; }
    }
    const seen = new Uint8Array(gw * gh), blobs = [];
    for (let i = 0; i < cells.length; i++) {
      if (!cells[i] || seen[i]) continue;
      const stack = [i]; seen[i] = 1;
      let n = 0, sx = 0, sy = 0, minx = 1e9, maxx = -1, miny = 1e9, maxy = -1;
      while (stack.length) {
        const k = stack.pop(), cx = k % gw, cy = (k / gw) | 0, w = cells[k];
        n += w; sx += (cx + 0.5) * w; sy += (cy + 0.5) * w;
        minx = Math.min(minx, cx); maxx = Math.max(maxx, cx); miny = Math.min(miny, cy); maxy = Math.max(maxy, cy);
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = cx + dx, ny = cy + dy, j = ny * gw + nx;
          if (nx >= 0 && ny >= 0 && nx < gw && ny < gh && cells[j] && !seen[j]) { seen[j] = 1; stack.push(j); }
        }
      }
      // a blob covering a big part of the view is leaves, clay or a jacket, not a blood trail
      if (n >= p.minBlob && n < mw * mh * 0.06) blobs.push({
        x: sx / n * C / mw, y: 1 - sy / n * C / mh,          // 0..1 screen coords (mask row 0 is the bottom)
        r: Math.max(maxx - minx + 1, maxy - miny + 1) * C / mw * 0.5 + 0.012, n
      });
    }
    // ignore frames where most of the view is "red" (sunset, red jacket, wrong sensitivity)
    const frac = total / (mw * mh);
    const hit = blobs.length > 0 && frac < 0.35;
    st.blobs = hit ? blobs.sort((a, b) => b.n - a.n).slice(0, 8) : [];
    st.hist.push(hit); if (st.hist.length > 6) st.hist.shift();
    const votes = st.hist.filter(Boolean).length;
    const was = st.detected;
    if (!was && votes >= 3) st.detected = true;
    if (was && votes === 0) st.detected = false;
    if (opts.onState) opts.onState({ detected: st.detected, changed: was !== st.detected, frac, blobs: st.blobs.length, tooMuch: frac >= 0.35 });
  }

  function drawOverlay() {
    const { overlay, blobs } = st, ctx = overlay.getContext("2d");
    ctx.clearRect(0, 0, overlay.width, overlay.height);
    if (!blobs.length) return;
    const W = overlay.width, H = overlay.height, unit = Math.min(W, H);
    ctx.lineWidth = Math.max(2, unit / 160);
    ctx.strokeStyle = "rgba(124,255,160,.95)";
    for (const b of blobs) {
      ctx.beginPath();
      ctx.arc(b.x * W, b.y * H, Math.max(unit * 0.03, Math.min(unit * 0.12, b.r * W)), 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  async function setTorch(on) {
    if (!st) return false;
    const track = st.stream.getVideoTracks()[0];
    const caps = track.getCapabilities ? track.getCapabilities() : {};
    if (!caps.torch) return null; // not supported
    await track.applyConstraints({ advanced: [{ torch: !!on }] });
    st.torch = !!on;
    return st.torch;
  }

  function stop() {
    if (!st) return;
    cancelAnimationFrame(st.raf);
    window.removeEventListener("resize", st.onResize);
    st.stream.getTracks().forEach(t => t.stop());
    st.video.srcObject = null;
    const ctx = st.overlay.getContext("2d"); ctx.clearRect(0, 0, st.overlay.width, st.overlay.height);
    st = null;
  }

  return {
    start, stop, setTorch, MODES,
    running: () => !!st,
    set(o) { Object.assign(opts, o); }
  };
})();
