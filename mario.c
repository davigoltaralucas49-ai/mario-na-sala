#include <stdint.h>
#include <emscripten.h>
#include "libsm64.h"
#define K EMSCRIPTEN_KEEPALIVE
static float p[9216], n[9216], c[9216], u[6144];
static struct SM64MarioGeometryBuffers g = {p, n, c, u, 0};
static struct SM64MarioState s;
static int id = -1;
static uint8_t tex[4 * SM64_TEXTURE_WIDTH * SM64_TEXTURE_HEIGHT];

K uint8_t *m_init(uint8_t *rom) {
  sm64_global_init(rom, tex);
  struct SM64Surface f[2] = {
    {0, 0, 1, {{-4000,0,-4000}, {-4000,0,4000}, {4000,0,4000}}},
    {0, 0, 1, {{-4000,0,-4000}, {4000,0,4000}, {4000,0,-4000}}}};
  sm64_static_surfaces_load(f, 2);
  return tex;
}
K void m_spawn(void) {
  if (id >= 0) sm64_mario_delete(id);
  id = sm64_mario_create(0, 50, 0);
}
K void m_tick(float cx, float cz, float x, float y, int a, int b, int z) {
  if (id < 0) return;
  struct SM64MarioInputs in = {cx, cz, x, y, a, b, z};
  sm64_mario_tick(id, &in, &s, &g);
}
K int m_count(void) { return g.numTrianglesUsed * 3; }
K float *m_buf(int i) { float *b[] = {p, n, c, u, s.position}; return b[i]; }
