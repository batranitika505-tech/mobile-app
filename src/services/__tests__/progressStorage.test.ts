/**
 * Progress Storage Service Unit Tests
 *
 * Verifies:
 * 1. Guest progress persistence across simulated restarts/sessions.
 * 2. Authenticated account isolation (user A vs user B vs guest).
 * 3. Logout restoration (restoreGuestProgressAfterSignOut restores existing guest ID and progress).
 * 4. No new guest ID is generated during logout.
 * 5. Saved guest progress is not overwritten during logout.
 * 6. Explicit guest reset resets gameplay stats while preserving existing guest ID.
 * 7. Session-scoped helpers isolate guest and user storage paths.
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
  deepStrictEqual<T>(actual: T, expected: T, message?: string): void;
}

const assert: AssertHelper = {
  strictEqual: assertEqual,
  ok: assertOk,
  deepStrictEqual: (actual, expected, message) => {
    const actStr = JSON.stringify(actual);
    const expStr = JSON.stringify(expected);
    if (actStr !== expStr) {
      throw new Error(`Assertion failed: expected ${expStr}, got ${actStr}. ${message || ''}`);
    }
  },
};

import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  progressStorageService,
  STORAGE_KEYS,
  getUserProgressKey,
  getSessionStorageKey,
  generateGuestId,
  isGenuineGuestProgress,
  sanitizeProgress,
} from '../progressStorage';
import type { GuestProgress, ScenarioRecord } from '../../types/progress';

function createSampleScenarioRecord(scenarioId: string, moduleId: string, earnedXp = 250): ScenarioRecord {
  return {
    scenarioId,
    moduleId,
    earnedXp,
    earnedCoins: 25,
    completedAt: '2026-11-29T10:00:00.000Z',
    answers: { [`${scenarioId}_q1`]: 'choice_1' },
    outcomes: { [`${scenarioId}_q1`]: 'sustainable' },
  };
}

async function runTests() {
  console.log('--- Running JalRakshak Progress Storage Tests ---\n');

  // =========================================================================
  // Test Suite 1: Guest ID Generation and Sanitization
  // =========================================================================
  console.log('Suite 1: Guest ID Generation and Progress Sanitization');

  const id1 = generateGuestId();
  const id2 = generateGuestId();
  assert.ok(id1.startsWith('guest_'), 'Generated guest ID must start with guest_ prefix');
  assert.ok(id2.startsWith('guest_'), 'Generated guest ID must start with guest_ prefix');
  assert.ok(id1 !== id2, 'Generated guest IDs must be distinct');

  assert.strictEqual(isGenuineGuestProgress({ guestId: id1 } as any), true);
  assert.strictEqual(isGenuineGuestProgress({ guestId: 'cloud_user123' } as any), false);
  assert.strictEqual(isGenuineGuestProgress(null), false);

  const sanitized = sanitizeProgress(
    {
      guestId: id1,
      totalXp: 350.9,
      coins: 35,
      completedScenarios: ['drought_1', 'drought_1', ''],
      completedModules: ['drought', 'drought'],
      achievements: ['first_drop'],
    },
    id1
  );
  assert.strictEqual(sanitized.totalXp, 350, 'Sanitize floors non-integer XP');
  assert.strictEqual(sanitized.completedScenarios.length, 1, 'Sanitize deduplicates completed scenarios');
  assert.strictEqual(sanitized.completedModules.length, 1, 'Sanitize deduplicates completed modules');
  console.log('  ✔ Suite 1: Guest ID generation and sanitization verified\n');

  // =========================================================================
  // Test Suite 2: Guest Progress Creation and Persistence
  // =========================================================================
  console.log('Suite 2: Guest Progress Creation and Persistence');

  await AsyncStorage.clear();

  // Fresh initial guest progress
  const initialGuest = await progressStorageService.getGuestProgress();
  assert.ok(initialGuest.guestId.startsWith('guest_'), 'Initial progress has valid guestId');
  assert.strictEqual(initialGuest.totalXp, 0);
  assert.strictEqual(initialGuest.coins, 0);
  assert.strictEqual(initialGuest.completedScenarios.length, 0);

  const initialGuestId = initialGuest.guestId;

  // Simulate guest playing missions
  const updatedGuest: GuestProgress = {
    ...initialGuest,
    totalXp: 700,
    coins: 70,
    completedScenarios: ['drought_1', 'drought_2'],
    completedModules: [],
    scenarioRecords: {
      drought_1: createSampleScenarioRecord('drought_1', 'drought', 350),
      drought_2: createSampleScenarioRecord('drought_2', 'drought', 350),
    },
    achievements: ['first_drop'],
  };

  await progressStorageService.saveGuestProgress(updatedGuest);

  // Verify stored progress matches
  const loadedGuest = await progressStorageService.getGuestProgress();
  assert.strictEqual(loadedGuest.guestId, initialGuestId, 'Guest ID strictly preserved');
  assert.strictEqual(loadedGuest.totalXp, 700, 'Total XP strictly preserved');
  assert.strictEqual(loadedGuest.coins, 70, 'Coins strictly preserved');
  assert.strictEqual(loadedGuest.completedScenarios.length, 2, 'Completed scenarios preserved');
  assert.strictEqual(loadedGuest.achievements.length, 1, 'Achievements preserved');
  console.log('  ✔ Suite 2: Guest progress persistence verified\n');

  // =========================================================================
  // Test Suite 3: Authenticated Account Isolation
  // =========================================================================
  console.log('Suite 3: Authenticated Account Isolation');

  const userAId = 'user-auth-uuid-aaa';
  const userBId = 'user-auth-uuid-bbb';

  const userAProgress: GuestProgress = {
    guestId: `cloud_${userAId.slice(0, 8)}`,
    totalXp: 1400,
    coins: 140,
    completedScenarios: ['drought_1', 'drought_2', 'drought_3', 'drought_4'],
    completedModules: ['drought'],
    scenarioRecords: {
      drought_1: createSampleScenarioRecord('drought_1', 'drought', 350),
      drought_2: createSampleScenarioRecord('drought_2', 'drought', 350),
      drought_3: createSampleScenarioRecord('drought_3', 'drought', 350),
      drought_4: createSampleScenarioRecord('drought_4', 'drought', 350),
    },
    achievements: ['first_drop', 'drought_resilient'],
    createdAt: '2026-11-28T00:00:00.000Z',
    updatedAt: '2026-11-29T10:00:00.000Z',
  };

  const userBProgress: GuestProgress = {
    guestId: `cloud_${userBId.slice(0, 8)}`,
    totalXp: 350,
    coins: 35,
    completedScenarios: ['rainfall_1'],
    completedModules: [],
    scenarioRecords: {
      rainfall_1: createSampleScenarioRecord('rainfall_1', 'rainfall', 350),
    },
    achievements: ['first_drop'],
    createdAt: '2026-11-29T05:00:00.000Z',
    updatedAt: '2026-11-29T10:00:00.000Z',
  };

  await progressStorageService.saveUserProgress(userAId, userAProgress);
  await progressStorageService.saveUserProgress(userBId, userBProgress);

  const loadedUserA = await progressStorageService.getUserProgress(userAId);
  const loadedUserB = await progressStorageService.getUserProgress(userBId);

  assert.strictEqual(loadedUserA?.totalXp, 1400, 'User A progress matches');
  assert.strictEqual(loadedUserB?.totalXp, 350, 'User B progress matches');
  assert.strictEqual(loadedUserA?.completedModules.includes('drought'), true);
  assert.strictEqual(loadedUserB?.completedModules.includes('drought'), false);

  // Verify that saving user progress did NOT modify guest progress
  const guestAfterUserSaves = await progressStorageService.getGuestProgress();
  assert.strictEqual(guestAfterUserSaves.guestId, initialGuestId, 'Guest ID untouched by user operations');
  assert.strictEqual(guestAfterUserSaves.totalXp, 700, 'Guest XP untouched by user operations');
  assert.strictEqual(guestAfterUserSaves.completedScenarios.length, 2, 'Guest scenarios untouched');
  console.log('  ✔ Suite 3: User accounts isolated from each other and from guest\n');

  // =========================================================================
  // Test Suite 4: Sign-Out Restoration (restoreGuestProgressAfterSignOut)
  // =========================================================================
  console.log('Suite 4: Sign-Out Restoration Without Destruction');

  // Before sign-out: check the stored guest ID
  const guestIdBeforeSignOut = await AsyncStorage.getItem(STORAGE_KEYS.GUEST_ID);
  assert.strictEqual(guestIdBeforeSignOut, initialGuestId);

  // Execute restoreGuestProgressAfterSignOut()
  const restored = await progressStorageService.restoreGuestProgressAfterSignOut();

  // Verify guest progress is accurately returned
  assert.strictEqual(restored.guestId, initialGuestId, 'Restores the original guest ID');
  assert.strictEqual(restored.totalXp, 700, 'Restores previously earned guest XP');
  assert.strictEqual(restored.coins, 70, 'Restores previously earned guest coins');
  assert.strictEqual(restored.completedScenarios.length, 2, 'Restores completed scenarios');
  assert.strictEqual(restored.achievements.length, 1, 'Restores unlocked achievements');

  // Verify storage keys were NOT overwritten or regenerated
  const guestIdAfterSignOut = await AsyncStorage.getItem(STORAGE_KEYS.GUEST_ID);
  assert.strictEqual(guestIdAfterSignOut, initialGuestId, 'Guest ID was NOT regenerated on logout');

  const guestProgressJson = await AsyncStorage.getItem(STORAGE_KEYS.GUEST_PROGRESS);
  assert.ok(guestProgressJson !== null);
  const parsedGuest = JSON.parse(guestProgressJson!);
  assert.strictEqual(parsedGuest.totalXp, 700, 'Guest progress JSON was NOT overwritten with 0');
  console.log('  ✔ Suite 4: restoreGuestProgressAfterSignOut preserves guest ID and progress\n');

  // =========================================================================
  // Test Suite 5: Deprecated clearAuthenticatedLocalProgress Alias Safety
  // =========================================================================
  console.log('Suite 5: Deprecated clearAuthenticatedLocalProgress Backward-Compatibility');

  const deprecatedResult = await progressStorageService.clearAuthenticatedLocalProgress();
  assert.strictEqual(deprecatedResult.guestId, initialGuestId, 'Deprecated method does not overwrite ID');
  assert.strictEqual(deprecatedResult.totalXp, 700, 'Deprecated method does not wipe XP');

  const guestIdAfterDeprecated = await AsyncStorage.getItem(STORAGE_KEYS.GUEST_ID);
  assert.strictEqual(guestIdAfterDeprecated, initialGuestId, 'Guest ID remained constant');
  console.log('  ✔ Suite 5: Deprecated method safely aliases to restoreGuestProgressAfterSignOut\n');

  // =========================================================================
  // Test Suite 6: Explicit Guest Reset Action
  // =========================================================================
  console.log('Suite 6: Explicit Guest Progress Reset Action');

  const resetResult = await progressStorageService.resetGuestProgress();

  // Guest stats are zeroed out
  assert.strictEqual(resetResult.totalXp, 0, 'Reset zeroes XP');
  assert.strictEqual(resetResult.coins, 0, 'Reset zeroes coins');
  assert.strictEqual(resetResult.completedScenarios.length, 0, 'Reset clears scenarios');
  assert.strictEqual(resetResult.completedModules.length, 0, 'Reset clears modules');
  assert.strictEqual(resetResult.achievements.length, 0, 'Reset clears achievements');

  // BUT guest ID is preserved!
  assert.strictEqual(resetResult.guestId, initialGuestId, 'Reset strictly preserves existing guest ID');

  const storedAfterReset = await progressStorageService.getGuestProgress();
  assert.strictEqual(storedAfterReset.guestId, initialGuestId, 'Stored guest ID preserved after reset');
  assert.strictEqual(storedAfterReset.totalXp, 0);

  // Verify authenticated users were NOT affected by guest reset
  const userAAfterReset = await progressStorageService.getUserProgress(userAId);
  assert.strictEqual(userAAfterReset?.totalXp, 1400, 'User A progress completely untouched by guest reset');
  console.log('  ✔ Suite 6: Explicit guest reset resets stats while preserving guest ID\n');

  // =========================================================================
  // Test Suite 7: Session-Scoped Helpers
  // =========================================================================
  console.log('Suite 7: Session-Scoped Storage Keys and Helpers');

  assert.strictEqual(getSessionStorageKey('guest'), STORAGE_KEYS.GUEST_PROGRESS);
  assert.strictEqual(getSessionStorageKey('auth:user123'), getUserProgressKey('user123'));

  // Save via session key 'auth:user-auth-uuid-aaa'
  await progressStorageService.saveProgressForSession(`auth:${userAId}`, {
    ...userAProgress,
    totalXp: 1750,
  });

  const sessionLoadedA = await progressStorageService.loadProgressForSession(`auth:${userAId}`);
  assert.strictEqual(sessionLoadedA.totalXp, 1750);

  // Guest session remains at 0
  const sessionLoadedGuest = await progressStorageService.loadProgressForSession('guest');
  assert.strictEqual(sessionLoadedGuest.totalXp, 0);
  console.log('  ✔ Suite 7: Session-scoped helpers isolate guest and user storage paths\n');

  console.log('--- ALL PROGRESS STORAGE TESTS PASSED CLEANLY (7/7 Suites) ---');
}

test('progress storage isolation and session persistence', async () => {
  await runTests();
});
