// src/agent.js
const axios = require("axios");
const readline = require("readline");
const { config } = require("../config");
const tools = require("./youtubeApiHelper");
const { logger } = require("../utils/logger");

const OPENAI_URL = "https://api.openai.com/v1/chat/completions";
const MODEL = process.env.OPENAI_MODEL || "gpt-4o-mini";

/* Build tool docs for system prompt */
const toolDocs = {
  getLatestVideos: {
    description: "Get the latest uploaded videos from one or more channels.",
    params: {
      channels: "string or [string] - channel name(s) or ID(s).",
      count: "integer - how many latest videos to fetch (default 2).",
    },
    example: {
      tool: "getLatestVideos",
      params: { channels: ["Prasad Tech in Telugu"], count: 2 },
    },
  },
  getMostViewedVideos: {
    description: "Get most-viewed videos from channels (by viewCount).",
    params: {
      channels: "string or [string]",
      count: "integer",
    },
    example: {
      tool: "getMostViewedVideos",
      params: { channels: ["Prasad Tech in Telugu"], count: 2 },
    },
  },
  compareVideosByKeyword: {
    description: "Compare videos matching a keyword from two channels.",
    params: {
      channel1: "string",
      channel2: "string",
      keyword: "string",
    },
    example: {
      tool: "compareVideosByKeyword",
      params: {
        channel1: "Na Anveshana",
        channel2: "Uma Telugu Traveller",
        keyword: "Malaysia trip",
      },
    },
  },
  compareLatestVideos: {
    description: "Compare latest videos reach between two channels.",
    params: {
      channelName1: "string",
      channelName2: "string",
      count: "integer (default 1)",
    },
    example: {
      tool: "compareLatestVideos",
      params: {
        channelName1: "Prasad Tech in Telugu",
        channelName2: "Hifiz",
        count: 1,
      },
    },
  },
  getTrendingVideos: {
    description: "Get trending videos for a region or category.",
    params: {
      regionCode: "string (ISO country code)",
      categoryId: "string|null",
      count: "integer",
    },
    example: {
      tool: "getTrendingVideos",
      params: { regionCode: "IN", count: 10 },
    },
  },
  getChannelStats: {
    description:
      "Get channel stats like subscribers, total views, video count.",
    params: { channelName: "string", channelId: "string" },
    example: {
      tool: "getChannelStats",
      params: { channelName: "Prasad Tech in Telugu" },
    },
  },
  getVideoStats: {
    description: "Get stats for specific video IDs.",
    params: { videoIds: "[string]" },
    example: {
      tool: "getVideoStats",
      params: { videoIds: ["abc123", "def456"] },
    },
  },
  searchVideosByKeyword: {
    description: "Search videos by keyword and return video results.",
    params: { query: "string", count: "integer", sort: "string" },
    example: {
      tool: "searchVideosByKeyword",
      params: { query: "iPhone 15 review", count: 5 },
    },
  },
  compareEngagement: {
    description:
      "Compare engagement (like/comment rates) between two channels' latest videos.",
    params: {
      channelName1: "string",
      channelName2: "string",
      count: "integer",
    },
    example: {
      tool: "compareEngagement",
      params: {
        channelName1: "Prasad Tech in Telugu",
        channelName2: "Hifiz",
        count: 3,
      },
    },
  },
  resolveYTQuery: {
    description:
      "Generic resolver: accepts channels or search query and returns matched results.",
    params: {
      channels: "string|[string]",
      count: "integer",
      sort: "date|viewCount|relevance",
    },
    example: {
      tool: "resolveYTQuery",
      params: {
        channels: "Prasad Tech in Telugu",
        count: 2,
        sort: "viewCount",
      },
    },
  },
};

function buildSystemPrompt() {
  const parts = [
    "You are an AI agent with access to the following tools. For each user question you must:",
    '1) Choose exactly one tool to call and produce valid JSON ONLY in the format: {"tool":"TOOL_NAME","params":{...}}',
    "2) The params must match the tool's parameter names and types.",
    "3) After tool execution, the agent will supply the tool result back to you and you must produce a natural-language answer for the user.",
    "Do not invent extra fields or return anything other than JSON in the first step.",
  ];

  Object.entries(toolDocs).forEach(([name, meta]) => {
    parts.push(
      `\nTool: ${name}\nDescription: ${
        meta.description
      }\nParameters: ${JSON.stringify(meta.params)}\nExample: ${JSON.stringify(
        meta.example
      )}\n`
    );
  });
  return parts.join("\n");
}

async function callOpenAI(messages) {
  const resp = await axios.post(
    OPENAI_URL,
    {
      model: MODEL,
      messages,
      temperature: 0.2,
      max_tokens: 1000,
    },
    {
      headers: {
        Authorization: `Bearer ${config.openAiKey}`,
        "Content-Type": "application/json",
      },
    }
  );
  console.log("call AI :: ", resp.data.choices[0].message);
  return resp.data.choices[0].message;
}

async function agentResponse(userQuery) {
  // same logic you have now for sending query to AI,
  // executing the selected tool, and returning the response
  const systemPrompt = buildSystemPrompt();
  let messages = [
    { role: "system", content: systemPrompt },
    { role: "user", content: userQuery },
  ];

  const toolCall = await callOpenAI(messages);
  let result = {};
  let toolsRes = {};
  try {
    toolsRes = JSON.parse(toolCall.content);
  } catch (_err) {
    toolsRes = null;
  }
  if (toolsRes?.tool) {
    result = await tools[toolsRes.tool](toolsRes.params);
    result["status"] = true;
  } else {
    result = {
      success: false,
      generic: toolCall.content,
    };
  }
  // Step B: Ask AI to craft final natural response using tool output
  const replyReq = [
    {
      role: "system",
      content: `You are a helpful assistant. Using the provided tool output, generate a single '<div>' element containing only raw HTML markup styled with Tailwind CSS classes. 
      - Do not include code fences, language labels, markdown, or any explanations. 
      - Preserve all data and details from the tool output, including summaries, comparisons, and insights. 
      - If the query involves comparisons, clearly highlight the winner in an attractive and elegant summary section. 
      - Always embed YouTube videos directly using '<iframe>' elements for any YouTube URLs provided. 
      - Ensure the design is visually appealing, well-structured, and uses appropriate Tailwind CSS utilities for spacing, typography, and layout.`,
    },
    {
      role: "user",
      content: `User question: ${userQuery}\n\nTool used: ${
        toolsRes.tool
      }\nTool params: ${JSON.stringify(
        toolsRes.params
      )}\nTool output: ${JSON.stringify(result)}`,
    },
  ];

  const finalResp = await callOpenAI(replyReq);
  console.log("\n[AI Reply]\n", finalResp.content, "\n");

  return finalResp.content;
}

async function runAgent() {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  console.log(
    "YouTube AI Agent (local) ready. Ask a question and press Enter."
  );

  rl.on("line", async (line) => {
    const userQuestion = line.trim();
    if (!userQuestion) return;

    try {
      // Step A: Ask AI which tool to call
      const systemPrompt = buildSystemPrompt();
      const decision = await callOpenAI([
        { role: "system", content: systemPrompt },
        { role: "user", content: userQuestion },
      ]);

      let selected;
      try {
        selected = JSON.parse(decision.content);
      } catch (err) {
        console.error(
          "Agent failed to return valid JSON for tool selection. AI output:",
          decision.content
        );
        return;
      }

      if (!selected.tool || !selected.params) {
        console.error("Tool selection JSON missing tool or params:", selected);
        return;
      }

      const toolFunc = tools[selected.tool];
      if (!toolFunc) {
        console.error("Requested unknown tool:", selected.tool);
        return;
      }

      console.log(`[agent] Calling ${selected.tool} with`, selected.params);
      const toolResult = await toolFunc(selected.params);

      // Step B: Ask AI to craft final natural response using tool output
      const replyReq = [
        {
          role: "system",
          content:
            "You are a helpful assistant. Use the provided tool output to answer the user's question concisely and clearly.",
        },
        {
          role: "user",
          content: `User question: ${userQuestion}\n\nTool used: ${
            selected.tool
          }\nTool params: ${JSON.stringify(
            selected.params
          )}\nTool output: ${JSON.stringify(toolResult)}`,
        },
      ];

      const finalResp = await callOpenAI(replyReq);
      console.log("\n[AI Reply]\n", finalResp.content, "\n");
    } catch (err) {
      logger.error({ err }, "agent loop error");
      console.error("Agent error:", err.message);
    }
  });
}

// if (require.main === module) {
runAgent();
// }

module.exports = { runAgent, agentResponse };
