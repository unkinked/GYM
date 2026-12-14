// @vitest-environment node
globalThis.window=Object.assign(new EventTarget(),{setTimeout,clearTimeout,localStorage}) as any;
import {ensureSeededDatabase,installPersonalRoutineTemplate} from '@/persistence/seedData';
import {routineRepo} from '@/repositories/routineRepo';
import {workoutRepo} from '@/repositories/workoutRepo';
import {it,expect} from 'vitest';
import {db} from '@/persistence/db';
import {storageService} from '@/services/storageService';
import {apiClient} from '@/services/apiClient';
import {syncEngine} from '@/services/syncEngine';
import {profileRepo} from '@/repositories/profileRepo';
import {setup} from '../../../backend/test/helpers';
import {createPairingCode} from '../../../backend/src/modules/auth';
it('sincroniza una medición y un entrenamiento con SQLite sin duplicados',async()=>{
 const s=await setup();
 try{
 const url=await s.app.listen({host:'127.0.0.1',port:0});
 await storageService.saveSettings({serverUrl:url+'/api/v1'});
 const m=await profileRepo.addMeasurement({weightKg:71});
 const {code}=createPairingCode(s.db);
 await apiClient.pair({pairingCode:code,deviceId:await storageService.getDeviceId(),deviceName:'Android test'});
 Object.defineProperty(navigator,'onLine',{value:true,configurable:true});
 await syncEngine.init();
 const res=await syncEngine.syncNow();
 expect(res.pushed).toBe(1);
 expect(res.ok).toBe(true);
 expect((await syncEngine.syncNow()).pushed).toBe(0);
 expect(s.db.prepare('SELECT id FROM body_measurements').all()).toEqual([{id:m.id}]);
 await ensureSeededDatabase();
 const routine=await installPersonalRoutineTemplate();
 const monday=(await routineRepo.getRoutineFull(routine.id))!.days.find(d=>d.weekday===1)!;
 const started=await workoutRepo.startWorkout({title:monday.name,routineDayId:monday.id,routineExercises:monday.exercises});
 const id=started.exercises[0].sets[0].id;
 await workoutRepo.updateSet(id,{weightValue:20,weightUnit:'kg',reps:10,rir:2,completed:true});
 await workoutRepo.finishWorkout(started.workout.id,{energy:8,fatigue:6,difficulty:7,notes:null});
 expect((await syncEngine.syncNow()).ok).toBe(true);
 expect(await db.syncOutbox.count()).toBe(0);
 expect(await db.syncConflicts.count()).toBe(0);
 expect(s.db.prepare('SELECT reps FROM workout_sets WHERE id=?').get(id)).toEqual({reps:10});
 }finally{await s.app.close();s.db.close()}
});






