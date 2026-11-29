import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { INITIAL_GUEST_PROGRESS, type GuestProgress, type ScenarioRecord } from '../types/progress';
import type { DatabaseGameProgress } from '../types/database';
import { isGenuineGuestProgress } from './progressStorage';

export interface CloudSyncResult {
  success: boolean;
  progress?: GuestProgress;
  error?: string;
}

export interface FetchCloudProgressResult {
  success: boolean;
  data: GuestProgress | null;
  error?: string;
}

/**
 * Converts a database game_progress row into the application's GuestProgress model.
 */
export function mapDatabaseToGuestProgress(
  row: DatabaseGameProgress,
  userId: string
): GuestProgress {
  return {
    guestId: `cloud_${userId.slice(0, 8)}`,
    totalXp: Number(row.total_xp) || 0,
    coins: Number(row.coins) || 0,
    completedScenarios: Array.isArray(row.completed_scenarios)
      ? Array.from(new Set(row.completed_scenarios))
      : [],
    completedModules: Array.isArray(row.completed_modules)
      ? Array.from(new Set(row.completed_modules))
      : [],
    scenarioRecords: (row.scenario_records as Record<string, ScenarioRecord>) || {},
    achievements: Array.isArray(row.achievements)
      ? Array.from(new Set(row.achievements))
      : [],
    createdAt: row.created_at || new Date().toISOString(),
    updatedAt: row.updated_at || new Date().toISOString(),
  };
}

/**
 * Merges local guest progress with existing cloud progress safely and idempotently.
 * Prevents loss of progress and prevents duplicate XP inflation.
 * Defense-in-depth: Rejects local candidates that belong to another authenticated user.
 */
export function mergeProgressStates(
  local: GuestProgress,
  cloud: GuestProgress
): GuestProgress {
  if (!isGenuineGuestProgress(local)) {
    return cloud;
  }

  const mergedCompletedScenarios = Array.from(
    new Set([...local.completedScenarios, ...cloud.completedScenarios])
  );
  const mergedCompletedModules = Array.from(
    new Set([...local.completedModules, ...cloud.completedModules])
  );
  const mergedAchievements = Array.from(
    new Set([...local.achievements, ...cloud.achievements])
  );

  const mergedRecords: Record<string, ScenarioRecord> = {
    ...cloud.scenarioRecords,
  };

  // Merge local records if not present in cloud
  for (const [scenarioId, rec] of Object.entries(local.scenarioRecords)) {
    if (!mergedRecords[scenarioId]) {
      mergedRecords[scenarioId] = rec;
    }
  }

  // Calculate verified total XP from the distinct scenario records to prevent inflation
  let verifiedXp = 0;
  let verifiedCoins = 0;
  for (const rec of Object.values(mergedRecords)) {
    verifiedXp += rec.earnedXp;
    verifiedCoins += rec.earnedCoins;
  }

  // Ensure totalXp and coins are at least the max of existing sums
  const finalXp = Math.max(verifiedXp, local.totalXp, cloud.totalXp);
  const finalCoins = Math.max(verifiedCoins, local.coins, cloud.coins);

  const now = new Date().toISOString();

  return {
    guestId: cloud.guestId,
    totalXp: finalXp,
    coins: finalCoins,
    completedScenarios: mergedCompletedScenarios,
    completedModules: mergedCompletedModules,
    scenarioRecords: mergedRecords,
    achievements: mergedAchievements,
    createdAt: cloud.createdAt || local.createdAt || now,
    updatedAt: now,
  };
}

export const cloudProgressService = {
  /**
   * Fetches saved progress for an authenticated user from Supabase.
   * Returns a structured result distinguishing query failures from genuinely missing rows.
   */
  async fetchCloudProgress(userId: string): Promise<FetchCloudProgressResult> {
    if (!isSupabaseConfigured || !supabase) {
      return {
        success: false,
        data: null,
        error: 'Supabase client is not configured',
      };
    }

    try {
      const { data, error } = await supabase
        .from('game_progress')
        .select('*')
        .eq('user_id', userId)
        .maybeSingle();

      if (error) {
        console.warn('[CloudProgressService] Error fetching cloud progress:', error.message);
        return {
          success: false,
          data: null,
          error: error.message || 'Failed to query cloud progress',
        };
      }

      if (!data) {
        return {
          success: true,
          data: null,
        };
      }

      return {
        success: true,
        data: mapDatabaseToGuestProgress(data as unknown as DatabaseGameProgress, userId),
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unexpected network error';
      console.warn('[CloudProgressService] Unexpected error in fetchCloudProgress:', message);
      return {
        success: false,
        data: null,
        error: message,
      };
    }
  },

  /**
   * Upserts the user's progress in Supabase.
   */
  async saveCloudProgress(
    userId: string,
    progress: GuestProgress
  ): Promise<{ success: boolean; error?: string }> {
    if (!isSupabaseConfigured || !supabase) {
      return { success: false, error: 'Supabase client is not configured' };
    }

    try {
      const now = new Date().toISOString();
      const payload = {
        user_id: userId,
        total_xp: progress.totalXp,
        coins: progress.coins,
        completed_scenarios: progress.completedScenarios,
        completed_modules: progress.completedModules,
        scenario_records: progress.scenarioRecords,
        achievements: progress.achievements,
        last_synced_at: now,
        updated_at: now,
      };

      const { error } = await (supabase.from('game_progress') as any)
        .upsert(payload, { onConflict: 'user_id' });

      if (error) {
        console.warn('[CloudProgressService] Error saving cloud progress:', error.message);
        return { success: false, error: error.message };
      }

      return { success: true };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unexpected save error';
      console.warn('[CloudProgressService] Unexpected error in saveCloudProgress:', message);
      return { success: false, error: message };
    }
  },

  /**
   * Loads or synchronizes cloud progress for an authenticated user.
   * Completely isolated: never ingests, merges, or touches guest progress.
   */
  async loadOrSyncCloudProgress(
    userId: string,
    localCache?: GuestProgress | null
  ): Promise<CloudSyncResult> {
    if (!isSupabaseConfigured || !supabase) {
      return {
        success: false,
        progress: localCache || INITIAL_GUEST_PROGRESS(`cloud_${userId.slice(0, 8)}`),
        error: 'Supabase client is not configured',
      };
    }

    try {
      const fetchResult = await this.fetchCloudProgress(userId);

      // Distinguish query errors and propagate as failure
      if (!fetchResult.success) {
        return {
          success: false,
          progress: localCache || undefined,
          error: fetchResult.error || 'Failed to fetch cloud progress',
        };
      }

      const existingCloud = fetchResult.data;

      if (existingCloud) {
        // Authoritative cloud progress exists and was successfully retrieved
        return {
          success: true,
          progress: existingCloud,
        };
      }

      // No cloud record exists: initialize from local user cache or clean baseline
      let progressToInit: GuestProgress;

      if (localCache && localCache.guestId === `cloud_${userId.slice(0, 8)}`) {
        // User has local cache belonging strictly to this user
        progressToInit = localCache;
      } else {
        // Brand new user: initialize clean authenticated baseline
        const now = new Date().toISOString();
        progressToInit = {
          ...INITIAL_GUEST_PROGRESS(`cloud_${userId.slice(0, 8)}`),
          createdAt: now,
          updatedAt: now,
        };
      }

      // Check and propagate the result of saveCloudProgress
      const saveResult = await this.saveCloudProgress(userId, progressToInit);
      if (!saveResult.success) {
        return {
          success: false,
          progress: localCache || undefined,
          error: saveResult.error || 'Failed to initialize cloud progress record',
        };
      }

      return {
        success: true,
        progress: progressToInit,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown sync error';
      console.warn('[CloudProgressService] Error in loadOrSyncCloudProgress:', message);
      return {
        success: false,
        progress: localCache || undefined,
        error: message,
      };
    }
  },

  /**
   * Safely migrates genuine local guest progress to a user account upon registration or sign-in.
   * If the user already had cloud data, merges without losing completed items.
   *
   * SECURITY GUARANTEE:
   * Rejects candidate progress that belongs to another authenticated account (e.g. cloud_...).
   * If a non-genuine candidate is provided, loads the user's authentic cloud progress or creates
   * a clean baseline, completely preventing cross-account pollution.
   */
  async migrateGuestToCloud(
    userId: string,
    guestProgress: GuestProgress
  ): Promise<CloudSyncResult> {
    if (!isSupabaseConfigured || !supabase) {
      return { success: false, error: 'Supabase client is not configured' };
    }

    try {
      // 1. Check existing cloud progress
      const fetchResult = await this.fetchCloudProgress(userId);
      if (!fetchResult.success) {
        return {
          success: false,
          progress: isGenuineGuestProgress(guestProgress) ? guestProgress : undefined,
          error: fetchResult.error || 'Failed to check cloud progress before migration',
        };
      }
      const existingCloud = fetchResult.data;

      // SECURITY GUARD:
      // Verify that candidate progress genuinely originated from an unauthenticated guest session.
      // Progress belonging to another authenticated account (cloud_...) must NEVER be migrated.
      const isGenuine = isGenuineGuestProgress(guestProgress);

      let finalProgress: GuestProgress;

      if (!isGenuine) {
        // Not genuine guest progress (e.g. account switch or stale authenticated cache):
        // Never import foreign progress.
        if (existingCloud) {
          finalProgress = existingCloud;
        } else {
          // Brand new user with no prior cloud progress: start with a clean authenticated slate
          const now = new Date().toISOString();
          finalProgress = {
            ...INITIAL_GUEST_PROGRESS(`cloud_${userId.slice(0, 8)}`),
            createdAt: now,
            updatedAt: now,
          };
        }
      } else if (!existingCloud) {
        // Genuine guest with no prior cloud progress: upload guest progress directly
        finalProgress = {
          ...guestProgress,
          guestId: `cloud_${userId.slice(0, 8)}`,
          updatedAt: new Date().toISOString(),
        };
      } else {
        // Genuine guest and prior cloud progress exists: merge cleanly
        finalProgress = mergeProgressStates(guestProgress, existingCloud);
      }

      const saveResult = await this.saveCloudProgress(userId, finalProgress);
      if (!saveResult.success) {
        return {
          success: false,
          progress: existingCloud || (isGenuine ? guestProgress : undefined),
          error: saveResult.error || 'Failed to upload progress to cloud',
        };
      }

      return {
        success: true,
        progress: finalProgress,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown migration error';
      console.warn('[CloudProgressService] Migration exception:', message);
      return { success: false, error: message };
    }
  },
};
