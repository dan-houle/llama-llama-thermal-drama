# Llama Llama Thermal Drama 🌡️ 💻

This project is set of tools to run an agentic coding stack fully on-device with opinionated defaults. This project was motivated by a desire to use agentic coding tools without sending proprietary or sensitive information to commercial LLM providers like OpenAI and Anthropic that they use to train their models.

Capable and dedicated people have already created the foundational building blocks for all of this, notably [llama.cpp](https://github.com/ggml-org/llama.cpp) and [Claude Code](https://github.com/anthropics/claude-code/) (more on resolving the tension between avoiding Anthorpic and using their agent later), this project just wires things together in a way that conforms to the project's [principles](./docs/principles.md).

The project name is a reference to Anna Dewdney's excellent Llama Llama children's book seres, head to your local bookshop and buy a copy of one of these books for a kiddo in your life. The borderline copyright-infringing "illustration" is from Gemini/Nano Banana (if you know an artist who would like to draw something for some \$\$ that's on my todo list).

![Llama Llama](./images/llama-llama.png)

## Overview

The basic idea is to:

1. Run a capable open weight model using [llama.cpp](https://github.com/ggml-org/llama.cpp) configured with sane defaults for commonly available Apple Silicon hardware.
2. Run a reverse proxy in front of `llama-server` to:
   1. ensure traffic only gets to the model from the gateway
   2. log model requests for audit and debugging and
   3. handle transforming certain requests where agents send prompts that are incompatible with model templates.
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

## Table of Contents

| Directory                       | Contents                                      |
| ------------------------------- | --------------------------------------------- |
| [`model/`](model/README.md)     | Llama.cpp launcher described in (1) above.    |
| [`gateway/`](gateway/README.md) | Reverse proxy gateway described in (2) above. |
| [`agent/`](agent/README.md)     | Coding agent described in (3) above.          |
| [`docs/`](docs/)                | Docs, open issues, backlog.                   |
| `logs/`                         | `.gitignore`-d log output.                    |

## AI Disclaimer

Most of this project was built by Claude with human guidance and review. If you are uncomfortable using tooling built by AI coding agents, this project probably isn't for you. If you have those reservations, please do reach out if you're interested in a chat, I (Dan) share those reservations and spend quite a bit of time grappling with this as well. That said, code committed to this project is always carefully reviewed by a human, especially in areas that impact the project's [principles](./docs/principles.md).

I (Dan) will also do my best to write docs and comments mostly by hand so you don't need to wade through slop, however this is not true in the project's current state, most of the docs beyond this README and the [principles](./docs/principles.md) were also written by Claude. So please be patient while I get around to properly documenting things 🙏.

## Getting Started

### Requirements

- Apple Silicon Mac with about 60 GB of free memory and 37 GB of disk for the default model. Larger models are in [`model/README.md`](model/README.md).
- [Homebrew](https://brew.sh)
- [pnpm](https://pnpm.io/installation)
- [Docker Desktop](https://www.docker.com/products/docker-desktop/) (or your preferred docker engine for mac, but be aware that only Docker Desktop has been tested).

### Setup

1. Install the dependencies and download the default model. Model downloads are saved at `~/.cache/huggingface/hub/` by default.

   ```sh
   brew install llama.cpp jq
   pnpm install --filter '!ltd-agent'
   llama download -hf ggml-org/Qwen3.6-35B-A3B-GGUF:Q8_0 --no-mmproj
   ```

2. Create the API key and the agent's config directory.

   ```sh
   mkdir -p ~/.config/ltd ~/.claude-sandbox
   openssl rand -hex 32 > ~/.config/ltd/llama-api-key && chmod 600 ~/.config/ltd/llama-api-key
   ```

3. In Docker Desktop, under Settings, Resources, File sharing, share: this repo, any project directories that you'd like the agent to work in, `~/.claude-sandbox` and `~/.config/ltd`. Docker Desktop adds `/Users` and several other directories by default, choose your own adventure but it's probably a good idea to delete the defaults and only share exactly what you need.

### Run

1. From this repo, start the model:

   ```sh
   model/serve.sh
   ```

   and confirm it is running:

   ```sh
   curl -s localhost:9931/health  # returns {"status":"ok"}
   ```

2. In a second terminal, start the gateway and (forthcoming) egress proxy with docker compose:

   ```sh
   docker compose up
   ```

3. Start the agent from the project it should work in, where `<ltd>` is this repo's folder. This could take a few seconds to start the first time you run it because the launcher script builds the image. Subsequent runs will use the cached build.

   ```sh
   cd <project> && <ltd>/agent/sandbox.sh
   ```

The agent can only reach the gateway, so package installs and web requests fail inside it until the [egress proxy](docs/egress-control.md) exists.

Each directory's README covers its options, logs and checks.
