# CodeFlow

CodeFlow runs a coding agent on a task file and leaves a result for a person to review.

## Language

**CodeFlow**:
The product, written with a capital F.
_Avoid_: Codeflow, command tower

**Task file**:
The file in which a person states what the agent should do, what it may change and what must pass.
_Avoid_: task contract, spec

**Run**:
One execution of a task file.

**Mock run**:
A run that calls no model, used to try CodeFlow without an account.

**Result branch**:
The Git branch kept after a successful run. It points to the reviewed changes, or to the starting commit if the changes were empty.

**Patch**:
The saved Git diff in `patch.diff`. For a successful run it describes the change from the starting commit to the result branch.

**Logs**:
The record of what happened in a run.
_Avoid_: proof, evidence

**Team version**:
A planned paid version for teams. It does not exist yet.
