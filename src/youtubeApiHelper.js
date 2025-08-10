// src/services/youtubeService.js
const axios = require("axios");
const { config } = require("../config");
const { logger } = require("../utils/logger");

const YT_BASE = "https://www.googleapis.com/youtube/v3";

/* ---------------- Helpers ---------------- */
async function findChannelIdByName(channelName) {
  if (!channelName) return null;
  try {
    const res = await axios.get(`${YT_BASE}/search`, {
      params: {
        key: config.ytApiKey,
        part: "snippet",
        q: channelName,
        type: "channel",
        maxResults: 1,
      },
      timeout: 10_000,
    });
    const item = res.data.items?.[0];
    return item?.snippet?.channelId ?? item?.id?.channelId ?? null;
  } catch (err) {
    logger.warn({ err, channelName }, "findChannelIdByName failed");
    return null;
  }
}

function normalizeVideoItem(v) {
  return {
    id: v.id,
    title: v.snippet?.title ?? "",
    description: v.snippet?.description ?? "",
    publishedAt: v.snippet?.publishedAt ?? null,
    thumbnails: v.snippet?.thumbnails ?? {},
    views: Number(v.statistics?.viewCount || 0),
    likes: Number(v.statistics?.likeCount || 0),
    comments: Number(v.statistics?.commentCount || 0),
    url: `https://www.youtube.com/watch?v=${v.id}`,
    channelId: v.snippet?.channelId ?? null,
  };
}

/* ---------------- Core low-level helpers ---------------- */
async function videosListByIds(ids = []) {
  if (!ids || ids.length === 0) return [];
  try {
    const res = await axios.get(`${YT_BASE}/videos`, {
      params: {
        key: config.ytApiKey,
        part: "snippet,statistics,contentDetails",
        id: ids.join(","),
        maxResults: ids.length,
      },
      timeout: 10_000,
    });
    return (res.data.items || []).map(normalizeVideoItem);
  } catch (err) {
    logger.error({ err }, "videosListByIds failed");
    throw err;
  }
}

/* ---------------- Tools ---------------- */

/**
 * getLatestVideos({ channels, count })
 * channels: string | [string]
 * returns per-channel latest videos (count)
 */
async function getLatestVideos({ channels, count = 2 }) {
  const channelList = Array.isArray(channels) ? channels : [channels];
  const out = [];

  for (const raw of channelList) {
    try {
      const channelId = /^UC/.test(raw) ? raw : await findChannelIdByName(raw);
      if (!channelId) {
        out.push({ channel: raw, error: "channel_not_found" });
        continue;
      }

      const search = await axios.get(`${YT_BASE}/search`, {
        params: {
          key: config.ytApiKey,
          part: "snippet",
          channelId,
          order: "date",
          maxResults: count,
          type: "video",
        },
        timeout: 10_000,
      });

      const videoIds = (search.data.items || [])
        .map((i) => i.id?.videoId)
        .filter(Boolean);
      const videos = await videosListByIds(videoIds);
      out.push({ channel: raw, channelId, videos });
    } catch (err) {
      logger.warn({ err, channel: raw }, "getLatestVideos error for channel");
      out.push({ channel: raw, error: err.message });
    }
  }

  return out;
}

/**
 * getMostViewedVideos({ channels, count })
 * Similar to latest but orders by viewCount
 */
async function getMostViewedVideos({ channels, count = 2 }) {
  const channelList = Array.isArray(channels) ? channels : [channels];
  const out = [];

  for (const raw of channelList) {
    try {
      const channelId = /^UC/.test(raw) ? raw : await findChannelIdByName(raw);
      if (!channelId) {
        out.push({ channel: raw, error: "channel_not_found" });
        continue;
      }

      const search = await axios.get(`${YT_BASE}/search`, {
        params: {
          key: config.ytApiKey,
          part: "snippet",
          channelId,
          order: "viewCount",
          maxResults: count,
          type: "video",
        },
        timeout: 10_000,
      });

      const videoIds = (search.data.items || [])
        .map((i) => i.id?.videoId)
        .filter(Boolean);
      const videos = await videosListByIds(videoIds);
      out.push({ channel: raw, channelId, videos });
    } catch (err) {
      logger.warn(
        { err, channel: raw },
        "getMostViewedVideos error for channel"
      );
      out.push({ channel: raw, error: err.message });
    }
  }
  return out;
}

/**
 * compareLatestVideos({ channelName1, channelName2, count })
 * returns both channels' latest N videos and a small summary to help AI
 */
async function compareLatestVideos({ channelName1, channelName2, count = 1 }) {
  if (!channelName1 || !channelName2) {
    throw new Error("channelName1 and channelName2 required");
  }
  const results = await getLatestVideos({
    channels: [channelName1, channelName2],
    count,
  });
  // build a simple summary: for each channel latest video views
  const summary = results.map((r) => {
    if (r.error) return { channel: r.channel, error: r.error };
    const latest = r.videos && r.videos[0] ? r.videos[0] : null;
    return {
      channel: r.channel,
      channelId: r.channelId,
      latestVideo: latest
        ? {
            id: latest.id,
            title: latest.title,
            views: latest.views,
            url: latest.url,
          }
        : null,
    };
  });
  return { raw: results, summary };
}

/**
 * getTrendingVideos({ regionCode = 'US', categoryId = null, count = 10 })
 * Uses videos.list?chart=mostPopular
 */
async function getTrendingVideos({
  regionCode = "US",
  categoryId = null,
  count = 10,
}) {
  try {
    const params = {
      key: config.ytApiKey,
      part: "snippet,statistics",
      chart: "mostPopular",
      regionCode,
      maxResults: count,
    };
    if (categoryId) params.videoCategoryId = categoryId;

    const res = await axios.get(`${YT_BASE}/videos`, {
      params,
      timeout: 10_000,
    });
    const items = (res.data.items || []).map((v) => normalizeVideoItem(v));
    return items;
  } catch (err) {
    logger.error({ err, regionCode, categoryId }, "getTrendingVideos failed");
    throw err;
  }
}

/**
 * getChannelStats({ channelName?, channelId? })
 * returns channel statistics using channels.list
 */
async function getChannelStats({ channelName = null, channelId = null }) {
  try {
    let finalChannelId = channelId;
    if (!finalChannelId && channelName)
      finalChannelId = await findChannelIdByName(channelName);
    if (!finalChannelId) return { error: "channel_not_found" };

    const res = await axios.get(`${YT_BASE}/channels`, {
      params: {
        key: config.ytApiKey,
        part: "snippet,statistics,contentDetails",
        id: finalChannelId,
      },
      timeout: 10_000,
    });

    const ch = res.data.items?.[0];
    if (!ch) return { error: "channel_not_found" };

    return {
      channelId: finalChannelId,
      title: ch.snippet?.title,
      description: ch.snippet?.description,
      publishedAt: ch.snippet?.publishedAt,
      thumbnails: ch.snippet?.thumbnails,
      subscribers: Number(ch.statistics?.subscriberCount || 0),
      viewCount: Number(ch.statistics?.viewCount || 0),
      videoCount: Number(ch.statistics?.videoCount || 0),
    };
  } catch (err) {
    logger.error({ err, channelName, channelId }, "getChannelStats failed");
    throw err;
  }
}

/**
 * getVideoStats({ videoIds: [] })
 */
async function getVideoStats({ videoIds = [] }) {
  if (!Array.isArray(videoIds) || videoIds.length === 0) return [];
  const videos = await videosListByIds(videoIds);
  return videos;
}

/**
 * searchVideosByKeyword({ query, count = 5, sort = 'relevance' })
 * Does search.list then videos.list
 */
async function searchVideosByKeyword({ query, count = 5, sort = "relevance" }) {
  if (!query) return [];
  try {
    const res = await axios.get(`${YT_BASE}/search`, {
      params: {
        key: config.ytApiKey,
        part: "snippet",
        q: query,
        maxResults: count,
        type: "video",
        order: sort,
      },
      timeout: 10_000,
    });

    const videoIds = (res.data.items || [])
      .map((i) => i.id?.videoId)
      .filter(Boolean);
    const videos = await videosListByIds(videoIds);
    return videos;
  } catch (err) {
    logger.error({ err, query }, "searchVideosByKeyword failed");
    throw err;
  }
}

/**
 * compareEngagement({ channelName1, channelName2, count = 3 })
 * Compares average like/view and comment/view ratios for the latest `count` videos.
 */
async function compareEngagement({ channelName1, channelName2, count = 3 }) {
  if (!channelName1 || !channelName2)
    throw new Error("channelName1 and channelName2 required");

  const res = await getLatestVideos({
    channels: [channelName1, channelName2],
    count,
  });
  const transform = (r) => {
    if (r.error) return { channel: r.channel, error: r.error };
    const videos = r.videos || [];
    const summary = videos.map((v) => ({
      id: v.id,
      title: v.title,
      views: v.views,
      likes: v.likes,
      comments: v.comments,
      likeRate: v.views > 0 ? v.likes / v.views : 0,
      commentRate: v.views > 0 ? v.comments / v.views : 0,
    }));
    const avgLikeRate =
      summary.reduce((s, x) => s + (x.likeRate || 0), 0) /
      (summary.length || 1);
    const avgCommentRate =
      summary.reduce((s, x) => s + (x.commentRate || 0), 0) /
      (summary.length || 1);
    return {
      channel: r.channel,
      channelId: r.channelId,
      summary,
      avgLikeRate,
      avgCommentRate,
    };
  };

  const [a, b] = res;
  return { a: transform(a), b: transform(b) };
}

async function compareVideosByKeyword(params) {
  const { channel1, channel2, keyword } = params;

  // 1. Find channel IDs
  const channelId1 = await findChannelIdByName(channel1);
  const channelId2 = await findChannelIdByName(channel2);

  // 2. Search for videos with keyword in each channel
  const res1 = await searchVideosByKeyword({
    query: `${keyword} channel:${channel1}`,
    count: 5, // fetch more to increase chance of finding correct channel
    sort: "relevance",
  });
  const res2 = await searchVideosByKeyword({
    query: `${keyword} channel:${channel2}`,
    count: 5,
    sort: "relevance",
  });

  console.log(`Found ${JSON.stringify(res1)} videos for ${channel1}, ${JSON.stringify(res2)} for ${channel2}`);
  // 3. Find first video from the correct channel for each
  const video1 = res1.find(v => v.channelId === channelId1) || null;
  const video2 = res2.find(v => v.channelId === channelId2) || null;

  // 4. Optionally fetch stats if not included (your normalizeVideoItem may already include stats)
  let stats1 = video1;
  let stats2 = video2;

  // if (video1 && video2 && typeof getVideoStats === "function") {
  //   const stats = await getVideoStats({
  //     videoIds: [video1.id, video2.id],
  //   });
  //   // If getVideoStats returns an array, update stats1/stats2
  //   if (Array.isArray(stats)) {
  //     stats1 = stats.find(v => v.id === video1.id) || video1;
  //     stats2 = stats.find(v => v.id === video2.id) || video2;
  //   }
  // }

  return {
    channel1: {
      name: channel1,
      channelId: channelId1,
      video: stats1,
      found: !!stats1,
    },
    channel2: {
      name: channel2,
      channelId: channelId2,
      video: stats2,
      found: !!stats2,
    },
    keyword,
    compared: !!(stats1 && stats2),
  };
}

/**
 * resolveYTQuery({ method = "GET", channels, count, sort })
 * Generic catcher - returns same structure as above tools
 */
async function resolveYTQuery({
  method = "GET",
  channels,
  count = 2,
  sort = "date",
}) {
  // If channels is a single string and looks like a query (not a channel),
  // we fallback to search
  if (!channels) throw new Error("channels required");
  if (
    typeof channels === "string" &&
    !Array.isArray(channels) &&
    channels.includes(" ")
  ) {
    // treat as search query
    const v = await searchVideosByKeyword({ query: channels, count });
    return { query: { mode: "search", q: channels }, results: v };
  }

  // else treat as channel(s)
  const channelList = Array.isArray(channels) ? channels : [channels];
  const results = [];
  for (const ch of channelList) {
    const channelId = /^UC/.test(ch) ? ch : await findChannelIdByName(ch);
    if (!channelId) results.push({ channel: ch, error: "channel_not_found" });
    else {
      const videos = await (sort === "viewCount"
        ? getMostViewedVideos({ channels: ch, count })
        : getLatestVideos({ channels: ch, count }));
      // getLatestVideos/getMostViewedVideos return array per-channel
      const item = Array.isArray(videos) ? videos[0] : videos;
      results.push(item);
    }
  }
  return { query: { channels: channelList, count, sort }, results };
}

/* ---------------- Exports ---------------- */
module.exports = {
  getLatestVideos,
  getMostViewedVideos,
  compareLatestVideos,
  getTrendingVideos,
  getChannelStats,
  getVideoStats,
  searchVideosByKeyword,
  compareEngagement,
  resolveYTQuery,
  compareVideosByKeyword,
};
