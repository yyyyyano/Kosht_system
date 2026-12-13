// T-055: код ошибки для журнала llm_usage — по виду сбоя провайдера, а не UNKNOWN (имя AI_APICallError с «_»).
import { APICallError } from "@ai-sdk/provider";
import { describe, expect, it } from "vitest";
import { AppError } from "../../../platform/errors/app-error.ts";
import { errorCodeOf } from "./metered-model.ts";

const apiError = (statusCode: number, responseBody?: string) =>
  new APICallError({
    message: "x",
    url: "u",
    requestBodyValues: {},
    statusCode,
    ...(responseBody === undefined ? {} : { responseBody }),
  });

describe("T-055: код ошибки модели в журнале", () => {
  it.each([
    [apiError(429), "RATE_LIMITED"],
    [apiError(429, '{"error":{"code":"1305"}}'), "PROVIDER_OVERLOADED"],
    [apiError(500), "PROVIDER_ERROR"],
    [new AppError("UNAVAILABLE"), "UNAVAILABLE"],
    [new TypeError("fetch failed"), "TypeError"],
    ["строка", "UNKNOWN"],
  ] as const)("%s → %s", (error, code) => {
    expect(errorCodeOf(error)).toBe(code);
  });
});
