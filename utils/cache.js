const IORedis = require("ioredis");
const { config } = require("../config");
const { logger } = require("./logger");

const redis = new IORedis(config.redisUrl);

const cache = {
  async get(key) {
    try {
      const raw = await redis.get(key);
      return raw ? JSON.parse(raw) : null;
    } catch (err) {
      logger.error({ err }, "Redis GET failed");
      return null;
    }
  },

  async set(key, value, ttlSeconds = config.cacheTtlSeconds) {
    try {
      await redis.set(key, JSON.stringify(value), "EX", ttlSeconds);
    } catch (err) {
      logger.error({ err }, "Redis SET failed");
    }
  },

  async del(key) {
    try {
      await redis.del(key);
    } catch (err) {
      logger.error({ err }, "Redis DEL failed");
    }
  },
};

module.exports = { cache, redis };
