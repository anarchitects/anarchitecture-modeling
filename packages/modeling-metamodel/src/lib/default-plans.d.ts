import type { DefaultProposalInput, ProposalResult } from './change-contracts.js';
/** Stable across retries/revisions and explicitly reviewed rule-version upgrades. */
export declare function generatedMemberIdentity(modelId: string, subjectId: string, packId: string, ruleId: string, outputKey: string): import("@anarchitects/modeling-core").MemberId;
/** One pass over the original snapshot: dependencies order rules but do not trigger new rules. */
export declare function proposeDefaultPlan(input: DefaultProposalInput): ProposalResult;
