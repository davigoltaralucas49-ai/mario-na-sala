// Detector de mão (opcional). Apague este arquivo para desativar.
import {FilesetResolver, HandLandmarker} from 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs';
const WASM = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
let lm;
const load = delegate => FilesetResolver.forVisionTasks(WASM).then(f => HandLandmarker.createFromOptions(f,
  {baseOptions: {modelAssetPath: MODEL, delegate}, runningMode: 'VIDEO', numHands: 1}));
export const pronto = load('GPU').catch(() => load('CPU')).then(m => { lm = m; });

export function criar(session, gl) {
  const bind = new XRWebGLBinding(session, gl);
  const src = gl.createFramebuffer(), dst = gl.createFramebuffer(), rb = gl.createRenderbuffer();
  let w = 0, h, px, n = 0, last = {status: 'mão: carregando'};
  return (view, time) => {
    const cam = view.camera;
    if (!cam) return {status: 'mão: sem acesso à câmera'};
    if (!lm || n++ % 5) return last;
    if (!w) {
      w = 256; h = Math.round(256 * cam.height / cam.width); px = new Uint8ClampedArray(w * h * 4);
      gl.bindRenderbuffer(gl.RENDERBUFFER, rb); gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, w, h);
    }
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, src);
    gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, bind.getCameraImage(cam), 0);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, dst);
    gl.framebufferRenderbuffer(gl.DRAW_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, rb);
    gl.blitFramebuffer(0, 0, cam.width, cam.height, 0, h, w, 0, gl.COLOR_BUFFER_BIT, gl.LINEAR);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, dst);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(px.buffer));
    const L = lm.detectForVideo(new ImageData(px, w, h), time).landmarks[0];
    if (!L) return last = {status: 'mão: não vista'};
    const P = view.projectionMatrix, M = view.transform.matrix;
    const dir = p => [(p.x * 2 - 1 + P[8]) / P[0], (1 - p.y * 2 + P[9]) / P[5]];
    const gap = (i, j) => { const a = dir(L[i]), b = dir(L[j]); return Math.hypot(a[0] - b[0], a[1] - b[1]); };
    const size = gap(0, 9), z = .09 / size;            // palma com cerca de 9 cm
    const [dx, dy] = dir({x: (L[4].x + L[8].x) / 2, y: (L[4].y + L[8].y) / 2});
    const at = k => M[k] * dx * z + M[4 + k] * dy * z - M[8 + k] * z + M[12 + k];
    const pinch = gap(4, 8) < size * (last.pinch ? .65 : .45);
    let point = {x: at(0), y: at(1), z: at(2)};
    if (last.point) for (const k of ['x', 'y', 'z']) point[k] = (point[k] + last.point[k]) / 2;
    return last = {point, pinch, status: pinch ? '🤏 pinça' : '✋ mão vista'};
  };
}
