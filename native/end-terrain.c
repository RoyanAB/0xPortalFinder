/*
 * Readable reconstruction of the gateway-relevant portion of Minecraft 1.12
 * TheEndChunkGenerator. This is intentionally independent of Emscripten and
 * the private packed protocol used by portal-worker.wasm.
 */

#include "end-terrain.h"

#include <math.h>
#include <stddef.h>

#define JAVA_RANDOM_MULTIPLIER UINT64_C(0x5deece66d)
#define JAVA_RANDOM_MASK UINT64_C(0xffffffffffff)

static uint32_t java_next(end_noise *random, unsigned bits)
{
    random->state = (random->state * JAVA_RANDOM_MULTIPLIER + 0xb) & JAVA_RANDOM_MASK;
    return (uint32_t)(random->state >> (48 - bits));
}

static int32_t java_next_int(end_noise *random, int32_t bound)
{
    uint32_t bits;
    int32_t value;

    if (bound <= 0)
        return (int32_t)java_next(random, 32);

    if ((bound & -bound) == bound)
        return (int32_t)(((int64_t)bound * java_next(random, 31)) >> 31);

    do {
        bits = java_next(random, 31);
        value = (int32_t)(bits % (uint32_t)bound);
    } while ((int32_t)(bits - (uint32_t)value + (uint32_t)(bound - 1)) < 0);
    return value;
}

int32_t end_random_next_int(end_noise *random, int32_t bound)
{
    return java_next_int(random, bound);
}

static double java_next_double(end_noise *random)
{
    uint64_t high = java_next(random, 26);
    uint64_t low = java_next(random, 27);
    return (double)((high << 27) + low) / 9007199254740992.0;
}

void end_random_seed(end_noise *random, int64_t seed)
{
    random->state = ((uint64_t)seed ^ JAVA_RANDOM_MULTIPLIER) & JAVA_RANDOM_MASK;
}

static void init_simplex_from_random(end_noise *noise)
{
    int i;
    /* Three discarded nextDouble values are six calls to Random.next(32).
     * The 1.12 End sampler does not add coordinate offsets when sampling. */
    for (i = 0; i < 6; ++i)
        (void)java_next(noise, 32);
    noise->x_offset = 0.0;
    noise->y_offset = 0.0;

    for (i = 0; i < 256; ++i)
        noise->permutation[i] = (uint8_t)i;
    for (i = 0; i < 256; ++i) {
        int j = i + java_next_int(noise, 256 - i);
        uint8_t swap = noise->permutation[i];
        noise->permutation[i] = noise->permutation[j];
        noise->permutation[j] = swap;
    }
}

void end_noise_seed(end_noise *noise, int64_t seed)
{
    end_random_seed(noise, seed);
    init_simplex_from_random(noise);
}

static void consume_perlin_constructor(end_noise *random)
{
    int i;
    /* Each generator consumes three doubles before shuffling its permutation;
     * the lifted worker expresses those doubles as six next(32) calls. */
    (void)java_next_double(random);
    (void)java_next_double(random);
    (void)java_next_double(random);
    for (i = 0; i < 256; ++i)
        (void)java_next_int(random, 256 - i);
}

void end_world_noise_seed(end_noise *noise, int64_t world_seed)
{
    int octave, count;
    end_random_seed(noise, world_seed);

    /* minLimit(16), maxLimit(16), main(8), scale(10), depth(16). */
    for (octave = 0; octave < 5; ++octave) {
        count = octave == 2 ? 8 : (octave == 3 ? 10 : 16);
        while (count--)
            consume_perlin_constructor(noise);
    }
    init_simplex_from_random(noise);
}

static int floor_int(double value)
{
    int result = (int)value;
    return value < (double)result ? result - 1 : result;
}

static double gradient(uint8_t hash, double x, double y)
{
    /* The 12 Minecraft simplex gradients, projected onto two dimensions. */
    switch (hash % 12) {
    case 0: return  x + y;
    case 1: return -x + y;
    case 2: return  x - y;
    case 3: return -x - y;
    case 4: return  x;
    case 5: return -x;
    case 6: return  x;
    case 7: return -x;
    case 8: return  y;
    case 9: return -y;
    case 10: return y;
    default: return -y;
    }
}

static double corner(uint8_t hash, double x, double y)
{
    double t = 0.5 - x * x - y * y;
    return t < 0.0 ? 0.0 : t * t * t * t * gradient(hash, x, y);
}

static double simplex_2d(const end_noise *noise, double x, double y)
{
    /* These are the exact constants emitted by the original worker's f20;
     * computing them through the host libm's sqrt(3) changes the last bit. */
    const double skew = 0x1.76cf5d0b09954p-2;
    const double unskew = 0x1.b0cb174df99c8p-3;
    double skewed = (x + y) * skew;
    int cell_x = floor_int(x + skewed);
    int cell_y = floor_int(y + skewed);
    double origin = (cell_x + cell_y) * unskew;
    double x0 = x - (cell_x - origin);
    double y0 = y - (cell_y - origin);
    int step_x = x0 > y0 ? 1 : 0;
    int step_y = x0 > y0 ? 0 : 1;
    double x1 = x0 - step_x + unskew;
    double y1 = y0 - step_y + unskew;
    double x2 = x0 - 1.0 + 2.0 * unskew;
    double y2 = y0 - 1.0 + 2.0 * unskew;
    int mask = 255;
    uint8_t *p = (uint8_t *)noise->permutation;
    /* This is the indexing used by Minecraft's 1.12 sampler. The original
     * worker lifts it with Y as the outer permutation lookup (rather than
     * the more common X-first presentation of simplex noise). */
    uint8_t h0 = p[(p[cell_y & mask] + cell_x) & mask];
    uint8_t h1 = p[(p[(cell_y + step_y) & mask] + cell_x + step_x) & mask];
    uint8_t h2 = p[(p[(cell_y + 1) & mask] + cell_x + 1) & mask];

    return 70.0 * (corner(h0, x0, y0) + corner(h1, x1, y1) +
                    corner(h2, x2, y2));
}

double end_simplex_noise(const end_noise *noise, int32_t x, int32_t z)
{
    return simplex_2d(noise, x, z);
}

double end_island_noise(const end_noise *noise, int32_t chunk_x,
                        int32_t chunk_z, int32_t dx, int32_t dz)
{
    float x = (float)(chunk_x * 2 + dx);
    float z = (float)(chunk_z * 2 + dz);
    float height = 100.0f - sqrtf(x * x + z * z) * 8.0f;
    int i, j;

    if (height > 80.0f) height = 80.0f;
    if (height < -100.0f) height = -100.0f;

    for (i = -12; i <= 12; ++i) {
        for (j = -12; j <= 12; ++j) {
            int64_t island_x = (int64_t)chunk_x + i;
            int64_t island_z = (int64_t)chunk_z + j;
            double island_sample;
            float radius;
            float island_height;

            if (island_x * island_x + island_z * island_z <= 4096)
                continue;
            island_sample = simplex_2d(noise, island_x, island_z);
            if (island_sample >= -0.9)
                continue;

            /* The original worker keeps this part in f32. The radius sum is
             * rounded to f32 before it is promoted for the f64 remainder. */
            {
                float island_x_abs = fabsf((float)island_x);
                float island_z_abs = fabsf((float)island_z);
                float radius_sum = island_x_abs * 3439.0f +
                                   island_z_abs * 147.0f;
                radius = (float)fmod((double)radius_sum, 13.0) + 9.0f;
            }
            x = (float)(dx - i * 2);
            z = (float)(dz - j * 2);
            island_height = 100.0f - sqrtf(x * x + z * z) * radius;
            if (island_height > 80.0f) island_height = 80.0f;
            if (island_height < -100.0f) island_height = -100.0f;
            if (island_height > height) height = island_height;
        }
    }
    return (double)height;
}

int end_is_outer_island(const end_noise *noise, int32_t chunk_x,
                        int32_t chunk_z)
{
    int64_t distance = (int64_t)chunk_x * chunk_x +
                       (int64_t)chunk_z * chunk_z;
    return distance > 4096 && end_island_noise(noise, chunk_x, chunk_z, 1, 1) >= 0.0;
}

int end_island_height_at_least_40(const end_noise *noise, int32_t chunk_x,
                                  int32_t chunk_z)
{
    int64_t distance = (int64_t)chunk_x * chunk_x +
                       (int64_t)chunk_z * chunk_z;
    /* The decompiled worker uses >= 40.0 for its rendered island mask. The
     * Minecraft populateChunk gateway branch uses > 40.0F; the JavaScript
     * site applies that stricter predicate in hasIslandHeight40(). */
    return distance > 4096 &&
           end_island_noise(noise, chunk_x, chunk_z, 1, 1) >= 40.0;
}

static int64_t chunk_random_seed(int32_t chunk_x, int32_t chunk_z)
{
    return (int64_t)chunk_x * INT64_C(341873128712) +
           (int64_t)chunk_z * INT64_C(132897987541);
}

int end_gateway_roll(int64_t world_seed, int32_t chunk_x, int32_t chunk_z,
                     end_gateway_candidate *candidate)
{
    end_noise random;

    /* The worker's search task seeds Random with chunk coordinates. The world
     * seed is deliberately not involved in this roll, matching f29 in the
     * original worker. */
    (void)world_seed;
    end_random_seed(&random, chunk_random_seed(chunk_x, chunk_z));
    /* It accepts only the zero-flower branch, then immediately performs the
     * 1/700 roll. It does not consume chorus-placement random values. */
    if (java_next_int(&random, 5) != 0)
        return 0;
    if (java_next_int(&random, 700) != 0)
        return 0;

    if (candidate != NULL) {
        int32_t raw_x;
        int32_t raw_z;

        candidate->x = chunk_x;
        candidate->z = chunk_z;
        /* This is the worker's six-word chunk record. The final word stores
         * the quadrant flags used by the map's NW/NE/SW/SE labels. */
        raw_x = java_next_int(&random, 16);
        raw_z = java_next_int(&random, 16);
        candidate->local_x = (raw_x + 8) & 15;
        candidate->local_z = (raw_z + 8) & 15;
        candidate->height = java_next_int(&random, 7) + 4;
        /* The original computes these flags from the unwrapped random
         * values, before adding 8 and reducing the displayed coordinates. */
        candidate->quadrant = (raw_x > 7 ? 1 : 0) |
                             (raw_z < 8 ? 0 : 2);
    }
    return 1;
}
