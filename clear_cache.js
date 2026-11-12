require('dotenv').config({ path: '.env.local' });
const { cacheService } = require('./lib/cache');

async function clearPaymentsCache() {
    try {
        console.log('🧹 Clearing payments cache...');
        await cacheService.invalidatePattern('payments:*');
        console.log('✅ Payments cache cleared successfully!');
        console.log('Now refresh your browser to see the backend logs.');
        process.exit(0);
    } catch (error) {
        console.error('❌ Error clearing cache:', error);
        process.exit(1);
    }
}

clearPaymentsCache();
