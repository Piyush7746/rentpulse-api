import { vi } from 'vitest';

export const createMockChain = (data = [], count = null, error = null) => {
    let isSingle = false;

    const chain = {
        then: (onFullfilled) => {
            const result = {
                data: isSingle ? (Array.isArray(data) && data.length > 0 ? data[0] : (Array.isArray(data) && data.length === 0 ? null : data)) : data,
                count,
                error: error || null
            };
            return Promise.resolve(result).then(onFullfilled);
        },
        catch: (reject) => Promise.reject(error).catch(reject),
    };

    const methods = [
        'select', 'insert', 'update', 'delete',
        'eq', 'neq', 'gt', 'lt', 'gte', 'lte',
        'like', 'ilike', 'is', 'in', 'contains',
        'range', 'order', 'limit', 'offset',
        'or', 'match', 'url', 'csv', 'head', 'upsert'
    ];

    methods.forEach(method => {
        chain[method] = vi.fn(() => chain);
    });

    chain.single = vi.fn(() => {
        isSingle = true;
        return chain;
    });

    chain.maybeSingle = vi.fn(() => {
        isSingle = true;
        return chain;
    });

    return chain;
};
