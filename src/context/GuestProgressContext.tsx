import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

import { DecisionOutcome, ScenarioCompletionSummary } from '../types/game';
import { GuestProgress, INITIAL_GUEST_PROGRESS, ScenarioRecord } from '../types/progress';
import { Achievement } from '../types/achievement';
import { progressStorageService, isGenuineGuestProgress } from '../services/progressStorage';
import { cloudProgressService } from '../services/cloudProgressService';
import { achievementService } from '../services/achievementService';
import { getModuleById } from '../data/gameData';
import { useAuth } from './AuthContext';

interface GuestProgressContextValue {
  progress: GuestProgress;
  isLoading: boolean;
  isSyncing: boolean;
  syncStatus: 'idle' | 'syncing' | 'synced' | 'error';
  lastSyncError: string | null;
  refreshProgress: () => Promise<void>;
  resetProgress: () => Promise<void>;
  updateProgress: (partial: Partial<GuestProgress>) => Promise<void>;
  completeScenario: (
    summary: ScenarioCompletionSummary
  ) => Promise<{
    isFirstCompletion: boolean;
    earnedXp: number;
    earnedCoins: number;
    newlyUnlockedAchievements: Achievement[];
  }>;
  isScenarioCompleted: (scenarioId: string) => boolean;
  getScenarioRecord: (scenarioId: string) => ScenarioRecord | undefined;
  syncWithCloud: () => Promise<{ success: boolean; error?: string }>;
  clearLocalSession: () => Promise<void>;
  restoreGuestSession: () => Promise<void>;
}

const defaultFallbackProgress: GuestProgress = INITIAL_GUEST_PROGRESS('guest_init');

const GuestProgressContext = createContext<GuestProgressContextValue>({
  progress: defaultFallbackProgress,
  isLoading: true,
  isSyncing: false,
  syncStatus: 'idle',
  lastSyncError: null,
  refreshProgress: async () => {},
  resetProgress: async () => {},
  updateProgress: async () => {},
  completeScenario: async () => ({
    isFirstCompletion: false,
    earnedXp: 0,
    earnedCoins: 0,
    newlyUnlockedAchievements: [],
  }),
  isScenarioCompleted: () => false,
  getScenarioRecord: () => undefined,
  syncWithCloud: async () => ({ success: false, error: 'Context not initialized' }),
  clearLocalSession: async () => {},
  restoreGuestSession: async () => {},
});

export const GuestProgressProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isLoading: isAuthLoading } = useAuth();
  const [progress, setProgress] = useState<GuestProgress>(defaultFallbackProgress);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [syncStatus, setSyncStatus] = useState<'idle' | 'syncing' | 'synced' | 'error'>('idle');
  const [lastSyncError, setLastSyncError] = useState<string | null>(null);

  // Active monotonic session identifier for race condition protection
  const activeSessionIdRef = useRef<number>(0);
  const activeSessionKeyRef = useRef<string>('guest');
  const syncedUserIdRef = useRef<string | null>(null);
  const progressRef = useRef<GuestProgress>(progress);
  progressRef.current = progress;

  const currentSessionKey = user?.id ? `auth:${user.id}` : 'guest';
  activeSessionKeyRef.current = currentSessionKey;

  /**
   * Refreshes or loads progress strictly scoped to the active session.
   * - Guest session: loads only genuine local guest progress.
   * - Authenticated session: loads only that user's local cache and syncs with cloud.
   * - Monotonic activeSessionIdRef rejects any stale in-flight results.
   */
  const loadProgress = useCallback(async () => {
    // Wait until authentication initialization completes
    if (isAuthLoading) {
      return;
    }

    activeSessionIdRef.current += 1;
    const thisSessionId = activeSessionIdRef.current;
    const thisSessionKey = currentSessionKey;
    const targetUserId = user?.id || null;

    setIsLoading(true);

    if (thisSessionKey === 'guest' || !targetUserId) {
      // Guest mode active: load genuine guest progress
      syncedUserIdRef.current = null;
      setIsSyncing(false);
      setSyncStatus('idle');
      setLastSyncError(null);

      try {
        const guestData = await progressStorageService.getGuestProgress();
        if (activeSessionIdRef.current !== thisSessionId) return;
        setProgress(guestData);
      } catch (error) {
        console.error('[GuestProgressContext] Error loading guest session:', error);
      } finally {
        if (activeSessionIdRef.current === thisSessionId) {
          setIsLoading(false);
        }
      }
    } else {
      // Authenticated user session active: strictly load this user's progress
      let localUserCache: GuestProgress | null = null;
      try {
        localUserCache = await progressStorageService.getUserProgress(targetUserId);
        if (activeSessionIdRef.current === thisSessionId) {
          if (localUserCache) {
            setProgress(localUserCache);
          } else {
            // Immediately ensure the view does not retain previous session's progress
            setProgress(INITIAL_GUEST_PROGRESS(`cloud_${targetUserId.slice(0, 8)}`));
          }
        }
      } catch {
        /* ignore cache read error */
      } finally {
        if (activeSessionIdRef.current === thisSessionId) {
          setIsLoading(false);
        }
      }

      // Step 2: Synchronize with Supabase cloud in the background
      setIsSyncing(true);
      setSyncStatus('syncing');

      try {
        const res = await cloudProgressService.loadOrSyncCloudProgress(targetUserId, localUserCache);
        if (activeSessionIdRef.current !== thisSessionId) {
          return; // Reject stale async response
        }

        if (res.success && res.progress) {
          syncedUserIdRef.current = targetUserId;
          setProgress(res.progress);
          await progressStorageService.saveUserProgress(targetUserId, res.progress);
          setSyncStatus('synced');
          setLastSyncError(null);
        } else {
          setSyncStatus('error');
          setLastSyncError(res.error || 'Failed to sync with cloud');
        }
      } catch (err) {
        if (activeSessionIdRef.current !== thisSessionId) return;
        const msg = err instanceof Error ? err.message : 'Cloud sync error';
        console.warn('[GuestProgressContext] Cloud sync exception:', msg);
        setSyncStatus('error');
        setLastSyncError(msg);
      } finally {
        if (activeSessionIdRef.current === thisSessionId) {
          setIsSyncing(false);
        }
      }
    }
  }, [currentSessionKey, isAuthLoading, user?.id]);

  // Primary Session Lifecycle & Isolation Controller
  useEffect(() => {
    loadProgress();

    return () => {
      // Invalidate any pending in-flight async operations on unmount
      activeSessionIdRef.current += 1;
    };
  }, [loadProgress]);

  const clearLocalSession = useCallback(async () => {
    activeSessionIdRef.current += 1;
    syncedUserIdRef.current = null;
    setIsSyncing(false);
    setSyncStatus('idle');
    setLastSyncError(null);
    const restoredGuest = await progressStorageService.restoreGuestProgressAfterSignOut();
    setProgress(restoredGuest);
  }, []);

  const syncWithCloud = useCallback(async (): Promise<{ success: boolean; error?: string }> => {
    if (!user?.id) {
      return { success: false, error: 'User is not authenticated' };
    }
    const currentUserId = user.id;
    const thisSessionId = activeSessionIdRef.current;

    try {
      setIsSyncing(true);
      setSyncStatus('syncing');
      const res = await cloudProgressService.loadOrSyncCloudProgress(
        currentUserId,
        progressRef.current
      );

      if (activeSessionIdRef.current !== thisSessionId) {
        return { success: false, error: 'Session changed during sync' };
      }

      if (res.success && res.progress) {
        setProgress(res.progress);
        await progressStorageService.saveUserProgress(currentUserId, res.progress);
        setSyncStatus('synced');
        setLastSyncError(null);
        return { success: true };
      } else {
        const errorMsg = res.error || 'Failed to sync with cloud';
        setSyncStatus('error');
        setLastSyncError(errorMsg);
        return { success: false, error: errorMsg };
      }
    } catch (err) {
      if (activeSessionIdRef.current !== thisSessionId) {
        return { success: false, error: 'Session changed' };
      }
      const errorMsg = err instanceof Error ? err.message : 'Unknown sync error';
      console.warn('[GuestProgressContext] Manual sync error:', errorMsg);
      setSyncStatus('error');
      setLastSyncError(errorMsg);
      return { success: false, error: errorMsg };
    } finally {
      if (activeSessionIdRef.current === thisSessionId) {
        setIsSyncing(false);
      }
    }
  }, [user?.id]);

  const handleResetProgress = useCallback(async () => {
    try {
      setIsLoading(true);
      if (user?.id) {
        const reset = INITIAL_GUEST_PROGRESS(`cloud_${user.id.slice(0, 8)}`);
        await progressStorageService.saveUserProgress(user.id, reset);
        await cloudProgressService.saveCloudProgress(user.id, reset);
        setProgress(reset);
      } else {
        const reset = await progressStorageService.resetGuestProgress();
        setProgress(reset);
      }
    } catch (error) {
      console.error('[GuestProgressContext] Error resetting progress:', error);
      throw error;
    } finally {
      setIsLoading(false);
    }
  }, [user?.id]);

  const handleUpdateProgress = useCallback(
    async (partial: Partial<GuestProgress>) => {
      try {
        const next: GuestProgress = {
          ...progress,
          ...partial,
          updatedAt: new Date().toISOString(),
        };
        await progressStorageService.saveProgressForSession(currentSessionKey, next);
        setProgress(next);

        if (user?.id) {
          cloudProgressService
            .saveCloudProgress(user.id, next)
            .then((res) => {
              if (!res.success) {
                setSyncStatus('error');
                setLastSyncError(res.error || 'Failed to sync progress with cloud');
              } else {
                setSyncStatus('synced');
                setLastSyncError(null);
              }
            })
            .catch((err) => {
              setSyncStatus('error');
              setLastSyncError(err instanceof Error ? err.message : 'Cloud save failed');
            });
        }
      } catch (error) {
        console.error('[GuestProgressContext] Error updating progress:', error);
        throw error;
      }
    },
    [progress, currentSessionKey, user?.id]
  );

  const isScenarioCompleted = useCallback(
    (scenarioId: string): boolean => {
      return progress.completedScenarios.includes(scenarioId);
    },
    [progress.completedScenarios]
  );

  const getScenarioRecord = useCallback(
    (scenarioId: string): ScenarioRecord | undefined => {
      return progress.scenarioRecords[scenarioId];
    },
    [progress.scenarioRecords]
  );

  const handleCompleteScenario = useCallback(
    async (
      summary: ScenarioCompletionSummary
    ): Promise<{
      isFirstCompletion: boolean;
      earnedXp: number;
      earnedCoins: number;
      newlyUnlockedAchievements: Achievement[];
    }> => {
      const isAlreadyCompleted = progress.completedScenarios.includes(summary.scenarioId);

      // Duplicate reward prevention:
      // If scenario was previously completed, do not increment totalXp or coins.
      if (isAlreadyCompleted) {
        return {
          isFirstCompletion: false,
          earnedXp: 0,
          earnedCoins: 0,
          newlyUnlockedAchievements: [],
        };
      }

      const answers: Record<string, string> = {};
      const outcomes: Record<string, DecisionOutcome> = {};
      for (const q of summary.questionsAnswered) {
        answers[q.questionId] = q.selectedChoiceId;
        outcomes[q.questionId] = q.outcome;
      }

      const newRecord: ScenarioRecord = {
        scenarioId: summary.scenarioId,
        moduleId: summary.moduleId,
        earnedXp: summary.totalXpEarned,
        earnedCoins: summary.totalCoinsEarned,
        completedAt: summary.completedAt,
        answers,
        outcomes,
      };

      const updatedCompletedScenarios = Array.from(
        new Set([...progress.completedScenarios, summary.scenarioId])
      );
      const updatedRecords = {
        ...progress.scenarioRecords,
        [summary.scenarioId]: newRecord,
      };

      // Check if all scenarios for this module are completed
      const moduleData = getModuleById(summary.moduleId);
      let updatedCompletedModules = [...progress.completedModules];
      if (moduleData) {
        const allModuleScenarioIds = moduleData.scenarios.map((s) => s.id);
        const allComplete = allModuleScenarioIds.every((id) =>
          updatedCompletedScenarios.includes(id)
        );
        if (allComplete && !updatedCompletedModules.includes(summary.moduleId)) {
          updatedCompletedModules.push(summary.moduleId);
        }
      }

      // Base updated progression before achievement evaluation
      const updatedTotalXp = progress.totalXp + summary.totalXpEarned;
      const baseCoins = progress.coins + summary.totalCoinsEarned;

      // Construct candidate updated snapshot to evaluate achievements accurately
      const candidateSnapshot = {
        totalXp: updatedTotalXp,
        coins: baseCoins,
        completedScenarios: updatedCompletedScenarios,
        completedModules: updatedCompletedModules,
        scenarioRecords: updatedRecords,
        achievements: progress.achievements,
      };

      // Pure evaluation against updated snapshot, passing existing unlocked IDs
      const newlyUnlocked = achievementService.evaluateAchievements(
        candidateSnapshot,
        progress.achievements
      );

      // Award Eco Coin rewards for newly unlocked achievements exactly once
      const achievementCoinBonus = newlyUnlocked.reduce(
        (sum, a) => sum + (a.coinReward || 0),
        0
      );

      const finalCoins = baseCoins + achievementCoinBonus;
      const updatedAchievements = Array.from(
        new Set([...progress.achievements, ...newlyUnlocked.map((a) => a.id)])
      );

      const nextProgress: GuestProgress = {
        ...progress,
        totalXp: updatedTotalXp,
        coins: finalCoins,
        completedScenarios: updatedCompletedScenarios,
        completedModules: updatedCompletedModules,
        scenarioRecords: updatedRecords,
        achievements: updatedAchievements,
        updatedAt: new Date().toISOString(),
      };

      await progressStorageService.saveProgressForSession(currentSessionKey, nextProgress);
      setProgress(nextProgress);

      // Async cloud sync if authenticated
      if (user?.id) {
        cloudProgressService
          .saveCloudProgress(user.id, nextProgress)
          .then((res) => {
            if (!res.success) {
              setSyncStatus('error');
              setLastSyncError(res.error || 'Failed to sync progress with cloud');
            } else {
              setSyncStatus('synced');
              setLastSyncError(null);
            }
          })
          .catch((err) => {
            console.warn('[GuestProgressContext] Background cloud save error:', err);
            setSyncStatus('error');
            setLastSyncError(err instanceof Error ? err.message : 'Background cloud save error');
          });
      }

      return {
        isFirstCompletion: true,
        earnedXp: summary.totalXpEarned,
        earnedCoins: summary.totalCoinsEarned + achievementCoinBonus,
        newlyUnlockedAchievements: newlyUnlocked,
      };
    },
    [progress, currentSessionKey, user?.id]
  );

  return (
    <GuestProgressContext.Provider
      value={{
        progress,
        isLoading,
        isSyncing,
        syncStatus,
        lastSyncError,
        refreshProgress: loadProgress,
        resetProgress: handleResetProgress,
        updateProgress: handleUpdateProgress,
        completeScenario: handleCompleteScenario,
        isScenarioCompleted,
        getScenarioRecord,
        syncWithCloud,
        clearLocalSession,
        restoreGuestSession: clearLocalSession,
      }}>
      {children}
    </GuestProgressContext.Provider>
  );
};

export function useGuestProgress(): GuestProgressContextValue {
  const context = useContext(GuestProgressContext);
  if (!context) {
    throw new Error('useGuestProgress must be used within a GuestProgressProvider');
  }
  return context;
}
