import { describe, expect, it } from 'vitest';

import {
  createWorkspaceGuidanceTransform,
  composeSkillTransforms,
  workflowStartsChange,
} from '../../../src/core/shared/workspace-guidance.js';
import {
  generateSkillContent,
  getSkillTemplates,
} from '../../../src/core/shared/skill-generation.js';
import {
  getApplyChangeSkillTemplate,
  getArchiveChangeSkillTemplate,
  getBulkArchiveChangeSkillTemplate,
  getFfChangeSkillTemplate,
  getNewChangeSkillTemplate,
  getOpsxProposeSkillTemplate,
  getSyncSpecsSkillTemplate,
  getVerifyChangeSkillTemplate,
} from '../../../src/core/templates/skill-templates.js';
import { transformToHyphenCommands } from '../../../src/utils/command-references.js';

const WORKSPACE_PREAMBLE_MARKER = '**Workspace planning context**';
const CHANGE_CREATION_MARKER = '**Workspace change creation**';
const READ_ONLY_RULE = 'Linked repos and folders are exploration context';
const ALLOWED_EDIT_ROOTS_RULE = '`actionContext.allowedEditRoots`';
const GOAL_GUIDANCE = '`--goal "<concise product goal>"`';
const AREAS_GUIDANCE = '`--areas <name1>,<name2>`';
const OMIT_AREAS_GUIDANCE = 'omit** `--areas`';

const VERSION = 'WORKSPACE-GUIDANCE-TEST';

function renderWorkspaceSkill(workflowId: string): string {
  const entries = getSkillTemplates([workflowId]);
  expect(entries, `skill template for workflow ${workflowId}`).toHaveLength(1);
  const { template } = entries[0];
  const transform = createWorkspaceGuidanceTransform(workflowId);
  return generateSkillContent(template, VERSION, transform);
}

describe('workspace skill content guidance', () => {
  it('classifies change-starting workflows', () => {
    expect(workflowStartsChange('new')).toBe(true);
    expect(workflowStartsChange('propose')).toBe(true);
    expect(workflowStartsChange('ff')).toBe(true);
    expect(workflowStartsChange('apply')).toBe(false);
    expect(workflowStartsChange('archive')).toBe(false);
    expect(workflowStartsChange('verify')).toBe(false);
  });

  it('injects the workspace planning preamble into every workspace-installed skill', () => {
    const workflowIds = getSkillTemplates().map((entry) => entry.workflowId);
    expect(workflowIds.length).toBeGreaterThan(0);

    for (const workflowId of workflowIds) {
      const content = renderWorkspaceSkill(workflowId);
      expect(content, `${workflowId} should include workspace preamble`).toContain(
        WORKSPACE_PREAMBLE_MARKER
      );
      expect(content, `${workflowId} should describe linked context as read-only`).toContain(
        READ_ONLY_RULE
      );
      expect(content, `${workflowId} should reference allowedEditRoots`).toContain(
        ALLOWED_EDIT_ROOTS_RULE
      );
    }
  });

  it('adds workspace change-creation guidance only for new, propose, and ff skills', () => {
    const changeStarters = ['new', 'propose', 'ff'] as const;
    for (const workflowId of changeStarters) {
      const content = renderWorkspaceSkill(workflowId);
      expect(content, `${workflowId} should include change-creation guidance`).toContain(
        CHANGE_CREATION_MARKER
      );
      expect(content, `${workflowId} should instruct passing --goal`).toContain(GOAL_GUIDANCE);
      expect(content, `${workflowId} should instruct passing --areas`).toContain(AREAS_GUIDANCE);
      expect(content, `${workflowId} should describe omitting --areas when unclear`).toContain(
        OMIT_AREAS_GUIDANCE
      );
    }

    const others = ['apply', 'archive', 'verify', 'sync', 'bulk-archive', 'explore'] as const;
    for (const workflowId of others) {
      const content = renderWorkspaceSkill(workflowId);
      expect(content, `${workflowId} should not include change-creation guidance`).not.toContain(
        CHANGE_CREATION_MARKER
      );
    }
  });

  it('preserves existing workspace-planning guards in unsupported workflow skills', () => {
    const guarded: Array<[string, () => ReturnType<typeof getApplyChangeSkillTemplate>, string]> = [
      ['apply', getApplyChangeSkillTemplate, 'full workspace apply is not supported'],
      ['sync', getSyncSpecsSkillTemplate, 'workspace spec sync is not supported'],
      ['archive', getArchiveChangeSkillTemplate, 'workspace archive is not supported'],
      [
        'bulk-archive',
        getBulkArchiveChangeSkillTemplate,
        'workspace bulk archive is not supported',
      ],
      [
        'verify',
        getVerifyChangeSkillTemplate,
        'full workspace implementation verification is not supported',
      ],
    ];

    for (const [workflowId, factory, guardText] of guarded) {
      const transform = createWorkspaceGuidanceTransform(workflowId);
      const content = generateSkillContent(factory(), VERSION, transform);
      expect(content, `${workflowId} should keep its workspace-planning guard`).toContain(
        'actionContext.mode: "workspace-planning"'
      );
      expect(content, `${workflowId} should keep its workspace guard text`).toContain(guardText);
    }
  });

  it('keeps repo-local skill content unchanged when no transform is applied', () => {
    const baseContent = generateSkillContent(getNewChangeSkillTemplate(), VERSION);
    expect(baseContent).not.toContain(WORKSPACE_PREAMBLE_MARKER);
    expect(baseContent).not.toContain(CHANGE_CREATION_MARKER);

    const baseProposeContent = generateSkillContent(getOpsxProposeSkillTemplate(), VERSION);
    expect(baseProposeContent).not.toContain(WORKSPACE_PREAMBLE_MARKER);
    expect(baseProposeContent).not.toContain(CHANGE_CREATION_MARKER);

    const baseFfContent = generateSkillContent(getFfChangeSkillTemplate(), VERSION);
    expect(baseFfContent).not.toContain(WORKSPACE_PREAMBLE_MARKER);
    expect(baseFfContent).not.toContain(CHANGE_CREATION_MARKER);
  });

  it('is idempotent so refresh runs do not duplicate guidance', () => {
    const transform = createWorkspaceGuidanceTransform('new');
    const once = transform(getNewChangeSkillTemplate().instructions);
    const twice = transform(once);
    expect(twice).toBe(once);
  });

  it('composes with the hyphen-command transform without losing workspace guidance', () => {
    const composed = composeSkillTransforms(
      createWorkspaceGuidanceTransform('new'),
      transformToHyphenCommands
    );
    expect(composed).toBeDefined();
    const content = generateSkillContent(getNewChangeSkillTemplate(), VERSION, composed);
    expect(content).toContain(WORKSPACE_PREAMBLE_MARKER);
    expect(content).toContain(CHANGE_CREATION_MARKER);
  });

  it('returns undefined when composing zero effective transforms', () => {
    expect(composeSkillTransforms(undefined, undefined)).toBeUndefined();
  });

  it('returns the single transform when composing one effective transform', () => {
    const transform = createWorkspaceGuidanceTransform('apply');
    expect(composeSkillTransforms(undefined, transform)).toBe(transform);
  });
});
