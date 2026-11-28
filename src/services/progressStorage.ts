import AsyncStorage from '@react-native-async-storage/async-storage';

import { GuestProgress, INITIAL_GUEST_PROGRESS, ScenarioRecord } from '../types/progress';
import { DecisionOutcome } from '../types/game';

export const STORAGE_KEYS = {
  GUEST_ID: '@jalrakshak_guest_id',
  GUEST_PROGRESS: '@jalrakshak_guest_progress',
  USER_PROGRESS_PREFIX: '@jalrakshak_user_progress_',
} as const;

/**
 * Derives the isolated storage key for an authenticated user.
 */
export function getUserProgressKey(userId: string): string {
  return `${STORAGE_KEYS.USER_PROGRESS_PREFIX}${userId}`;
}

/**
 * Derives the appropriate storage key based on active session identity.
 */
export function getSessionStorageKey(sessionKey: string): string {
  if (sessionKey.startsWith('auth:')) {
    const userId = sessionKey.slice(5);
    return getUserProgressKey(userId);
  }
  return STORAGE_KEYS.GUEST_PROGRESS;
}

/**
 * Generate a cryptographically distinct, persistent guest ID.
 * Format: guest_<timestamp>_<randomHex>
 */
export function generateGuestId(): string {
  const timestamp = Date.now().toString(36);
  const randomPart = Math.random().toString(36).substring(2, 10);
  return `guest_${timestamp}_${randomPart}`;
}

/**
 * Validates whether a progress object genuinely originated from an unauthenticated guest session.
 * Progress belonging to an authenticated account (e.g. guestId starting with 'cloud_')
 * or associated with another user is NOT genuine guest progress.
 */
export function isGenuineGuestProgress(progress?: GuestProgress | null): boolean {
  if (!progress || typeof progress !== 'object') {
    return false;
  }
  if (typeof progress.guestId !== 'string') {
    return false;
  }
  // Progress tagged with cloud_ prefix belongs to an authenticated cloud account
  if (progress.guestId.startsWith('cloud_')) {
    return false;
  }
  // Legitimate guest progress has a guest_ prefix
  return progress.guestId.startsWith('guest_');
}

/**
 * Validates and sanitizes unknown parsed data into a strict GuestProgress object.
 * Protects against corrupted or partially written JSON in AsyncStorage.
 */
export function sanitizeProgress(raw: unknown, expectedGuestId: string): GuestProgress {
  const now = new Date().toISOString();

  if (!raw || typeof raw !== 'object') {
    return INITIAL_GUEST_PROGRESS(expectedGuestId);
  }

  const candidate = raw as Record<string, unknown>;

  const guestId =
    typeof candidate.guestId === 'string' && candidate.guestId.trim().length > 0
      ? candidate.guestId
      : expectedGuestId;

  const totalXp =
    typeof candidate.totalXp === 'number' && !Number.isNaN(candidate.totalXp) && candidate.totalXp >= 0
      ? Math.floor(candidate.totalXp)
      : 0;

  const coins =
    typeof candidate.coins === 'number' && !Number.isNaN(candidate.coins) && candidate.coins >= 0
      ? Math.floor(candidate.coins)
      : 0;

  const completedScenarios = Array.isArray(candidate.completedScenarios)
    ? Array.from(new Set(candidate.completedScenarios.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)))
    : [];

  const completedModules = Array.isArray(candidate.completedModules)
    ? Array.from(new Set(candidate.completedModules.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)))
    : [];

  const achievements = Array.isArray(candidate.achievements)
    ? Array.from(new Set(candidate.achievements.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)))
    : [];

  const scenarioRecords: Record<string, ScenarioRecord> = {};
  if (candidate.scenarioRecords && typeof candidate.scenarioRecords === 'object' && !Array.isArray(candidate.scenarioRecords)) {
    const rawRecords = candidate.scenarioRecords as Record<string, unknown>;
    for (const [key, val] of Object.entries(rawRecords)) {
      if (val && typeof val === 'object') {
        const r = val as Record<string, unknown>;
        scenarioRecords[key] = {
          scenarioId: typeof r.scenarioId === 'string' ? r.scenarioId : key,
          moduleId: typeof r.moduleId === 'string' ? r.moduleId : '',
          earnedXp: typeof r.earnedXp === 'number' ? Math.max(0, Math.floor(r.earnedXp)) : 0,
          earnedCoins: typeof r.earnedCoins === 'number' ? Math.max(0, Math.floor(r.earnedCoins)) : 0,
          completedAt: typeof r.completedAt === 'string' ? r.completedAt : now,
          answers: r.answers && typeof r.answers === 'object' ? (r.answers as Record<string, string>) : {},
          outcomes: r.outcomes && typeof r.outcomes === 'object' ? (r.outcomes as Record<string, DecisionOutcome>) : {},
        };
      }
    }
  }

  const createdAt =
    typeof candidate.createdAt === 'string' && !Number.isNaN(Date.parse(candidate.createdAt))
      ? candidate.createdAt
      : now;

  const updatedAt =
    typeof candidate.updatedAt === 'string' && !Number.isNaN(Date.parse(candidate.updatedAt))
      ? candidate.updatedAt
      : now;

  return {
    guestId,
    totalXp,
    coins,
    completedScenarios,
    completedModules,
    scenarioRecords,
    achievements,
    createdAt,
    updatedAt,
  };
}

export const progressStorageService = {
  /**
   * Retrieves or creates a persistent unique guest ID.
   * Ensures the guest ID always has a valid guest_ prefix.
   */
  async getOrCreateGuestId(): Promise<string> {
    try {
      const existingId = await AsyncStorage.getItem(STORAGE_KEYS.GUEST_ID);
      if (existingId && existingId.trim().length > 0 && existingId.trim().startsWith('guest_')) {
        return existingId.trim();
      }

      const newId = generateGuestId();
      await AsyncStorage.setItem(STORAGE_KEYS.GUEST_ID, newId);
      return newId;
    } catch (error) {
      console.warn('[ProgressStorage] Failed to access guest ID from AsyncStorage:', error);
      // Fallback in-memory ID if storage fails
      return generateGuestId();
    }
  },

  /**
   * Loads saved guest progress or initializes a default zeroed state.
   */
  async getGuestProgress(): Promise<GuestProgress> {
    const guestId = await this.getOrCreateGuestId();

    try {
      const rawJson = await AsyncStorage.getItem(STORAGE_KEYS.GUEST_PROGRESS);
      if (!rawJson) {
        const initial = INITIAL_GUEST_PROGRESS(guestId);
        await this.saveGuestProgress(initial);
        return initial;
      }

      const parsed = JSON.parse(rawJson);
      const sanitized = sanitizeProgress(parsed, guestId);
      return sanitized;
    } catch (error) {
      console.warn('[ProgressStorage] Error loading guest progress, restoring fallback defaults:', error);
      const fallback = INITIAL_GUEST_PROGRESS(guestId);
      try {
        await this.saveGuestProgress(fallback);
      } catch {
        /* ignore storage write error in fallback */
      }
      return fallback;
    }
  },

  /**
   * Persists progress data to AsyncStorage with timestamp update and deduplication.
   */
  async saveGuestProgress(progress: GuestProgress): Promise<void> {
    try {
      const sanitized = sanitizeProgress(
        {
          ...progress,
          updatedAt: new Date().toISOString(),
        },
        progress.guestId
      );

      await AsyncStorage.setItem(STORAGE_KEYS.GUEST_PROGRESS, JSON.stringify(sanitized));
    } catch (error) {
      console.error('[ProgressStorage] Failed to save guest progress:', error);
      throw error;
    }
  },

  /**
   * Resets gameplay progress (XP, coins, scenarios, modules, achievements) to zero,
   * while strictly preserving a valid guest ID and creation metadata if genuine.
   */
  async resetGuestProgress(): Promise<GuestProgress> {
    const guestId = await this.getOrCreateGuestId();
    const now = new Date().toISOString();

    let existingCreatedAt = now;
    try {
      const rawJson = await AsyncStorage.getItem(STORAGE_KEYS.GUEST_PROGRESS);
      if (rawJson) {
        const parsed = JSON.parse(rawJson);
        // Only preserve creation date if it was genuinely from an unauthenticated guest session
        if (
          typeof parsed?.createdAt === 'string' &&
          typeof parsed?.guestId === 'string' &&
          parsed.guestId.startsWith('guest_')
        ) {
          existingCreatedAt = parsed.createdAt;
        }
      }
    } catch {
      /* ignore */
    }

    const resetState: GuestProgress = {
      guestId,
      totalXp: 0,
      coins: 0,
      completedScenarios: [],
      completedModules: [],
      scenarioRecords: {},
      achievements: [],
      createdAt: existingCreatedAt,
      updatedAt: now,
    };

    try {
      await AsyncStorage.setItem(STORAGE_KEYS.GUEST_PROGRESS, JSON.stringify(resetState));
      return resetState;
    } catch (error) {
      console.error('[ProgressStorage] Failed to write reset progress state:', error);
      throw error;
    }
  },

  /**
   * Loads saved progress for an authenticated user from their isolated local key.
   */
  async getUserProgress(userId: string): Promise<GuestProgress | null> {
    try {
      const raw = await AsyncStorage.getItem(getUserProgressKey(userId));
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return sanitizeProgress(parsed, `cloud_${userId.slice(0, 8)}`);
    } catch (err) {
      console.warn('[ProgressStorage] Error reading user progress:', err);
      return null;
    }
  },

  /**
   * Persists progress for an authenticated user to their isolated local key.
   */
  async saveUserProgress(userId: string, progress: GuestProgress): Promise<void> {
    try {
      const sanitized = sanitizeProgress(
        { ...progress, updatedAt: new Date().toISOString() },
        `cloud_${userId.slice(0, 8)}`
      );
      await AsyncStorage.setItem(getUserProgressKey(userId), JSON.stringify(sanitized));
    } catch (err) {
      console.error('[ProgressStorage] Failed to save user progress:', err);
      throw err;
    }
  },

  /**
   * Loads progress strictly scoped to the active session (guest or authenticated).
   */
  async loadProgressForSession(sessionKey: string): Promise<GuestProgress> {
    if (sessionKey.startsWith('auth:')) {
      const userId = sessionKey.slice(5);
      const userCache = await this.getUserProgress(userId);
      if (userCache) {
        return userCache;
      }
      return INITIAL_GUEST_PROGRESS(`cloud_${userId.slice(0, 8)}`);
    }
    return this.getGuestProgress();
  },

  /**
   * Persists progress strictly scoped to the active session key.
   */
  async saveProgressForSession(sessionKey: string, progress: GuestProgress): Promise<void> {
    if (sessionKey.startsWith('auth:')) {
      const userId = sessionKey.slice(5);
      await this.saveUserProgress(userId, progress);
    } else {
      await this.saveGuestProgress(progress);
    }
  },

  /**
   * Completely clears and isolates local progress for a fresh guest session,
   * generating a brand new guest ID and resetting all gameplay statistics.
   * Invoked upon authenticated user sign-out or account switching.
   */
  async clearAuthenticatedLocalProgress(): Promise<GuestProgress> {
    const newGuestId = generateGuestId();
    try {
      await AsyncStorage.setItem(STORAGE_KEYS.GUEST_ID, newGuestId);
    } catch (err) {
      console.warn('[ProgressStorage] Failed to store new guest ID:', err);
    }
    const cleanState = INITIAL_GUEST_PROGRESS(newGuestId);
    try {
      await AsyncStorage.setItem(STORAGE_KEYS.GUEST_PROGRESS, JSON.stringify(cleanState));
    } catch (err) {
      console.warn('[ProgressStorage] Failed to store clean guest progress:', err);
    }
    return cleanState;
  },
};

