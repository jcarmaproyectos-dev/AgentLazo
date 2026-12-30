# Architecture and trust boundaries

AgentLazo uses an Electron desktop shell, a React renderer and a Node.js main process. SQLite stores app-local state.

```mermaid
flowchart LR
  UI[Workspace and chat UI] --> Main[Validated IPC / main process]
  Main --> Catalog[Versioned skills catalog]
  Catalog --> Space[Managed workspace]
  Main --> Local[Ollama on loopback]
  Main -. optional adapters .-> CLI[Codex / Antigravity CLI]
  Main -. optional bounded read tools .-> Space
```

## Current preview
- The renderer requests actions through narrow IPC routes; it does not choose arbitrary roots or network origins.
- Skills are immutable versioned documentation. A preview is not an installation or a grant of permissions.
- Managed assignments preserve pinned versions and report integrity changes.
- Local inference, CLI execution and external network imports are separate trust boundaries.
- Imported documentation is untrusted reference content. It must not be elevated to system instructions or treated as an authorization.
- No automatic scripts or global agent skill installations. The source preview also leaves existing global MCP setup untouched.

## Execution and first use
The coordinator mediates explicit agent requests. Bounded local read-only tools for a single authorized recipient have checked schema, scoped workspace, operation budgets, cancellation and receipts. These do not grant shell or write access. CLI execution and Git checkpoint review have separate native approval and quota guards. An agent's suggested action is not approval. Installation does not start either engine; local metadata detection and external session/quota checks are separate.

Provider access, quotas and data policies are provider-specific; no provider credentials should be committed to this repository. Local-first describes design intent, not a guarantee that optional external services never communicate.
