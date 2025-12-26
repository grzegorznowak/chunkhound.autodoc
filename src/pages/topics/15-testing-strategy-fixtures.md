---
layout: ../../layouts/DocLayout.astro
title: "Testing Strategy & Fixtures"
description: "ChunkHound’s testing strategy emphasizes defense-in-depth: real-world fidelity, deterministic fixtures, and layered coverage (unit → integration → multi-hop/BFS → end-to-end) so..."
order: 15
sourcePath: "/workspaces/deep_docs/chunkhound-55e68f4-high/chunkhound_topic_15_testing-strategy-fixtures.md"
scope: "chunkhound"
referencesCount: 23
---

## Overview
ChunkHound’s testing strategy emphasizes defense-in-depth: real-world fidelity, deterministic fixtures, and layered coverage (unit → integration → multi-hop/BFS → end-to-end) so behavior is guarded at each layer before promotion [3]. The suite is designed to be CI-friendly, fast, and runnable offline without live APIs by relying on deterministic fake providers and controlled harnesses [3][4][9][10][11].

## Strategy and coverage model
- The contribution guide mandates smoke runs, real components over mocks, cross-platform runs, and CI-friendly suites [4].
- The coverage plan defines targets and focus areas: units ≥90% logic, integrations ≥80%, e2e on critical paths, and a full suite under five minutes, with runnable commands documented per layer [9].
- Progress notes call out recurring regression-catching patterns: deterministic prompts, `_create_provider` monkeypatching, and token budgets [8].

## Fixture contracts and fake providers
- Offline fake providers provide deterministic embeddings and scripted completions so CI stays fast yet interface-complete [10].
- `FakeLLMProvider` mimics structured JSON outputs, latency, usage tracking, and token estimation so synthesis, filtering, and failure branches can be exercised without real LLMs [11].
- `FakeEmbeddingProvider` produces hash-seeded unit-length vectors, reranking scores, and health checks for embedding hygiene [11].
- Tests register fake providers through `EmbeddingManager` (optionally defaulting them) and share them across services, mirroring production plumbing before controllers spin up [5].
- Unit/service suites monkeypatch `LLMManager._create_provider` for controlled fake outputs, keeping BFS/research wiring deterministic [15][22][23].
- Unit research guidance emphasizes that only LLM/embedding systems are faked, encourages the monkeypatch fixture pattern, and requires tests remain independent [21].

## End-to-end determinism for MCP and subprocess flows
- End-to-end suites rely on the `sitecustomize` hook to stub `CodexCLIProvider` and control `deep_research_impl` via `CH_TEST_PATCH_CODEX`/`CH_TEST_FORCE_SYNTHESIS`, keeping stdio-based tooling deterministic when spawning subprocesses [7][12].
- The same determinism safeguards appear in `chunkhound/mcp_server/stdio.py` [7].

## Key flows exercised by tests
- `TestMCPIntegration` covers the MCP server lifecycle by spinning up `create_services`, starting `RealtimeIndexingService`, and using `execute_tool` for semantic/regex search plus stats [17].
- The deterministic QA suite automates add/edit/delete lifecycles, retries semantic search, validates multi-language handling, and asserts concurrency responsiveness [19].
- Real-time functional tests stress the filesystem watcher/`RealtimeIndexingService`, normalizing events, filtering extensions, and confirming observer liveness under erratic inputs [20].
- Scoped deep research tests run DuckDB-backed services across repos and ensure `deep_research_impl`/`SearchService` respect `path_filter`, documenting the scoped-answer contract [15].
- Codex-provider integration stubs `_run_exec`, patches `deep_research_impl`, and exercises `execute_tool` to trace the `code_research` tool through synthesis paths and argument forwarding [14].
- Query expansion/question generation units keep LLM-driven behaviors deterministic, validating root-first expansions, budget scaling, and graceful fallbacks when fake providers return nothing [22][23].

## Directory isolation and the e2e harness
- `test_mcp_server_directory_isolation` creates separate `test_execution_dir`/`target_project` trees with uniquely marked files and points `.chunkhound.json` at a DuckDB database, establishing that the working directory must differ from the served project [18].
- The test indexes the target project via the real CLI (`uv run chunkhound index … --no-embeddings`), connects to the generated DuckDB using `create_database_with_dependencies`, and asserts indexed files/chunks exist before launching the MCP server [18].
- The harness manages `CHUNKHOUND_*` env vars, launches from `test_execution_dir`, and passes the target path, enforcing that server boots decoupled from indexed content [18].
- A `SubprocessJsonRpcClient` verifies JSON-RPC initialization and tool calls over the real stdio channel [18].
- Regex search asserts results return only relative paths from the indexed directory (never from `test_execution_dir`), defining the isolation contract [18].
- Semantic search variants reuse the scaffold but require live embedding providers registered with `EmbeddingManager`, then call `create_services` and `search_semantic` [18].
- Semantic assertions require project-relative paths and use Windows-safe cleanup helpers, documenting teardown expectations for reproducible fixtures [18].

## Schema and embedding plumbing coverage
- LanceDB schema tests verify: fixed-dimension schema appears only when an embedding provider supplies dimensions; variable-size schema remains for backward compatibility; migrations are idempotent for already-correct schemas and apply to legacy setups [13].
- These tests start with `pytest.importorskip("lancedb")`, indicating optional dependencies gate the suite [13].
- Embedding manager tests cover registration, defaulting, discovery, empty inputs, API-key errors, reranking requirements, and environment variable handling [16].

## Regression targets and operational constraints
- The coverage plan enumerates future suites: Phase 2 synthesis, Phase 3 BFS/multi-hop discovery, and Phase 4 code research e2e/error-handling, targeting regressions in synthesis, clustering, depth enforcement, and tooling error paths [9].
- Progress notes emphasize token budgeting, monkeypatch discipline, and pattern-driven fake responses as reliable regression levers [8].
- Fake providers ensure identical inputs yield identical vectors so divergences indicate vector logic regressions rather than data noise [11].
- Suites run without live APIs using deterministic fixtures and aim for fast feedback (units <1 s, integrations <5 s, e2e <30 s, full suite <10 min) [3][9].
- Mandatory smoke tests (`uv run pytest tests/test_smoke.py -v`) and a real-component emphasis (filesystems, embedding/search services) gate commits [4].
- Integration/e2e harnesses depend on `CH_TEST_PATCH_CODEX`/`CH_TEST_FORCE_SYNTHESIS` and `sitecustomize.py` to keep stdio-based MCP flows deterministic while exercising tool wiring [7][12].
- Fake providers expose telemetry and configurable responses so tests can simulate budgets, health probes, and failure hooks without touching production code [11].

## Agent guidance
- Align new research logic with the coverage roadmap (unit → integration → end-to-end) and meet coverage/performance thresholds before promotions [9].
- Extend deterministic fixtures via the fixture README and `fake_providers.py` (pattern dictionaries, embedding dims, error scenarios) without breaking the deterministic contract [10][11].
- Monkeypatch `LLMManager._create_provider` to inject tailored `FakeLLMProvider` instances for controlled expansions/synthesis while reusing documented fixtures that keep context, budgets, and fallback behavior deterministic [21][22][23].
- Run documented commands (`uv run pytest tests/ -k "research" -v`, `uv run pytest tests/integration/research/ -v`, `uv run pytest tests/test_code_research_e2e.py -v`, `uv run pytest tests/ --cov=chunkhound.services.research --cov-report=html`) mindful of the <10 minute CI ceiling [9].
- When reproducing/extending `test_mcp_server_*` flows, mirror directory/env setup, guard optional dependencies like `lancedb`, and rerun referenced modules when the environment permits (`pytest chunkhound/tests/test_mcp_server_directory_isolation.py`, `pytest chunkhound/tests/integration/test_lancedb_schema_optimization.py`, `pytest chunkhound/tests/test_embeddings.py`) [13][16][18].

## References

- [1] `chunkhound/.gitignored/code_mapper_sites/chunkhound/src/pages/topics/03-embedding-llm-managers.md` (1 chunks: L9-16)
- [2] `chunkhound/.gitignored/code_mapper_sites/chunkhound/src/pages/topics/07-mcp-server-cli-tooling.md` (1 chunks: L43-44)
- [3] `chunkhound/.gitignored/code_mapper_sites/chunkhound/src/pages/topics/09-testing-strategy-fixtures.md` (8 chunks: L9-10, L12-13, L12-16, +5 more)
- [4] `chunkhound/CONTRIBUTING.md` (2 chunks: L57-63, L62-77)
- [5] `chunkhound/chunkhound/embeddings.py` (1 chunks: L48-95)
- [6] `chunkhound/chunkhound/mcp_server/base.py` (1 chunks: L129-148)
- [7] `chunkhound/chunkhound/mcp_server/stdio.py` (1 chunks: L131-156)
- [8] `chunkhound/tests/PROGRESS_SUMMARY.md` (1 chunks: L77-97)
- [9] `chunkhound/tests/TEST_COVERAGE_PLAN.md` (4 chunks: L5-9, L125-148, L149-163, +1 more)
- [10] `chunkhound/tests/fixtures/README.md` (7 chunks: L1-4, L5-18, L17-34, +4 more)
- [11] `chunkhound/tests/fixtures/fake_providers.py` (4 chunks: L1-26, L16-39, L173-239, +1 more)
- [12] `chunkhound/tests/helpers/sitecustomize.py` (1 chunks: L40-79)
- [13] `chunkhound/tests/integration/test_lancedb_schema_optimization.py` (1 chunks: L102-102)
- [14] `chunkhound/tests/integration/test_mcp_code_research_codex_provider.py` (1 chunks: L37-54)
- [15] `chunkhound/tests/services/test_scoped_deep_research.py` (7 chunks: L9-24, L31-66, L53-86, +4 more)
- [16] `chunkhound/tests/test_embeddings.py` (1 chunks: L484-518)
- [17] `chunkhound/tests/test_mcp_integration.py` (16 chunks: L1-27, L75-110, L105-137, +13 more)
- [18] `chunkhound/tests/test_mcp_server_directory_isolation.py` (2 chunks: L551-575, L570-602)
- [19] `chunkhound/tests/test_qa_deterministic.py` (14 chunks: L1-30, L10-25, L86-114, +11 more)
- [20] `chunkhound/tests/test_realtime_functional.py` (1 chunks: L1-28)
- [21] `chunkhound/tests/unit/research/README.md` (4 chunks: L8-48, L49-72, L104-138, +1 more)
- [22] `chunkhound/tests/unit/research/test_query_expander.py` (5 chunks: L1-30, L31-61, L36-38, +2 more)
- [23] `chunkhound/tests/unit/research/test_question_generator.py` (2 chunks: L18-34, L26-68)
