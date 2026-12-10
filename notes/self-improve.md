# Self-improvement log

Numbers come from blade (16 threads, Node 26.14, Quickshell 0.3.2).
Other work ran on the machine, with a load average of 7 to 21.

## Baseline at d0698a0

| Step of `make test` | Time |
|---|---|
| Whole command | 4.8 to 6.6 s |
| `tests/qml-smoke.test.sh` | 4.1 to 4.5 s |
| `tests/discovery.test.sh` | 170 to 217 ms |
| `node --test` (three files) | 97 to 110 ms |
| `jsv-file-length` | 24 to 28 ms |
| `tests/no-comments.test.sh` | 7 to 10 ms |
| One run of `discover-sensors.sh` | 2 to 3 ms |

## Slice 1: the QML smoke test

The smoke test took about 90% of the test command.
Its object walk followed `children`, `data` and `resources` without a record of visited objects, so it visited each object thousands of times.
It also waited for a fixed second and started one `basename` process for each linked shell file.

| Measure | Before | After |
|---|---|---|
| `make test` | 4.8 to 6.6 s | 0.59 to 1.16 s |
| `tests/qml-smoke.test.sh` | 4.1 to 4.5 s | 0.24 to 0.27 s |
| Object visits in the walk | 2,209,787 | 432 (384 without the core cells) |
| Fixed wait | 1,000 ms | none, a 10 ms poll waits for the data |

No test was removed.
The smoke test now also covers live sensor discovery from this checkout, the SENSORS, FANS and GPU sections with fixture values, and the daemon state refresh after Apply.
Eight deliberate bugs in the popup, the metrics, the discovery script and the test made it fail.

The limits that lock the gain in:

- The walk can visit at most 403 objects, which is 5% above 384.
  The count leaves out the core cells, because they depend on the machine.
  If a popup change or an Omarchy update adds objects on purpose, change `object_baseline` in `tests/qml-smoke.test.sh`.
- The time from load to the applied fan curve must stay below 1,000 ms in the fastest of up to three runs.
  The usual time is 160 ms.
  A 5% limit on time is not possible here: 40 runs of the same code took 157 to 620 ms because of other work on the machine.

## Slice 2: the popup content builds on the first open

The closed popup held all its objects from the start of the shell, and each sample updated all their bindings.
`MonitorPopup.qml` now loads `MonitorContent.qml` on the first open and keeps it after that.

A temporary offscreen script measured the CPU time of the main thread from `/proc/self/schedstat`, with 300 samples in each of five runs.
Both versions ran one after the other on a busy machine, with a load average of up to 55.

| Measure (median) | Before | After |
|---|---|---|
| CPU time to load the widget | 57.8 ms | 29.3 ms |
| Memory that the load adds | 13,968 KiB | 10,564 KiB |
| CPU time of one sample before the first open | 3.52 ms | 1.76 ms |
| Objects before the first open, without the core cells | 384 | 67 |
| CPU time of the first open | 0.59 ms | 28.8 ms |
| CPU time of the next opens | 0.05 to 0.16 ms | 0.04 to 0.11 ms |
| CPU time of one sample after the first open | 3.48 ms | 3.29 ms |

The first open now builds the content, which the 100 ms felt limit allows.

In a nested Hyprland session with the real `KeyboardPanel`, the old and the new version gave the same popup size, keyboard focus, arrow keys, Escape and reopen.
The screenshots show the same layout.

The limits in `tests/qml-smoke.test.sh` that lock the gain in:

- At most 70 objects before the first open, which is 5% above 67.
- At most 404 objects after the first open, which is 5% above 385. This replaces the limit of 403 from slice 1.
- The first open must take less than 100 ms in the fastest of up to three runs. The usual time is 20 ms.
- A close and a reopen must keep the same content object.

Three deliberate bugs made the test fail: content at load, content that is removed on close, and an open that does not build the content.

## Not worth a change

- `Panel.qml` and `Metrics.qml` both call `sample()` when the panel opens. Quickshell merges the two reloads of one file: `loaded` fires once, and an open takes about 49 read calls with or without the second `sample()`.

## Next candidates

- After the first open, the closed popup still costs about half of each sample. `metrics.perCore` is a new list each time, so the `Repeater` of the core cells builds all its cells again. Measure this first.
- `tests/discovery.test.sh` runs the discovery script again for each expectation on the same fixture.
