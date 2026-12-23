import React from 'react';
import { useAppStore } from '@/state/useAppStore';
import { useKeyboardClass } from '@/utils/useKeyboardClass';
import { BottomNav } from './BottomNav';
import { ActiveWorkoutBanner } from './ActiveWorkoutBanner';
import { RestTimerOverlay } from '@/components/RestTimerOverlay';
import { ToastHost } from '@/components/ToastHost';
import { HomeScreen } from '@/screens/HomeScreen';
import { RoutinesScreen } from '@/screens/RoutinesScreen';
import { RoutineEditorScreen } from '@/screens/RoutineEditorScreen';
import { ExerciseLibraryScreen } from '@/screens/ExerciseLibraryScreen';
import { MuscleMapScreen } from '@/screens/MuscleMapScreen';
import { PreWorkoutScreen } from '@/screens/PreWorkoutScreen';
import { WarmupPlayerScreen } from '@/screens/WarmupPlayerScreen';
import { CooldownScreen } from '@/screens/CooldownScreen';
import { WorkoutScreen } from '@/screens/WorkoutScreen';
import { WorkoutSummaryScreen } from '@/screens/WorkoutSummaryScreen';
import { WorkoutDetailScreen } from '@/screens/WorkoutDetailScreen';
import { ProgressScreen } from '@/screens/ProgressScreen';
import { MyGymScreen } from '@/screens/MyGymScreen';
import { RotationScreen } from '@/screens/RotationScreen';
import { HevyImportScreen } from '@/screens/HevyImportScreen';
import { ProfileScreen } from '@/screens/ProfileScreen';
import { PersonalizationScreen } from '@/screens/PersonalizationScreen';
import { SettingsSyncScreen } from '@/screens/SettingsSyncScreen';
import { DownloadsStorageScreen } from '@/screens/DownloadsStorageScreen';

export const AppRouter: React.FC = () => {
  const { activeTab, subView } = useAppStore();
  useKeyboardClass();

  const renderContent = () => {
    switch (subView.type) {
      case 'routine-editor':
        return <RoutineEditorScreen routineId={subView.routineId} initialDayId={subView.dayId} />;
      case 'exercise-library':
        return <ExerciseLibraryScreen initialExerciseId={subView.initialExerciseId} initialMuscleIds={subView.initialMuscleIds} />;
      case 'muscle-map':
        return <MuscleMapScreen initialMuscleSlug={subView.initialMuscleSlug} initialRegions={subView.initialRegions} />;
      case 'pre-workout':
        return <PreWorkoutScreen draft={subView.draft} />;
      case 'warmup':
        return (
          <WarmupPlayerScreen
            draft={subView.draft}
            preset={subView.preset}
            customMinutes={subView.customMinutes}
          />
        );
      case 'cooldown':
        return (
          <CooldownScreen
            workoutTitle={subView.workoutTitle}
            muscleSlugs={subView.muscleSlugs}
            finishMeta={subView.onFinishMeta}
          />
        );
      case 'my-gym':
        return <MyGymScreen />;
      case 'rotation':
        return <RotationScreen />;
      case 'hevy-import':
        return <HevyImportScreen />;
      case 'workout-summary':
        return <WorkoutSummaryScreen workoutId={subView.workoutId} />;
      case 'workout-detail':
        return <WorkoutDetailScreen workoutId={subView.workoutId} />;
      case 'sync-settings':
        return <SettingsSyncScreen />;
      case 'downloads-storage':
        return <DownloadsStorageScreen />;
      case 'personalization':
        return <PersonalizationScreen />;
      case 'body-log':
        return <ProgressScreen initialTab="body" />;
      case 'history':
        return <ProgressScreen initialTab="history" />;
      case 'none':
      default:
        break;
    }

    switch (activeTab) {
      case 'home':
        return <HomeScreen />;
      case 'routines':
        return <RoutinesScreen />;
      case 'train':
        return <WorkoutScreen />;
      case 'progress':
        return <ProgressScreen />;
      case 'profile':
        return <ProfileScreen />;
      default:
        return <HomeScreen />;
    }
  };

  const hideBottomNav =
    subView.type === 'workout-summary' ||
    subView.type === 'pre-workout' ||
    subView.type === 'warmup' ||
    subView.type === 'cooldown';

  return (
    <div className="tg-app-shell">
      <main className="flex-1 w-full">{renderContent()}</main>
      <ActiveWorkoutBanner />
      <RestTimerOverlay />
      <ToastHost />
      {!hideBottomNav && <BottomNav />}
    </div>
  );
};
