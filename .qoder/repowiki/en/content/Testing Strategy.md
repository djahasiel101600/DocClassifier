# Testing Strategy

<cite>
**Referenced Files in This Document**
- [README.md](file://README.md)
- [package.json](file://package.json)
- [engine/tests/test_api.py](file://engine/tests/test_api.py)
- [engine/tests/test_dataset.py](file://engine/tests/test_dataset.py)
- [engine/tests/test_pipeline.py](file://engine/tests/test_pipeline.py)
- [engine/tests/conftest.py](file://engine/tests/conftest.py)
- [engine/tests/fixtures/fake-cover-rows.json](file://engine/tests/fixtures/fake-cover-rows.json)
- [tests/integration/test-api-contract.test.js](file://tests/integration/test-api-contract.test.js)
- [server.ts](file://server.ts)
- [engine/paddle_engine.py](file://engine/paddle_engine.py)
- [engine/dataset.py](file://engine/dataset.py)
- [engine/normalize.py](file://engine/normalize.py)
- [engine/pipeline.py](file://engine/pipeline.py)
- [engine/app.py](file://engine/app.py)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Core Components](#core-components)
4. [Architecture Overview](#architecture-overview)
5. [Detailed Component Analysis](#detailed-component-analysis)
6. [Dependency Analysis](#dependency-analysis)
7. [Performance Considerations](#performance-considerations)
8. [Troubleshooting Guide](#troubleshooting-guide)
9. [Conclusion](#conclusion)

## Introduction
This document explains the testing strategy for the OCR engine and Node backend. It covers unit tests, integration tests, and contract tests; how fake implementations isolate PaddleOCR; how API contracts are validated; how test fixtures are managed; how to run the suite; how to write new tests; and how to maintain coverage and continuous integration behavior. The goal is to make it possible to verify OCR accuracy, external dependency mocks, and end-to-end flows without requiring a live model or network.

## Project Structure
The repository separates Python engine tests from Node integration tests:

- Python engine tests live under `engine/tests` and validate HTTP endpoints, dataset learning loop, and deterministic pipeline behavior.
- Node integration tests live under `tests/integration` and start the real server against stubbed dependencies.
- Test fixtures include JSON row data used by the fake OCR engine.
- Configuration and scripts define how tests are executed.

```mermaid
graph TB
subgraph "Python Engine Tests"
A["engine/tests/test_api.py"]
B["engine/tests/test_dataset.py"]
C["engine/tests/test_pipeline.py"]
D["engine/tests/conftest.py"]
E["engine/tests/fixtures/fake-cover-rows.json"]
end
subgraph "Node Integration Tests"
F["tests/integration/test-api-contract.test.js"]
end
subgraph "Runtime Under Test"
G["engine/app.py"]
H["engine/pipeline.py"]
I["engine/paddle_engine.py"]
J["engine/dataset.py"]
K["engine/normalize.py"]
L["server.ts"]
end
A --> G
A --> H
A --> I
B --> J
C --> H
C --> I
C --> K
D --> C
E --> A
F --> L
F --> H
```

**Diagram sources**
- [engine/tests/test_api.py:1-129](file://engine/tests/test_api.py#L1-L129)
- [engine/tests/test_dataset.py:1-122](file://engine/tests/test_dataset.py#L1-L122)
- [engine/tests/test_pipeline.py:1-349](file://engine/tests/test_pipeline.py#L1-L349)
- [engine/tests/conftest.py:1-25](file://engine/tests/conftest.py#L1-L25)
- [engine/tests/fixtures/fake-cover-rows.json:1-14](file://engine/tests/fixtures/fake-cover-rows.json#L1-L14)
- [tests/integration/test-api-contract.test.js:1-614](file://tests/integration/test-api-contract.test.js#L1-L614)
- [engine/app.py:1-27](file://engine/app.py#L1-L27)
- [engine/pipeline.py:1-164](file://engine/pipeline.py#L1-L164)
- [engine/paddle_engine.py:1-292](file://engine/paddle_engine.py#L1-L292)
- [engine/dataset.py:1-137](file://engine/dataset.py#L1-L137)
- [engine/normalize.py:1-163](file://engine/normalize.py#L1-L163)
- [server.ts:1-2803](file://server.ts#L1-L2803)

**Section sources**
- [README.md:198-208](file://README.md#L198-L208)
- [package.json:6-14](file://package.json#L6-L14)

## Core Components
The test suite has three layers:

- Unit tests for deterministic extraction, normalization, and corpus assembly.
- Contract tests for the FastAPI engine endpoints using a fake OCR engine.
- Integration tests that start the Node server and assert proxying, schema validation, correction round-trips, timeouts, error handling, bulk operations, and dynamic filtering.

Key responsibilities:

- `test_pipeline.py`: Verifies field extraction, confidence assessment, response shape, line payload limits, rotation reporting, and schema metadata.
- `test_api.py`: Asserts status codes, health/warmup responses, complete result payloads, schema acceptance, and input rejection cases.
- `test_dataset.py`: Validates corpus merging, correction handling, lexicon rebuild, and lexicon-driven respacing.
- `test-api-contract.test.js`: Spawns the Node server, validates schemas, binders, corrections, corpus export, OCR proxying, upstream errors, timeouts, bulk status/category/loan operations, and comprehensive query parameter filtering.

**Section sources**
- [engine/tests/test_pipeline.py:1-349](file://engine/tests/test_pipeline.py#L1-L349)
- [engine/tests/test_api.py:1-129](file://engine/tests/test_api.py#L1-L129)
- [engine/tests/test_dataset.py:1-122](file://engine/tests/test_dataset.py#L1-L122)
- [tests/integration/test-api-contract.test.js:1-614](file://tests/integration/test-api-contract.test.js#L1-L614)

## Architecture Overview
The OCR path is layered and deliberately testable. The Node backend proxies requests to the Python engine, which either uses PaddleOCR or a fake implementation. Deterministic rules then extract fields and compute confidence.

```mermaid
sequenceDiagram
participant Client as "Test Client"
participant Node as "server.ts"
participant Engine as "engine/app.py"
participant Pipeline as "engine/pipeline.py"
participant Reader as "engine/paddle_engine.py"
participant Rules as "engine/* (classify, extract, confidence)"
Client->>Node : POST /api/engine/process
Node->>Engine : POST /process (multipart)
Engine->>Pipeline : process_image(image_bytes, schemas)
Pipeline->>Reader : read(preprocessed image)
alt Fake mode
Reader-->>Pipeline : LineSet from fixture rows
else Real mode
Reader-->>Pipeline : LineSet from PaddleOCR
end
Pipeline->>Rules : classify -> extract -> assess
Rules-->>Pipeline : fields, evidence, reasons
Pipeline-->>Engine : DocumentResult payload
Engine-->>Node : JSON result
Node-->>Client : JSON result
```

**Diagram sources**
- [server.ts:765-800](file://server.ts#L765-L800)
- [engine/app.py:1-27](file://engine/app.py#L1-L27)
- [engine/pipeline.py:62-164](file://engine/pipeline.py#L62-L164)
- [engine/paddle_engine.py:78-113](file://engine/paddle_engine.py#L78-L113)

## Detailed Component Analysis

### OCR Engine Unit Tests
These tests exercise the deterministic rule stack without Paddle. They construct `LineSet` objects from plain text rows and assert:

- Field recovery across known cover layouts.
- Respacing behavior when words are fused.
- Confidence assessment and review reasons.
- Response contract keys, evidence, and line payload caps.
- Classifier gate behavior and model-assisted vs rule-only assessment.

```mermaid
flowchart TD
Start(["Start test"]) --> BuildRows["Build rows from cover text"]
BuildRows --> MakeLineSet["Create LineSet with width/height/rotation"]
MakeLineSet --> BuildResult["Call build_result()"]
BuildResult --> Classify["Classify document type"]
Classify --> Extract["Extract fields and evidence"]
Extract --> Assess["Assess confidence and reasons"]
Assess --> Validate["Validate DocumentResult schema"]
Validate --> Assert["Assert fields, reasons, lines, engine info"]
Assert --> End(["End"])
```

**Diagram sources**
- [engine/tests/test_pipeline.py:58-68](file://engine/tests/test_pipeline.py#L58-L68)
- [engine/tests/test_pipeline.py:269-349](file://engine/tests/test_pipeline.py#L269-L349)
- [engine/pipeline.py:88-164](file://engine/pipeline.py#L88-L164)

**Section sources**
- [engine/tests/test_pipeline.py:1-349](file://engine/tests/test_pipeline.py#L1-L349)

### Dataset Learning Loop Tests
These tests ensure the feedback path works deterministically:

- Folder transcripts merge with corrections into a corpus.
- Invalid or missing transcript lines are skipped safely.
- Unknown types do not pollute classifier labels.
- Lexicon rebuild adds clerk-corrected words and preserves existing vocabulary.
- Next reads can use newly added lexicon entries.

```mermaid
flowchart TD
Start(["Start dataset test"]) --> LoadCorrections["Load corrections.jsonl"]
LoadCorrections --> MergeCorpus["Merge folder .txt files + valid corrections"]
MergeCorpus --> RebuildLexicon["Rebuild lexicon from corrected values"]
RebuildLexicon --> UpdateNormalize["Update normalize.LEXICON_PATH and cache"]
UpdateNormalize --> VerifyRespacing["Verify respace_token() returns segmented value"]
VerifyRespacing --> End(["End"])
```

**Diagram sources**
- [engine/tests/test_dataset.py:33-122](file://engine/tests/test_dataset.py#L33-L122)
- [engine/dataset.py:73-137](file://engine/dataset.py#L73-L137)
- [engine/normalize.py:62-163](file://engine/normalize.py#L62-L163)

**Section sources**
- [engine/tests/test_dataset.py:1-122](file://engine/tests/test_dataset.py#L1-L122)

### Engine API Contract Tests
These tests run the real FastAPI app with `ENGINE_FAKE=1`, pinning status codes, refusal cases, and complete payloads. They also validate schema acceptance and malformed input handling.

```mermaid
sequenceDiagram
participant PyTest as "pytest"
participant Client as "FastAPI TestClient"
participant App as "engine/app.py"
participant Router as "engine/api router"
participant Pipeline as "engine/pipeline.py"
participant Fake as "FakeEngine"
PyTest->>Client : GET /health
Client->>App : Route /health
App-->>PyTest : {status, service, engine.name="fake"}
PyTest->>Client : POST /warmup
Client->>App : Route /warmup
App->>Pipeline : get_engine() -> FakeEngine.warm()
App-->>PyTest : {loaded, ms, engine.name}
PyTest->>Client : POST /process (image + schemas_json)
Client->>Router : Route /process
Router->>Pipeline : process_image(...)
Pipeline->>Fake : read(image)
Fake-->>Pipeline : LineSet from fixture rows
Pipeline-->>Router : DocumentResult
Router-->>PyTest : 200 JSON with fields, lines, reviewReasons
```

**Diagram sources**
- [engine/tests/test_api.py:32-129](file://engine/tests/test_api.py#L32-L129)
- [engine/pipeline.py:30-85](file://engine/pipeline.py#L30-L85)
- [engine/paddle_engine.py:78-113](file://engine/paddle_engine.py#L78-L113)

**Section sources**
- [engine/tests/test_api.py:1-129](file://engine/tests/test_api.py#L1-L129)

### Node Integration Contract Tests
These tests spawn the Node server and assert:

- Schema CRUD and validation.
- Binder creation and batch submission.
- Correction round-trip and corpus export counters.
- OCR proxying to a mock upstream, including multipart form details.
- Non-JSON upstream responses and timeout behavior.
- Bulk operations for status changes, category reassignment, and loan creation.
- Comprehensive query parameter filtering for binders and circulation logs.

**Updated** The integration test suite now includes extensive coverage of bulk operations and filtering functionality, adding 123 additional test cases that validate transactional bulk updates, circulation logging, and dynamic query parameters.

```mermaid
sequenceDiagram
participant Test as "Node test runner"
participant Server as "server.ts"
participant Upstream as "Mock OCR Service"
Test->>Server : Spawn server with env vars
Test->>Server : GET /api/ocr/schemas
Server-->>Test : 200 schemas
Test->>Server : POST /api/ocr/schemas (token)
Server-->>Test : 201 created schema
Test->>Server : POST /api/binders/batch
Server-->>Test : 201 committed binder
Test->>Server : PATCH /api/binders/ : id/correction
Server-->>Test : 200 corrections updated
Test->>Server : GET /api/engine/corpus
Server-->>Test : corrections and pending counts
Test->>Server : POST /api/binders/bulk-status
Server-->>Test : 200 updatedCount with circulation log
Test->>Server : POST /api/binders/bulk-category
Server-->>Test : 200 updatedCount with categorized action
Test->>Server : POST /api/binders/bulk-loan
Server-->>Test : 200 updatedCount with borrower info
Test->>Server : GET /api/binders?filters
Server-->>Test : 200 filtered results
Test->>Server : GET /api/circulation?action=borrowed
Server-->>Test : 200 filtered circulation logs
Test->>Server : POST /api/engine/process
Server->>Upstream : POST /process (multipart)
Upstream-->>Server : JSON result
Server-->>Test : 200 OCR result
Test->>Server : POST /api/engine/process (HTML upstream)
Server-->>Test : 502 non-JSON error
Test->>Server : POST /api/engine/process (slow upstream)
Server-->>Test : 504 timeout error
```

**Diagram sources**
- [tests/integration/test-api-contract.test.js:9-614](file://tests/integration/test-api-contract.test.js#L9-L614)
- [server.ts:1968-2205](file://server.ts#L1968-L2205)
- [server.ts:1057-1142](file://server.ts#L1057-L1142)
- [server.ts:2382-2453](file://server.ts#L2382-L2453)
- [server.ts:515-550](file://server.ts#L515-L550)
- [server.ts:595-747](file://server.ts#L595-L747)
- [server.ts:765-800](file://server.ts#L765-L800)

**Section sources**
- [tests/integration/test-api-contract.test.js:1-614](file://tests/integration/test-api-contract.test.js#L1-L614)

### Test Fixtures Management
Fixtures provide deterministic OCR output so tests do not depend on Paddle or images:

- `fake-cover-rows.json` contains text, score, and box-like structure consumed by `FakeEngine`.
- `test_api.py` writes temporary rows and sets `ENGINE_FAKE_ROWS` per client session.
- `test_pipeline.py` constructs `LineSet` directly from plain text rows for regression-style assertions.
- `conftest.py` isolates optional trained classifier artifacts by pointing model paths at a nonexistent directory.

Best practices:
- Keep fixtures small and representative of real cover layouts.
- Use temporary directories for dataset and lexicon writes in tests.
- Clear caches after changing module-level state such as `normalize.LEXICON_PATH`.

**Section sources**
- [engine/tests/fixtures/fake-cover-rows.json:1-14](file://engine/tests/fixtures/fake-cover-rows.json#L1-L14)
- [engine/tests/test_api.py:20-41](file://engine/tests/test_api.py#L20-L41)
- [engine/tests/test_pipeline.py:58-68](file://engine/tests/test_pipeline.py#L58-L68)
- [engine/tests/conftest.py:1-25](file://engine/tests/conftest.py#L1-L25)
- [engine/pipeline.py:30-60](file://engine/pipeline.py#L30-L60)
- [engine/paddle_engine.py:78-113](file://engine/paddle_engine.py#L78-L113)

### Running the Test Suite
Use the documented commands to run each layer:

- Python engine tests: run pytest without Paddle.
- Node integration tests: build and run the Node test script.

Recommended workflow:
1. Install Python dependencies and activate the virtual environment.
2. Run engine tests with pytest.
3. Install Node dependencies and run the integration tests.

**Section sources**
- [README.md:198-208](file://README.md#L198-L208)
- [package.json:6-14](file://package.json#L6-L14)

### Writing New Tests Following Existing Patterns
Guidelines:

- For deterministic logic, add tests under `engine/tests/test_pipeline.py` or create a focused file if scope grows.
- For HTTP behavior, add tests under `engine/tests/test_api.py` using `TestClient` and `ENGINE_FAKE=1`.
- For dataset and lexicon changes, add tests under `engine/tests/test_dataset.py` using temporary directories.
- For Node-side behavior, add tests under `tests/integration/test-api-contract.test.js` spawning the server with isolated DB and dataset paths.

Patterns to follow:
- Use `tmp_path` for filesystem isolation.
- Set environment variables via `monkeypatch.setenv` where needed.
- Clear caches after mutating module-level configuration.
- Assert both success and failure paths, including status codes and error messages.
- For bulk operations, verify transactional behavior, circulation logging, and affected count responses.
- For filtering, test both matching and non-matching scenarios with parameterized queries.

**Section sources**
- [engine/tests/test_pipeline.py:1-349](file://engine/tests/test_pipeline.py#L1-L349)
- [engine/tests/test_api.py:1-129](file://engine/tests/test_api.py#L1-L129)
- [engine/tests/test_dataset.py:1-122](file://engine/tests/test_dataset.py#L1-L122)
- [tests/integration/test-api-contract.test.js:1-614](file://tests/integration/test-api-contract.test.js#L1-L614)

### Maintaining Test Coverage
Coverage guidance:

- Ensure every public function in `dataset.py` and `normalize.py` is exercised by dedicated tests.
- Cover all HTTP routes touched by `test_api.py` and `test-api-contract.test.js`.
- Add negative-path tests for malformed inputs, missing fields, and invalid tokens.
- Keep fixtures aligned with production layouts to avoid drift.
- Pin response shapes and field names in `test_pipeline.py` to catch schema changes early.
- For bulk operations, verify error handling for empty IDs, invalid statuses, and missing required fields.
- For filtering, ensure all query parameters are tested with both positive and negative cases.

### Testing OCR Accuracy
Accuracy is verified through deterministic fixtures and regression-style assertions:

- Use `LineSet.from_rows` with realistic cover texts to assert field values, spacing recovery, and confidence levels.
- Include cases for fused digits, lost hyphens, rotated pages, and blank covers.
- Assert that uncertain respacing produces appropriate review reasons rather than silent guesses.
- Compare against known-good outputs captured from previous measurements.

**Section sources**
- [engine/tests/test_pipeline.py:73-189](file://engine/tests/test_pipeline.py#L73-L189)
- [engine/tests/test_pipeline.py:234-249](file://engine/tests/test_pipeline.py#L234-L249)

### Mock Implementations for External Dependencies
Mocks and fakes:

- `FakeEngine` implements the same `Engine` protocol as `PaddleEngine`, returning `LineSet` from fixture rows.
- `ENGINE_FAKE=1` swaps the global engine singleton used by the pipeline.
- Node integration tests spawn a local mock HTTP server to simulate upstream OCR responses and error conditions.

**Section sources**
- [engine/paddle_engine.py:67-113](file://engine/paddle_engine.py#L67-L113)
- [engine/pipeline.py:30-60](file://engine/pipeline.py#L30-L60)
- [tests/integration/test-api-contract.test.js:430-614](file://tests/integration/test-api-contract.test.js#L430-L614)

### Continuous Integration Setup for Automated Testing
Automated testing should:

- Run Python engine tests first, ensuring no Paddle installation is required.
- Build the Node bundle and run integration tests against an isolated database and dataset directory.
- Fail fast on lint/type checks before running tests.
- Capture logs for failed integration tests, especially upstream proxy and timeout scenarios.
- Seed minimal fixtures and clear caches between runs to avoid order-dependent failures.
- Account for the expanded test suite duration due to bulk operations and filtering tests.

**Section sources**
- [README.md:198-208](file://README.md#L198-L208)
- [package.json:6-14](file://package.json#L6-L14)

## Dependency Analysis
The tests depend on specific modules and behaviors:

- `test_api.py` depends on `engine.app`, `engine.pipeline`, and `FakeEngine`.
- `test_dataset.py` depends on `engine.dataset` and `engine.normalize`.
- `test_pipeline.py` depends on `engine.classify`, `engine.confidence`, `engine.extract`, `engine.lineset`, `engine.normalize`, and `engine.paddle_engine`.
- `test-api-contract.test.js` depends on `server.ts` and its proxy behavior, bulk operations, and filtering capabilities.

```mermaid
graph LR
TAPI["test_api.py"] --> APP["engine/app.py"]
TAPI --> PIPE["engine/pipeline.py"]
TAPI --> FAKE["engine/paddle_engine.py"]
TDAT["test_dataset.py"] --> DS["engine/dataset.py"]
TDAT --> NORM["engine/normalize.py"]
TPipe["test_pipeline.py"] --> PIPE
TPipe --> FAKE
TPipe --> NORM
TINT["test-api-contract.test.js"] --> SERVER["server.ts"]
TINT --> PIPE
```

**Diagram sources**
- [engine/tests/test_api.py:1-129](file://engine/tests/test_api.py#L1-L129)
- [engine/tests/test_dataset.py:1-122](file://engine/tests/test_dataset.py#L1-L122)
- [engine/tests/test_pipeline.py:1-349](file://engine/tests/test_pipeline.py#L1-L349)
- [tests/integration/test-api-contract.test.js:1-614](file://tests/integration/test-api-contract.test.js#L1-L614)
- [engine/app.py:1-27](file://engine/app.py#L1-L27)
- [engine/pipeline.py:1-164](file://engine/pipeline.py#L1-L164)
- [engine/paddle_engine.py:1-292](file://engine/paddle_engine.py#L1-L292)
- [engine/dataset.py:1-137](file://engine/dataset.py#L1-L137)
- [engine/normalize.py:1-163](file://engine/normalize.py#L1-L163)
- [server.ts:1-2803](file://server.ts#L1-L2803)

**Section sources**
- [engine/tests/test_api.py:1-129](file://engine/tests/test_api.py#L1-L129)
- [engine/tests/test_dataset.py:1-122](file://engine/tests/test_dataset.py#L1-L122)
- [engine/tests/test_pipeline.py:1-349](file://engine/tests/test_pipeline.py#L1-L349)
- [tests/integration/test-api-contract.test.js:1-614](file://tests/integration/test-api-contract.test.js#L1-L614)

## Performance Considerations
- Engine tests are CPU-only and require no model download, making them fast and stable in CI.
- Integration tests spawn processes and wait for readiness; keep assertions minimal and avoid heavy payloads.
- Avoid writing to shared dataset directories during tests; always use temporary paths.
- Cache-clearing is necessary when mutating module-level state like lexicon paths.
- Bulk operation tests involve multiple database transactions and should be optimized for performance.
- Filtering tests exercise complex SQL queries with multiple WHERE clauses and should be monitored for query performance.

## Troubleshooting Guide
Common issues and resolutions:

- Missing Paddle: Use `ENGINE_FAKE=1` and point `ENGINE_FAKE_ROWS` to a fixture file.
- Classifier artifacts leaking between tests: Rely on `conftest.py` to point model paths at a nonexistent directory.
- Lexicon cache stale after mutation: Clear `load_lexicon.cache_clear()` and reset `normalize.LEXICON_PATH`.
- Node test flakiness due to startup timing: Poll readiness and kill child processes in teardown.
- Upstream proxy errors: Assert 502 for non-JSON responses and 504 for timeouts.
- Bulk operation failures: Check for proper transaction handling and circulation log entries.
- Filter query issues: Verify parameterized queries and LIKE clause escaping for special characters.

**Section sources**
- [engine/tests/conftest.py:1-25](file://engine/tests/conftest.py#L1-L25)
- [engine/tests/test_dataset.py:98-122](file://engine/tests/test_dataset.py#L98-L122)
- [tests/integration/test-api-contract.test.js:9-614](file://tests/integration/test-api-contract.test.js#L9-L614)

## Conclusion
The testing strategy isolates OCR inference behind a fake implementation, validates deterministic extraction and confidence logic, pins HTTP contracts, and exercises the Node proxy with robust error and timeout coverage. The expanded integration test suite now comprehensively covers bulk operations for status changes, category reassignment, and loan creation, along with extensive query parameter filtering for binders and circulation logs. By following the patterns in existing tests, managing fixtures carefully, and keeping datasets and lexicons scoped to temporary paths, the suite remains fast, deterministic, and suitable for continuous integration while providing thorough coverage of the system's core functionality.