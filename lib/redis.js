const Redis = require('ioredis');

if (process.env.VITEST === 'true') {
    module.exports = {
        redis: {
            get: async () => null,
            set: async () => 'OK',
            del: async () => 1,
            keys: async () => [],
            on: () => { },
            connect: async () => { }
        }
    };
    return;
}

const redis = process.env.REDIS_URL
    ? new Redis(process.env.REDIS_URL)
    : new Redis({
        host: process.env.REDIS_HOST || '127.0.0.1',
        port: process.env.REDIS_PORT || 6379,
        retryStrategy: (times) => {
            const delay = Math.min(times * 50, 2000);
            return delay;
        },
        maxRetriesPerRequest: 3
    });

redis.on('error', (err) => {
    console.error('Redis connection error:', err);
});

redis.on('connect', () => {
    console.log('Connected to Redis');
});

module.exports = { redis };
