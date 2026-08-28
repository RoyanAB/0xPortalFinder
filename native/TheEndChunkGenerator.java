// Relevant `TheEndChunkGenerator.java` (Feather Mappings) code
// with this.random calls that affect gateway RNG
import java.util.Random;
import net.minecraft.util.math.MathHelper;
import net.minecraft.world.gen.noise.SimplexNoiseSampler;

public final class TheEndChunkGenerator {
    // ...
    private final Random random;
    private final SimplexNoiseSampler islandNoise;

    public TheEndChunkGenerator(/* World world, boolean allowStructures, */long seed/* , BlockPos spawnPoint */) {
        // ...
        this.random = new Random(seed);
        this.minLimitPerlinNoise = new OctaveNoiseGenerator(this.random, 16);
        this.maxLimitPerlinNoise = new OctaveNoiseGenerator(this.random, 16);
        this.mainPerlinNoise = new OctaveNoiseGenerator(this.random, 8);
        this.scaleNoiseGenerator = new OctaveNoiseGenerator(this.random, 10);
        this.depthNoiseGenerator = new OctaveNoiseGenerator(this.random, 16);
        this.islandNoise = new SimplexNoiseSampler(this.random);
    }

    // generates chunk
    @Override
    public WorldChunk getChunk(int chunkX, int chunkZ) {
        this.random.setSeed(chunkX * 341873128712L + chunkZ * 132897987541L);
        // no more calls to this.random
        // ...
    }

    private float getIslandNoise(int chunkX, int chunkZ, int dx, int dz) {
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
                if (this.islandNoise.sample(islandX, islandZ) >= -0.9F)
                    continue;

                float radius = (MathHelper.abs((float) islandX) * 3439.0F
                        + MathHelper.abs((float) islandZ) * 147.0F) % 13.0F + 9.0F;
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
        return (long) chunkX * chunkX + (long) chunkZ * chunkZ > 4096L
                && getIslandNoise(chunkX, chunkZ, 1, 1) >= 0.0F;
    }

    @Override
    public void populateChunk(int chunkX, int chunkZ) {
        FallingBlock.fallImmediately = true;
        BlockPos chunkOrigin = new BlockPos(chunkX * 16, 0, chunkZ * 16);

        if (this.allowStructures) {
            // this.random only used in piece postProcess
            this.endCity.place(this.world, this.random, new ChunkPos(chunkX, chunkZ));
        }

        this.world.getBiome(chunkOrigin.add(16, 0, 16)).decorate(this.world, this.world.random, chunkOrigin);

        long chunkDistanceSquared = (long) chunkX * chunkX + (long) chunkZ * chunkZ;

        if (chunkDistanceSquared > 4096L) {
            float islandNoise = this.getIslandNoise(chunkX, chunkZ, 1, 1);

            // impossible for gateways to generate in this branch
            if (islandNoise < -20.0F && this.random.nextInt(14) == 0) {
                this.endIsland.place(this.world, this.random, chunkOrigin.add(
                        this.random.nextInt(16) + 8,
                        55 + this.random.nextInt(16),
                        this.random.nextInt(16) + 8));

                if (this.random.nextInt(4) == 0) {
                    this.endIsland.place(this.world, this.random, chunkOrigin.add(
                            this.random.nextInt(16) + 8,
                            55 + this.random.nextInt(16),
                            this.random.nextInt(16) + 8));
                }
            }

            if (this.getIslandNoise(chunkX, chunkZ, 1, 1) > 40.0F) {
                // chorus flower count advances random
                int chorusFlowerCount = this.random.nextInt(5);

                for (int flowerIndex = 0; flowerIndex < chorusFlowerCount; flowerIndex++) {
                    // chorus flower placement advances random
                    int flowerX = this.random.nextInt(16) + 8;
                    int flowerZ = this.random.nextInt(16) + 8;
                    int surfaceY = this.world.getHeight(chunkOrigin.add(flowerX, 0, flowerZ)).getY();

                    if (surfaceY > 0) {
                        int surfaceBlockY = surfaceY - 1;

                        if (this.world.isAir(chunkOrigin.add(flowerX, surfaceBlockY + 1, flowerZ))
                                && this.world.getBlockState(chunkOrigin.add(flowerX, surfaceBlockY, flowerZ))
                                        .getBlock() == Blocks.END_STONE) {
                            ChorusFlowerBlock.generate(this.world, chunkOrigin.add(flowerX, surfaceBlockY + 1, flowerZ),
                                    this.random, 8);
                        }
                    }
                }

                if (this.random.nextInt(700) == 0) {
                    int offsetX = this.random.nextInt(16) + 8;
                    int offsetZ = this.random.nextInt(16) + 8;
                    int gatewaySurfaceY = this.world
                            .getHeight(chunkOrigin.add(offsetX, 0, offsetZ))
                            .getY();

                    if (gatewaySurfaceY > 0) {
                        int gatewayY = gatewaySurfaceY + 3 + this.random.nextInt(7);
                        BlockPos gatewayPosition = chunkOrigin.add(offsetX, gatewayY, offsetZ);

                        new EndGatewayFeature().place(this.world, this.random, gatewayPosition);

                        BlockEntity blockEntity = this.world.getBlockEntity(gatewayPosition);

                        if (blockEntity instanceof EndGatewayBlockEntity) {
                            EndGatewayBlockEntity gatewayBlockEntity = (EndGatewayBlockEntity) blockEntity;
                            gatewayBlockEntity.setExitPos(this.spawnPoint);
                        }
                    }
                }
            }
        }

        FallingBlock.fallImmediately = false;
    }

}
