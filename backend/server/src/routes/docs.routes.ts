import { Router } from 'express';
import swaggerUi from 'swagger-ui-express';

export const docsRouter = Router();

export const openApiSpec = {
  openapi: '3.0.0',
  info: {
    title: 'Maygam SMS Gateway API',
    version: '2.0.0',
    description:
      'Independent Maygam SMS Gateway REST API covering Public Client Messaging API, Android SIM Gateway Device & Direct Connect API, Webhook Signatures, and Gateway Administration.\n\n' +
      'Note on `sender`: Android SIM devices always send SMS through the phone carrier using the SIM MSISDN; an optional `sender` field is stored strictly as job metadata and cannot override the SIM carrier caller ID.'
  },
  servers: [{ url: '/api/v1', description: 'API v1 Root' }],
  paths: {
    '/health': {
      get: { summary: 'Liveness probe', responses: { '200': { description: 'Process alive' } } }
    },
    '/ready': {
      get: {
        summary: 'Readiness probe (PostgreSQL + AES-256-GCM encryption configuration)',
        responses: {
          '200': { description: 'Service ready' },
          '503': { description: 'Unavailable' }
        }
      }
    },
    '/sms/send': {
      post: {
        summary: 'Queue an SMS via Public REST API (supports Idempotency-Key & multi-segment SMS)',
        security: [{ bearerApiKey: [] }, { apiKeyAuth: [] }],
        responses: {
          '201': { description: 'SMS queued ({ success: true, job_id, status: "QUEUED" })' },
          '200': { description: 'Idempotent replay' },
          '400': { description: 'Validation error' },
          '401': { description: 'Invalid/expired API key' },
          '429': { description: 'Rate limit or daily/monthly quota exceeded' }
        }
      }
    },
    '/sms/status/{jobId}': {
      get: {
        summary: 'Retrieve current SMS delivery state and transition timeline',
        security: [{ bearerApiKey: [] }, { apiKeyAuth: [] }],
        parameters: [{ name: 'jobId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'Job status metadata' }, '404': { description: 'Not found' } }
      }
    },
    '/sms/history': {
      get: {
        summary: 'Paginated masked SMS job history for the authenticated client/API key',
        security: [{ bearerApiKey: [] }, { apiKeyAuth: [] }],
        responses: { '200': { description: 'Paginated history' } }
      }
    },
    '/devices': {
      get: {
        summary: 'List online/active Maygam Android gateway devices',
        security: [{ bearerApiKey: [] }, { apiKeyAuth: [] }],
        responses: { '200': { description: 'Device list' } }
      }
    },
    '/webhooks': {
      post: {
        summary: 'Register a signed HTTPS client webhook',
        security: [{ bearerApiKey: [] }, { apiKeyAuth: [] }],
        responses: { '201': { description: 'Webhook created' } }
      },
      get: {
        summary: 'List registered webhooks for this API client',
        security: [{ bearerApiKey: [] }, { apiKeyAuth: [] }],
        responses: { '200': { description: 'Webhook list' } }
      }
    },
    '/sms-gateway/pairing-sessions': {
      post: {
        summary: 'Initiate an Android Direct Connect pairing session',
        responses: { '201': { description: 'Session created with short-lived pairingCode & sessionSecret' } }
      }
    },
    '/sms-gateway/pairing-sessions/{sessionId}/complete': {
      post: {
        summary: 'Poll/complete an approved Direct Connect session to exchange for deviceToken once',
        parameters: [{ name: 'sessionId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'Pending or approved with deviceId & deviceToken' } }
      }
    },
    '/sms-gateway/devices/pair': {
      post: {
        summary: 'Pair an Android gateway device with a one-time admin code',
        responses: { '200': { description: 'Returns deviceId and deviceToken once' } }
      }
    },
    '/sms-gateway/devices/heartbeat': {
      post: {
        summary: 'Report Android device heartbeat, SIM slots, and model diagnostics',
        security: [{ deviceBearerAuth: [] }],
        responses: { '200': { description: 'Heartbeat recorded' } }
      }
    },
    '/sms-gateway/jobs/next': {
      get: {
        summary: 'Atomically lease the next pending SMS job (FOR UPDATE SKIP LOCKED)',
        security: [{ deviceBearerAuth: [] }],
        responses: { '200': { description: 'Leased job or null' } }
      }
    },
    '/sms-gateway/jobs/{jobId}/result': {
      post: {
        summary: 'Report SENDING, SENT_TO_MODEM / SUBMITTED, DELIVERED, FAILED, UNKNOWN, or EXPIRED',
        security: [{ deviceBearerAuth: [] }],
        parameters: [{ name: 'jobId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'Transition recorded' }, '409': { description: 'Invalid transition' } }
      }
    },
    '/sms-gateway/devices/revoke': {
      post: {
        summary: 'Self-revoke the authenticated Android device',
        security: [{ deviceBearerAuth: [] }],
        responses: { '200': { description: 'Revoked' } }
      }
    },
    '/auth/admin/login': {
      post: { summary: 'Gateway administrator login', responses: { '200': { description: 'Signed in' } } }
    },
    '/auth/admin/me': {
      get: {
        summary: 'Current admin profile',
        security: [{ adminCookieAuth: [] }, { adminBearerAuth: [] }],
        responses: { '200': { description: 'Admin profile' } }
      }
    },
    '/auth/admin/change-password': {
      post: {
        summary: 'Update gateway administrator password',
        security: [{ adminCookieAuth: [] }, { adminBearerAuth: [] }],
        responses: { '200': { description: 'Password updated' } }
      }
    },
    '/admin/sms-gateway/stats': {
      get: {
        summary: 'Gateway overview KPIs',
        security: [{ adminCookieAuth: [] }, { adminBearerAuth: [] }],
        responses: { '200': { description: 'Dashboard summary' } }
      }
    },
    '/admin/sms-gateway/analytics': {
      get: {
        summary: 'Time-series analytics for Admin Panel',
        security: [{ adminCookieAuth: [] }, { adminBearerAuth: [] }],
        responses: { '200': { description: 'Daily metrics' } }
      }
    },
    '/admin/sms-gateway/clients': {
      get: {
        summary: 'List API clients',
        security: [{ adminCookieAuth: [] }, { adminBearerAuth: [] }],
        responses: { '200': { description: 'Client list' } }
      },
      post: {
        summary: 'Register a new API client',
        security: [{ adminCookieAuth: [] }, { adminBearerAuth: [] }],
        responses: { '201': { description: 'Client created' } }
      }
    },
    '/admin/sms-gateway/api-keys': {
      get: {
        summary: 'List API keys (prefix only)',
        security: [{ adminCookieAuth: [] }, { adminBearerAuth: [] }],
        responses: { '200': { description: 'API keys' } }
      },
      post: {
        summary: 'Create scoped API key (raw key shown once)',
        security: [{ adminCookieAuth: [] }, { adminBearerAuth: [] }],
        responses: { '201': { description: 'API key created' } }
      }
    },
    '/admin/sms-gateway/webhooks/deliveries': {
      get: {
        summary: 'Inspect signed webhook delivery attempts',
        security: [{ adminCookieAuth: [] }, { adminBearerAuth: [] }],
        responses: { '200': { description: 'Deliveries list' } }
      }
    }
  },
  components: {
    securitySchemes: {
      bearerApiKey: { type: 'http', scheme: 'bearer' },
      apiKeyAuth: { type: 'apiKey', in: 'header', name: 'X-API-Key' },
      deviceBearerAuth: { type: 'http', scheme: 'bearer' },
      adminCookieAuth: { type: 'apiKey', in: 'cookie', name: 'admin_token' },
      adminBearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' }
    }
  }
};

export const integrationExamples = {
  note: 'Carrier SIMs originate messages from the paired SIM MSISDN. Never put credentials in client browser code.',
  webhookVerification:
    'Verify X-SMS-Gateway-Signature formatted as t=<unix_sec>,v1=<hex_hmac_sha256> over `${t}.${rawBody}` using crypto.timingSafeEqual.',
  curl: `curl -X POST "https://<YOUR_MAYGAM_HOST>/api/v1/sms/send" \\
  -H "Authorization: Bearer YOUR_MAYGAM_API_KEY" \\
  -H "Content-Type: application/json" \\
  -H "Idempotency-Key: otp-user-123-01" \\
  -d '{"to":"+919876543210","message":"Your verification code is 123456"}'`,
  javascript: `const res = await fetch("https://<YOUR_MAYGAM_HOST>/api/v1/sms/send", {
  method: "POST",
  headers: {
    "Authorization": "Bearer YOUR_MAYGAM_API_KEY",
    "Content-Type": "application/json",
    "Idempotency-Key": "otp-user-123-01"
  },
  body: JSON.stringify({
    to: "+919876543210",
    message: "Your verification code is 123456"
  })
});
const data = await res.json(); // { success: true, job_id: "...", status: "QUEUED" }`,
  php: `<?php
$ch = curl_init("https://<YOUR_MAYGAM_HOST>/api/v1/sms/send");
curl_setopt_array($ch, [
  CURLOPT_POST => true,
  CURLOPT_RETURNTRANSFER => true,
  CURLOPT_HTTPHEADER => [
    "Authorization: Bearer YOUR_MAYGAM_API_KEY",
    "Content-Type: application/json",
    "Idempotency-Key: otp-user-123-01"
  ],
  CURLOPT_POSTFIELDS => json_encode([
    "to" => "+919876543210",
    "message" => "Your verification code is 123456"
  ])
]);
$response = curl_exec($ch);`
};

docsRouter.get('/spec.json', (_req, res) => {
  res.json(openApiSpec);
});

docsRouter.get('/json', (_req, res) => {
  res.json(openApiSpec);
});

docsRouter.get('/examples', (_req, res) => {
  res.json({ success: true, data: integrationExamples });
});

docsRouter.use('/', swaggerUi.serve, swaggerUi.setup(openApiSpec));
