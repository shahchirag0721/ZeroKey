const assert = require('node:assert/strict');
const http = require('node:http');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'jwtsecrettestpepper-0123456789abcdef';
process.env.EMAIL_LOOKUP_PEPPER = process.env.EMAIL_LOOKUP_PEPPER || 'emaillookuptestpepper-0123456789abcdef';
process.env.EMAIL_ENCRYPTION_KEY = process.env.EMAIL_ENCRYPTION_KEY || 'emailencryptiontestkey-0123456789abcdef';
process.env.DATA_AT_REST_KEY = process.env.DATA_AT_REST_KEY || 'atresttestkey-0123456789abcdef';

const { createApp } = require('../server');
const prisma = require('../prisma/client');
const { encryptEmail, hashEmailLookup } = require('../lib/security');
const { hashAuthVerifier, hashRecoveryVerifier } = require('../lib/secretHash');
const { createCsrfToken, createSessionToken, hashSessionToken } = require('../lib/session');

let baseUrl = 'http://127.0.0.1:0';

function buildCookieHeader(cookieMap) {
    return Object.entries(cookieMap || {})
        .filter(([, value]) => typeof value === 'string' && value.length > 0)
        .map(([key, value]) => `${key}=${value}`)
        .join('; ');
}

function request(path, options = {}) {
    const url = new URL(`${baseUrl}${path}`);
    const method = options.method || 'GET';
    const headers = { ...(options.headers || {}) };
    const body = options.body || null;
    const payload = body ? (typeof body === 'string' ? body : JSON.stringify(body)) : null;
    if (payload && !headers['Content-Length'] && !headers['content-length']) {
        headers['Content-Length'] = Buffer.byteLength(payload);
    }
    if (payload && !headers['Content-Type'] && !headers['content-type']) {
        headers['Content-Type'] = 'application/json';
    }
    headers.Connection = 'close';

    return new Promise((resolve, reject) => {
        const req = http.request(
            {
                hostname: url.hostname,
                port: url.port,
                path: `${url.pathname}${url.search}`,
                method,
                headers,
            },
            (res) => {
                const chunks = [];
                res.on('data', (chunk) => chunks.push(chunk));
                res.on('end', () => {
                    const rawBody = Buffer.concat(chunks).toString('utf8');
                    let parsedBody = rawBody;
                    try {
                        parsedBody = JSON.parse(rawBody);
                    } catch (_error) {
                        // Keep raw text when non-JSON.
                    }
                    resolve({
                        status: res.statusCode || 0,
                        headers: res.headers,
                        body: parsedBody,
                    });
                });
            }
        );
        req.on('error', reject);
        if (payload) req.write(payload);
        req.end();
    });
}

async function seedUserWithSession(suffix, label) {
    const email = `admin-incident-endpoints-${label}-${suffix}@example.com`;
    const deviceId = `admin-incident-endpoints-device-${label}-${suffix}`;
    const sessionToken = createSessionToken();
    const csrfToken = createCsrfToken();

    const user = await prisma.user.create({
        data: {
            emailLookupHash: hashEmailLookup(email),
            emailEncrypted: encryptEmail(email),
            passwordHash: hashAuthVerifier(`AdminIncidentEndpointsPassword!${label}-${suffix}`),
            recoveryHash: hashRecoveryVerifier(`ADMIN-INCIDENT-ENDPOINTS-RECOVERY-${label}-${suffix}`),
        },
    });
    const device = await prisma.userDevice.create({
        data: {
            userId: user.id,
            deviceId,
            deviceNumber: 1,
            label: `Admin Incident Endpoints ${label} Device`,
        },
    });
    await prisma.userSession.create({
        data: {
            userId: user.id,
            deviceId: device.id,
            sessionTokenHash: hashSessionToken(sessionToken),
            csrfTokenHash: hashSessionToken(csrfToken),
            expiresAt: new Date(Date.now() + (60 * 60 * 1000)),
            stepUpAt: new Date(),
            stepUpMethod: 'totp',
        },
    });

    return {
        userId: user.id,
        readHeaders: {
            Cookie: buildCookieHeader({ zk_sid: sessionToken }),
            'x-device-id': deviceId,
        },
        writeHeaders: {
            Cookie: buildCookieHeader({ zk_sid: sessionToken, zk_csrf: csrfToken }),
            'x-device-id': deviceId,
            'x-csrf-token': csrfToken,
        },
    };
}

async function cleanupFixture(fixture) {
    if (!fixture) return;
    if (fixture.organizationId) {
        await prisma.organization.deleteMany({
            where: { id: fixture.organizationId },
        }).catch(() => null);
    }
    if (Array.isArray(fixture.userIds) && fixture.userIds.length > 0) {
        await prisma.user.deleteMany({
            where: {
                id: {
                    in: fixture.userIds.filter(Boolean),
                },
            },
        }).catch(() => null);
    }
}

async function run() {
    const previousStepUpMode = process.env.ADMIN_STEP_UP_MODE;
    const previousPolicyMode = process.env.ADMIN_ENDPOINT_POLICY_MODE;
    const previousAuditExportSigningSecret = process.env.ADMIN_AUDIT_EXPORT_SIGNING_SECRET;
    const previousAuditExportSigningKeyId = process.env.ADMIN_AUDIT_EXPORT_SIGNING_KEY_ID;
    process.env.ADMIN_STEP_UP_MODE = 'off';
    process.env.ADMIN_ENDPOINT_POLICY_MODE = 'monitor';
    process.env.ADMIN_AUDIT_EXPORT_SIGNING_SECRET = 'admin-incident-export-signing-secret-v1';
    process.env.ADMIN_AUDIT_EXPORT_SIGNING_KEY_ID = 'admin-incident-export-test-v1';

    const app = createApp();
    const server = await new Promise((resolve) => {
        const instance = app.listen(0, () => resolve(instance));
    });
    const address = server.address();
    const actualPort = typeof address === 'object' && address ? address.port : 0;
    baseUrl = `http://127.0.0.1:${actualPort}`;

    let fixture = null;
    try {
        const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
        const ownerActor = await seedUserWithSession(suffix, 'owner');
        const managerActor = await seedUserWithSession(suffix, 'manager');
        const organization = await prisma.organization.create({
            data: {
                name: `Admin Incident Endpoints Org ${suffix}`,
                slug: `admin-incident-endpoints-org-${suffix}`.slice(0, 80),
                createdByUserId: ownerActor.userId,
            },
        });
        const ownerMembership = await prisma.organizationMember.create({
            data: {
                organizationId: organization.id,
                userId: ownerActor.userId,
                role: 'owner',
                status: 'active',
                joinedAt: new Date(),
            },
        });
        const managerMembership = await prisma.organizationMember.create({
            data: {
                organizationId: organization.id,
                userId: managerActor.userId,
                role: 'manager',
                status: 'active',
                joinedAt: new Date(),
            },
        });
        fixture = {
            organizationId: organization.id,
            userIds: [ownerActor.userId, managerActor.userId],
        };

        const managerReadEmpty = await request(
            `/api/admin/organizations/${fixture.organizationId}/incidents`,
            {
                method: 'GET',
                headers: managerActor.readHeaders,
            }
        );
        assert.equal(managerReadEmpty.status, 200, 'manager should read incident list');
        assert.equal(Array.isArray(managerReadEmpty.body?.incidents), true);
        assert.equal(Number(managerReadEmpty.body?.summary?.total || 0), 0);

        const managerCreateBlocked = await request(
            `/api/admin/organizations/${fixture.organizationId}/incidents`,
            {
                method: 'POST',
                headers: managerActor.writeHeaders,
                body: {
                    title: 'Manager should not open incident from admin route',
                    severity: 'high',
                },
            }
        );
        assert.equal(managerCreateBlocked.status, 403, 'manager must not create incident case');
        assert.equal(String(managerCreateBlocked.body?.code || ''), 'ADMIN_FORBIDDEN');

        const ownerCreateIncident = await request(
            `/api/admin/organizations/${fixture.organizationId}/incidents`,
            {
                method: 'POST',
                headers: ownerActor.writeHeaders,
                body: {
                    title: 'Suspicious bulk vault export activity',
                    summary: 'Automated anomaly detector flagged unusual export attempts.',
                    severity: 'critical',
                    category: 'data_access_anomaly',
                    tags: ['siem', 'export'],
                    affectedScopes: ['shared_vault:finance', 'integration:custom-webhook'],
                },
            }
        );
        assert.equal(ownerCreateIncident.status, 201, 'owner should create incident case');
        const incidentId = String(ownerCreateIncident.body?.incident?.id || '').trim();
        assert.ok(incidentId.length > 0, 'created incident id should be returned');
        assert.equal(String(ownerCreateIncident.body?.incident?.status || ''), 'open');
        assert.equal(String(ownerCreateIncident.body?.incident?.severity || ''), 'critical');

        const managerAssignBlocked = await request(
            `/api/admin/organizations/${fixture.organizationId}/incidents/${encodeURIComponent(incidentId)}/assign`,
            {
                method: 'POST',
                headers: managerActor.writeHeaders,
                body: {
                    ownerMemberId: managerMembership.id,
                    responderMemberIds: [managerMembership.id],
                    note: 'manager should not assign incident responders',
                },
            }
        );
        assert.equal(managerAssignBlocked.status, 403, 'manager must not update incident assignment');
        assert.equal(String(managerAssignBlocked.body?.code || ''), 'ADMIN_FORBIDDEN');

        const ownerAssignIncident = await request(
            `/api/admin/organizations/${fixture.organizationId}/incidents/${encodeURIComponent(incidentId)}/assign`,
            {
                method: 'POST',
                headers: ownerActor.writeHeaders,
                body: {
                    ownerMemberId: ownerMembership.id,
                    responderMemberIds: [managerMembership.id],
                    note: 'Owner assigned response lead and responder.',
                },
            }
        );
        assert.equal(ownerAssignIncident.status, 200, 'owner should update incident assignment');
        assert.equal(String(ownerAssignIncident.body?.incident?.ownerMemberId || ''), ownerMembership.id);
        assert.deepEqual(ownerAssignIncident.body?.incident?.responderMemberIds || [], [managerMembership.id]);

        const ownerTimelineEvent = await request(
            `/api/admin/organizations/${fixture.organizationId}/incidents/${encodeURIComponent(incidentId)}/events`,
            {
                method: 'POST',
                headers: ownerActor.writeHeaders,
                body: {
                    type: 'containment_note',
                    message: 'Temporary export controls enabled while investigation proceeds.',
                },
            }
        );
        assert.equal(ownerTimelineEvent.status, 201, 'owner should append incident timeline event');
        assert.equal(String(ownerTimelineEvent.body?.event?.type || ''), 'containment_note');
        assert.equal(
            Number(ownerTimelineEvent.body?.incident?.timeline?.length || 0) >= 3,
            true,
            'timeline should include created, assignment and note events'
        );

        const ownerReadBySeverity = await request(
            `/api/admin/organizations/${fixture.organizationId}/incidents?severity=critical`,
            {
                method: 'GET',
                headers: ownerActor.readHeaders,
            }
        );
        assert.equal(ownerReadBySeverity.status, 200, 'owner should filter incidents by severity');
        assert.equal(Number(ownerReadBySeverity.body?.summary?.total || 0) >= 1, true);

        const ownerReadBySearchAndResponder = await request(
            `/api/admin/organizations/${fixture.organizationId}/incidents?severity=critical&category=data_access_anomaly&responderMemberId=${encodeURIComponent(managerMembership.id)}&q=bulk`,
            {
                method: 'GET',
                headers: ownerActor.readHeaders,
            }
        );
        assert.equal(ownerReadBySearchAndResponder.status, 200, 'owner should filter incidents by category/responder/search');
        assert.equal(Number(ownerReadBySearchAndResponder.body?.summary?.total || 0), 1);
        assert.equal(String(ownerReadBySearchAndResponder.body?.filters?.category || ''), 'data_access_anomaly');

        const managerStatusBlocked = await request(
            `/api/admin/organizations/${fixture.organizationId}/incidents/${encodeURIComponent(incidentId)}/status`,
            {
                method: 'POST',
                headers: managerActor.writeHeaders,
                body: {
                    status: 'investigating',
                    note: 'manager should not update status',
                },
            }
        );
        assert.equal(managerStatusBlocked.status, 403, 'manager must not update incident status');
        assert.equal(String(managerStatusBlocked.body?.code || ''), 'ADMIN_FORBIDDEN');

        const ownerInvestigating = await request(
            `/api/admin/organizations/${fixture.organizationId}/incidents/${encodeURIComponent(incidentId)}/status`,
            {
                method: 'POST',
                headers: ownerActor.writeHeaders,
                body: {
                    status: 'investigating',
                    note: 'Incident triage started.',
                },
            }
        );
        assert.equal(ownerInvestigating.status, 200, 'owner should update incident to investigating');
        assert.equal(String(ownerInvestigating.body?.incident?.status || ''), 'investigating');

        const ownerClosed = await request(
            `/api/admin/organizations/${fixture.organizationId}/incidents/${encodeURIComponent(incidentId)}/status`,
            {
                method: 'POST',
                headers: ownerActor.writeHeaders,
                body: {
                    status: 'closed',
                    note: 'Incident completed and postmortem archived.',
                },
            }
        );
        assert.equal(ownerClosed.status, 200, 'owner should close incident');
        assert.equal(String(ownerClosed.body?.incident?.status || ''), 'closed');

        const storedIncidentRows = await prisma.$queryRawUnsafe(
            'SELECT "id", "organizationId", "correlationId", "status", "severity", "responderMemberIdsJson" FROM "AdminIncidentCase" WHERE "organizationId" = ? AND "id" = ? LIMIT 1',
            fixture.organizationId,
            incidentId
        );
        const storedIncident = Array.isArray(storedIncidentRows) ? storedIncidentRows[0] : null;
        assert.ok(storedIncident, 'incident should be stored in normalized AdminIncidentCase table');
        assert.equal(String(storedIncident.status || ''), 'closed');
        assert.equal(String(storedIncident.severity || ''), 'critical');
        assert.equal(String(storedIncident.correlationId || '').startsWith('admin_incident_'), true);
        const storedResponders = JSON.parse(String(storedIncident.responderMemberIdsJson || '[]'));
        assert.deepEqual(storedResponders, [managerMembership.id]);

        const ownerSiemCorrelation = await request(
            `/api/admin/organizations/${fixture.organizationId}/incidents/${encodeURIComponent(incidentId)}/siem-correlation`,
            {
                method: 'GET',
                headers: ownerActor.readHeaders,
            }
        );
        assert.equal(ownerSiemCorrelation.status, 200, 'owner should read incident SIEM correlation bundle');
        assert.equal(String(ownerSiemCorrelation.body?.correlation?.correlationId || '').startsWith('admin_incident_'), true);
        const siemEvents = Array.isArray(ownerSiemCorrelation.body?.events)
            ? ownerSiemCorrelation.body.events
            : [];
        assert.equal(siemEvents.length >= 4, true, 'incident SIEM bundle should include create/assign/note/status events');
        const actionTypes = new Set(siemEvents.map((event) => String(event?.actionType || '')));
        assert.equal(actionTypes.has('admin_incident_case_created'), true);
        assert.equal(actionTypes.has('admin_incident_case_assignment_updated'), true);
        assert.equal(actionTypes.has('admin_incident_case_timeline_event_added'), true);
        assert.equal(actionTypes.has('admin_incident_case_status_updated'), true);
        for (const event of siemEvents) {
            assert.equal(
                event?.incidentCorrelation?.correlationId,
                ownerSiemCorrelation.body.correlation.correlationId,
                'incident SIEM event should carry stable correlation id'
            );
            assert.ok(Number(event?.siemEvent?.sequence || 0) > 0, 'incident SIEM event should include sequence');
            assert.ok(String(event?.siemEvent?.eventDigest || '').length > 0, 'incident SIEM event should include digest');
        }

        const ownerReadDefault = await request(
            `/api/admin/organizations/${fixture.organizationId}/incidents`,
            {
                method: 'GET',
                headers: ownerActor.readHeaders,
            }
        );
        assert.equal(ownerReadDefault.status, 200, 'owner should read default incident list');
        assert.equal(Number(ownerReadDefault.body?.summary?.total || 0), 0, 'closed incidents should be excluded by default');

        const ownerReadIncludeClosed = await request(
            `/api/admin/organizations/${fixture.organizationId}/incidents?includeClosed=true`,
            {
                method: 'GET',
                headers: ownerActor.readHeaders,
            }
        );
        assert.equal(ownerReadIncludeClosed.status, 200, 'owner should read closed incidents when requested');
        assert.equal(Number(ownerReadIncludeClosed.body?.summary?.total || 0), 1);
        assert.equal(String(ownerReadIncludeClosed.body?.incidents?.[0]?.status || ''), 'closed');

        const ownerIncidentExport = await request(
            `/api/admin/organizations/${fixture.organizationId}/incidents/export?includeClosed=true&severity=critical&q=bulk`,
            {
                method: 'GET',
                headers: ownerActor.readHeaders,
            }
        );
        assert.equal(ownerIncidentExport.status, 200, 'owner should export signed incident bundle');
        const signedExport = ownerIncidentExport.body?.signedExport || {};
        assert.equal(String(signedExport.kind || ''), 'zerokey-admin-incident-export-v1');
        assert.equal(Number(signedExport.recordCount || 0), 1);
        assert.equal(String(signedExport.signature?.algorithm || ''), 'hmac-sha256');
        assert.equal(String(signedExport.signature?.keyId || ''), 'admin-incident-export-test-v1');

        const ownerIncidentExportVerify = await request(
            `/api/admin/organizations/${fixture.organizationId}/incidents/export/verify`,
            {
                method: 'POST',
                headers: ownerActor.writeHeaders,
                body: {
                    signedExport,
                },
            }
        );
        assert.equal(ownerIncidentExportVerify.status, 200, 'owner should verify signed incident export');
        assert.equal(Boolean(ownerIncidentExportVerify.body?.verification?.valid), true);

        const tamperedIncidentExport = JSON.parse(JSON.stringify(signedExport));
        tamperedIncidentExport.records[0].status = 'open';
        const tamperedIncidentExportVerify = await request(
            `/api/admin/organizations/${fixture.organizationId}/incidents/export/verify`,
            {
                method: 'POST',
                headers: ownerActor.writeHeaders,
                body: {
                    signedExport: tamperedIncidentExport,
                },
            }
        );
        assert.equal(tamperedIncidentExportVerify.status, 200, 'tampered incident export verify should return verification result');
        assert.equal(Boolean(tamperedIncidentExportVerify.body?.verification?.valid), false);

        console.log('PASS: admin incident endpoints workflow checks');
    } finally {
        await cleanupFixture(fixture);
        await new Promise((resolve) => server.close(resolve));
        if (previousStepUpMode === undefined) delete process.env.ADMIN_STEP_UP_MODE;
        else process.env.ADMIN_STEP_UP_MODE = previousStepUpMode;
        if (previousPolicyMode === undefined) delete process.env.ADMIN_ENDPOINT_POLICY_MODE;
        else process.env.ADMIN_ENDPOINT_POLICY_MODE = previousPolicyMode;
        if (previousAuditExportSigningSecret === undefined) delete process.env.ADMIN_AUDIT_EXPORT_SIGNING_SECRET;
        else process.env.ADMIN_AUDIT_EXPORT_SIGNING_SECRET = previousAuditExportSigningSecret;
        if (previousAuditExportSigningKeyId === undefined) delete process.env.ADMIN_AUDIT_EXPORT_SIGNING_KEY_ID;
        else process.env.ADMIN_AUDIT_EXPORT_SIGNING_KEY_ID = previousAuditExportSigningKeyId;
    }
}

run().catch((error) => {
    console.error(`FAIL: ${error.stack || error.message}`);
    process.exitCode = 1;
}).finally(async () => {
    try {
        await prisma.$disconnect();
    } catch (_error) {
        // Ignore disconnect failures during teardown.
    }
});
