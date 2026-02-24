/**
 * Engineering AI Plan template used as a fallback structure.
 */

export interface PlanStep {
  title: string;
  files: string[];
  details: string;
  dependencies: string;
}

export interface FileChange {
  file: string;
  action: "create" | "modify" | "delete";
  description: string;
}

export interface EffortItem {
  task: string;
  days: number;
}

export function buildPlanTemplate(
  featureName: string,
  overview: string,
  architectureDecisions: string[],
  steps: PlanStep[],
  fileChanges: FileChange[],
  dbChanges: string,
  apiChanges: string,
  testingStrategy: { unit: string; integration: string; manual: string },
  risks: Array<{ risk: string; impact: string; mitigation: string }>,
  effort: EffortItem[]
): string {
  const total = effort.reduce((sum, e) => sum + e.days, 0);

  return `# Engineering Plan: ${featureName}

## Overview
${overview}

## Architecture Decisions
${architectureDecisions.map((d) => `- ${d}`).join("\n")}

## Implementation Steps
${steps
  .map(
    (s, i) => `${i + 1}. **${s.title}**
   - Files: ${s.files.join(", ")}
   - Details: ${s.details}
   - Dependencies: ${s.dependencies}`
  )
  .join("\n\n")}

## Files to Create/Modify
| File | Action | Description |
|------|--------|-------------|
${fileChanges.map((f) => `| ${f.file} | ${f.action} | ${f.description} |`).join("\n")}

## Database Changes
${dbChanges || "None"}

## API Changes
${apiChanges || "None"}

## Testing Strategy
- **Unit:** ${testingStrategy.unit}
- **Integration:** ${testingStrategy.integration}
- **Manual:** ${testingStrategy.manual}

## Risks & Mitigations
| Risk | Impact | Mitigation |
|------|--------|------------|
${risks.map((r) => `| ${r.risk} | ${r.impact} | ${r.mitigation} |`).join("\n")}

## Effort Estimate
| Task | Days |
|------|------|
${effort.map((e) => `| ${e.task} | ${e.days} |`).join("\n")}
| **Total** | **${total}** |
`;
}
