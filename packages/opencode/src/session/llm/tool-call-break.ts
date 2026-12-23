import type { LanguageModelV3StreamPart } from "@ai-sdk/provider"

/**
 * The AI SDK starts a tool as soon as its complete call arrives, so a request
 * that breaks after that must not be sent again: the model would ask for the
 * tool a second time. End the model's part of the step at the break instead.
 * The AI SDK then waits for the running tools and finishes the step as usual,
 * and the session loop goes on from the stored results.
 *
 * Breaks before any tool call, and errors that would not be retried, pass through.
 */
export function endAfterToolCall(input: {
  stream: ReadableStream<LanguageModelV3StreamPart>
  retryable: (error: unknown) => boolean
  onBreak: (error: unknown) => void
}) {
  const reader = input.stream.getReader()
  let called = false
  let finished = false

  const end = (controller: ReadableStreamDefaultController<LanguageModelV3StreamPart>, error: unknown) => {
    input.onBreak(error)
    // After the provider's own finish only the close is missing; a second one would replace its reason and usage.
    if (!finished)
      controller.enqueue({
        type: "finish",
        finishReason: { unified: "tool-calls", raw: undefined },
        usage: {
          inputTokens: { total: undefined, noCache: undefined, cacheRead: undefined, cacheWrite: undefined },
          outputTokens: { total: undefined, text: undefined, reasoning: undefined },
        },
      })
    controller.close()
  }

  return new ReadableStream<LanguageModelV3StreamPart>({
    pull: (controller) =>
      reader.read().then(
        (next) => {
          if (next.done) return controller.close()
          const part = next.value
          if (part.type === "error" && called && input.retryable(part.error)) {
            end(controller, part.error)
            return reader.cancel()
          }
          // The AI SDK does not run provider-executed calls and could not wait for them. Most run on the provider's
          // side; workflow models run ours over their own connection, and the processor does not retry after those.
          if (part.type === "tool-call" && !part.providerExecuted) called = true
          if (part.type === "finish") finished = true
          controller.enqueue(part)
        },
        (error) => {
          if (!called || !input.retryable(error)) throw error
          end(controller, error)
        },
      ),
    cancel: (reason) => reader.cancel(reason),
  })
}

export * as LLMToolCallBreak from "./tool-call-break"
