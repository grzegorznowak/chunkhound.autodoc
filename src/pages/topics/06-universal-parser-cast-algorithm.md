---
layout: ../../layouts/DocLayout.astro
title: "Universal Parser & cAST Algorithm"
description: "The universal parser implements CAST’s language-agnostic goal by translating per-language mapping hints (names, node types, `prevent_merge_across_concepts`, etc.) into universal..."
order: 6
sourcePath: "/workspaces/deep_docs/chunkhound-55e68f4-high/chunkhound_topic_06_universal-parser-cast-algorithm.md"
scope: "chunkhound"
referencesCount: 10
---

## Overview
The universal parser implements CAST’s language-agnostic goal by translating per-language mapping hints (names, node types, `prevent_merge_across_concepts`, etc.) into universal concepts so AST-driven chunking stays compliant with language-specific boundaries even when the rest of the pipeline treats content uniformly [1]. Its `parse_content` path normalizes the source, invokes Tree-sitter (or falls back to text/pdf chunking when no parser is available), decorates each chunk with metadata via `ConceptExtractor`, runs deduplication, executes the cAST split/merge loop, and materializes production `Chunk` instances tagged with byte offsets, language identifiers, and diagnostics for downstream consumers [2].

## Responsibilities and Key Types
- `ParserFactory`, backed by `Language` enums and file identifiers (`FileId`), orchestrates parser instantiation, providing language-aware engines (Tree-sitter, YAML overrides, etc.) that emit chunk objects with precise `start_line`, `end_line`, `symbol`, and `code`; tests verify those spans match the original slices to preserve recall and precision [9][10].
- `MappingAdapter` bridges legacy mappings to universal concepts, so new languages or heuristics only need to set hints (like `chunk_type_hint`) and the parser automatically applies CAST guards such as `prevent_merge` to keep semantic units intact [1][2].
- Chunk objects carry metadata for deduplication (`start_line`, `end_line`, `code`, `symbol`), concept hints, and scoring; these feed deduplication, merging, and downstream services, so responsibilities—from concept metadata to semantics—remain anchored in deterministic AST boundaries [6][10].
- Chunk types include TABLE/ARRAY/COMMENT overrides before falling back to FUNCTION/CLASS/METHOD/ENUM/INTERFACE/TRAIT/NAMESPACE categories, ensuring concept-level metadata drives how chunks are grouped and merged [2].
- CAST knobs such as `CASTConfig` (budgets for min/max chunk size, merge thresholds, greedy merges, safe token limits) and `ChunkMetrics` (non-whitespace characters plus token estimates) let every split or merge validate whether the new chunk stays within character/token ceilings, keeping density measures aligned with syntactic volume rather than raw line counts [2].

## Core Chunking Pipeline
- After deduplication removes redundant blocks, chunks are grouped by `UniversalConcept` and routed to specialized handlers: `_chunk_definitions` aims to keep definitions whole, `_chunk_blocks` aggressively merges siblings with revalidation, `_chunk_comments` merges only adjacent comment chunks, and `_chunk_generic` defaults to block merging when no richer semantics apply [2].
- `_validate_and_split_chunk` enforces budgets using `ChunkMetrics`, invoking `_recursive_split_chunk` (AST-aware splits), line-based fallbacks, or emergency splits for minified/large code; Makefile rules are handled by `_split_makefile_rule` to respect target/recipe boundaries [2].
- `_greedy_merge_pass` stitches neighbors while honoring metadata (concept compatibility, `prevent_merge_across_concepts`, semantic mismatches) and budgets; merges prefer attributes from the more specific chunk and record metadata histories for diagnostics so downstream systems can trace why merges happened [2].

## Split-Merge Mechanics and Validation
- Every split candidate rechecks budgets by measuring non-whitespace characters and token estimates, mirroring CAST’s research emphasis on density instead of line counts, which keeps the parser faithful to syntactic integrity while packing chunks up to—but not beyond—configured thresholds [2][8].
- Greedy merges respect concept-level hints; blocks guarded by `prevent_merge` stay separate while compatible definitions are combined if budgets allow, reducing recall-impacting fragmentation without sacrificing precision [2][6].
- When AST parsing isn’t available (plain text, PDFs), `_parse_text_content` chunked by non-empty paragraphs still emits the same CAST stats and diagnostics, so downstream monitoring sees consistent behavior regardless of engine availability [2].

## Deduplication and Chunk Stability
- Deduplication sorts high-specificity definitions (score 4) by start line, preserves them, accumulates other non-“BLOCK” chunks, and only retains a BLOCK chunk when its normalized content is not strictly contained in any overlapping definition—eliminating redundant coverage without losing definition recall [6].
- Helpers such as `_get_chunk_content`, `_get_start_line`, and `_find_overlapping_chunks` operate on normalized text and AST-aligned spans, ensuring deduplication decisions respect exact boundaries so precision-focused components don’t misinterpret overlaps as missing content [6].
- Stability tests trigger large-array structures across languages (YAML, Python, JavaScript, TypeScript, Zig) to confirm chunk lists exist, ranges remain valid, and no chunks are skipped even for extremely wide AST nodes, proving the parser stays precise under stress [9].
- YAML parity tests run against fixtures (e.g., `basic_services.yaml`) with both default and Tree-sitter YAML engines, reaffirming that chunk boundaries match the source text and alternate parsing backends behave consistently [10].

## Operational Consumers and Constraints
- `DeepResearchService` consumes CAST chunks, expands their boundaries to full functions/classes when metadata (`kind`, `symbol`, language) indicates complete units, enforces per-file budgets, and reports how many chunks were new versus duplicates; it also halts graph expansion when no new info arrives, tying CAST chunking directly to recall-aware BFS research flows [3].
- Both `DeepResearchService` and `FileReader` fall back to `expand_to_natural_boundaries` when files exceed budgets: they respect smart boundary flags, brace/indentation heuristics, and fail fast if file contents are unavailable, preserving chunk context without naive truncation [3][4].
- `ChunkMetrics`’ token estimates and greedy merge controls regulate how `DeepResearchService` and `SynthesisEngine` prioritize content, so budgeted chunk sets from the parser align with synthesis token caps, letting the synthesizer build precise snippets while keeping citations/footers consistent [5].
- `SynthesisEngine` reuses chunk-level start/end metadata when resources are tight: it scores files by token density, then composes snippets from the top five chunks per file (prefixed with “# Lines ...”) before filtering to budgeted files, ensuring the final content stays within synthesis limits and matches original source locations [5].

## Testing and Research Grounding
- The CAST research paper informs key design choices: prioritize syntactic integrity, measure chunk size via non-whitespace characters, remain language invariant, and ensure chunk concatenations match original line sequences so chunks are drop-in replacements for line-based splits—principles mirrored by `ChunkMetrics`, greedy merges, and the recursive split-merge loop [8].
- CAST’s proposed recursive split-then-merge with AST traversal and density metrics is implemented directly through the parser’s splitting helpers and greedy merge passes, ensuring theoretical goals translate into practical, measurable behavior [8].
- Regression tests for large array literals confirm the parser never emits invalid spans, safeguarding recall across languages by treating AST boundaries as authoritative and preventing malformed chunks from corrupting downstream precision-sensitive flows [9].

## Monitoring and Diagnostics
- The parser exposes cumulative stats (files parsed, chunks emitted, CAST knobs in effect) so downstream services can audit budget changes or greedy merge toggles between runs, providing visibility into how configuration tweaks affect chunk density and stability [2].
- Metadata preserved during greedy merges and deduplication (e.g., merge history, concept compatibility flags) supports diagnostics, letting operators trace why merges or drops occurred and adjust knobs when recall/precision trade-offs shift [2][6].

## References

- [1] `chunkhound/.gitignored/code_mapper_sites/chunkhound/src/pages/topics/04-universal-parser-language-mappings.md` (9 chunks: L9-10, L12-13, L14-21, +6 more)
- [2] `chunkhound/chunkhound/parsers/universal_parser.py` (67 chunks: L1-21, L17-41, L22-43, +64 more)
- [3] `chunkhound/chunkhound/services/deep_research_service.py` (11 chunks: L1-21, L3-24, L1199-1220, +8 more)
- [4] `chunkhound/chunkhound/services/research/file_reader.py` (16 chunks: L1-25, L26-51, L40-75, +13 more)
- [5] `chunkhound/chunkhound/services/research/synthesis_engine.py` (1 chunks: L242-267)
- [6] `chunkhound/chunkhound/utils/chunk_deduplication.py` (1 chunks: L108-145)
- [7] `chunkhound/tests/fixtures/cast_research_paper.pdf` (5 chunks: L1-124, L125-233, L234-467, +2 more)
- [8] `chunkhound/tests/fixtures/cast_research_paper_content.md` (8 chunks: L3-62, L205-256, L257-307, +5 more)
- [9] `chunkhound/tests/test_parsers.py` (2 chunks: L245-265, L256-284)
- [10] `chunkhound/tests/unit/test_yaml_parser_parity.py` (1 chunks: L92-122)
