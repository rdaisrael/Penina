# Penina project instructions

## Preserve existing workflows

Apply these rules to every Penina application and shared component.

1. Before editing, trace the affected workflow from the user's first action through the final result. Identify where data is transformed, saved, and reloaded. Reproduce reported bugs when possible.
2. Preserve existing features unless the user requests a change. Check other applications, input types, and older saved data that rely on the same code.
3. Define success from the user's perspective before implementing a fix. Add a regression test that fails on the reported behavior and passes with the fix. Never change an expectation merely to make a test pass.
4. Run the relevant automated tests and exercise the affected workflow end to end. For interface changes, use a real browser with safe test data. Verify what the user can see and do, including after saving and reopening when applicable.
5. Report automated results and browser verification separately. If a check is blocked, explain why, run available alternatives, and identify exactly what remains unverified. Distinguish local changes from deployed changes.

## PP Quiz regression checks

For changes to import, generation, editing, draft storage, or Student Preview, test Knowledge sets, vocabulary sets, and mixed sets. Include a previously saved draft.

- Load the material and verify the displayed count and available actions. Clearly distinguish imported items from generated questions. A draft with imported items must offer a direct path to editing and Student Preview.
- Generate the quiz. Verify question counts, visible question types, and answer keys. Include items with and without distractors and a picture when relevant.
- Change a question type, edit a question, and open Student Preview. Confirm that the student sees the edits and that repeated previews preserve them without duplicating questions.
- Save the draft, reopen it, and preview again. Verify the edits, answers, pictures, and question count survived. Confirm the original source sets remain unchanged.
