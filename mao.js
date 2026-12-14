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
  const dst = gl.createFramebuffer(), out = gl.createTexture(), vao = gl.createVertexArray(), pr = gl.createProgram();
  [[gl.VERTEX_SHADER, '#version 300 es\nout vec2 v;void main(){vec2 p=vec2(gl_VertexID&1,gl_VertexID>>1)*2.;v=vec2(p.x,1.-p.y);gl_Position=vec4(p*2.-1.,0,1);}'],
   [gl.FRAGMENT_SHADER, '#version 300 es\nprecision mediump float;uniform sampler2D T;in vec2 v;out vec4 f;void main(){f=texture(T,v);}']
  ].forEach(([t, c]) => { const s = gl.createShader(t); gl.shaderSource(s, c); gl.compileShader(s); gl.attachShader(pr, s); });
  gl.linkProgram(pr);
  let w = 0, h, px, n = 0, last = {status: 'mão: carregando'};
  return (view, time) => {
    const cam = view.camera;
    if (!cam) return {status: 'mão: sem acesso à câmera'};
    if (!lm || n++ % 5) return last;
    if (!w) {
      w = 256; h = Math.round(256 * cam.height / cam.width); px = new Uint8ClampedArray(w * h * 4);
      gl.bindTexture(gl.TEXTURE_2D, out); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
      gl.bindFramebuffer(gl.FRAMEBUFFER, dst); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, out, 0);
    }
    const image = bind.getCameraImage(cam), prev = gl.getParameter(gl.CURRENT_PROGRAM);
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst); gl.viewport(0, 0, w, h); gl.disable(gl.DEPTH_TEST);
    gl.useProgram(pr); gl.bindVertexArray(vao); gl.bindTexture(gl.TEXTURE_2D, image);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(px.buffer));
    gl.bindVertexArray(null); gl.useProgram(prev);
    if (!px[0] && !px[px.length >> 1] && !px[px.length - 4]) return last = {status: 'mão: imagem preta'};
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
