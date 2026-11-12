const { redis } = require('./redis');

const DEFAULT_EXPIRATION = 3600; // 1 hour

const cacheService = {
    async get(key) {
        try {
            const data = await redis.get(key);
            return data ? JSON.parse(data) : null;
        } catch (error) {
            console.error('Cache Get Error:', error);
            return null;
        }
    },

    async set(key, value, expiration = DEFAULT_EXPIRATION) {
        try {
            await redis.set(key, JSON.stringify(value), 'EX', expiration);
        } catch (error) {
            console.error('Cache Set Error:', error);
        }
    },

    async delete(key) {
        try {
            await redis.del(key);
        } catch (error) {
            console.error('Cache Delete Error:', error);
        }
    },

    async invalidatePattern(pattern) {
        try {
            const keys = await redis.keys(pattern);
            if (keys.length > 0) {
                await redis.del(...keys);
            }
        } catch (error) {
            console.error('Cache Invalidate Pattern Error:', error);
        }
    },

    generateKey(prefix, params) {
        const sortedParams = Object.keys(params)
            .sort()
            .reduce((acc, key) => {
                if (params[key]) acc[key] = params[key];
                return acc;
            }, {});

        return `${prefix}:${JSON.stringify(sortedParams)}`;
    }
};

module.exports = { cacheService };
