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

## Next candidates

- `Panel.qml` calls `metrics.sample()` in `onOpenedChanged`, and `Metrics.qml` samples again in `onPanelOpenChanged`, so opening reads every file twice.
- The popup builds its objects and updates its bindings on each sample while it is closed. Measure this cost first.
- `tests/discovery.test.sh` runs the discovery script again for each expectation on the same fixture.
- No test measures the time from a click on the widget to the open popup. The felt limit is 100 ms.
