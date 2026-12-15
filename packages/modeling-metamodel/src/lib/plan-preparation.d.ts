import type { ApplyPlanResult, ChangeContext, ChangePlan, ChangeState } from './change-contracts.js';
/** In-memory atomic proof. Hosts must compare-and-swap the returned snapshot when persisting. */
export declare function applyChangePlanInternal(state: ChangeState, plan: ChangePlan, context: ChangeContext, admit?: (candidate: ChangeState) => boolean): ApplyPlanResult;
