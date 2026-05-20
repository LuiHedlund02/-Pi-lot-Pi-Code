# Required Checks

Before a job can be marked done, identify and run the relevant local checks for this repository. Prefer, in order:

1. Type checks.
2. Linting or formatting checks.
3. Unit or integration tests related to the changed area.
4. Build or smoke checks when the change affects runtime behavior.

If a check cannot run in the hosted workspace, explain why in the pull request.
