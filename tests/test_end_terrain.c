#include "../native/end-terrain.h"

#include <assert.h>
#include <math.h>
#include <stdio.h>

int main(void)
{
    end_noise noise;
    end_gateway_candidate candidate;

    /* The central island is clamped to the 1.12 maximum. */
    end_noise_seed(&noise, 0);
    assert(end_island_noise(&noise, 0, 0, 1, 1) == 80.0);
    assert(!end_is_outer_island(&noise, 0, 0));

    /* Raw simplex values from func 20 in portal-worker.wasm after its
     * func-22 seed initialization with seed 0. */
    end_world_noise_seed(&noise, 0);
    assert(fabs(end_simplex_noise(&noise, -33, 1) -
                -0.41623380476152794) < 1e-15);
    assert(fabs(end_simplex_noise(&noise, 100, 100) -
                0.81999623380369346) < 1e-15);

    /* The central island fails the worker's height predicate. */
    assert(!end_island_height_at_least_40(&noise, 0, 0));

    /* Differential fixture extracted from worker-main.c/f29 in the shipped
     * WASM. The candidate scan is seed-independent and does not apply the
     * island predicate here. */
    end_world_noise_seed(&noise, 0);
    assert(end_gateway_roll(0, -1998, -247, &candidate));
    assert(candidate.local_x == 7);
    assert(candidate.height == 4);
    assert(candidate.local_z == 2);
    assert(candidate.quadrant == 3);

    puts("end-terrain tests passed");
    return 0;
}
