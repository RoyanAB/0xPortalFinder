#ifndef END_TERRAIN_H
#define END_TERRAIN_H

#include <stdint.h>

/* The subset of TheEndChunkGenerator needed to locate naturally generated
 * End gateways. Coordinates here are chunk coordinates unless stated
 * otherwise. */

typedef struct {
    int32_t x;
    int32_t z;
    int32_t local_x;
    int32_t height;
    int32_t local_z;
    int32_t quadrant;
} end_gateway_candidate;

typedef struct {
    uint64_t state;
    uint8_t permutation[256];
    /* Retained for ABI clarity; End 1.12 samples integer coordinates directly. */
    double x_offset;
    double y_offset;
} end_noise;

/* Initializes the same 48-bit generator used by java.util.Random. */
void end_random_seed(end_noise *noise, int64_t seed);
int32_t end_random_next_int(end_noise *noise, int32_t bound);

/* Initializes the simplex sampler used by the 1.12 End generator. */
void end_noise_seed(end_noise *noise, int64_t seed);

/* Initializes the island sampler as TheEndChunkGenerator does. The five
 * octave generators are constructed first and consume Random state before
 * SimplexNoiseSampler is constructed. */
void end_world_noise_seed(end_noise *noise, int64_t world_seed);

double end_simplex_noise(const end_noise *noise, int32_t x, int32_t z);

double end_island_noise(const end_noise *noise, int32_t chunk_x,
                        int32_t chunk_z, int32_t dx, int32_t dz);

int end_is_outer_island(const end_noise *noise, int32_t chunk_x,
                        int32_t chunk_z);

/* Reproduces the worker's get_seed_chunks_in_area candidate roll. The worker
 * deliberately performs only the chunk-seeded 1/5 and 1/700 tests; terrain
 * texture generation applies the island-height predicate separately. */
int end_gateway_roll(int64_t world_seed, int32_t chunk_x, int32_t chunk_z,
                     end_gateway_candidate *candidate);

/* Predicate used by the worker while generating an island texture. */
int end_island_height_at_least_40(const end_noise *noise, int32_t chunk_x,
                                  int32_t chunk_z);

#endif
