# Roadmap

The project advances through staged, verified previews. Dates and compatibility are not promises.

## 0.6 — Shared foundation (verified preview)
- [x] Versioned skill catalog and bundled text skills
- [x] Public GitHub preview pinned to commit
- [x] Managed workspace and explicit assignment
- [x] Local model parameter controls and safe Markdown
- [ ] Local pilot verified in subsequent 0.7

## 0.7 — Local tools and interoperability
- [x] Read-only workspace tool calls with structured arguments, budgets and cancellation
- [x] Selected, pinned skill reference access (fixture coverage)
- [ ] Native CLI-specific handoff and skill use (no global configuration; still pending)
- [x] Real local model evaluation on a synthetic file (Qwen3 read_file; one exact verified result)

## 0.8 — Agent coordination
- [x] Group chat, per-agent model profiles and individual activity
- [x] Shared group workspace, explicit @mentions and native per-turn confirmation
- [x] Resource guard, cached/unknown quota indicators and clear pending states
- [x] Safe CLI draft handoff from group (0.9, no provider send)
- [x] Direct individual Run/Stop request from room with same native approval and local-only status polling (0.10).
- [x] Explicit selected, assigned text-only skill references for local group turns (0.11; one real synthetic Qwen3 result).
- [x] Optional explicit CLI skill reference (0.12), local draft and separate native Run review verified; no provider send.
- [x] Explicit local read-only workspace tools for a single selected group recipient (0.13 real synthetic Qwen3 file read).
- [x] Per-profile local model and parameters, supported thinking values, explicit snapshot (0.14 real Qwen3 synthetic pilot).
- [x] Per-profile Codex/Agy catalog-bound requested reasoning (0.15 synthetic metadata, not actual external execution).
- [x] Opt-in parallel scheduling of two separate CLI worktrees (0.16 synthetic overlap, native consent verified).
- [x] Optional Obscura panel and pinned Windows archive preparation, mock fixture protocol (0.17, real launch disabled).
- [x] Windows Job Object process-tree host and JS wrapper verified against seven owned synthetic process tests (0.18, source-only).
- [ ] Verify official Obscura binary fixture and actual network controls before live agent browsing.
- [x] Same-turn local-first hybrid admission, one Ollama without file tools and one separately authorized explicit-model CLI (0.19 mocked overlap and independent STOP).
- [ ] Real hybrid parallel validation with resource measurements; no second local model.
- [ ] Broader live external provider validation beyond the two synthetic 0.20 pilots, Claude connection and richer quota integration.

## 0.20 - Guided source installation and connection
- [x] Document safe installer workflow for people and AI assistants (AGENTS.md).
- [x] Verify clean source setup, exact desktop launch and local tool discovery in a disposable Windows profile.
- [x] One actual authorized synthetic UI task each with Codex and Antigravity, exact responses and unchanged disposable Git fixture.
- [ ] Broader live provider compatibility, real mixed parallel execution and Claude adapter.
- [x] Local unsigned Windows x64 portable ZIP, complete extraction and explicit launcher verified.
- [ ] Windows installed NSIS package and macOS/Linux builds.

## 0.21 - Public beta
- [x] Always-visible Studio navigation, tested with long conversation lists at compact desktop sizes.
- [x] ISC source license approved.
- [ ] Native CI artifacts for Windows, macOS Intel/Apple Silicon and Linux; release notes report actual results.
- [ ] Broader native platform and provider trials on users’ machines.

## Public release gate
- [ ] Fresh-checkout build; cross-platform compatibility assessed separately
- [ ] Source, third-party notices, licensing and name review
- [ ] Threat model and security review
- [ ] Real examples, documented limitations and reproducible test results
- [ ] User approval to publish
