const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');
const { IncomingMessage, ServerResponse } = require('node:http');
const { Socket } = require('node:net');

if (process.env.NODE_ENV !== 'test' || !process.env.DATABASE_URL) {
    throw new Error('Run with NODE_ENV=test and a disposable DATABASE_URL.');
}

process.env.ADMIN_SIEM_SIGNING_MODE = 'enforce';
process.env.ADMIN_SIEM_SIGNING_SECRET = 'synthetic-siem-signing-secret-only';
process.env.ADMIN_STEP_UP_MODE = 'off';
process.env.ADMIN_ENDPOINT_POLICY_MODE = 'monitor';
process.env.SECURITY_ALERT_WEBHOOK_URL = '';
for (const name of ['JWT_SECRET', 'EMAIL_LOOKUP_PEPPER', 'EMAIL_ENCRYPTION_KEY', 'DATA_AT_REST_KEY']) {
    process.env[name] = randomBytes(32).toString('hex');
}

const prisma = require('../prisma/client');
const { appendOrganizationAuditEvent, buildAuditChainPayload } = require('../org/v3/auditLedger');
const { updateOrganizationPrivateMetadata } = require('../org/privateMetadataStore');
const incidentService = require('../admin/adminIncidentService');
const { createApp } = require('../server');
const { createSessionToken, createCsrfToken, hashSessionToken } = require('../lib/session');

function postJson(app, url, headers, json) {
    return new Promise((resolve, reject) => {
        const socket = new Socket();
        const req = new IncomingMessage(socket);
        const body = Buffer.from(JSON.stringify(json));
        req.method = 'POST';
        req.url = url;
        req.headers = { ...headers, 'content-type': 'application/json', 'content-length': String(body.length) };
        const res = new ServerResponse(req);
        res.end = (raw) => {
            socket.destroy();
            resolve({ status: res.statusCode, body: JSON.parse(raw.toString()) });
        };
        app(req, res, (error) => {
            socket.destroy();
            reject(error ?? new Error('Incident request did not return a response.'));
        });
        req.push(body);
        req.push(null);
    });
}

async function run() {
    const fixtureId = randomUUID();
    const user = await prisma.user.create({ data: {
        emailLookupHash: fixtureId, emailEncrypted: 'fixture-email',
        passwordHash: 'fixture-auth', recoveryHash: 'fixture-recovery',
    } });
    const organization = await prisma.organization.create({ data: {
        name: 'Synthetic audit fixture', slug: fixtureId, createdByUserId: user.id,
    } });
    const organizationId = organization.id;
    await updateOrganizationPrivateMetadata(prisma, organizationId, null, 'synthetic-new-ciphertext');
    await assert.rejects(
        updateOrganizationPrivateMetadata(prisma, organizationId, null, 'synthetic-stale-ciphertext'),
        { code: 'ORG_METADATA_CONFLICT', statusCode: 409 },
    );
    const saved = await prisma.organization.findUniqueOrThrow({ where: { id: organizationId } });
    assert.equal(saved.encryptedPrivateMetadata, 'synthetic-new-ciphertext');

    const append = (actionType, signForSiem = false) => prisma.$transaction((tx) => (
        appendOrganizationAuditEvent(tx, { organizationId, actionType }, { signForSiem })
    ));
    await append('admin_settings_changed', true);
    await append('report_generated');
    await append('billing_webhook_event_processed');
    await append('admin_incident_case_created', true);
    const rows = await prisma.organizationActivityLog.findMany({
        where: { organizationId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    assert.equal(rows.length, 4);
    let previousChainHash = '';
    const siemEvents = [];
    for (const row of rows) {
        const { auditChain, ...metadata } = JSON.parse(row.metadataJson);
        assert.deepEqual(auditChain, { v: 1, ...buildAuditChainPayload({ ...row, metadata, previousChainHash }) });
        previousChainHash = auditChain.chainHash;
        if (metadata.siemEvent) siemEvents.push(metadata.siemEvent);
    }
    assert.deepEqual(siemEvents.map((event) => event.sequence), [1, 2]);
    assert.equal(siemEvents[1].previousEventDigest, siemEvents[0].eventDigest);

    const incident = incidentService.createIncidentFromInput({
        title: 'Maintenance 100% complete', responderMemberIds: ['fixture-member-longer'],
    }, { actorMemberId: 'fixture-owner' }).incident;
    const message = 'x'.repeat(450);
    const withNote = incidentService.appendIncidentTimelineNote(incident, { message }).incident;
    await incidentService.upsertAdminIncidentCaseInStore(prisma, organizationId, withNote);
    const listed = await incidentService.listAdminIncidentCasesFromStore(prisma, organizationId, { query: '100%' });
    assert.equal(listed.length, 1);
    assert.equal(listed[0].timeline.at(-1).message, message);
    assert.equal((await incidentService.listAdminIncidentCasesFromStore(prisma, organizationId, { query: '100_' })).length, 0);
    assert.equal((await incidentService.listAdminIncidentCasesFromStore(prisma, organizationId, { responderMemberId: 'fixture-member' })).length, 0);
    assert.equal((await incidentService.listAdminIncidentCasesFromStore(prisma, organizationId, { responderMemberId: 'fixture-member-longer' })).length, 1);

    await updateOrganizationPrivateMetadata(prisma, organizationId, 'synthetic-new-ciphertext', null);
    const owner = await prisma.organizationMember.create({ data: {
        organizationId, userId: user.id, role: 'owner', status: 'active', joinedAt: new Date(),
    } });
    const device = await prisma.userDevice.create({ data: {
        userId: user.id, deviceId: randomUUID(), deviceNumber: 1, label: 'Fixture device',
    } });
    const sid = createSessionToken();
    const csrf = createCsrfToken();
    await prisma.userSession.create({ data: {
        userId: user.id, deviceId: device.id, sessionTokenHash: hashSessionToken(sid),
        csrfTokenHash: hashSessionToken(csrf), expiresAt: new Date(Date.now() + 60_000),
    } });
    const headers = { cookie: `zk_sid=${sid}; zk_csrf=${csrf}`, 'x-device-id': device.deviceId, 'x-csrf-token': csrf };
    const app = createApp();
    const incidentsUrl = `/api/admin/organizations/${organizationId}/incidents`;
    const unknown = randomUUID();
    const invalid = await postJson(app, incidentsUrl, headers, { title: 'Fixture incident', ownerMemberId: unknown });
    assert.equal(invalid.status, 400);
    assert.deepEqual(invalid.body.missingMemberIds, [unknown]);
    const created = await postJson(app, incidentsUrl, headers, { title: 'Fixture incident', ownerMemberId: owner.id });
    assert.equal(created.status, 201);
    assert.equal(created.body.incident.ownerMemberId, owner.id);
    const rejectedAssignment = await postJson(app, `${incidentsUrl}/${created.body.incident.id}/assign`, headers, {
        ownerMemberId: owner.id, responderMemberIds: [unknown],
    });
    assert.equal(rejectedAssignment.status, 400);
    assert.deepEqual(rejectedAssignment.body.missingMemberIds, [unknown]);
    console.log('PASS: stale metadata writes, interleaved audit and SIEM events, and incident routes, timeline and filters.');
}

run().catch((error) => {
    console.error(error);
    process.exitCode = 1;
}).finally(() => prisma.$disconnect());
