# Refactor roadmap
- [x] Extract the three editors and the history hook unchanged.
- [x] Verify npm test and unchanged code bodies.
- [x] Extract library, file operations, and AI commands into hooks without changing their code bodies or callback dependencies.
- [x] Verify npm test, extraction equivalence, and editor flows.
- [x] Extract pipe connections, selection/clipboard, and canvas annotations unchanged; preserve ref wiring and effect order.
- [x] Split supporting canvas code and presentation into focused files of about 400 lines or less.
- [x] Verify npm test (26 passing), moved-code equivalence, and live pipe join, clipboard, undo, and annotation flows.
- [x] Add manual branching from a selected pipe, straight click-by-click runs, and double-click completion.
- [x] Verify manual branches, joining, cancellation, undo, and saved diagrams; npm test passes all 32 tests.
