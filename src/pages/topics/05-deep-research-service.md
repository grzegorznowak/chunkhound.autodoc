---
layout: ../../layouts/DocLayout.astro
title: "Deep Research Service"
description: "The `DeepResearchService` is the orchestration layer that turns an agent query into the “research” product by framing the work as a breadth-first exploration tree, enforcing tok..."
order: 5
sourcePath: "/workspaces/deep_docs/chunkhound-55e68f4-high/chunkhound_topic_05_deep-research-service.md"
scope: "chunkhound"
referencesCount: 12
---

## Overview

The `DeepResearchService` is the orchestration layer that turns an agent query into the “research” product by framing the work as a breadth-first exploration tree, enforcing token-aware budgets, synthesizing citations, and filtering follow-up questions so every step is traceable back to the repository’s chunks and the documented pipeline [4][8].

## Architecture & Responsibilities

- **ResearchContext / BFSNode profile:** Each user query becomes a BFS node with a `ResearchContext` holding ancestor chains, chunk state, file budgets, and traversal metadata. Nodes share a global register for `files_fully_read`, `chunk_ranges`, and snippets so duplicates are detected; depth is capped (`MAX_DEPTH=1`) to preserve breadth [4][7][8].
- **Unified search + deduplication pipeline:** `_unified_search` expands the initial prompt via LLM-driven query expansion (`NUM_LLM_EXPANDED_QUERIES`, `QUERY_EXPANSION_TOKENS`), runs semantic search, inspects symbols, and deduplicates chunk hits before `_read_files_with_budget` consumes the budget. Shared helpers compute expanded ranges and compare against the global registry so nodes only pay for genuinely new information [4][7].
- **Budget Calculator:** All budgets (file content, LLM input, internal/external answers, follow-up generation) derive from `BudgetCalculator` constants defined in `models.py`, centralizing tuning for repository size, depth, or synthesized output [6][8].
- **Question generation:** `QuestionGenerator` uses the existing gist (tree of explored files) plus the BFS node’s `chunks` and `file_contents`, enforces `max_input_tokens` per depth, caps outputs (`FOLLOWUP_OUTPUT_TOKENS_MIN/MAX`), limits follow-ups (`MAX_FOLLOWUP_QUESTIONS`), and filters/merges through additional LLM passes before spawning deeper BFS nodes [5][8][9].

## Budgeting & Resource Flow

- **Adaptive budgets per node:** Repository size (loc bracket) feeds `BudgetCalculator` to yield synthesis budgets (30k–150k input, 30k reasoning output + overhead), distributed across file reading, prompts, follow-ups, and final answers. BFS depth further tweaks budget slices so shallower nodes are economical while deeper ones can consume more tokens [4][6][8].
- **Token-aware file reading:** `_read_files_with_budget` obeys the `file_content_tokens` cap, expands chunk boundaries along function/class edges, truncates when budgets deplete, and errors if nothing can be read despite chunk hits—preventing runaway LLM input sizes before synthesis begins [4].
- **Budget visibility downstream:** Node budgets propagate into `_generate_follow_up_questions` and later into `_manage_token_budget_for_synthesis` and `_cluster_sources_for_synthesis`, so the follow-up LLM and synthesis engine honor the same limits and can log warnings when budgets cause data loss [4][8][10].

## BFS Exploration & Deduplication

- **Globals & termination:** `_update_global_explored_data` maintains a cross-node view of files/chunks, `_is_chunk_duplicate` rejects repeated reads, and exploration gists (used by synthesis and question generation) help detect when a branch yields no novel data—such nodes stop spawning children and are marked as leaves [4][7].
- **Bounded breadth:** `MAX_DEPTH=1`, `MAX_FOLLOWUP_QUESTIONS=3`, and follow-up budgets keep the BFS tree shallow. When follow-up traffic spikes, `QuestionGenerator.synthesize_questions` merges queries so the frontier doesn’t explode; unit tests exercise depth-based budgets, gist propagation, and filtering behavior [2][12].

## Question Generation & Filtering

- **LLM budgeting enforcement:** Each follow-up request requires `max_input_tokens`, rejects empty contexts, and scales token allowances between `FOLLOWUP_OUTPUT_TOKENS_MIN/MAX` depending on depth—so the question stage never launches without budget or content [2][12].
- **Gist-aware prompts:** The exploration gist (a serialized tree of explored files) is threaded through prompts so follow-ups target unexplored code, avoid redundant reads, and align follow-up intent with the documented structure produced by the Markdown mapper [1][4][9].
- **Filtering & merging:** Short/yes-no questions are filtered out; the LLM merges remaining prompts into richer ones when BFS nodes exceed thresholds. Provider output failures degrade gracefully by reverting to top-ranked nodes [2][9].
- **Relevance selection:** `filter_relevant_followups` parses indexes from LLM responses (space/comma separated), filters invalid inputs, and falls back to the allowed maximum to keep the frontier within budget even when the provider misbehaves. Sequential node IDs (via `_get_next_node_id`/`set_node_counter`) keep nodes unique across retries [2].
- **Markdown mapping support:** The Markdown concept mapper normalizes headings, code blocks, lists, imports, tables, and more, providing stable semantic labels used in prompts so nodes can reference documentation reliably even when raw structure varies [1].

## Synthesis & Citation Pipeline

- **Chunk selection:** `_manage_token_budget_for_synthesis` sorts chunks by semantic score, creates representative file documents (adhering to `MAX_CHUNKS_PER_FILE_REPR` and `MAX_TOKENS_PER_FILE_REPR`), and greedily fills the synthesis budget—sometimes truncating or snapping to snippets when budgets are tight [4][8][10].
- **Single-pass vs. map-reduce:** If clustering yields one group, `_single_pass_synthesis` runs; otherwise `_map_synthesis_on_cluster` processes each `ClusteringService` bucket (observing provider concurrency limits) and `_reduce_synthesis` remaps local `[N]` citations to the global reference map before composing the final answer with the sources footer [4][10].
- **Citation & quality guards:** Before returning, output quality is validated (no placeholders/low citations), citation sequences are checked (`_validate_citations`/`_validate_citation_references`), and a deterministic footer is built so every insight links to a concrete file reference [4].
- **Footer & sources:** Citations are alphabetized and reused in prompts, the footer, and the reduce step; the footer includes chunk metadata so downstream readers can trace claims back to file snippets [4].

## Operational Constraints & Testing

- **Budget controls:** Every stage (follow-up, synthesis, chunk reading) is preconditioned on explicit budgets; empty contexts are rejected; follow-up outputs are capped (`MAX_FOLLOWUP_QUESTIONS`); depth-based caps keep LLM spend controlled and BFS state manageable [2][4][12].
- **Graceful degradation:** Each LLM call has fallbacks—empty returns, filtering that reverts to original nodes, or warnings instead of crashes—so a single provider hiccup cannot corrupt BFS state [2][4][12].
- **Tests & coverage:** `tests/TEST_COVERAGE_PLAN.md` flags the need for coverage around query expansion, question generation, gist tracking, budgets, and synthesis/follow-up filtering. `tests/unit/research/test_question_generator.py` exercises BFS explore/merge/filter logic via fake LLMs for follow-up, synthesis, and filtering phases, including sequential node IDs and relevance index parsing [11][12].

## References

- [1] `chunkhound/.gitignored/code_mapper_sites/chunkhound/src/pages/topics/06-deep-research-service.md` (8 chunks: L9-13, L11-24, L25-26, +5 more)
- [2] `chunkhound/.gitignored/code_mapper_sites/chunkhound/src/pages/topics/09-testing-strategy-fixtures.md` (2 chunks: L32-35, L32-36)
- [3] `chunkhound/chunkhound/parsers/mappings/markdown.py` (3 chunks: L586-614, L597-619, L603-624)
- [4] `chunkhound/chunkhound/services/deep_research_service.py` (63 chunks: L1-21, L3-24, L23-44, +60 more)
- [5] `chunkhound/chunkhound/services/prompts/followup_generation.py` (1 chunks: L1-9)
- [6] `chunkhound/chunkhound/services/research/budget_calculator.py` (6 chunks: L1-29, L89-118, L93-110, +3 more)
- [7] `chunkhound/chunkhound/services/research/context_manager.py` (2 chunks: L1-28, L52-86)
- [8] `chunkhound/chunkhound/services/research/models.py` (2 chunks: L87-107, L130-173)
- [9] `chunkhound/chunkhound/services/research/question_generator.py` (13 chunks: L1-26, L27-52, L33-80, +10 more)
- [10] `chunkhound/chunkhound/services/research/synthesis_engine.py` (15 chunks: L1-24, L25-48, L39-60, +12 more)
- [11] `chunkhound/tests/TEST_COVERAGE_PLAN.md` (1 chunks: L33-49)
- [12] `chunkhound/tests/unit/research/test_question_generator.py` (6 chunks: L1-17, L59-86, L63-102, +3 more)
