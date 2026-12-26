# How the tools work together

In BeadSpec+, a **software factory** means a way to coordinate work across people and coding agents. A plan describes the expected behavior. Issues record who is doing what, and a test tells you whether the change worked.

You can start with Beads alone. The examples below show when another tool might help.

![The Learn panel explains Beads using the Harbor sample project](../public/screenshots/learn.webp)

## An example from Harbor

Two clerks reserve the same berth for the same night. Both see a confirmation. Which booking should Harbor keep?

1. **Agree on the rule.** In [OpenSpec](./features/openspec-browser.md), write down what the second clerk should see if someone else has already booked the berth.
2. **Split the work.** Create [Beads issues](./features/views.md) for reproducing the bug, changing the booking check and testing the result. Link the final check to the fix in the [dependency graph](./features/dependency-graph.md).
3. **Choose who takes it.** A developer can pick up the fix from **Ready**. If you use [Gas City](./features/gas-city.md), you can send it to an agent. The project is called a *rig*, and the agent works in a *session*.
4. **Check the callers.** Use [GitNexus](./features/gitnexus.md) to find other places that call the booking function. The same change might affect the front desk and the online booking form.
5. **Resolve questions.** If the agent asks whether a cancelled booking frees the berth, answer in [Needs you](./features/needs-you.md). Add the decision to the spec so the next person can find it.
6. **Verify the fix.** Repeat the two bookings. Check that only one succeeds and that the second clerk sees the agreed message. Close the issue when the test passes.

![Choose how you work with BeadSpec+ during setup](../public/screenshots/first-setup.webp)

## Where to look next

- **Are we spending time on the right things?** Compare estimated [costs](./features/cost-analysis.md) with the work completed on each plan.
- **How do agents share information?** Explore [Ruflo notes](./features/ruflo-memory.md), [Gas City packs](./features/packs.md) or [team chat](./features/gas-city-chat.md).
- **Where does the project run?** Open a [local, WSL or SSH project](./features/projects.md), or connect to a Linux host through [Web View](./features/web-companion.md).

[Explore Harbor in the demo](../demo.md) or [install BeadSpec+](./installation.md).
