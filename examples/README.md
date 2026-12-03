# Examples

Each example describes a repeatable multi-agent workflow rather than a single chat prompt.

| Example | Agents | Main Fabula objects |
|---|---|---|
| [Industry research](industry-research/README.md) | Collector, analyst, writer, reviewer | Workflow State, sourced findings, review status |

## Using an example

1. Create a Workspace in Fabula.
2. Create a Workflow with the example's `external_workflow_id`, title, type, subject key, and initial State.
3. Register the participating Agents.
4. Give each Agent only the scopes it needs.
5. Replace placeholder Workspace and Workflow UUIDs in the JSON files.
6. Run the steps in order and check the resulting State, Memory, Evidence, audit, and usage records.

Examples are templates, not autonomous agents. You supply the model clients and orchestration.
