# `cleardesk-bedrock-proxy` (AWS Lambda → Amazon Bedrock Converse)

The ClearDesk server never holds AWS keys. It calls this Lambda Function URL with a shared secret,
and the Lambda calls Bedrock through its own IAM role (`hackathon-bedrock-lambda`).

```
Lightsail app ──POST + X-Proxy-Secret──▶ Lambda Function URL ──IAM role──▶ Bedrock Converse (Nova Lite)
```

Only `index.mjs` is deployed. `index.d.mts` exists for `tests/lambda-proxy.test.ts` and can be ignored in Lambda.

## What the handler enforces

The Function URL uses `AuthType NONE`, so the handler is the only gate.

| Rule | Behaviour |
| :--- | :--- |
| Secret | `X-Proxy-Secret` compared in constant time. No `PROXY_SECRET` configured → every call is `401` (fail closed). |
| Model | Always `apac.amazon.nova-lite-v1:0`. A `modelId` sent by the caller is ignored. |
| Output size | `maxTokens` clamped to `1500` (default `600`), `temperature` to `0..1`. |
| Input size | ≤ 4 messages, ≤ 6 blocks each, ≤ 2 images (≤ 3.5MB each, png/jpeg/webp), text ≤ 30 000 chars. |
| Tools | `toolConfig`, guardrails and every unknown field are dropped. |
| Images | `bytesBase64` is turned into a `Buffer` for Converse (the app sends JSON). |

Responses:

| Status | Body | Meaning |
| :--- | :--- | :--- |
| `200` | the Converse response, unchanged | success |
| `400` | `{ "error": "BAD_REQUEST", "code": "<CODE>" }` | malformed JSON or a request outside the limits (`INVALID_JSON`, `EMPTY_BODY`, `INVALID_MESSAGES`, `INVALID_IMAGE_BLOCK`, `IMAGE_TOO_LARGE`, `TOO_MANY_IMAGES`, …) |
| `401` | `{ "error": "UNAUTHORIZED" }` | missing or wrong secret |
| `502` | `{ "error": "BEDROCK_ERROR", "code": "<ErrorClass>" }` | Bedrock failed (for example `ThrottlingException`). The error message is never returned. |

The app treats any non-2xx as a failed provider and falls back (Bedrock → Gemini → deterministic).
Prompts and images can contain PII, so the handler logs only the error class and the AWS status code.

## Configuration

| Setting | Value | Note |
| :--- | :--- | :--- |
| Runtime | Node.js 22.x | The AWS SDK v3 is included in the runtime. |
| Region | `ap-southeast-1` | |
| Handler | `index.handler` | file `index.mjs` |
| Timeout | `30s` | The app gives up after 15s per provider. |
| Memory | **256–512MB** | `128MB` is tight for a 3MB image (base64 string + `Buffer` + SDK re-encoding) and slows cold starts. After a run with the largest sample, check `Max Memory Used` in the CloudWatch `REPORT` line (target: below ~70% of the setting). |
| Reserved concurrency | `5` if the account allows it | A new account must keep at least 100 unreserved executions, so the setting may be refused. Then rely on the app rate limit and the AWS Budget alerts. |
| Function URL | `AuthType NONE` | `AWS_IAM` would force static AWS keys onto the VM, which this design avoids. |
| Environment | `PROXY_SECRET` (required), `BEDROCK_REGION` (default `ap-southeast-1`) | |

Current setup, as reported on 01/12: timeout `30s`, memory `128MB`, concurrency unreserved.
Raise the memory when you deploy this version.

## Deploy or update

Console: Lambda → `cleardesk-bedrock-proxy` → Code → replace the content of `index.mjs` with this folder's
`index.mjs` → Deploy. Then Configuration → General configuration → Memory.

CLI (needs AWS credentials on your own machine, never on the server):

```bash
cd deploy/lambda-bedrock-proxy
zip -j /tmp/cleardesk-bedrock-proxy.zip index.mjs
aws lambda update-function-code --function-name cleardesk-bedrock-proxy \
  --zip-file fileb:///tmp/cleardesk-bedrock-proxy.zip --region ap-southeast-1
aws lambda update-function-configuration --function-name cleardesk-bedrock-proxy \
  --memory-size 512 --timeout 30 --region ap-southeast-1
```

## Rotate `PROXY_SECRET`

Rotate after a demo recording or screenshot that may have shown it.

1. Generate a value on your machine: `openssl rand -hex 32`.
2. Lambda → Configuration → Environment variables → set `PROXY_SECRET` to it.
3. On the Lightsail VM set the same value as `BEDROCK_PROXY_SECRET` in `/opt/cleardesk/.env.prod`, then
   run `docker compose up -d` in `/opt/cleardesk`.
4. Check `GET /api/health`: `aiProviderConfigured` should be `true`.

Between steps 2 and 3 the app falls back to the deterministic provider, so the demo keeps working.

## Try it with `curl`

The secret comes from your shell environment, so it never lands in a file or in shell history:

```bash
read -rs PROXY_SECRET   # paste the secret, press Enter
export PROXY_SECRET
export PROXY_URL='https://<your-function-url>.lambda-url.ap-southeast-1.on.aws/'

# 200: a short answer from Nova Lite
curl -sS -X POST "$PROXY_URL" -H "content-type: application/json" -H "x-proxy-secret: $PROXY_SECRET" \
  -d '{"messages":[{"role":"user","content":[{"text":"Trả lời đúng một từ: xin chào"}]}]}'

# 401: no secret
curl -sS -o /dev/null -w '%{http_code}\n' -X POST "$PROXY_URL" -d '{}'

# 400: wrong shape
curl -sS -X POST "$PROXY_URL" -H "x-proxy-secret: $PROXY_SECRET" -d '{"messages":[]}'
```

Full check with the five sample images (reads `BEDROCK_PROXY_URL` and `BEDROCK_PROXY_SECRET` from the
environment, prints no secret):

```bash
BEDROCK_PROXY_URL="$PROXY_URL" BEDROCK_PROXY_SECRET="$PROXY_SECRET" \
  npx tsx scripts/verify-bedrock.mjs --out docs/ocr-verification.md
```

## Tests

`npm test` runs `tests/lambda-proxy.test.ts` with the SDK mocked. It covers the 401 cases, the forced model,
the `maxTokens` clamp, the base64 → `Buffer` conversion, 400 for bad input, no error-message leak, and that
the five real sample images pass validation. `@aws-sdk/client-bedrock-runtime` stays in `devDependencies`
because only this folder and that test use it.
