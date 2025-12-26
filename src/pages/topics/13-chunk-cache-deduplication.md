---
layout: ../../layouts/DocLayout.astro
title: "Chunk Cache & Deduplication"
description: "Chunk cache and deduplication ensure parsed chunks are deterministic and unique, and that chunks are only re-embedded when their normalized code changes, preserving embedding co..."
order: 13
sourcePath: "/workspaces/deep_docs/chunkhound-55e68f4-high/chunkhound_topic_13_chunk-cache-deduplication.md"
scope: "chunkhound"
referencesCount: 13
---

## Overview
Chunk cache and deduplication ensure parsed chunks are deterministic and unique, and that chunks are only re-embedded when their normalized code changes, preserving embedding compute and keeping search/ledger tables consistent [4][7][9][12]. The system uses a two-stage dedup strategy (exact duplicates, then substring “BLOCK” pruning) and stable, content-aware chunk IDs so databases can refer to consistent identities across re-parses [2][4][6][11][12][13].

## Purpose & Responsibilities
- Ensure each parsed chunk is deterministic, unique in content, and only re-embedded when its normalized code changes [4][7][9][12].
- Provide a two-stage dedup strategy: collapse exact duplicates, then remove “BLOCK” chunks that are substrings of higher-specificity definitions, without dropping language-specific semantics for Vue/Haskell [2][4][11].
- Support chunk identity creation via content-aware hashing so DuckDB and LanceDB can refer to stable IDs even when parsing produces multiple semantic concepts from the same source snippet [6][12][13].

## Key Types & Constants
| Name | Value / Structure | Purpose | Reference |
| --- | --- | --- | --- |
| `ChunkDiff` | dataclass with `unchanged`, `modified`, `added`, `deleted` lists | Captures normalized-content deltas between new and stored chunks; drives deletions/inserts and embedding regeneration decisions [7] | [7] |
| `LANGUAGE_DUPLICATE_EXCEPTIONS` | `["vue", "vue_template", "haskell"]` (inferred from `preserve_duplicates`) | Bypass deduplication for languages where identical text can signal different semantic concepts (e.g., Vue directives vs. template blocks) [11] | [11] |
| `_CONCEPT_SPECIFICITY` | Map from concepts (`DEFINITION`, `BLOCK`, `FUNCTION`, etc.) to scores (4 → 0) | Resolves conflicts when exact-duplicate content spans several concept types; higher score wins [11] | [11] |
| Hash function | `xxhash.xxh3_64` (64-bit) | Fast, low-collision content hashing used by both dedup stages and chunk ID generation; probability of collision ≈ `1.5×10⁻¹²` per 1M chunks thanks to normalization [11][12] | [11][12] |
| Chunk ID inputs | `file_id`, normalized `content`, optional `concept` string | Same file + same content → same ID; different files or concepts → different IDs; `concept` is crucial for Vue/Haskell to keep directive/element IDs distinct [6][12][13] | [6][12][13] |

## Deduplication Algorithm
**Stage 1: Exact hash collapse (O(n))**
- Normalize each chunk’s `code`/`content` via `normalize_content` so trivial whitespace differences do not trigger duplicates [11].
- Skip empty normalized strings.
- Hash the normalized string with `xxhash.xxh3_64` and bucket chunks by hash; for collisions keep the chunk with the highest `_CONCEPT_SPECIFICITY` and the tightest line span to favor precise definitions [11].

**Stage 2: Substring filtering (O(n log n))**
- Split the stage-1 result into “definitions” (specificity ≥ 3), “blocks” (specificity == 1), and “other”. Definitions are sorted by `start_line` and used as the interval structure.
- For each block chunk, search overlapping definitions (scan stops when a definition starts after the block ends) and drop blocks whose normalized text is a strict substring of any overlapping definition, preventing redundant chunks that would pollute embeddings [11].

**Pseudocode**
```python
def deduplicate_chunks(chunks, language=None):
    if not chunks: return []
    if language in {"vue","vue_template","haskell"}: return list(chunks)  # preserve semantics [11]
    exact = _deduplicate_exact_content(chunks)  # hash + specificity [11]
    final = _remove_substring_overlaps(exact)    # interval-sort + substring test [11]
    return final
```

Each helper (`_deduplicate_exact_content`, `_remove_substring_overlaps`, `_find_overlapping_chunks`) terminates when all chunks are processed; substring checks break early when no overlaps remain to keep complexity near O(n log n) for the interval stage [11].

## Chunk Cache Flow & Invalidation
- `IndexingCoordinator.process_file` obtains `new_chunk_models` from parser output (already deduped by `UniversalParser`) and loads `existing_chunks` for the same `file_id` [4][9].
- `ChunkCacheService.diff_chunks` builds normalized-content dictionaries (`existing_by_content`, `new_by_content`), then classifies keys into `unchanged`, `added`, `deleted` via set operations and flattens back to chunk lists [7].
- Deleted/modified chunk IDs are removed, new/modified chunks are inserted, and `stats["chunk_ids_needing_embeddings"]` extends with the IDs that survived [9].
- `EmbeddingService.generate_missing_embeddings` skips IDs already backed by vectors, so only `added`/`modified` chunks consume compute [8][9].
- `ChunkDiff.modified` is currently unused (empty placeholder), so `added`/`deleted` act as a coarse invalidation signal; it could later be populated when metadata (line numbers, chunk type) changes for tighter control [7][9].

## Data Transformation & Cache Pipeline
1. **Parsing + dedup**: `UniversalParser` extracts `UniversalChunk`s, normalizes them, runs `deduplicate_chunks`, and tags each chunk with metadata before the cAST split/merge stage sees them [2][4][11].
2. **Model conversion**: Deduped chunks are converted to `Chunk` models via `Chunk.from_dict` with `file_id`; the parser pass ensures no exact duplicates enter storage [4][9].
3. **Content-level diffing (cache layer)**: `ChunkCacheService.diff_chunks` compares normalized `code` strings between `new_chunks` and `existing_chunks`, categorizing chunks into `unchanged`, `added`, `deleted`. Normalization filters out formatting-only changes, so only semantic edits trigger cache invalidation [7].
4. **Database update**: The coordinator deletes `chunk_diff.deleted` (and `chunk_diff.modified` once populated), inserts `chunk_diff.added`, and commits per-file to keep chunk tables and embeddings in sync; per-file transactions keep partial failures from corrupting other files [9].
5. **Embedding generation demand**: Only inserted chunk IDs (new/modified) are passed to `EmbeddingService.generate_missing_embeddings`, which checks for existing vectors and skips normalized-empty chunks [8][9].
6. **Chunk ID hashing across stores**: If a chunk lacks an `id`, `LanceDBProvider._generate_chunk_id_safe` calls `generate_chunk_id(file_id, content, concept)` so each chunk has a deterministic 64-bit identity derived from normalized content plus chunk concept, keeping IDs stable across parser re-runs [6][12][13].

```
Parser → deduped UniversalChunk list → chunk cache diff → DB (delete/insert) → embedding service
```
(Arrow-driven transitions cite [4][7][8][9][11].)

## Operational Constraints & Trade-offs
- **Language exemptions**: Vue/template files and Haskell keep duplicates because identical text may represent distinct semantics (directive vs element) [11]. Hashing includes `concept` so IDs remain unique even without dedup [12][13].
- **Normalization-first cache**: Dedup and cache rely on `normalize_content`, so CRLF vs LF, trailing whitespace, and insignificant formatting do not trigger extra embeddings; purely stylistic changes are invisible to the cache, which is acceptable because embeddings should reflect semantic edits [7][11][12].
- **Specificity-driven choice**: `_CONCEPT_SPECIFICITY` keeps definitions (score=4) over blocks (score=1) when conflicts occur; the ranking is hardcoded and would need extension for new chunk types [11].
- **Substring pruning scope**: Substring filtering checks BLOCK chunks only within overlapping DEFINITION/STRUCTURE spans to avoid false positives; this keeps the interval stage lightweight but does not remove duplicates across distant chunks [11].
- **Cache-modified placeholder**: `ChunkDiff.modified` remains empty; populating it when normalized content matches but metadata changes could enable more surgical deletes/inserts without broad re-embedding [7].

## Verification & Observability
- `tests/integration/test_lancedb_deduplication.py` runs the same file twice and asserts chunk IDs remain unique, and covers Vue/Haskell so concept-aware hashing keeps IDs distinct across semantic variants even when dedup is relaxed [13].
- The indexing coordinator batch pipeline tracks stats including `chunk_ids_needing_embeddings`, `total_chunks`, and per-file errors, exposing when caching/dedup skips work [1][9].
- Universal parser language mapping documentation describes how dedup feeds the CAST split/merge stage and tracks chunk metrics [2].

## References

- [1] `chunkhound/.gitignored/code_mapper_sites/chunkhound/src/pages/topics/01-indexing-coordinator-batch-pipeline.md` (4 chunks: L9-13, L34-35, L37-38, +1 more)
- [2] `chunkhound/.gitignored/code_mapper_sites/chunkhound/src/pages/topics/04-universal-parser-language-mappings.md` (3 chunks: L9-10, L21-22, L42-47)
- [3] `chunkhound/chunkhound/database.py` (7 chunks: L1-29, L21-50, L30-59, +4 more)
- [4] `chunkhound/chunkhound/parsers/universal_parser.py` (3 chunks: L351-371, L355-375, L359-364)
- [5] `chunkhound/chunkhound/providers/database/duckdb/embedding_repository.py` (1 chunks: L197-243)
- [6] `chunkhound/chunkhound/providers/database/lancedb_provider.py` (1 chunks: L400-430)
- [7] `chunkhound/chunkhound/services/chunk_cache_service.py` (6 chunks: L1-44, L19-53, L34-61, +3 more)
- [8] `chunkhound/chunkhound/services/embedding_service.py` (1 chunks: L403-432)
- [9] `chunkhound/chunkhound/services/indexing_coordinator.py` (9 chunks: L1-22, L465-492, L876-917, +6 more)
- [10] `chunkhound/chunkhound/services/research/unified_search.py` (2 chunks: L235-281, L246-288)
- [11] `chunkhound/chunkhound/utils/chunk_deduplication.py` (7 chunks: L1-34, L20-56, L35-68, +4 more)
- [12] `chunkhound/chunkhound/utils/chunk_hashing.py` (6 chunks: L1-19, L12-44, L20-38, +3 more)
- [13] `chunkhound/tests/integration/test_lancedb_deduplication.py` (6 chunks: L1-21, L15-41, L42-67, +3 more)
