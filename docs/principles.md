# Project Principles

"Must" is a hard rule and "should" is a goal we may trade off. These describe what the project is aiming for, and known gaps are tracked in the [backlog](./backlog.md).

## Privacy and Transparency

1. Prompts, code and model output must stay on the machine. The model runs locally, and no tool in this project may fall back to a hosted LLM.
2. Tools in this project must not send any other data or telemetry to a third party without explicitly naming the purpose in documentation.
3. The project must be able to log where each component is sending data, so users can inspect logs and understand what was read and transmitted. Model traffic can be logged in full, and web traffic by host and volume.
4. Logging must be on by default, and users must be able to choose what is logged, including turning it off. Logs must stay on the machine.

## Security and Agent Isolation

1. Assume the agent can be manipulated by anything it reads. We also defend against web pages reaching local services, but not against software already running on the Mac.
2. The coding agent must run in an isolated sandbox with restricted permissions.
3. The agent sandbox must only have read or write access to the project directory on the host system where it was launched.
4. The agent sandbox must only be able to reach the model gateway and, through the egress proxy, an allowlist of hosts.
5. Anything the agent writes that can alter its permissions, or that the host will run, must be visible in review before it takes effect. This includes generated and gitignored files.
6. Boundaries must be enforced outside the agent. Its settings can add protection, but no boundary may depend on them.
7. The agent should be able to do whatever it wants inside the sandbox without approval. We trust the boundary rather than approving every tool call.
8. Each component must have only the access it needs, and this project must not give the agent credentials.
9. Services this project runs must not accept requests from outside the machine or from web pages.
10. Dependencies should be few, come from the original source, and be locked where practical. New versions should wait a few days after release and be reviewed by an engineer before we adopt them, except base images, which should pick up security fixes automatically.

## Developer Experience and Workflow

1. An engineer should be able to use this set of tools to complete real work by following simple directions and should not require knowledge of running an LLM, configuring coding agents, or other concepts implemented in the repo.
2. The project should provide a stock configuration that will work on a Mac with 48 GB of memory, even if this is a less capable model and slightly compromised developer experience. An engineer should be able to try out this project on a "normal" engineering laptop from the past few years so they can try out on-device agentic coding before buying an expensive computer for more capable models.
3. Coding agents must not commit changes or open PRs, and should not write PR descriptions. These are tasks for an engineer supervising an agent, and prior to committing is the most natural time for the supervising engineer to review. This may be slightly controversial, and there is a reasonable argument to be made that this step could be shifted into PR reviews, however most teams have engineers assign their PRs to a coworker to review, and in many cases these assignments are automated. We should all expect our coworkers to have reviewed their own work before assigning a PR, and this is even more important if a coding agent made the changes.
