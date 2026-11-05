# Llama Llama Thermal Drama 🌡️ 💻

![Llama Llama](./images/llama-llama.png)

## Overview

This project is set of tools to run an agentic coding stack fully on-device with opinionated defaults. This project was motivated by a desire to use agentic coding tools without sending proprietary or sensitive information to commercial LLM providers like OpenAI and Anthropic that they use to train their models.

Capable and dedicated people have already created the fundamental building blocks for all of this, notably [llama.cpp](https://github.com/ggml-org/llama.cpp) and [Claude Code](https://github.com/anthropics/claude-code/) (more on resolving the tension between avoiding Anthorpic and using their agent later), this project just wires things together in a way that conforms to the project's [principles](./docs//principles.md).

The basic idea is to:

1. Run a capable open weight model using [llama.cpp](https://github.com/ggml-org/llama.cpp) configured with sane defaults for a few widely-used models and commonly available Apple Silicon hardware.
2. Run a reverse proxy in front of `llama-server` to (a) ensure traffic only gets to the model from the gateway (b) log model requests for audit and debugging and (c) handle transforming certain requests where agents send prompts that are incompatible with model templates.
3. Run a coding agent (using Claude Code for now) in an isolated sandbox where it can work on a specific project but not gain access to the host machine. Block all network and internet access except to the model gateway and the agent egress proxy.
4. Run an egress proxy between the coding agent and the internet to limit and log all access to the public internet to protect against prompt injection.

```mermaid
flowchart LR
    subgraph mac["Mac"]
        subgraph docker["Docker"]
            subgraph internal["ltd-internal: no route out"]
                agent["Claude Code"]
                gateway["Gateway"]
                egress["Egress proxy (planned)"]
            end
        end
        model["llama-server"]
    end
    internet["Internet"]

    agent -->|model requests| gateway
    agent -.->|web requests| egress
    gateway -->|via ltd-bridge| model
    egress -.->|via ltd-bridge, allowlisted hosts only| internet

    classDef planned stroke-dasharray: 5 5
    class egress planned
```

| Directory                       | What it is                                                                                                                   |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| [`model/`](model/README.md)     | `serve.sh` starts `llama-server` on the Mac with the model list and cache settings                                           |
| [`gateway/`](gateway/README.md) | Logging proxy between the agent and the model; rewrites mid-conversation system messages, which the model's template rejects |
| [`agent/`](agent/README.md)     | Claude Code in a locked-down Docker container, configured for the local model                                                |
| [`docs/`](docs/)                | Plans and the backlog                                                                                                        |
| `logs/`                         | Each run's server and gateway logs, including full prompts (gitignored)                                                      |

## AI Disclaimer

Most of this project was built by Claude with human guidance and review. If using tooling built by AI isn't your jam, this project isn't for you. I (Dan) review code carefully, specifically in areas that impact the project's stated security, privacy, and isolation goals. I will do my best to write docs and comments mostly by hand so you don't need to wade through slop, however this is not true in the project's current state, most of the docs were also written by Claude. So please be patient while I get around to re-writing things 🙏.

## Requirements

- Apple Silicon Mac. The default model (`qwen3.6`) takes about 45 GB of memory while serving, plus up to 8 GB of prompt cache; the agent's container is capped at 8 GB. The download is 37 GB. Larger models are in [`model/README.md`](model/README.md). Developed on 128 GB.
- Homebrew's `llama.cpp` and `pnpm` (which installs Node), Docker Desktop, and `jq` for the checks.

## One-time setup

```sh
brew install llama.cpp pnpm jq
pnpm install --filter '!ltd-agent'   # in this repo; the agent installs in its image
mkdir -p ~/.config/ltd ~/.claude-sandbox
openssl rand -hex 32 > ~/.config/ltd/llama-api-key && chmod 600 ~/.config/ltd/llama-api-key
llama download -hf ggml-org/Qwen3.6-35B-A3B-GGUF:Q8_0 --no-mmproj
```

In Docker Desktop, under Settings, Resources, File sharing, share only your projects folder, `~/.claude-sandbox` and `~/.config/ltd`. The agent launcher mounts whatever directory you start it in, and this list is the only check on that. Keep this repo inside the projects folder: the gateway's container mounts `logs/gateway/` from it, and the key from `~/.config/ltd`.

## Run

From this repo, in two terminals:

```sh
model/serve.sh
docker compose up
```

The gateway's first start builds its image. `curl -s localhost:9931/health` prints `ok` once the model has loaded (`Loading model` before that). Then start the agent from the project it should work in:

```sh
cd <project> && <ltd>/agent/sandbox.sh
```

`<ltd>` is this repo's folder. The first launch builds the image, which takes a minute or two. Send `hi`; the gateway's terminal shows a `main` request with status `200`. The container can reach the gateway and nothing else, so package installs and web requests fail inside it until the egress allowlist exists ([`docs/egress-control.md`](docs/egress-control.md)).

Each directory's README covers its options, logs and checks.
