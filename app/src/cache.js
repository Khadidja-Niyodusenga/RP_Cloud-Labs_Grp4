const Redis = require('ioredis');

function createCache(url) {
  const redis = new Redis(url);
  return {
    async get(key) {
      const v = await redis.get(key);
      return v === null ? null : Number(v);
    },
    setIfAbsent: (key, value) => redis.set(key, value, 'NX'),
    incr: (key) => redis.incr(key),
    decr: (key) => redis.decr(key),
    close: () => redis.quit(),
  };
}

module.exports = { createCache };
