# Project Principles

## Privacy and Transparency

1. Tools in this project must not send data or telemetry to any third party without explicitly naming the purpose in documentation.
2. The project must log where each component is sending data so users can inspect logs and understand what information was read and transmitted.

## Agent Isolation

1. The coding agent must run in isolated sandbox with restricted permissions and limited access to the host filesystem.
2. The agent sandbox must only have read or write access to the project directory on the host system where it was launched.
3. The agent sandbox must only have write access to files in the project directory that (a) can be audited via git and (b) cannot alter the agent's permissions.

## Security

1. Something about dependency update lifecycle

## Developer Experience and Workflow

1. An engineer should be able to use this set of tools to complete real work by following simple directions and should not require knowledge of running an LLM, configuring coding agents, or other concepts implemented in the repo.
2. The project should provide a stock configuration that will work on a machine with 48 GB of VRAM, even if this is a less capable model and slightly compromised developer experience. An engineer should be able to try out this project on a "normal" engineering laptop from the past few years so they can try out on-device agentic coding before buying an expensive computer for more capable models.
3. Coding agents should not commit changes directly, open PRs, or write PR descriptions. These are tasks for an engineer supervising an agent, and prior to committing is the most natural time for the supervising engineer to review. This may be slightly controversial, and there is a reasonable argument to be made that this step could be shifted into PR reviews, however most teams have engineers assign their PRs to a coworker to review, and in many cases these assignments are automated. We should all expect our coworkers to have reviewed their own work before assigning a PR, and this is even more important if a coding agent made the changes.
