/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
import type { Project } from './Project';
import type { TestCase } from './TestCase';
import type { TestCaseResult } from './TestCaseResult';
import type { TestConfiguration } from './TestConfiguration';
import type { TestSuite } from './TestSuite';
/**
 * A point-in-time snapshot of the suites, cases and results a run recorded. The snapshot embeds a copy of each referenced document, so a later edit to the source leaves the run unchanged.
 */
export type TestRun = {
  testRunId: string;
  /**
   * Unix seconds rendered as a string, as written by this API; a client-supplied value is stored verbatim, so the field is not necessarily an ISO-8601 date.
   */
  timestamp: string;
  name?: string;
  /**
   * The projects this run covers. An update replaces the whole array, so the role is checked against the projects it will carry rather than the ones it drops: creating or updating needs `editor` in every project named, and reading needs `viewer` in every project the stored array carries. A listing keeps only the runs whose projects the caller can reach and that name at least one, so a run that names none is readable by any authenticated caller yet appears in no listing. A run may carry at most 512 of these references; a longer array is refused with `400 invalid_request`.
   */
  projects?: Array<Project>;
  /**
   * A document may list at most 512 of these references; a longer array is refused with `400 invalid_request`.
   */
  testSuites?: Array<TestSuite>;
  /**
   * A document may list at most 512 of these references; a longer array is refused with `400 invalid_request`.
   */
  testCases?: Array<TestCase>;
  results?: Array<TestCaseResult>;
  tags?: Array<string>;
  configurations?: Array<TestConfiguration>;
  /**
   * The revision of each case the run pinned when the case was added or its result recorded, keyed by the case identifier (`testCaseId`). The run never re-reads a case, so a later qualifying edit leaves these values unchanged; the first capture wins, and a case that carries no `version` of its own is pinned as `1`.
   */
  caseVersions?: Record<string, number>;
  /**
   * The workflow this run was materialised from, when it came from one.
   */
  sourceWorkflowId?: string;
};

