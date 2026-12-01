# Review notes

Read these notes before you approve the specification. The Scout wrote them; they are not verification evidence.

## Project rules that limited the request

None reported.

## Open questions

- Does a repeated item stop the complete input, or only that action? Recommendation: only that action.

## Request coverage

- Refuse a repeated item: covered by "Reject a repeated item".
- Show how many items the list holds: NOT COVERED, because the request does not define the output.

## Verification

The protected tests send one stdin text with a sequence of actions and compare the exact stdout.
