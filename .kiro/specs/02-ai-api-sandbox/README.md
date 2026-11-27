# Spec 02 — `[AI-API]` IAiProvider (Bedrock/Gemini), Policy Engine, Routes & Lightsail Infra

- **Phạm vi:** `src/server/ai/*`, `src/server/engine/policy-engine.ts`, `src/server/adapter/sandbox/seed-data.ts`, `src/server/adapter/sandbox/scenarios.ts`, `src/server/http/*`, `deploy/*`, `.github/workflows/ci-cd.yml`.
- **Tài liệu gốc:** [infrastructure.md](../../../docs/infrastructure.md), [architecture.md](../../../docs/architecture.md), [task_list.md](../../../docs/task_list.md).
- **Invariants áp dụng:** `IAiProvider` fallback, Zero-PII-to-LLM (`CSKH_TIER1`), Rate Limit 2 tầng (`40/10m/session`, `250/10m/IP`).
