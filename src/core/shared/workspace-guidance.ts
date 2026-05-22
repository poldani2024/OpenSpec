/**
 * Workspace Skill Guidance Transform
 *
 * Injects workspace-native operating guidance into OpenSpec workflow skills
 * when they are installed into a workspace planning home. Base skill templates
 * remain unchanged so repo-local installs are unaffected.
 *
 * Two layers are injected:
 *
 * 1. A workspace preamble at the very top of every workspace-installed skill,
 *    teaching the agent that it is operating from a workspace planning home,
 *    that linked repos and folders are read-only exploration context during
 *    planning, and that implementation edits require an explicit
 *    implementation workflow and `allowedEditRoots`.
 *
 * 2. A change-starting guidance block for the `new`, `propose`, and `ff`
 *    workflows, teaching the agent to pass `--goal "<product goal>"` and to
 *    pass `--areas <names>` only for registered workspace link names that are
 *    confidently affected. When areas are unclear the agent should omit
 *    `--areas` and record unresolved area questions in workspace planning
 *    artifacts.
 */

export type SkillInstructionsTransform = (instructions: string) => string;

const WORKSPACE_GUIDANCE_PREAMBLE = `**Workspace planning context**

You are operating from an OpenSpec workspace planning home. The workspace is the source of truth for cross-repo planning.

- Linked repos and folders are exploration context. Read them, but do not edit them during planning.
- Implementation edits require an explicit implementation workflow that selects an allowed edit root (\`actionContext.allowedEditRoots\`). Until then, treat all linked context as read-only.
- Use \`openspec status --json\` to inspect \`planningHome\`, \`actionContext\`, \`affectedAreas\`, and \`allowedEditRoots\` instead of assuming repo-local paths.
- Keep unresolved questions visible in workspace planning artifacts (proposal, specs, tasks) rather than guessing.

---

`;

const CHANGE_STARTING_WORKSPACE_GUIDANCE = `**Workspace change creation**

When creating a workspace change, pass workspace planning metadata so status and downstream skills see it immediately:

- **Always** pass \`--goal "<concise product goal>"\` so the workspace planning metadata records the goal. Continue writing the full goal in \`proposal.md\` — \`--goal\` is lightweight metadata, not a replacement for the proposal.
- Pass \`--areas <name1>,<name2>\` **only** for affected areas that match registered workspace link names you are confident about. Use \`openspec workspace list --json\` (or inspect \`.openspec-workspace/workspace.yaml\`) to confirm link names.
- If affected areas are unclear, **omit** \`--areas\` and keep the unresolved area question visible in \`proposal.md\`, the relevant \`specs/<area>/\` directories, and \`tasks.md\`. Do not pass exploratory or guessed names as \`--areas\`.
- Do not use \`--goal\` or \`--areas\` for repo-local change creation outside a workspace; they are workspace-only metadata flags.

Example workspace create:

\`\`\`bash
openspec new change "<name>" --goal "<concise product goal>" --areas "<link-name-1>,<link-name-2>"
\`\`\`

---

`;

/**
 * Workflow IDs whose change-starting steps should receive the workspace
 * change-creation guidance block. These are the skills that create a workspace
 * change with `openspec new change`.
 */
const CHANGE_STARTING_WORKFLOW_IDS = new Set<string>(['new', 'propose', 'ff']);

/**
 * Returns true if the workflow's skill should receive the workspace
 * change-creation guidance block in addition to the workspace preamble.
 */
export function workflowStartsChange(workflowId: string): boolean {
  return CHANGE_STARTING_WORKFLOW_IDS.has(workflowId);
}

/**
 * Builds a skill instructions transform that injects workspace planning
 * guidance for the given workflow.
 *
 * The returned transform is idempotent: if the workspace preamble marker is
 * already present, the instructions are returned unchanged.
 */
export function createWorkspaceGuidanceTransform(workflowId: string): SkillInstructionsTransform {
  return (instructions: string): string => {
    if (instructions.includes('**Workspace planning context**')) {
      return instructions;
    }

    const startingGuidance = workflowStartsChange(workflowId) ? CHANGE_STARTING_WORKSPACE_GUIDANCE : '';
    return `${WORKSPACE_GUIDANCE_PREAMBLE}${startingGuidance}${instructions}`;
  };
}

/**
 * Composes multiple skill instruction transforms into a single transform.
 * Transforms are applied left to right, so the leftmost transform runs first.
 * Undefined transforms are skipped, which keeps call sites tidy.
 */
export function composeSkillTransforms(
  ...transforms: ReadonlyArray<SkillInstructionsTransform | undefined>
): SkillInstructionsTransform | undefined {
  const effective = transforms.filter(
    (transform): transform is SkillInstructionsTransform => typeof transform === 'function'
  );

  if (effective.length === 0) {
    return undefined;
  }

  if (effective.length === 1) {
    return effective[0];
  }

  return (instructions: string) =>
    effective.reduce((current, transform) => transform(current), instructions);
}
