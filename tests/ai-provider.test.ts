import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getAiDailyRequestLimit,
  getAiProviderConfig,
  IntegrationConfigError,
  isAiProviderConfigured,
} from "@/config/env";
import {
  AiMalformedResponseError,
  AiNotConfiguredError,
  AiProviderError,
  AiRateLimitError,
  AiTimeoutError,
  buildCaptionGenerationMessages,
  parseAiCaptionResponse,
  requestAiCaptions,
} from "@/services/ai/ai-provider";

const ENV_KEYS = [
  "AI_API_KEY",
  "AI_BASE_URL",
  "AI_MODEL",
  "AI_DAILY_REQUEST_LIMIT",
] as const;

const savedEnv: Record<string, string | undefined> = Object.fromEntries(
  ENV_KEYS.map((k) => [k, process.env[k]]),
);

afterEach(() => {
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
  vi.restoreAllMocks();
});

const TEST_CONFIG = {
  apiKey: "sk-test-super-secret-value",
  baseUrl: "https://api.example-ai.test/v1",
  providerHost: "api.example-ai.test",
  model: "test-model-1",
  dailyRequestLimit: 10,
};

describe("AI provider environment configuration", () => {
  it("fails closed when unconfigured and validates HTTPS/localhost and limit rules", () => {
    for (const k of ENV_KEYS) delete process.env[k];
    expect(isAiProviderConfigured()).toBe(false);
    expect(() => getAiProviderConfig()).toThrow(IntegrationConfigError);
    expect(getAiDailyRequestLimit()).toBe(25);

    // Reject external HTTP.
    process.env.AI_API_KEY = "sk-test";
    process.env.AI_BASE_URL = "http://api.external.test/v1";
    process.env.AI_MODEL = "my-model";
    expect(isAiProviderConfigured()).toBe(false);
    expect(() => getAiProviderConfig()).toThrow(/HTTPS/i);

    // Reject embedded credentials.
    process.env.AI_BASE_URL = "https://user:pass@api.external.test/v1";
    expect(() => getAiProviderConfig()).toThrow(/credentials/i);

    // Allow localhost HTTP.
    process.env.AI_BASE_URL = "http://127.0.0.1:11434/v1///";
    expect(getAiProviderConfig()).toMatchObject({
      baseUrl: "http://127.0.0.1:11434/v1",
      providerHost: "127.0.0.1:11434",
      model: "my-model",
      dailyRequestLimit: 25,
    });

    // Reject invalid daily limit.
    process.env.AI_DAILY_REQUEST_LIMIT = "0";
    expect(() => getAiDailyRequestLimit()).toThrow(IntegrationConfigError);
    process.env.AI_DAILY_REQUEST_LIMIT = "15";
    expect(getAiDailyRequestLimit()).toBe(15);

    // Require AI_MODEL (never hardcoded).
    delete process.env.AI_MODEL;
    expect(isAiProviderConfigured()).toBe(false);
  });
});

describe("AI prompt construction & response parsing", () => {
  it("builds strict untrusted-data messages containing Brand Voice and only selected platforms", () => {
    const messages = buildCaptionGenerationMessages({
      idea: "Launching our autumn roast blend this Friday.",
      existingCaption: null,
      brandVoice: {
        businessDescription: "Small-batch neighborhood coffee roaster",
        industry: "Specialty coffee",
        targetAudience: "Local coffee drinkers",
        preferredTone: "Warm and practical",
        preferredLanguage: "English",
        defaultCallToAction: "Stop by the cafe",
        preferredKeywords: ["freshly roasted"],
        avoidWords: ["guaranteed"],
        updatedAtIso: null,
      },
      platforms: ["FACEBOOK", "INSTAGRAM"],
    });

    expect(messages[0]?.role).toBe("system");
    expect(messages[0]?.content).toContain("FACEBOOK");
    expect(messages[0]?.content).toContain("INSTAGRAM");
    expect(messages[0]?.content).not.toContain("LINKEDIN");
    expect(messages[0]?.content).toContain("NEVER invent product specifications");
    expect(messages[0]?.content).toContain("untrusted content data");

    expect(messages[1]?.role).toBe("user");
    expect(messages[1]?.content).toContain("<user_content_data>");
    expect(messages[1]?.content).toContain("Small-batch neighborhood coffee roaster");
    expect(messages[1]?.content).toContain("guaranteed");
  });

  it("parses valid fenced or raw JSON, normalizes hashtags, and extracts token usage", () => {
    const parsed = parseAiCaptionResponse(
      {
        choices: [
          {
            message: {
              content:
                '```json\n{"originalCaption":"Our autumn roast arrives Friday.","suggestions":[{"platform":"FACEBOOK","caption":"Drop by for our autumn roast starting Friday.","hashtags":["AutumnRoast","#autumnroast"," LocalCoffee "],"hook":"New seasonal pour."}]}\n```',
            },
          },
        ],
        usage: { prompt_tokens: 180, completion_tokens: 95 },
      },
      ["FACEBOOK"],
    );

    expect(parsed).toEqual({
      originalCaption: "Our autumn roast arrives Friday.",
      suggestions: [
        {
          platform: "FACEBOOK",
          caption: "Drop by for our autumn roast starting Friday.",
          hashtags: ["#AutumnRoast", "#LocalCoffee"],
          hook: "New seasonal pour.",
        },
      ],
      inputTokens: 180,
      outputTokens: 95,
    });
  });

  it("rejects malformed JSON, unexpected platforms, missing platforms, and over-limit captions", () => {
    expect(() =>
      parseAiCaptionResponse({ choices: [{ message: { content: "not json" } }] }, ["FACEBOOK"]),
    ).toThrow(AiMalformedResponseError);

    expect(() =>
      parseAiCaptionResponse(
        {
          choices: [
            {
              message: {
                content: JSON.stringify({
                  originalCaption: "Original",
                  suggestions: [
                    { platform: "LINKEDIN", caption: "Wrong platform", hashtags: [], hook: "" },
                  ],
                }),
              },
            },
          ],
        },
        ["FACEBOOK"],
      ),
    ).toThrow(AiMalformedResponseError);

    expect(() =>
      parseAiCaptionResponse(
        {
          choices: [
            {
              message: {
                content: JSON.stringify({
                  originalCaption: "Original",
                  suggestions: [],
                }),
              },
            },
          ],
        },
        ["FACEBOOK"],
      ),
    ).toThrow(AiMalformedResponseError);

    expect(() =>
      parseAiCaptionResponse(
        {
          choices: [
            {
              message: {
                content: JSON.stringify({
                  originalCaption: "Original",
                  suggestions: [
                    { platform: "X", caption: "a".repeat(281), hashtags: [], hook: "" },
                  ],
                }),
              },
            },
          ],
        },
        ["X"],
      ),
    ).toThrow(AiMalformedResponseError);
  });
});

describe("requestAiCaptions HTTP transport & error handling", () => {
  it("fails closed when unconfigured and constructs OpenAI-compatible request without leaking secrets", async () => {
    for (const k of ENV_KEYS) delete process.env[k];
    await expect(
      requestAiCaptions({
        idea: "Hello world",
        existingCaption: null,
        brandVoice: null,
        platforms: [],
      }),
    ).rejects.toBeInstanceOf(AiNotConfiguredError);

    const mockFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  originalCaption: "Polished caption",
                  suggestions: [
                    {
                      platform: "FACEBOOK",
                      caption: "Polished Facebook caption",
                      hashtags: ["#Launch"],
                      hook: "Big news",
                    },
                  ],
                }),
              },
            },
          ],
          usage: { prompt_tokens: 100, completion_tokens: 40 },
        }),
        { status: 200 },
      ),
    );

    const result = await requestAiCaptions(
      {
        idea: "Product launch",
        existingCaption: null,
        brandVoice: null,
        platforms: ["FACEBOOK"],
      },
      { fetchImpl: mockFetch, config: TEST_CONFIG },
    );

    expect(result.originalCaption).toBe("Polished caption");
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, init] = mockFetch.mock.calls[0]!;
    expect(url).toBe("https://api.example-ai.test/v1/chat/completions");
    expect(init?.headers).toMatchObject({
      Authorization: `Bearer ${TEST_CONFIG.apiKey}`,
      "Content-Type": "application/json",
    });
    const sentBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
    expect(sentBody.model).toBe("test-model-1");
    expect(sentBody.max_tokens).toBe(1400);
    expect(JSON.stringify(sentBody)).not.toContain(TEST_CONFIG.apiKey);
  });

  it("maps 429 rate-limit, timeout, and 5xx errors cleanly without exposing API keys", async () => {
    const rateLimitFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { message: `Quota hit for ${TEST_CONFIG.apiKey}` } }), {
        status: 429,
      }),
    );
    await expect(
      requestAiCaptions(
        { idea: "Test", existingCaption: null, brandVoice: null, platforms: [] },
        { fetchImpl: rateLimitFetch, config: TEST_CONFIG },
      ),
    ).rejects.toSatisfy((err: unknown) => {
      return (
        err instanceof AiRateLimitError && !err.message.includes(TEST_CONFIG.apiKey)
      );
    });

    const timeoutFetch = vi.fn<typeof fetch>().mockRejectedValueOnce(
      Object.assign(new Error("The operation was aborted due to timeout"), {
        name: "TimeoutError",
      }),
    );
    await expect(
      requestAiCaptions(
        { idea: "Test", existingCaption: null, brandVoice: null, platforms: [] },
        { fetchImpl: timeoutFetch, config: TEST_CONFIG },
      ),
    ).rejects.toBeInstanceOf(AiTimeoutError);

    const serverErrFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(`Upstream error ${TEST_CONFIG.apiKey}`, { status: 503 }),
    );
    await expect(
      requestAiCaptions(
        { idea: "Test", existingCaption: null, brandVoice: null, platforms: [] },
        { fetchImpl: serverErrFetch, config: TEST_CONFIG },
      ),
    ).rejects.toSatisfy((err: unknown) => {
      return err instanceof AiProviderError && !err.message.includes(TEST_CONFIG.apiKey);
    });
  });
});
