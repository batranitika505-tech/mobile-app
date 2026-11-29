jest.mock('../../lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    from: jest.fn(),
  },
}));

/**
 * Cloud Progress Service Unit Tests
 *
 * Verifies:
 * 1. Offline / failed fetch returns success: false with propagated error.
 * 2. Successful query with no row is distinguished from a failed query (data: null with success: true).
 * 3. Failed cloud save returns success: false with propagated error.
 * 4. Missing cloud record is initialized ONLY if its save succeeds.
 * 5. Successful fetch of existing record returns success: true.
 * 6. loadOrSyncCloudProgress never reports false-positive success when offline.
 */

function assertEqual<T>(actual: T, expected: T, message?: string) {
  if (actual !== expected) {
    throw new Error(
      `Assertion failed: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}. ${message || ''}`
    );
  }
}

function assertOk(value: unknown, message?: string): asserts value {
  if (!value) {
    throw new Error(`Assertion failed: value is not truthy. ${message || ''}`);
  }
}

interface AssertHelper {
  strictEqual<T>(actual: T, expected: T, message?: string): void;
  ok(value: unknown, message?: string): asserts value;
}

const assert: AssertHelper = {
  strictEqual: assertEqual,
  ok: assertOk,
};

import { cloudProgressService } from '../cloudProgressService';
import * as SupabaseModule from '../../lib/supabase';

async function runTests() {
  console.log('--- Running JalRakshak Cloud Progress Service Tests ---\n');

  const testUserId = 'test-auth-user-001';

  let mockSupabaseData: any = null;
  let mockSupabaseError: any = null;
  let mockUpsertError: any = null;

  const originalFrom = SupabaseModule.supabase?.from;

  if (SupabaseModule.supabase) {
    (SupabaseModule.supabase as any).from = (table: string) => ({
      select: (columns: string) => ({
        eq: (col: string, val: string) => ({
          maybeSingle: () =>
            Promise.resolve({
              data: mockSupabaseData,
              error: mockSupabaseError,
            }),
        }),
      }),
      upsert: (payload: any, options: any) =>
        Promise.resolve({
          data: null,
          error: mockUpsertError,
        }),
    });
  }

  // =========================================================================
  // Test Suite 1: fetchCloudProgress Error Handling vs Genuinely Missing Row
  // =========================================================================
  console.log('Suite 1: fetchCloudProgress Error Handling vs Missing Row Distinction');

  // Case 1.1: Offline / Database query error
  mockSupabaseData = null;
  mockSupabaseError = { message: 'Network connection failed / Offline' };
  const offlineFetchRes = await cloudProgressService.fetchCloudProgress(testUserId);
  assert.strictEqual(offlineFetchRes.success, false, 'Network query error must return success: false');
  assert.strictEqual(offlineFetchRes.data, null);
  assert.strictEqual(offlineFetchRes.error, 'Network connection failed / Offline');
  console.log('  ✔ Case 1.1: Network/database query failure returns success: false with error');

  // Case 1.2: Successful query with genuinely NO row (new user)
  mockSupabaseData = null;
  mockSupabaseError = null;
  const missingRowRes = await cloudProgressService.fetchCloudProgress(testUserId);
  assert.strictEqual(missingRowRes.success, true, 'Successful query with no row must return success: true');
  assert.strictEqual(missingRowRes.data, null, 'Data must be null for missing row');
  assert.strictEqual(missingRowRes.error, undefined);
  console.log('  ✔ Case 1.2: Genuinely missing row returns success: true with data: null');

  // Case 1.3: Successful query with existing row
  const sampleDatabaseRow = {
    id: 'row-1',
    user_id: testUserId,
    total_xp: 700,
    coins: 70,
    completed_scenarios: ['drought_1', 'drought_2'],
    completed_modules: ['drought'],
    scenario_records: {},
    achievements: ['first_drop'],
    created_at: '2026-11-20T00:00:00.000Z',
    updated_at: '2026-11-29T10:00:00.000Z',
  };
  mockSupabaseData = sampleDatabaseRow;
  mockSupabaseError = null;
  const existingRowRes = await cloudProgressService.fetchCloudProgress(testUserId);
  assert.strictEqual(existingRowRes.success, true, 'Successful fetch must return success: true');
  assert.ok(existingRowRes.data !== null);
  assert.strictEqual(existingRowRes.data?.totalXp, 700);
  assert.strictEqual(existingRowRes.data?.completedScenarios.length, 2);
  console.log('  ✔ Case 1.3: Existing cloud row returns success: true with mapped progress\n');

  // =========================================================================
  // Test Suite 2: saveCloudProgress Error Propagation
  // =========================================================================
  console.log('Suite 2: saveCloudProgress Error Propagation');

  const testProgress = {
    guestId: `cloud_${testUserId.slice(0, 8)}`,
    totalXp: 350,
    coins: 35,
    completedScenarios: ['drought_1'],
    completedModules: [],
    scenarioRecords: {},
    achievements: [],
    createdAt: '2026-11-29T00:00:00.000Z',
    updatedAt: '2026-11-29T10:00:00.000Z',
  };

  // Case 2.1: Failed save
  mockUpsertError = { message: 'Network timeout during upsert' };
  const failedSave = await cloudProgressService.saveCloudProgress(testUserId, testProgress);
  assert.strictEqual(failedSave.success, false, 'Failed save must return success: false');
  assert.strictEqual(failedSave.error, 'Network timeout during upsert');
  console.log('  ✔ Case 2.1: Save failure propagates success: false with exact error');

  // Case 2.2: Successful save
  mockUpsertError = null;
  const successfulSave = await cloudProgressService.saveCloudProgress(testUserId, testProgress);
  assert.strictEqual(successfulSave.success, true, 'Successful save must return success: true');
  assert.strictEqual(successfulSave.error, undefined);
  console.log('  ✔ Case 2.2: Save success returns success: true\n');

  // =========================================================================
  // Test Suite 3: loadOrSyncCloudProgress False-Positive Prevention
  // =========================================================================
  console.log('Suite 3: loadOrSyncCloudProgress False-Positive Prevention');

  // Case 3.1: Offline fetch failure MUST NOT report success: true
  mockSupabaseData = null;
  mockSupabaseError = { message: 'Failed to fetch (offline / network error)' };
  mockUpsertError = null;

  const offlineSyncResult = await cloudProgressService.loadOrSyncCloudProgress(testUserId, testProgress);
  assert.strictEqual(
    offlineSyncResult.success,
    false,
    'CRITICAL: Offline fetch failure must NEVER report success: true'
  );
  assert.strictEqual(offlineSyncResult.error, 'Failed to fetch (offline / network error)');
  assert.ok(offlineSyncResult.progress !== undefined, 'Returns local cache as fallback');
  console.log('  ✔ Case 3.1: Offline fetch failure properly reports success: false (no false positive)');

  // Case 3.2: Missing cloud record, but initializing cloud save fails
  mockSupabaseData = null; // Query succeeds with no record
  mockSupabaseError = null;
  mockUpsertError = { message: 'Permission denied / DB unavailable on save' }; // Save fails

  const failedInitResult = await cloudProgressService.loadOrSyncCloudProgress(testUserId, testProgress);
  assert.strictEqual(
    failedInitResult.success,
    false,
    'CRITICAL: If cloud save fails during initialization, must report success: false'
  );
  assert.strictEqual(failedInitResult.error, 'Permission denied / DB unavailable on save');
  console.log('  ✔ Case 3.2: Failed cloud save during initialization properly reports success: false');

  // Case 3.3: Missing cloud record, initializing cloud save SUCCEEDS
  mockSupabaseData = null; // Query succeeds with no record
  mockSupabaseError = null;
  mockUpsertError = null; // Save succeeds

  const successfulInitResult = await cloudProgressService.loadOrSyncCloudProgress(testUserId, testProgress);
  assert.strictEqual(successfulInitResult.success, true, 'Successful initialization must report success: true');
  assert.strictEqual(successfulInitResult.progress?.totalXp, 350);
  console.log('  ✔ Case 3.3: Missing record initialized only when save succeeds');

  // Case 3.4: Authoritative cloud record exists and fetch succeeds
  mockSupabaseData = sampleDatabaseRow;
  mockSupabaseError = null;
  mockUpsertError = null;

  const authoritativeSyncResult = await cloudProgressService.loadOrSyncCloudProgress(testUserId, testProgress);
  assert.strictEqual(authoritativeSyncResult.success, true);
  assert.strictEqual(authoritativeSyncResult.progress?.totalXp, 700, 'Loads authoritative cloud XP (700)');
  console.log('  ✔ Case 3.4: Authoritative cloud record loaded with success: true');

  // Restore original
  if (SupabaseModule.supabase && originalFrom) {
    (SupabaseModule.supabase as any).from = originalFrom;
  }

  console.log('\n--- ALL CLOUD PROGRESS SERVICE TESTS PASSED CLEANLY ---');
}

test('cloud progress service sync and error handling', async () => {
  await runTests();
});
