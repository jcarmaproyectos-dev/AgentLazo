<div align="center">

<img src="icon.svg" width="72" alt="AgentLazo logo" />

# AgentLazo

**Your AI agents. One workspace. Shared skills.**

[Español](README.es.md) · [Downloads](https://github.com/jcarmaproyectos-dev/AgentLazo/releases) · [Setup & usage](docs/setup.md) · [Install with an AI](AGENTS.md)

</div>

![AgentLazo Studio](docs/assets/studio-current.png)

![AgentLazo Studio — Fusión](docs/assets/studio-dark.png)

AgentLazo is an independent, local-first desktop workspace for combining coding assistants and local models, rather than copying instructions between separate chats.

- **Team:** address one agent or a group, organize serial or opt-in parallel tasks, inspect individual work and results.
- **Agents:** detect Codex and Antigravity CLIs, check sessions and quota with consent, choose verified model/reasoning options.
- **Local AI:** chat with existing Ollama models, attach files, configure parameters and use explicitly authorized, bounded read-only workspace tools.
- **Skills:** browse a shared catalog, review sources and permissions, install compatible instruction bundles from GitHub.
- **Workspaces:** organize projects, prepare Git worktrees and review changes. Worktree isolation is not a security sandbox.

## Download the beta

Choose an archive from [GitHub Releases](https://github.com/jcarmaproyectos-dev/AgentLazo/releases) for your operating system and CPU. Only published assets are available; an absent archive means its build is not ready.

| System | Package | Start |
| --- | --- | --- |
| Windows x64 | `AgentLazo-0.21.0-beta.1-win-x64.zip` | Extract all, open `AgentLazo.exe` |
| macOS Intel | `AgentLazo-0.21.0-beta.1-mac-x64.zip` | Extract `AgentLazo.app` |
| macOS Apple Silicon | `AgentLazo-0.21.0-beta.1-mac-arm64.zip` | Extract `AgentLazo.app` |
| Linux x64 | `AgentLazo-0.21.0-beta.1-linux-x64.tar.gz` | Extract all, run `./agentlazo` |

Windows/Linux beta binaries are unsigned; macOS packages are ad-hoc signed, without Developer ID or notarization. Do not disable SmartScreen, Gatekeeper or sandbox protections. If blocked, use the source install or wait for a signed release. Verify the SHA-256 from the release before extracting. No Node.js is needed for the packaged app. Git, AI CLIs and Ollama remain optional separate tools.

## Install from source

Use the beta tag/branch, not the legacy AgentBridge main branch. Install [Node.js 24+](https://nodejs.org/en/download) and npm; [Git](https://git-scm.com/downloads) is required for worktree features. Extract or clone into a dedicated parent directory.

```sh
node scripts/setup.cjs doctor
node scripts/setup.cjs install
node scripts/setup.cjs launch
```

On Windows you can alternatively use `Instalar_AgentLazo.cmd` and `Abrir_AgentLazo.cmd`. The launcher keeps a dedicated profile; it does not install agents, sign in, download models or send tasks automatically. See [the full bilingual guide](docs/setup.md).

## First steps

1. Open **Agentes** and check your local environment.
2. Connect only the engines you want. Sign in personally in the official CLI/browser; request a separate session/quota check.
3. In **IA local**, choose an installed Ollama model and start with a small synthetic prompt.
4. In **Equipo**, create profiles/rooms, choose recipients and review drafts before execution.
5. In **Skills**, browse the catalog and review provenance and permissions before installing.

**Beta limits:** Claude Code has an opt-in native CLI connection diagnostic; session status alone does not establish quota or execution readiness. Claude task execution and real Obscura browsing are disabled. Firebase account verification is Windows-only; Vercel/Figma/Google account integration is not active. Skills are instructions, not account permissions. Global MCP registration is unavailable. External provider access, costs and limits remain the provider's responsibility. Earlier Windows pilots verified separately authorized Codex/Agy synthetic tasks; they do not prove parallel live execution or another user's account. Native package and test evidence will be noted in the release.

## Contribute

Read [CONTRIBUTING.md](CONTRIBUTING.md), [SECURITY.md](SECURITY.md), and [AGENTS.md](AGENTS.md). Report bugs with OS, app version, steps, and redacted errors; do not attach credentials or private prompts. AgentLazo is independent of its integrated providers.

Source: [ISC License](LICENSE). Third-party libraries and artwork retain their own licenses (see `public/skill-icons-notice.txt` and packaged notices).
