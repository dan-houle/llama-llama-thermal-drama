# Gateway: agent APIs and llama-server

How `llama-server` turns each agent API into a prompt, and a plan for the gateway to take over part of that mapping, starting with an agent that speaks OpenAI's APIs. Read from llama.cpp build 12359 (commit `b1b770d90`), the Homebrew build `model/serve.sh` ran on 2026-11-18; the links to llama.cpp point at that commit. Nothing here is built.

## How llama-server handles a request

Every endpoint that generates text ends in one function, [`handle_completions_impl`](https://github.com/ggml-org/llama.cpp/blob/b1b770d90d94cad9e9ea5b993bdbc383a522fb28/tools/server/server-context.cpp#L5339), the one native `/completion` calls. The others reach it through layers in the same process:

```
/v1/messages ─── Anthropic → chat ──┐
/v1/responses ── Responses → chat ──┤
/v1/chat/completions ───────────────┴─► chat session ─┐
/completion ──────────────────────────────────────────┴─► handle_completions_impl
```

1. A converter turns an Anthropic or Responses request into a chat completions request: [`server_chat_convert_anthropic_to_oai`](https://github.com/ggml-org/llama.cpp/blob/b1b770d90d94cad9e9ea5b993bdbc383a522fb28/tools/server/server-chat.cpp#L391) or [`server_chat_convert_responses_to_chatcmpl`](https://github.com/ggml-org/llama.cpp/blob/b1b770d90d94cad9e9ea5b993bdbc383a522fb28/tools/server/server-chat.cpp#L32).
2. [`oaicompat_chat_params_parse`](https://github.com/ggml-org/llama.cpp/blob/b1b770d90d94cad9e9ea5b993bdbc383a522fb28/tools/server/server-common.cpp#L1413) reads the chat request, renders the model's Jinja template ([`common_chat_templates_apply_jinja`](https://github.com/ggml-org/llama.cpp/blob/b1b770d90d94cad9e9ea5b993bdbc383a522fb28/common/chat.cpp#L1486)) and builds a chat session. For the Qwen models here, [`qwen3-coder.cpp`](https://github.com/ggml-org/llama.cpp/blob/b1b770d90d94cad9e9ea5b993bdbc383a522fb28/common/parsers/qwen3-coder.cpp) builds it: the prompt, a grammar for tool calls that applies once the model writes `<tool_call>`, the tokens to keep whole, a parser for reasoning, text and tool calls, the thinking tags, and where each message starts.
3. `handle_completions_impl` tokenizes the prompt and [applies the session](https://github.com/ggml-org/llama.cpp/blob/b1b770d90d94cad9e9ea5b993bdbc383a522fb28/tools/server/server-task.h#L306) to sampling. `/completion` takes its prompt as given, with an empty session.

Responses aren't converted twice. The session parses the raw output into reasoning, text and tool calls as it streams, and each API formats its response from that, as [`to_json_anthropic`](https://github.com/ggml-org/llama.cpp/blob/b1b770d90d94cad9e9ea5b993bdbc383a522fb28/tools/server/server-task.cpp#L734) does for Anthropic.

## The converters

### Anthropic → chat

- `system` becomes one system message, its text blocks joined with nothing between them.
- `thinking` blocks become `reasoning_content` and `tool_use` blocks become `tool_calls`. `tool_result` blocks become `tool` messages placed after the rest of their message, so a user message's text, such as Claude Code's reminders, renders before the tool results it follows.
- `is_error` on a tool result is dropped.
- `tool_choice` naming one tool becomes `required`, and a stop sequence reports `end_turn`. Claude Code doesn't send either here.
- It [masks the `cch=` value](https://github.com/ggml-org/llama.cpp/blob/b1b770d90d94cad9e9ea5b993bdbc383a522fb28/tools/server/server-chat.cpp#L369) in Claude Code's billing header, which changes on every request and would otherwise break the prompt cache. It passes `defer_loading` tools and `tool_reference` results through.
- Only fields it names go on, among them `chat_template_kwargs` and `id_slot`, plus anything under `extra_params`.

### Responses → chat

- `instructions` becomes a system message, and `input` items become chat messages.
- `previous_response_id` is refused, so every request must carry the whole conversation.
- Tools other than `function` are skipped, with a warning in `server.log`.
- A `reasoning` item needs a `summary` and its text in `content`, or the request fails.
- Every other field is copied on, so llama.cpp's own fields, such as `grammar` or `samplers`, pass through.
- `developer` messages become system messages ([`map_developer_role_to_system`](https://github.com/ggml-org/llama.cpp/blob/b1b770d90d94cad9e9ea5b993bdbc383a522fb28/common/chat.cpp#L1186)), and the Qwen templates raise an error on a system message anywhere but first. An agent that sends a developer message after the first message gets `500`, as Claude Code's mid-conversation system messages did before the gateway's rewrite. With `instructions` present, that includes a developer message at the start of `input`.

### Chat completions

There's no converter. [Any field the parse doesn't use](https://github.com/ggml-org/llama.cpp/blob/b1b770d90d94cad9e9ea5b993bdbc383a522fb28/tools/server/server-common.cpp#L1614) is copied into the native request, so sampling settings, `grammar`, `chat_template_kwargs` and the rest pass through. A schema in the gateway is what keeps them out, as the Anthropic schemas do now.

## The native /completion endpoint

`/completion` takes a prompt, as a string or tokens, with sampling settings, stop strings, `grammar`, `grammar_lazy`, `grammar_triggers` and `preserved_tokens`. It returns the raw text and token IDs, why it stopped, `tokens_cached` and timings, and parses nothing. Sending agent requests there would mean the gateway renders each model's template (`qwen3.6`'s and `qwen3.8`'s already differ), generates the tool-call grammar from the tools' schemas (llama.cpp no longer ships a JavaScript port of its schema-to-grammar code), parses tool calls as they stream, and builds each API's events.

Two things the session supplies can't be sent to `/completion` at all:

- **Where messages start.** The server places [context checkpoints](https://github.com/ggml-org/llama.cpp/blob/b1b770d90d94cad9e9ea5b993bdbc383a522fb28/tools/server/server-context.cpp#L4482) where user messages start. All three models are hybrid, so a change mid-prompt rolls back to the nearest checkpoint. Without the session, mid-prompt checkpoints fall only near the end of each prompt.
- **The generation prompt.** The session tells the sampler that the prompt already opened `<think>`. That [starts the thinking budget](https://github.com/ggml-org/llama.cpp/blob/b1b770d90d94cad9e9ea5b993bdbc383a522fb28/common/sampling.cpp#L282) counting and [holds the tool-call grammar off](https://github.com/ggml-org/llama.cpp/blob/b1b770d90d94cad9e9ea5b993bdbc383a522fb28/common/sampling.cpp#L461) while the model thinks.

So the plan stops at chat completions, and llama.cpp keeps the model-specific work: the template, the grammar, the parser and the checkpoints.

## Plan

1. **Add an agent that speaks OpenAI's APIs.** The agent decides the API: Codex uses the Responses API, and opencode uses chat completions. It needs what Claude Code has in `agent/`: a context limit matching the slot size, telemetry and update checks turned off, and sandbox rules. With one slot, it takes the slot from a running Claude Code session, as a second session does.
2. **Pass its requests through to llama-server and log them.** A route under `/openai` forwards to the same path with no schema, and the trace log shows what the agent sends. Until step 3, that route lets llama.cpp's own fields through.
3. **Write TypeBox schemas for what it sends**, cut down the way `gateway/src/core/anthropic/schemas/` is.
4. **Map its requests to `/v1/chat/completions`.** For opencode that's little more than the schema. For Codex, the gateway takes over the Responses converter above, with whatever template workarounds step 2 shows are needed, and builds Responses events from the chat stream, which is the larger half.
5. **Decide whether to map Anthropic too.** It would fix the ordering, the separators and `is_error`, and absorb the system message rewrite. It costs building Anthropic's events from the chat stream, and taking over the billing header masking and deferred tools. Step 4's response mapping shows how big that is.

## Open questions

- Which agent comes first? Codex exercises the conversion in step 4; opencode needs almost none.
- How is step 2's route kept from use: a setting, off by default, or only on a branch?
