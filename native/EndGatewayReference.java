/*
 * Focused Minecraft 1.12 reference extract.
 *
 * This is intentionally not a complete ChunkGenerator. It contains the
 * terrain predicate and chunk-random sequence needed by the gateway map.
 * SimplexNoiseSampler is the Minecraft 1.12 class; the maintainable portable
 * implementation is native/end-terrain.c.
 */
import java.util.Random;
import net.minecraft.util.math.MathHelper;
import net.minecraft.world.gen.noise.SimplexNoiseSampler;

public final class EndGatewayReference {
    // ... the full ChunkGenerator, biome, structure, and block-state fields
    // ... are intentionally omitted from this focused reference.
    private final Random random;
    private final SimplexNoiseSampler islandNoise;

    public EndGatewayReference(long seed) {
        // ... the real constructor also creates the other octave generators.
        this.random = new Random(seed);
        /* The real generator constructs five octave generators first. They
         * consume the Random state before constructing islandNoise. */
        consumeOctaveGenerators(this.random);
        this.islandNoise = new SimplexNoiseSampler(this.random);
    }

    private static void consumeOctaveGenerators(Random random) {
        for (int octave = 0; octave < 66; octave++) {
            random.nextDouble();
            random.nextDouble();
            random.nextDouble();
            for (int i = 0; i < 256; i++) {
                int j = i + random.nextInt(256 - i);
                /* The permutation contents are irrelevant to this extract. */
                if (j < 0) throw new AssertionError();
            }
        }
    }

    public float islandNoise(int chunkX, int chunkZ, int dx, int dz) {
        // ... this is getIslandNoise from TheEndChunkGenerator.
        float x = chunkX * 2 + dx;
        float z = chunkZ * 2 + dz;
        float height = 100.0F - MathHelper.sqrt(x * x + z * z) * 8.0F;
        height = MathHelper.clamp(height, -100.0F, 80.0F);

        for (int i = -12; i <= 12; i++) {
            for (int j = -12; j <= 12; j++) {
                long islandX = chunkX + i;
                long islandZ = chunkZ + j;
                if (islandX * islandX + islandZ * islandZ <= 4096L)
                    continue;
                if (islandNoise.sample(islandX, islandZ) >= -0.9F)
                    continue;

                float radius = (MathHelper.abs((float)islandX) * 3439.0F
                    + MathHelper.abs((float)islandZ) * 147.0F) % 13.0F + 9.0F;
                float islandDx = dx - i * 2;
                float islandDz = dz - j * 2;
                float islandHeight = 100.0F
                    - MathHelper.sqrt(islandDx * islandDx + islandDz * islandDz) * radius;
                islandHeight = MathHelper.clamp(islandHeight, -100.0F, 80.0F);
                height = Math.max(height, islandHeight);
            }
        }
        return height;
    }

    public boolean isOuterIsland(int chunkX, int chunkZ) {
        // ... equivalent to the original isIsland predicate.
        return (long)chunkX * chunkX + (long)chunkZ * chunkZ > 4096L
            && islandNoise(chunkX, chunkZ, 1, 1) >= 0.0F;
    }

    public GatewayRoll gatewayRoll(int chunkX, int chunkZ) {
        // ... terrain column lookup and EndGatewayFeature placement omitted.
        if (!isOuterIsland(chunkX, chunkZ)
            || islandNoise(chunkX, chunkZ, 1, 1) <= 40.0F)
            return null;

        random.setSeed((long)chunkX * 341873128712L
            + (long)chunkZ * 132897987541L);

        /* This is the exact sequence used by populateChunk. */
        /* The worker's chunk scan retains only the zero-flower branch. The
         * original function returns immediately for every other nextInt(5)
         * result, so no chorus-placement values are consumed here. */
        if (random.nextInt(5) != 0)
            return null;
        if (random.nextInt(700) != 0)
            return null;

        int rawX = random.nextInt(16);
        int rawZ = random.nextInt(16);
        int localX = (rawX + 8) & 15;
        int localZ = (rawZ + 8) & 15;
        int heightOffset = 4 + random.nextInt(7);
        int quadrant = (rawX > 7 ? 1 : 0) | (rawZ < 8 ? 0 : 2);
        return new GatewayRoll(chunkX, chunkZ, localX, localZ,
            heightOffset, quadrant);
    }

    // ... chorus placement, gateway block-entity exit setup, and decoration
    // ... are omitted because the map only needs this candidate information.

    public static final class GatewayRoll {
        public final int chunkX, chunkZ, localX, localZ, heightOffset,
            quadrant;

        private GatewayRoll(int chunkX, int chunkZ, int localX, int localZ,
                            int heightOffset, int quadrant) {
            this.chunkX = chunkX;
            this.chunkZ = chunkZ;
            this.localX = localX;
            this.localZ = localZ;
            this.heightOffset = heightOffset;
            this.quadrant = quadrant;
        }
    }
}
