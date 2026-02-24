/**
 * PRD template used as a fallback when the AI doesn't follow the expected format.
 */
export function buildPRDTemplate(
  featureName: string,
  context: string,
  userStories: string[],
  acceptanceCriteria: string[],
  edgeCases: string[],
  openQuestions: string[],
  priority: string
): string {
  return `# Feature: ${featureName}

## Context & Background
${context}

## User Stories
${userStories.map((s) => `- ${s}`).join("\n")}

## Acceptance Criteria
${acceptanceCriteria.map((c) => `- [ ] ${c}`).join("\n")}

## Edge Cases
${edgeCases.map((e) => `- ${e}`).join("\n")}

## UI/UX Considerations
- _To be determined based on design review_

## Open Questions
${openQuestions.length > 0 ? openQuestions.map((q) => `- ${q}`).join("\n") : "- None at this time"}

## Suggested Priority
${priority}
`;
}
