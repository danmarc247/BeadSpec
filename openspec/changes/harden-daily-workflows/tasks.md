## 1. Reliability and privacy

- [ ] 1.1 Verify server termination with cargo test and repeated stop cycles.
- [x] 1.2 Require fresh dependency audits before draft creation and test the job graph.
- [x] 1.3 Reject unexpected browser requests in Playwright.
- [ ] 1.4 Exercise real headless startup, tool network behavior and recovery in CI.

## 2. Daily use

- [x] 2.1 Measure 100000 issues and 3000 changes in Playwright and check late results.
- [ ] 2.2 Measure real storage, memory and live edits with a disposable project and thousands of specs.
- [x] 2.3 Offer direct entry during onboarding and verify keyboard access.
- [ ] 2.4 Implement and test scoped browser edits, comments and decisions after API approval.

## 3. Linux delivery

- [x] 3.1 Restore the working service when an upgrade fails and exercise failed installs.
- [ ] 3.2 Build, smoke test and publish a minimal non-root Linux container.
- [ ] 3.3 Update README, site, OLED screenshots and run docs checks for each workflow.
