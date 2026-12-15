#include <stdint.h>
#include <math.h>
#include <stdlib.h>
#include <emscripten.h>
#include "libsm64.h"
#define K EMSCRIPTEN_KEEPALIVE
#define G 160   /* grade de 160x160 celulas de 6 cm */
#define S 60
static float p[9216], n[9216], c[9216], u[6144], H[G*G], wx, wz;
static char seen[G*G], lock[G*G];
static unsigned char cnt[G*G];
static float cb[3*450];
static int area, id = -1, nf, age, fixed, dirty;
static struct SM64MarioGeometryBuffers g = {p, n, c, u, 0};
static struct SM64MarioState s;
static struct SM64Surface F[8000];
static uint8_t tex[4 * SM64_TEXTURE_WIDTH * SM64_TEXTURE_HEIGHT];

static int cell(float v) { return (int)floorf(v / S) + G / 2; }
static int height(int i, int k) {
  if (i < 0 || k < 0 || i >= G || k >= G) return 0;
  if (cnt[k*G+i] < 3) return 0; /* so confia depois de 3 leituras */
  float h = H[k*G+i];
  return h < 50 ? 0 : (int)(h / 20) * 20;
}
static void tri(int ax,int ay,int az,int bx,int by,int bz,int cx,int cy,int cz) {
  F[nf++] = (struct SM64Surface){0, 0, 1, {{ax,ay,az}, {bx,by,bz}, {cx,cy,cz}}};
}
static void wall(int px,int pz,int qx,int qz,int h,int low) {
  tri(px,h,pz, qx,h,qz, qx,low,qz);
  tri(px,h,pz, qx,low,qz, px,low,pz);
}
static void world(float x, float z) { /* junta celulas vizinhas da mesma altura em um so retangulo */
  int ci = cell(x), ck = cell(z), low;
  nf = 0; age = 0; wx = x; wz = z;
  for (int k = ck-7; k <= ck+7; k++) {
    int z0 = (k-G/2)*S, z1 = z0+S;
    for (int i = ci-7; i <= ci+7; ) {
      int h = height(i, k), j = i;
      while (j+1 <= ci+7 && height(j+1, k) == h) j++;
      int x0 = (i-G/2)*S, x1 = (j+1-G/2)*S;
      tri(x0,h,z0, x0,h,z1, x1,h,z1);
      tri(x0,h,z0, x1,h,z1, x1,h,z0);
      for (int a = i; a <= j; a++) {
        int xa = (a-G/2)*S, xb = xa+S;
        if ((low = height(a,k+1)) < h) wall(xb,z1, xa,z1, h, low);
        if ((low = height(a,k-1)) < h) wall(xa,z0, xb,z0, h, low);
        if (a == i && (low = height(a-1,k)) < h) wall(xa,z1, xa,z0, h, low);
        if (a == j && (low = height(a+1,k)) < h) wall(xb,z0, xb,z1, h, low);
      }
      i = j + 1;
    }
  }
  sm64_static_surfaces_load(F, nf);
}
K void m_level(int16_t *v, int count) {
  nf = 0; fixed = 1;
  for (int i = 0; i < count; i++, v += 9) tri(v[0],v[1],v[2],v[3],v[4],v[5],v[6],v[7],v[8]);
  sm64_static_surfaces_load(F, nf);
}
K void m_room(void) { fixed = 0; }
K uint8_t *m_init(uint8_t *rom) { sm64_global_init(rom, tex); return tex; }
K void m_reset(void) {
  for (int q = 0; q < G*G; q++) if (!lock[q]) { H[q] = 0; seen[q] = 0; cnt[q] = 0; }
  area = 0; dirty = 1; age = 100;
}
K void m_point(float x, float y, float z) {
  int i = cell(x), k = cell(z), q = k*G+i;
  if (i < 0 || k < 0 || i >= G || k >= G || y < -80 || y > 1200 || lock[q]) return;
  float v = y > 0 ? y : 0;
  int before = height(i, k);
  if (!seen[q]) { seen[q] = 1; area++; H[q] = v; }
  else { /* media que fica mais firme e ignora picos */
    float d = v - H[q];
    if (cnt[q] >= 3) d = fmaxf(-150.f, fminf(150.f, d));
    H[q] += d * fmaxf(1.f / (cnt[q] + 1), .12f);
  }
  if (cnt[q] < 250) cnt[q]++;
  if (height(i, k) != before && abs(i - cell(wx)) <= 8 && abs(k - cell(wz)) <= 8) dirty = 1;
}
/* caixa do editor: 2x2 celulas travadas na altura h */
K void m_block(float x, float z, float h, int on) {
  int i = cell(x - 30), k = cell(z - 30);
  for (int b = k; b < k+2; b++) for (int a = i; a < i+2; a++)
    if (a >= 0 && b >= 0 && a < G && b < G) { H[b*G+a] = h; lock[b*G+a] = on; seen[b*G+a] = 1; cnt[b*G+a] = 255; }
  dirty = 1; age = 100;
}
K int m_height(float x, float z) { return height(cell(x), cell(z)); }
K void m_hit(int action, float vy) {
  if (id < 0) return;
  sm64_set_mario_action(id, action);
  sm64_set_mario_velocity(id, 0, vy, 0);
}
K int m_cells(float x, float z, int r) {
  int n = 0, ci = cell(x), ck = cell(z);
  for (int k = ck-r; k <= ck+r; k++) for (int i = ci-r; i <= ci+r; i++) {
    int h = height(i, k);
    if (h > 0 && n < 450) { cb[n*3] = (i-G/2)*S + S/2; cb[n*3+1] = h; cb[n*3+2] = (k-G/2)*S + S/2; n++; }
  }
  return n;
}
K int m_area(void) { return area; }
K void m_spawn(float x, float y, float z) {
  if (id >= 0) sm64_mario_delete(id);
  if (!fixed) world(x, z);
  id = sm64_mario_create(x, y + 50, z);
  s.position[0] = x; s.position[1] = y; s.position[2] = z;
}
K void m_hold(float x, float y, float z) {
  if (id < 0) return;
  sm64_set_mario_position(id, x, y, z);
  sm64_set_mario_velocity(id, 0, 0, 0);
  sm64_set_mario_action(id, 0x0100088C); /* queda livre */
}
K void m_tick(float cx, float cz, float x, float y, int a, int b, int z) {
  if (id < 0) return;
  if (!fixed && ((dirty && ++age > 8) || fabsf(s.position[0]-wx) > 120 || fabsf(s.position[2]-wz) > 120))
    { world(s.position[0], s.position[2]); dirty = 0; }
  struct SM64MarioInputs in = {cx, cz, x, y, a, b, z};
  sm64_mario_tick(id, &in, &s, &g);
}
K int m_count(void) { return g.numTrianglesUsed * 3; }
K float *m_buf(int i) { float *b[] = {p, n, c, u, s.position, cb}; return b[i]; }
