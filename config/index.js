const dotenv = require("dotenv");
dotenv.config();

const config = {
  port: process.env.PORT || 4000,
  ytApiKey: process.env.YT_API_KEY || "",
  openAiKey: process.env.OPENAI_API_KEY || "",
  redisUrl: process.env.REDIS_URL || "redis://localhost:6379",
  rateLimitWindowMs: Number(process.env.RATE_LIMIT_WINDOW_MS || 60000),
  rateLimitMax: Number(process.env.RATE_LIMIT_MAX || 60),
  logLevel: process.env.LOG_LEVEL || "info",
  cacheTtlSeconds: Number(process.env.CACHE_TTL_SECONDS || 90),
};

module.exports = { config };
