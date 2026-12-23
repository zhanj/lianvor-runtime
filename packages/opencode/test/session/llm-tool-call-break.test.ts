import { expect, test } from "bun:test"
import type { LanguageModelV3StreamPart } from "@ai-sdk/provider"
import { LLMToolCallBreak } from "../../src/session/llm/tool-call-break"

const call = { type: "tool-call", toolCallId: "call_1", toolName: "lookup", input: "{}" } as const

async function read(parts: LanguageModelV3StreamPart[]) {
  const queue = [...parts]
  const result: LanguageModelV3StreamPart[] = []
  await LLMToolCallBreak.endAfterToolCall({
    stream: new ReadableStream({
      pull(controller) {
        const part = queue.shift()
        if (part) return controller.enqueue(part)
        controller.error(new Error("connection reset"))
      },
    }),
    retryable: () => true,
    onBreak: () => {},
  }).pipeTo(new WritableStream({ write: (part) => void result.push(part) }))
  return result
}

test("a break after a tool call ends the stream with a finish", async () => {
  const result = await read([call])
  expect(result.map((part) => part.type)).toEqual(["tool-call", "finish"])
})

test("a break after the provider's finish keeps its reason and usage", async () => {
  const finish = {
    type: "finish",
    finishReason: { unified: "length", raw: "length" },
    usage: {
      inputTokens: { total: 1000, noCache: 1000, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: 50, text: 50, reasoning: 0 },
    },
  } as const
  expect(await read([call, finish])).toEqual([call, finish])
})
