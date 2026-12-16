# Maygam SMS Gateway — Public REST API Guide

Client applications and external websites authenticate exclusively over HTTPS to the Maygam backend using an issued scoped API key (`Authorization: Bearer MAYGAM_API_KEY`). Websites never communicate directly with Android devices.

## Authentication & Base URL

```text
Base URL: https://<your-verified-maygam-host>/api/v1
Header:   Authorization: Bearer <MAYGAM_API_KEY>
```

Available scopes: `sms:write`, `sms:read`, `devices:read`, `webhooks:write`.

## Carrier & SIM Sender Note

An optional `sender` label in `POST /sms/send` is recorded as metadata for auditing. Physical Android SIM cards always transmit using the SIM's carrier-provisioned phone number—arbitrary alphanumeric sender IDs are **not** supported by consumer SIM cards or Android telephony APIs.

---

## Endpoints

- `POST /api/v1/sms/send` — Queue an SMS message (`to`, `message`, optional `sender`, `purpose`, `idempotencyKey`, `webhookUrl`, `ttlSeconds`)
- `GET /api/v1/sms/status/:jobId` — Retrieve status (`QUEUED`, `SENDING`, `SENT_TO_MODEM`, `DELIVERED`, `FAILED`, `UNKNOWN`, `EXPIRED`)
- `GET /api/v1/sms/history?page=1&limit=20` — Paginated SMS job ledger for the calling API key/client
- `GET /api/v1/devices` — Read non-sensitive readiness of paired Android SIM nodes
- `POST /api/v1/webhooks` — Register an HTTPS webhook endpoint
- `GET /api/v1/webhooks` & `DELETE /api/v1/webhooks/:id` — Manage registered webhooks

---

## Code Examples

### cURL

```bash
curl -X POST https://<your-verified-maygam-host>/api/v1/sms/send \
  -H "Authorization: Bearer YOUR_MAYGAM_API_KEY" \
  -H "Idempotency-Key: order-9042-otp" \
  -H "Content-Type: application/json" \
  -d '{
    "to": "+919876543210",
    "message": "Your verification code is 123456"
  }'
```

### JavaScript (Node.js / Server-Side)

```javascript
const response = await fetch('https://<your-verified-maygam-host>/api/v1/sms/send', {
  method: 'POST',
  headers: {
    'Authorization': `Bearer ${process.env.MAYGAM_API_KEY}`,
    'Idempotency-Key': 'otp-user-42-attempt-1',
    'Content-Type': 'application/json'
  },
  body: JSON.stringify({
    to: '+919876543210',
    message: 'Your verification code is 123456'
  })
});

const result = await response.json();
// { success: true, job_id: "job_...", status: "QUEUED", segment_count: 1, ... }
```

### PHP

```php
<?php
$ch = curl_init('https://<your-verified-maygam-host>/api/v1/sms/send');
curl_setopt_array($ch, [
    CURLOPT_POST => true,
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_HTTPHEADER => [
        'Authorization: Bearer ' . getenv('MAYGAM_API_KEY'),
        'Content-Type: application/json',
    ],
    CURLOPT_POSTFIELDS => json_encode([
        'to' => '+919876543210',
        'message' => 'Your verification code is 123456',
    ]),
]);
$raw = curl_exec($ch);
curl_close($ch);
$data = json_decode($raw, true);
```

---

## Webhook HMAC Signature Verification

Maygam signs every webhook request body with `X-SMS-Gateway-Signature: t=<unix_sec>,v1=<hmac_sha256_hex>`.
Verify by computing `HMAC_SHA256(secret, "${timestamp}.${rawBody}")` using constant-time comparison and rejecting stale timestamps (`|now - timestamp| > 300s`).
