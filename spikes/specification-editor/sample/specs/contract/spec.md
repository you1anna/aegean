## ADDED Requirements

### Requirement: Read actions
The command MUST read one JSON object from stdin with the field `actions`, an array of objects `{"action":"add","item":<text>}`.

#### Scenario: Empty input
- **WHEN** stdin holds `{"actions":[]}`
- **THEN** stdout is `{"ok":true,"items":[]}` and the exit code is 0

### Requirement: Reject a repeated item
The command MUST refuse an `add` action whose item is equal to an item in the list. It MUST keep the list unchanged.

| Field | Type | Rule |
| --- | --- | --- |
| item | string | 1 to 64 characters, compared exactly |

#### Scenario: Repeat
- **WHEN** two `add` actions name the item `tea`
- **THEN** stdout is `{"ok":false,"error":"duplicate"}` and the exit code is 2
