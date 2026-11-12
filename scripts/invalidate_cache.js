const { cacheService } = require('../lib/cache');
const { redis } = require('../lib/redis');

async function invalidate() {
    console.log('🔄 Invalidating all Redis caches...');
    try {
        const patterns = [
            'payments:*',
            'leases:*',
            'tenants:*',
            'properties:*',
            'documents:*',
            'tax-estimate:*',
            'property:*',
            'lease:*',
            'document:*'
        ];

        for (const pattern of patterns) {
            console.log(`🧹 Clearing ${pattern}...`);
            await cacheService.invalidatePattern(pattern);
        }

        console.log('✅ Global cache invalidation complete!');
    } catch (error) {
        console.error('❌ Error during invalidation:', error);
    } finally {
        await redis.quit();
    }
}

invalidate();
