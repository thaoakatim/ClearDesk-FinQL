#!/usr/bin/env node
/**
 * O9 — Verify Vision OCR against the real Amazon Bedrock Lambda proxy (cleardesk-bedrock-proxy).
 *
 * Sends each of the 5 registered OCR samples (public/samples/<id>.png) to the proxy with exactly the
 * Converse payload and prompt the app sends (buildImageConverseRequest + ocrPromptFor), measures the
 * latency, grades the answer the way the app does (normalizeModelOutput + compareWithGroundTruth)
 * against the ground truth of src/server/ai/sample-registry.ts (imported, so it stays single-sourced),
 * and prints a table plus a summary: fields matched %, median latency.
 *
 * Usage (run with tsx so the TypeScript modules can be imported):
 *   PowerShell:
 *     $env:BEDROCK_PROXY_URL = '<Lambda Function URL>'; $env:BEDROCK_PROXY_SECRET = '<proxy secret>'
 *     npx tsx scripts/verify-bedrock.mjs --out docs/ocr-verification.md
 *   bash:
 *     BEDROCK_PROXY_URL='<url>' BEDROCK_PROXY_SECRET='<secret>' npx tsx scripts/verify-bedrock.mjs --out docs/ocr-verification.md
 *   Dry run (no network, no secret needed): checks the sample files and prints the planned requests
 *   with the image bytes replaced by their size and SHA-256:
 *     npx tsx scripts/verify-bedrock.mjs --dry-run
 *
 * Environment (process.env only: .env is never read, the secret is never printed):
 *   BEDROCK_PROXY_URL     Lambda Function URL (required unless --dry-run)
 *   BEDROCK_PROXY_SECRET  X-Proxy-Secret header value (required unless --dry-run)
 *   BEDROCK_MODEL_ID      default apac.amazon.nova-lite-v1:0
 *
 * Options:
 *   --dry-run          send nothing
 *   --out <file.md>    also write a Markdown report (e.g. docs/ocr-verification.md)
 *   --timeout <ms>     per-request timeout, default 30000 (the app itself gives up after 15000 and falls back)
 *
 * Exit codes: 0 = ≥ 90% of fields match (or dry run OK), 1 = < 90% or a sample file is missing,
 * 2 = missing environment / bad arguments.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { sampleFilePath, VISION_SAMPLES } from '../src/server/ai/sample-registry.ts';
import { buildImageConverseRequest, parseModelJson } from '../src/server/ai/providers/bedrock.provider.ts';
import { ocrPromptFor } from '../src/server/ai/vision-analyzer.ts';
import { compareWithGroundTruth, normalizeModelOutput } from '../src/server/engine/vision-ocr.ts';
import { maskNationalId } from '../src/server/finql/pii-masker.ts';

const PASS_THRESHOLD_PCT = 90;
const APP_TIMEOUT_MS = 15_000;
const MEDIAN_TARGET_MS = 10_000;
const LAMBDA_URL_PAYLOAD_LIMIT_BYTES = 6 * 1024 * 1024;
const DEFAULT_MODEL_ID = 'apac.amazon.nova-lite-v1:0';
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function parseArgs(argv) {
  const options = { dryRun: false, out: null, timeoutMs: 30_000 };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dry-run') options.dryRun = true;
    else if (arg === '--out') options.out = argv[++i] ?? null;
    else if (arg === '--timeout') options.timeoutMs = Number(argv[++i]);
    else throw new Error(`Unknown argument: ${arg}`);
  }
  if (options.out === null && argv.includes('--out')) throw new Error('--out needs a file path');
  if (!Number.isFinite(options.timeoutMs) || options.timeoutMs <= 0) throw new Error('--timeout needs a positive number of ms');
  return options;
}

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

/** Value of a compared field ('txnId', 'heirs[1].nationalId', 'heirs.length'); CCCDs masked for display. */
function displayValue(fields, field) {
  const heir = /^heirs\[(\d+)\]\.(\w+)$/.exec(field);
  let value;
  if (heir) value = fields.heirs?.[Number(heir[1])]?.[heir[2]];
  else if (field === 'heirs.length') value = fields.heirs?.length;
  else value = fields[field];
  if (value === undefined || value === null || value === '') return '(trống)';
  if (field.endsWith('.nationalId') && typeof value === 'string') return maskNationalId(value);
  return String(value);
}

function median(values) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

function printTable(headers, rows) {
  const widths = headers.map((h, i) => Math.max(h.length, ...rows.map((r) => String(r[i]).length)));
  const line = (cells) => cells.map((c, i) => String(c).padEnd(widths[i])).join(' | ');
  console.log(line(headers));
  console.log(widths.map((w) => '-'.repeat(w)).join('-+-'));
  for (const row of rows) console.log(line(row));
}

function loadSamples() {
  return Object.values(VISION_SAMPLES).map((sample) => {
    const file = sampleFilePath(sample);
    const bytes = fs.existsSync(file) ? fs.readFileSync(file) : null;
    return {
      sample,
      file,
      bytes,
      isPng: bytes !== null && bytes.length >= 8 && bytes.subarray(0, 8).equals(PNG_SIGNATURE),
    };
  });
}

function planRequest(modelId, sample, bytes) {
  const { hint, schema } = ocrPromptFor(sample.target);
  return buildImageConverseRequest(modelId, bytes, 'image/png', hint, schema);
}

/** The planned request with the image bytes replaced by a short description. */
function redactRequest(request, bytes) {
  const copy = structuredClone(request);
  for (const message of copy.messages) {
    for (const block of message.content) {
      if (block.image) block.image.source.bytesBase64 = `<omitted: ${bytes.length} bytes, sha256 ${sha256(bytes).slice(0, 16)}…>`;
    }
  }
  return copy;
}

async function callProxy(url, secret, request, timeoutMs) {
  const started = performance.now();
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Proxy-Secret': secret },
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const latencyMs = Math.round(performance.now() - started);
    const bodyText = await response.text();
    if (!response.ok) {
      return { latencyMs, error: `HTTP_${response.status}`, detail: bodyText.slice(0, 200) };
    }
    const data = JSON.parse(bodyText);
    return { latencyMs, text: data?.output?.message?.content?.[0]?.text ?? '' };
  } catch (err) {
    const latencyMs = Math.round(performance.now() - started);
    const name = err instanceof Error ? err.name : 'Error';
    const error = name === 'TimeoutError' || name === 'AbortError' ? 'TIMEOUT' : `NETWORK_ERROR`;
    return { latencyMs, error, detail: err instanceof Error ? err.message.slice(0, 200) : String(err) };
  }
}

function gradeAnswer(sample, text) {
  let raw = null;
  let error = null;
  try {
    raw = parseModelJson(text);
  } catch (err) {
    error = `INVALID_JSON (${err instanceof Error ? err.name : 'Error'})`;
  }
  const reading = normalizeModelOutput(sample.target, raw);
  const comparison = compareWithGroundTruth(reading.fields, sample.groundTruth);
  return { error, reading, comparison };
}

function markdownReport({ modelId, results, matched, compared, pct, medianMs, passed }) {
  const lines = [
    '# Kiểm chứng OCR Vision với Amazon Bedrock (O9)',
    '',
    `- Thời điểm chạy: ${new Date().toISOString()}`,
    `- Model: \`${modelId}\` qua Lambda proxy (\`BEDROCK_PROXY_URL\`, giá trị không ghi vào báo cáo)`,
    '- Payload và prompt: giống hệt ứng dụng (`buildImageConverseRequest` + `ocrPromptFor`); chấm điểm bằng `normalizeModelOutput` + `compareWithGroundTruth` so với `sample-registry.ts`.',
    `- Kết quả: **${matched}/${compared} trường khớp (${pct.toFixed(1)}%)** — ${passed ? 'ĐẠT' : 'KHÔNG ĐẠT'} (ngưỡng ${PASS_THRESHOLD_PCT}%)`,
    `- Độ trễ trung vị: ${medianMs === null ? 'không có' : `${medianMs} ms`} (mục tiêu < ${MEDIAN_TARGET_MS} ms; server hết giờ sau ${APP_TIMEOUT_MS} ms và chuyển fallback)`,
    '',
    '## Theo ảnh mẫu',
    '',
    '| Ảnh mẫu | Loại | Trạng thái | Độ trễ (ms) | Trường khớp | Trường bị loại khi kiểm tra |',
    '| --- | --- | --- | ---: | ---: | --- |',
    ...results.map(
      (r) =>
        `| \`${r.sample.id}\` | ${r.sample.target} | ${r.error ?? 'OK'} | ${r.latencyMs ?? '—'} | ${r.matched}/${r.compared} | ${r.rejected.join(', ') || '—'} |`,
    ),
    '',
    '## Chi tiết từng trường',
    '',
    '| Ảnh mẫu | Trường | Ground truth | Model đọc | Khớp |',
    '| --- | --- | --- | --- | :---: |',
    ...results.flatMap((r) =>
      r.rows.map((row) => `| \`${r.sample.id}\` | ${row.field} | ${row.expected} | ${row.read} | ${row.match ? '✅' : '❌'} |`),
    ),
    '',
    '_CCCD hiển thị đã che (Mask-on-Read). Toàn bộ ảnh mẫu là dữ liệu giả lập 100%._',
    '',
  ];
  return lines.join('\n');
}

async function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    return 2;
  }
  const modelId = process.env.BEDROCK_MODEL_ID || DEFAULT_MODEL_ID;
  const samples = loadSamples();

  console.log(`OCR samples (${samples.length}):`);
  printTable(
    ['sample', 'target', 'file', 'bytes', 'png', 'sha256'],
    samples.map((s) => [
      s.sample.id,
      s.sample.target,
      path.relative(process.cwd(), s.file),
      s.bytes ? s.bytes.length : 'MISSING',
      s.isPng ? 'yes' : 'NO',
      s.bytes ? `${sha256(s.bytes).slice(0, 16)}…` : '—',
    ]),
  );
  const broken = samples.filter((s) => !s.bytes || !s.isPng);
  if (broken.length > 0) {
    console.error(`\nMissing or non-PNG sample files: ${broken.map((s) => s.sample.id).join(', ')}`);
    return 1;
  }

  if (options.dryRun) {
    console.log(`\nDry run: no request is sent. Model ${modelId}.`);
    console.log(
      `BEDROCK_PROXY_URL is ${process.env.BEDROCK_PROXY_URL ? 'set' : 'NOT set'}, BEDROCK_PROXY_SECRET is ${process.env.BEDROCK_PROXY_SECRET ? 'set' : 'NOT set'}.`,
    );
    for (const { sample, bytes } of samples) {
      const request = planRequest(modelId, sample, bytes);
      const payloadBytes = Buffer.byteLength(JSON.stringify(request));
      const sizeNote = payloadBytes > LAMBDA_URL_PAYLOAD_LIMIT_BYTES ? ' — OVER the 6MB Lambda URL limit' : '';
      console.log(`\n=== ${sample.id} (${sample.target}) → POST BEDROCK_PROXY_URL, payload ${payloadBytes} bytes${sizeNote}`);
      console.log(JSON.stringify(redactRequest(request, bytes), null, 2));
    }
    return 0;
  }

  const url = process.env.BEDROCK_PROXY_URL;
  const secret = process.env.BEDROCK_PROXY_SECRET;
  if (!url || !secret) {
    console.error('BEDROCK_PROXY_URL and BEDROCK_PROXY_SECRET must be set in the environment (this script never reads .env).');
    return 2;
  }

  const results = [];
  for (const { sample, bytes } of samples) {
    const call = await callProxy(url, secret, planRequest(modelId, sample, bytes), options.timeoutMs);
    const graded = call.error ? gradeAnswer(sample, '') : gradeAnswer(sample, call.text);
    const error = call.error ?? graded.error;
    const rows = graded.comparison.compared.map((field) => ({
      field,
      expected: displayValue(sample.groundTruth, field),
      read: error ? '(lỗi)' : displayValue(graded.reading.fields, field),
      match: !error && !graded.comparison.mismatched.includes(field),
    }));
    const matched = rows.filter((r) => r.match).length;
    results.push({
      sample,
      error,
      detail: call.detail ?? null,
      latencyMs: call.error === 'TIMEOUT' || call.error === 'NETWORK_ERROR' ? null : call.latencyMs,
      rows,
      matched,
      compared: rows.length,
      rejected: error ? [] : graded.reading.rejectedFields,
    });
    const overBudget = call.latencyMs > APP_TIMEOUT_MS ? ` (over the app's ${APP_TIMEOUT_MS} ms budget)` : '';
    console.log(
      `\n${sample.id}: ${error ?? 'OK'} in ${call.latencyMs} ms${overBudget} — ${matched}/${rows.length} fields match` +
        (call.detail ? `\n  proxy said: ${call.detail}` : ''),
    );
  }

  console.log('\nField by field:');
  printTable(
    ['sample', 'field', 'ground truth', 'model read', 'match'],
    results.flatMap((r) => r.rows.map((row) => [r.sample.id, row.field, row.expected, row.read, row.match ? 'yes' : 'NO'])),
  );

  const matched = results.reduce((sum, r) => sum + r.matched, 0);
  const compared = results.reduce((sum, r) => sum + r.compared, 0);
  const pct = compared === 0 ? 0 : (matched / compared) * 100;
  const medianMs = median(results.flatMap((r) => (r.latencyMs === null ? [] : [r.latencyMs])));
  const passed = pct >= PASS_THRESHOLD_PCT;

  console.log(
    `\nSummary: ${matched}/${compared} fields match (${pct.toFixed(1)}%, threshold ${PASS_THRESHOLD_PCT}%) — ${passed ? 'PASS' : 'FAIL'}; ` +
      `median latency ${medianMs === null ? 'n/a' : `${medianMs} ms`} (target < ${MEDIAN_TARGET_MS} ms).`,
  );
  if (options.out) {
    fs.mkdirSync(path.dirname(path.resolve(options.out)), { recursive: true });
    fs.writeFileSync(options.out, markdownReport({ modelId, results, matched, compared, pct, medianMs, passed }), 'utf8');
    console.log(`Report written to ${options.out}`);
  }
  return passed ? 0 : 1;
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (err) => {
    console.error('verify-bedrock failed:', err);
    process.exitCode = 1;
  },
);
