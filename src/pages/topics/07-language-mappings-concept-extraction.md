---
layout: ../../layouts/DocLayout.astro
title: "Language Mappings & Concept Extraction"
description: "The universal parser combines a `TreeSitterEngine`, `LanguageMapping` implementations, and CAST split/merge controls to normalize text/PDF inputs into AST-driven `UniversalChunk..."
order: 7
sourcePath: "/workspaces/deep_docs/chunkhound-55e68f4-high/chunkhound_topic_07_language-mappings-concept-extraction.md"
scope: "chunkhound"
referencesCount: 15
---

## Overview
- The universal parser combines a `TreeSitterEngine`, `LanguageMapping` implementations, and CAST split/merge controls to normalize text/PDF inputs into AST-driven `UniversalChunk`s with consistent diagnostics, telemetry, and metadata (concept type, language, node type, hint flags), ensuring parity across supported languages for downstream services [1][13].
- End-to-end parsing follows: input → engine/fallback → `ConceptExtractor` → dedupe → CAST → chunk conversion; normalization and paper fallbacks feed Tree-sitter (when available), the extractor emits metadata-rich chunks, duplicates are removed, CAST applies size/semantic rules, and metadata drives final chunk typing before `Chunk`s are returned with diagnostics and statistics [1][13].

## Key Responsibilities & Types
- `UniversalConcept` is the canonical enum for definitions, blocks, comments, imports, and structure nodes, so every mapping reports against one schema and downstream services avoid per-language forks [2][4][13].
- Mapping authors either implement `LanguageMapping` directly (Python, Dart, Markdown, etc.) or wrap legacy `BaseMapping`s via `MappingAdapter`; both must provide concept-specific queries, names, content, and metadata so `ConceptExtractor` can build normalized `UniversalChunk`s [2][3][4].
- `MappingAdapter` translates concepts like DEFINITION, BLOCK, and COMMENT into legacy hooks (`get_function_query`, `get_class_query`, etc.), tagging each emitted chunk with metadata such as `concept`, `language`, `adapter_used`, and optional semantic cues (`parameters`, `node_type`) so CAST can honor hints like `prevent_merge_across_concepts` for older mappings [3].

## Domain Knowledge per Language
- Each language mapping encodes symbols, metadata, and filtering rules that drive cross-language parity:
  - **Python**: docstrings, import modules, async flags, decorators, parameter/type hint data, generator status, and `chunk_type_hint`s (e.g., ARRAY/OBJECT for assignments) [11].
  - **Dart**: concept `kind`, async/dependency flags, inheritance/mixin/extends lists, comment classification, import module names, and block context (`if_consequence`, `try_block`, etc.) [7].
  - **Markdown**: heading levels, code fence languages, list types, link URLs/labels, while preserving original text and capture names for downstream regex/search workflows [9].
  - **C++, PHP, Haskell, JS-family**: `kind`, visibility, static flags, return types, constructors/destructors, namespace semantics, and chunk hints from shared mixins (e.g., `JSFamilyExtraction`) to keep extraction shape consistent across similar grammars [5][6][8][10].

## ConceptExtractor & Metadata Flow
- `ConceptExtractor` compiles per-concept queries once, runs them against the AST via `QueryCursor`, normalizes captures (`normalize_content` discards whitespace-only results), deduplicates identical/subsumed matches, and stamps each `UniversalChunk` with start/end lines, node type, concept, capture names, symbol, and mapping-provided metadata [2][13].
- Metadata flows through adapters into CAST and chunk conversion, carrying hints such as `kind`, `chunk_type_hint`, `prevent_merge_across_concepts`, `parameters`, `comment_type`, and `is_docstring`, guiding split/merge decisions and final chunk typing uniformly across languages [2][3][11][13].

## CAST & Operational Constraints
- CAST enforces budgets from `CASTConfig` (max/min chunk size, greedy merge toggles, safe token limits) via `_chunk_definitions`, `_chunk_blocks`, `_chunk_comments`, and `_chunk_generic`; it splits violating chunks with `_validate_and_split_chunk` using `ChunkMetrics`/token estimates, and replays `_greedy_merge_pass` only where metadata allows, so incompatible concepts never fuse [1][13].
- Deduplication before CAST prevents redundant concept matches from flooding the merge loop, while metadata (`kind`, `node_type`, `chunk_type_hint`) prevents noise (e.g., block or comment chunks) from contributing tertiary symbols in research services [1][3][13][14][15].
- Text/PDF inputs skip Tree-sitter but still follow a similar normalization and chunk tagging path so downstream services receive uniform metadata without an AST [1][13].

## Search & Research Integration
- `deep_research_service` and `unified_search` rely on metadata-rich chunks to surface symbols: they use `symbol` for primary names, metadata for parameter identifiers, and `kind` for tertiary signals, skipping chunk types marked as `block`, `comment`, or `unknown` to reduce noise [14][15].
- Symbol expansion drives concurrent regex searches with escaped boundaries; chunk IDs are deduplicated afterward so the metadata-driven flow aligns with other search stages [14][15].
- Metadata is the persistent cross-language contract: missing or inaccurate fields degrade symbol coverage, boundary expansion, and chunk classification, so mappings must supply precise domain knowledge per concept [14][15].

## Parser Factory & Language Coverage
- `ParserFactory` maps each `Language` enum to `LanguageConfig` entries (Tree-sitter module, mapping class, availability, canonical name), ensuring supported languages (21 plus text/PDF) run through the same universal parser/CAST pipeline with consistent telemetry [12].
- Shared mixins (e.g., `JSFamilyExtraction`) and per-language metadata keep extraction logic aligned across related grammars, so downstream tooling can expect consistent metadata shapes for JS/TS/JSX/TSX despite syntactic differences [5].

## Operational Flow Summary
- Ingestion: text/PDF or Tree-sitter AST [1][13].
- Extraction: `ConceptExtractor` runs per `UniversalConcept`; mappings return names/content/metadata; captures are normalized, empty chunks filtered, and results deduplicated [2][13].
- CAST: size/semantic splitting and merging guided by metadata hints, with mapping-provided chunk typing conversions preserving cross-language parity [1][13].
- Research: metadata-rich chunks supply symbol/parameter/kind hints that power symbol extraction, regex search, and ranking without re-parsing languages [14][15].

## Agent-facing Guidelines
1. **Mapping authors** encode domain knowledge (queries, capture names, metadata hints like decorators, `kind`, comment types, `chunk_type_hint`, etc.); implement `LanguageMapping` directly or use `BaseMapping` plus `MappingAdapter` [3][7][9][11].
2. **ConceptExtractor** compiles queries, normalizes captures, filters empty chunks, and emits metadata-rich `UniversalChunk`s keyed by `UniversalConcept`, enabling deterministic CAST behavior [2].
3. **MappingAdapter** preserves legacy mappings by translating concepts into old hooks and tagging chunks so `prevent_merge_across_concepts` and other CAST hints remain effective [3].
4. **UniversalParser** handles normalization, AST parsing, deduplication, CAST enforcement, and chunk conversion, using metadata to stabilize chunk types across languages before handoff to search/research services [1][13].
5. **ParserFactory** wires each language’s mapping/engine through the universal parser so metadata-driven behavior remains consistent across grammar differences [12].

## References

- [1] `chunkhound/.gitignored/code_mapper_sites/chunkhound/src/pages/topics/04-universal-parser-language-mappings.md` (10 chunks: L9-10, L12-13, L14-21, +7 more)
- [2] `chunkhound/chunkhound/parsers/concept_extractor.py` (9 chunks: L1-34, L17-40, L35-69, +6 more)
- [3] `chunkhound/chunkhound/parsers/mapping_adapter.py` (15 chunks: L1-21, L8-14, L17-43, +12 more)
- [4] `chunkhound/chunkhound/parsers/mappings/__init__.py` (4 chunks: L1-36, L7-38, L37-73, +1 more)
- [5] `chunkhound/chunkhound/parsers/mappings/_shared/js_family_extraction.py` (2 chunks: L47-93, L56-93)
- [6] `chunkhound/chunkhound/parsers/mappings/cpp.py` (1 chunks: L699-725)
- [7] `chunkhound/chunkhound/parsers/mappings/dart.py` (2 chunks: L32-63, L382-413)
- [8] `chunkhound/chunkhound/parsers/mappings/haskell.py` (1 chunks: L1-49)
- [9] `chunkhound/chunkhound/parsers/mappings/markdown.py` (4 chunks: L1-47, L26-70, L661-709, +1 more)
- [10] `chunkhound/chunkhound/parsers/mappings/php.py` (1 chunks: L344-378)
- [11] `chunkhound/chunkhound/parsers/mappings/python.py` (4 chunks: L446-495, L449-504, L467-512, +1 more)
- [12] `chunkhound/chunkhound/parsers/parser_factory.py` (3 chunks: L14-57, L29-56, L484-498)
- [13] `chunkhound/chunkhound/parsers/universal_parser.py` (15 chunks: L1-21, L17-41, L22-43, +12 more)
- [14] `chunkhound/chunkhound/services/deep_research_service.py` (4 chunks: L1084-1124, L1090-1111, L1106-1133, +1 more)
- [15] `chunkhound/chunkhound/services/research/unified_search.py` (4 chunks: L282-304, L289-331, L293-320, +1 more)
