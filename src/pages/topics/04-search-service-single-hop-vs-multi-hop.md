---
layout: ../../layouts/DocLayout.astro
title: "Search Service (Single-Hop vs Multi-Hop)"
description: "`SearchService` routes semantic, regex, and hybrid searches through shared components (`DatabaseProvider`, `ResultEnhancer`, `ContextRetriever`) so both single-hop and multi-hop..."
order: 4
sourcePath: "/workspaces/deep_docs/chunkhound-55e68f4-high/chunkhound_topic_04_search-service-single-hop-vs-multi-hop.md"
scope: "chunkhound"
referencesCount: 16
---

## Overview
- `SearchService` routes semantic, regex, and hybrid searches through shared components (`DatabaseProvider`, `ResultEnhancer`, `ContextRetriever`) so both single-hop and multi-hop responses include normalized symbols, previews, extensions, similarity, and pagination metadata before delivery [1][9][13].
- Strategy selection depends on embedding availability: the service instantiates `SingleHopStrategy` or `MultiHopStrategy` only when an `EmbeddingProvider` exists, while allowing fallbacks (for example, regex-only) without duplicating context wiring; it also enforces provider/model defaults and pagination thresholds before invoking a strategy [1][7][13].
- Results are normalized via `ResultEnhancer.combine_search_results`, merging semantic and regex rows into a consistent output contract where `has_more`, `next_offset`, and `total` remain consistent across providers and strategies [1][9][13].

## Service Orchestration & Normalization
- The service-level enhancement/pagination contract is applied uniformly so consumers page through both single- and multi-hop responses the same way (`has_more`, `next_offset`, `total`) [1][9][13].
- Embedding availability gates strategy instantiation; when embeddings are absent, the service defaults to non-embedding flows while preserving shared enhancement and pagination behavior [1][13].

## Single-Hop Strategy
- `SingleHopStrategy` embeds the query, calls `DatabaseProvider.search_semantic()` once, and relays the provider’s pagination blob; it is used when reranking is unavailable or when `force_strategy="single_hop"` is asserted, returning the backend’s similarity order without expansion [1][12][13].
- With no reranking, thresholds apply directly to backend `similarity` scores and pagination stays as the provider’s original `page`/`page_size`/`total`; this baseline underpins multi-hop expansion and provides the reference scoring later overwritten by reranking [1][12].

## Multi-Hop Strategy: Seed, Expansion, and Reranking
- Multi-hop begins with a single-hop seed limited to `min(page_size * 3, 100)`, reranks those results, then expands by calling `DatabaseProvider.find_similar_chunks(limit=20)` for each of the top five reranked candidates; candidates are deduplicated by `chunk_id` and scored with `EmbeddingProvider.rerank()` so only fresh, relevant chunks persist across rounds [1][11].
- Each rerank pass rebuilds the document list from chunk content, reranks with `top_k=len(documents)`, writes rerank scores into each chunk’s `score`, and resorts candidates so thresholds and pagination use the latest ordering; if reranking fails, scores fall back to original similarity so pagination remains deterministic [1][11].
- Expansion stops when any guard triggers: 5-second limit, 500 chunks considered, fewer than five high-scoring candidates remain, top-five scores drop by ≥0.15, or minimum top-five rerank score falls below 0.3 [1][11][14][15].
- Each round examines only the top five candidates (positive score) and requests 20 neighbors, skipping already-seen chunk IDs; when no new neighbors arrive (or deduplication catches up), the loop exits and aggregated chunks are reranked, filtered, and paginated before returning `offset`, `page_size`, `has_more`, `next_offset`, and `total` [1][11].

## Pagination, Filters, and Strategy Consistency
- Pagination metadata is normalized regardless of strategy; multi-hop may rewrite ordering, but it still emits the same pagination block so clients do not need strategy-specific paging logic [1][11].
- Multi-hop reranking respects `threshold` and `path_filter` from `search_semantic`, allowing pruning of distant neighbors and constraining context to the requested scope; these filters prevent expansions from crossing repository boundaries and mirror scoped behavior in context retrieval [3][6][11].

## Higher-Level Orchestrators
- `UnifiedSearch` and `DeepResearchService` use multi-hop as a foundation: they rerank chunks, extract symbols from reranked data, run regex queries over the top `MAX_SYMBOLS_TO_SEARCH` symbols, deduplicate by `chunk_id`, and merge regex hits only when semantic chunks have not already captured those chunks, preserving reranked ordering for semantic relevance [1][8][9].
- With query expansion enabled, LLM-expanded queries are prepended with the original query; each variant runs with `force_strategy="multi_hop"` (often via `asyncio.gather()`), then results are flattened into a single reranked view with deduplicated chunks [1][8][9].

## CLI/MCP Integration & Tooling Constraints
- The CLI and MCP tooling call `search_semantic_impl`, which validates embedding availability, enforces `page_size` bounds (1–100), sanitizes `offset`, and then calls `SearchService.search_semantic()`; `force_strategy` requests bypass MCP tooling and call the service directly while still using shared enhancements and pagination [1][4][7].
- `TOOL_REGISTRY` registers `search_semantic` alongside other MCP tools; `scripts/dev-setup.sh` and `scripts/mcp-server.sh` ensure `CHUNKHOUND_DB_PATH` is set and verbose diagnostics are forwarded to `chunkhound mcp`, keeping search configuration consistent across shells and servers [2].
- Silent stdio sessions are enforced unless explicitly overridden; progress events (`query_expand`, `search_semantic`, `node_start/node_complete`) flow through `TreeProgressDisplay`, which is used for multi-hop diagnostics because reranking occurs multiple times per hop and evidence comes from structured events rather than ad-hoc prints [2][5].

## Testing & Operational Surveillance
- `tests/test_multi_hop_semantic_search.py` verifies that reranking-enabled providers trigger multi-hop, reranking reorders outputs, and at least one result matches the query; `tests/test_dynamic_expansion_real.py` instruments rerank/neighbor calls to assert multiple rounds and guard-based termination (time, chunk cap, score drop, min score) [1][11][14][15].
- Provider detection tests verify CLI defaults when provider/model is omitted (for example, `ollama` + `nomic-embed-text`) and that explicit overrides (`provider="openai"`, `model="text-embedding-3-large"`) persist, keeping single-hop seeds and multi-hop calls aligned to the same embedding backend [6][16].
- Research fixtures validate query expansion, BFS context wiring, path scoping, and budgeting before repeated search calls; scoped tests ensure each hop honors `path_filter` so context retrieval does not escape the targeted subtree [3].

## Agent Responsibilities
- Use the shared pagination fields (`has_more`, `next_offset`) for paging; treat multi-hop as the default reranked path when reranking is available, and use `force_strategy="single_hop"` when deterministic provider-provided similarity ordering is desired [1][12][13].
- For research tasks, query expansion (optionally controlled by `QUERY_EXPANSION_ENABLED`/`NUM_LLM_EXPANDED_QUERIES`) prepends the original query, runs each variant via multi-hop, deduplicates chunks, and merges through `ResultEnhancer` into a single reranked payload with combined pagination [1][8][9].
- Monitor `TreeProgressDisplay` events during expansion, use rerank thresholds and path filters to constrain scope, and stop pagination loops when `has_more` becomes false; single- and multi-hop responses share the same consumption pattern due to uniform enhancements [1][5][11].

## Operational Constraints Summary
- Strategies are instantiated only when embeddings exist; otherwise the service defaults to regex-only flows, and `force_strategy` selects between single-hop and multi-hop while keeping the shared enhancement and pagination pipeline intact [1][13].
- Multi-hop expansion is bounded by time/chunk/score/quality guards to cap runtime and limit drift into irrelevant content [1][11][14][15].
- Rerank failures fall back to similarity scores so pagination remains deterministic even if reranking fails mid-flow [1][11].
- Regex results merged by higher-level services do not overwrite reranked chunks because deduplication favors semantic results, preserving multi-hop relevance ordering [1][8][9].

## References

- [1] `chunkhound/.gitignored/code_mapper_sites/chunkhound/src/pages/topics/05-search-service-multi-hop-strategies.md` (6 chunks: L9-13, L11-31, L32-33, +3 more)
- [2] `chunkhound/.gitignored/code_mapper_sites/chunkhound/src/pages/topics/07-mcp-server-cli-tooling.md` (1 chunks: L36-43)
- [3] `chunkhound/.gitignored/code_mapper_sites/chunkhound/src/pages/topics/09-testing-strategy-fixtures.md` (2 chunks: L32-36, L32-35)
- [4] `chunkhound/chunkhound/api/cli/commands/search.py` (3 chunks: L85-115, L116-144, L121-152)
- [5] `chunkhound/chunkhound/api/cli/utils/tree_progress.py` (3 chunks: L1-25, L16-24, L19-49)
- [6] `chunkhound/chunkhound/interfaces/database_provider.py` (1 chunks: L154-179)
- [7] `chunkhound/chunkhound/mcp_server/tools.py` (2 chunks: L351-389, L425-458)
- [8] `chunkhound/chunkhound/services/deep_research_service.py` (8 chunks: L23-44, L25-28, L841-880, +5 more)
- [9] `chunkhound/chunkhound/services/research/unified_search.py` (9 chunks: L1-46, L30-72, L47-69, +6 more)
- [10] `chunkhound/chunkhound/services/search/__init__.py` (3 chunks: L1-13, L3-6, L8-13)
- [11] `chunkhound/chunkhound/services/search/multi_hop_strategy.py` (22 chunks: L1-40, L31-66, L41-81, +19 more)
- [12] `chunkhound/chunkhound/services/search/single_hop_strategy.py` (3 chunks: L1-42, L22-52, L53-84)
- [13] `chunkhound/chunkhound/services/search_service.py` (11 chunks: L1-23, L3-16, L19-62, +8 more)
- [14] `chunkhound/tests/test_dynamic_expansion_real.py` (24 chunks: L1-31, L157-187, L178-205, +21 more)
- [15] `chunkhound/tests/test_multi_hop_semantic_search.py` (6 chunks: L1-18, L150-186, L161-184, +3 more)
- [16] `chunkhound/tests/test_semantic_provider_detection.py` (3 chunks: L39-62, L50-59, L74-98)
