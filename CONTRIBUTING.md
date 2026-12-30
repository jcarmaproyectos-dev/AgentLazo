# Contributing to AgentLazo

Thanks for helping make multi-agent development more usable.

## Before opening a pull request
- Describe the problem and a small reproducible example. Prefer synthetic projects and redact local paths, credentials and chat content.
- Discuss larger changes in an issue before implementing them.
- Keep changes focused. Add tests for behavior, permissions, cancellation, path handling and failure states when relevant.
- Never run untrusted skill scripts or use live customer data in tests.
- Run the documented tests and build. Describe what you actually verified, including OS and mock versus real-provider testing.

## Development setup
Use Node.js 24+, npm and the locked dependencies. Work from the beta branch or exact release tag. Optional model runtimes and CLI providers have distinct setup instructions. Tests must work without real inference or authenticated providers unless explicitly marked and opted in.

## Code review
A reviewer should be able to understand the trust boundary and reproduce your test. Do not include generated model weights, secrets, app databases, personal logs or private repositories.

Contributions to AgentLazo are accepted under the ISC license; preserve third-party notices and do not submit material you lack permission to distribute.
