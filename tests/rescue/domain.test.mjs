import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateRequest, transition, distanceKm, quoteTotal } from '../../src/lib/rescue/domain.mjs';
test('valid public request', () => assert.equal(validateRequest({ phone: '0912345678', latitude: 21.03, longitude: 105.8, incident: 'battery' }).phone, '0912345678'));
test('reject invalid coordinates and phone', () => assert.throws(() => validateRequest({ phone: '1', latitude: 91, longitude: 0, incident: 'battery' })));
test('departure requires accepted current quote and assignment', () => { assert.throws(() => transition('ready', 'en_route', { quoteAccepted: false, assignmentAccepted: true })); assert.equal(transition('ready', 'en_route', { quoteAccepted: true, assignmentAccepted: true }), 'en_route'); });
test('customer cancellation not allowed after departure', () => assert.throws(() => transition('en_route', 'cancelled', { customer: true })));
test('quote total integer VND', () => { assert.equal(quoteTotal([{ description: 'Phí xe', amount: 100000 }, { description: 'Công', amount: 200000 }]), 300000); assert.throws(() => quoteTotal([{ description: 'A', amount: -1 }])); });
test('distance known one degree latitude', () => assert.ok(Math.abs(distanceKm(0, 0, 1, 0) - 111.195) < 0.1));
