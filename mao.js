// Detector de mão (opcional). Apague este arquivo para desativar.
import {FilesetResolver, HandLandmarker} from 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs';
const WASM = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
let lm;
const load = delegate => FilesetResolver.forVisionTasks(WASM).then(f => HandLandmarker.createFromOptions(f,
  {baseOptions: {modelAssetPath: MODEL, delegate}, runningMode: 'VIDEO', numHands: 1, minHandDetectionConfidence: .3, minHandPresenceConfidence: .3}));
export const pronto = load('GPU').catch(() => load('CPU')).then(m => { lm = m; });

export function criar(session, gl) {
  const bind = new XRWebGLBinding(session, gl);
  const dst = gl.createFramebuffer(), out = gl.createTexture(), vao = gl.createVertexArray(), pr = gl.createProgram(), pbo = gl.createBuffer();
  [[gl.VERTEX_SHADER, '#version 300 es\nout vec2 v;void main(){vec2 p=vec2(gl_VertexID&1,gl_VertexID>>1)*2.;v=vec2(p.x,1.-p.y);gl_Position=vec4(p*2.-1.,0,1);}'],
   [gl.FRAGMENT_SHADER, '#version 300 es\nprecision mediump float;uniform sampler2D T;in vec2 v;out vec4 f;void main(){f=texture(T,v);}']
  ].forEach(([t, c]) => { const s = gl.createShader(t); gl.shaderSource(s, c); gl.compileShader(s); gl.attachShader(pr, s); });
  gl.linkProgram(pr);
  const W = 192;
  let H = 0, px, img, fence = null, snap = null, nextAt = 0, ts = 0, seenAt = 0, last = {status: 'mão: carregando'};

  // Lê a imagem capturada antes (a câmera já se mexeu: usa as matrizes do momento da captura)
  const processar = () => {
    if (!px[0] && !px[px.length >> 1] && !px[px.length - 4]) { last = {status: 'mão: imagem preta'}; return; }
    const t0 = performance.now();
    const L = lm.detectForVideo(img, ts = Math.max(ts + 1, t0)).landmarks[0];
    const ms = Math.round(performance.now() - t0);
    if (!L) { if (t0 - seenAt > 300) last = {status: `mão: não vista (${ms} ms)`}; return; } // segura o último valor por 0,3 s
    seenAt = t0;
    const {P, M} = snap;
    const dir = p => [(p.x * 2 - 1 + P[8]) / P[0], (1 - p.y * 2 + P[9]) / P[5]];
    const gap = (i, j) => { const a = dir(L[i]), b = dir(L[j]); return Math.hypot(a[0] - b[0], a[1] - b[1]); };
    const size = (gap(0, 9) + gap(5, 17) * 1.1) / 2, z = .085 / size;   // média de duas medidas da palma
    const [dx, dy] = dir({x: (L[4].x + L[8].x) / 2, y: (L[4].y + L[8].y) / 2});
    const at = k => M[k] * dx * z + M[4 + k] * dy * z - M[8 + k] * z + M[12 + k];
    const pinch = gap(4, 8) < size * (last.pinch ? .65 : .45);
    const point = {x: at(0), y: at(1), z: at(2)};
    if (last.point) { // suaviza mais quando a mão está parada, menos quando se move rápido
      const move = Math.hypot(point.x - last.point.x, point.y - last.point.y, point.z - last.point.z), a = Math.min(.8, .35 + move * 6);
      for (const k of ['x', 'y', 'z']) point[k] = last.point[k] + (point[k] - last.point[k]) * a;
    }
    last = {point, pinch, status: `${pinch ? '🤏 pinça' : '✋ mão vista'} (${ms} ms)`};
  };

  return (view, time) => {
    const cam = view.camera;
    if (!cam) return {status: 'mão: sem acesso à câmera'};
    if (!lm) return last;
    if (fence) { // captura anterior ainda a caminho: só olha, sem travar a tela
      const st = gl.clientWaitSync(fence, 0, 0);
      if (st === gl.ALREADY_SIGNALED || st === gl.CONDITION_SATISFIED) {
        gl.deleteSync(fence); fence = null;
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo); gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, px); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
        processar();
      }
      return last;
    }
    const now = performance.now();
    if (now < nextAt) return last;
    nextAt = now + (last.pinch ? 33 : last.point ? 66 : 200);   // rápido ao pinçar, devagar sem mão
    if (!H) {
      H = Math.round(W * cam.height / cam.width); px = new Uint8ClampedArray(W * H * 4); img = new ImageData(px, W, H);
      gl.bindTexture(gl.TEXTURE_2D, out); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, W, H);
      gl.bindFramebuffer(gl.FRAMEBUFFER, dst); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, out, 0);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo); gl.bufferData(gl.PIXEL_PACK_BUFFER, px.length, gl.STREAM_READ); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    }
    const image = bind.getCameraImage(cam), prev = gl.getParameter(gl.CURRENT_PROGRAM);
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst); gl.viewport(0, 0, W, H); gl.disable(gl.DEPTH_TEST);
    gl.useProgram(pr); gl.bindVertexArray(vao); gl.bindTexture(gl.TEXTURE_2D, image);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, 0); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    gl.bindVertexArray(null); gl.useProgram(prev);
    fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush();
    snap = {P: Array.from(view.projectionMatrix), M: Array.from(view.transform.matrix)};
    return last;
  };
}
