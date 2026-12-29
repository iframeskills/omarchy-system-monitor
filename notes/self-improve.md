# Self-improvement log

Numbers come from a reference system (16 threads, Node 26.14, Quickshell 0.3.2).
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

## Slice 3: a sample builds no items

The bar readings, the core cells, the sensor rows and the fan rows had a new array as their `Repeater` model on each sample, so Qt destroyed and built all of them again.
The bar readings did this all the time, also when nobody opened the popup.
The `Repeater` models are now the lengths of the arrays, and each item reads its entry by index.

A temporary script ran 60 samples, 110 ms apart, offscreen and without a window.
A second one ran 60 samples, 60 ms apart, in an offscreen window, where Qt also does the layout.
Old and new ran in turn, three times each, with a load average of 6 to 26.

| Median for one sample | Before | After |
|---|---|---|
| Items built before the first open | 10.25 | 0 |
| Items built with the popup closed after an open | 36.9 | 0.05 |
| Items built with the popup open | 37.7 | 0.52 |
| CPU time before the first open | 2.16 ms | 1.53 ms |
| CPU time with the popup closed after an open | 4.46 ms | 2.60 ms |
| CPU time with the popup open | 3.92 ms | 2.52 ms |
| CPU time in a window, before the first open | 2.00 ms | 1.68 ms |
| CPU time in a window, popup closed after an open | 4.98 ms | 2.90 ms |
| CPU time in a window, popup open | 4.64 ms | 3.41 ms |

The single runs in a window before the first open overlap (1.5 to 2.5 ms before, 1.2 to 1.8 ms after), so the number of built items is the firm result there.
The open popup still builds 31 items in some runs, which fits one core that leaves and returns (15 and 16 cells).
The 3 items in each closed run have no proven cause.

The old and the new version gave the same position, size, opacity, color and text for all 617 visible items in five states of the widget.
`qmllint` gives 545 warnings and gave 539.
The 6 new ones are `Unqualified access`, which each delegate in these files already gives.

The checks in `tests/qml-smoke.test.sh` that lock the gain in:

- New readings for the cores, the sensors, the fan and the bar must build 0 items, and the new texts must show.
- The color of a reading must change at once at a threshold, and must fade when the theme changes.
- The meter of a sensor row must jump to its new value.

Eight deliberate bugs made the test fail: an array as the model in each of the four places, a meter that animates, a color that fades at a threshold, a theme change without a fade, and cells that ignore their reading.

## Slice 4: the tooltip text builds only under the pointer

Both bar buttons built the full tooltip text each time one of its readings changed, also the hidden button and also without a pointer near the widget.
The shell reads the text only when the pointer enters a button.
The text is now empty until the pointer is over the button.

A temporary script ran about 95 samples, 70 ms apart, offscreen and without a window, in each state of the widget.
Old and new ran in turn, four times each, with a load average of 10 to 18.

| Median for one sample | Before | After |
|---|---|---|
| Tooltip texts built without a pointer | about 12.7 | 0 |
| CPU time before the first open | 1.46 ms | 1.05 ms |
| CPU time with the popup closed after an open | 2.11 ms | 1.55 ms |
| CPU time with the popup open | 1.79 ms | 1.74 ms |

All runs before the first open are faster than before (0.89 to 1.11 ms, and 1.27 to 1.95 ms).
The runs of the two other states overlap, so the number of built texts is the firm result there.
`qmllint` gives 545 warnings before and after.

The checks that lock the gain in:

- `tests/qml-smoke.test.sh` puts the widget in an offscreen window with a small bar object and moves a simulated pointer over it, in Both mode and in Icon mode.
  The text must be empty without the pointer, complete when the button asks for the tooltip, live under the pointer, and empty again after it leaves.
- `tests/panel.test.js` now covers all lines of the tooltip, which had no test, and the fallback for a shell without `tooltipHovered`.

Four deliberate bugs made the smoke test fail: the old text on the icon button, the hover state of the wrong button, and two kinds of always empty text.

## Slice 5: the parsers skip the text that they do not need

`parseCpu` split every line of `/proc/stat` and then dropped the lines that are not about a processor.
The `intr` line has 1,097 counters on the reference system, so that one line took about 70% of the time of the parser.
`parseMemory` read all 60 lines of `/proc/meminfo` for four fields, and `parseDisk` split the lines of all disks and partitions.
Each parser now looks at the start of a line first, and `parseMemory` stops after its fourth field.

A temporary offscreen script ran each parser 200 times in a row in Quickshell on the files of the reference system, in two rounds of five batches per version.

| Median for one call | Before | After |
|---|---|---|
| `parseCpu` | 0.40 ms | 0.12 ms |
| `parseMemory` | 0.10 ms | 0.02 ms |
| `parseDisk` | 0.05 ms | 0.02 ms |

A second one ran 100 samples, 70 ms apart, without a window, in each state of the widget.
Old and new ran in turn, five times each, with a load average that fell from about 17 to 4.

| Median for one sample | Before | After |
|---|---|---|
| CPU time before the first open | 1.27 ms | 0.97 ms |
| CPU time with the popup open | 1.98 ms | 1.65 ms |
| CPU time with the popup closed after an open | 1.86 ms | 1.69 ms |

The new version was faster in each of the five pairs before the first open.
The runs of the two other states overlap, so the time of the parsers is the firm result there.
The old and the new parsers gave the same result for 30,000 random changes of each of the three files.

Three tests in `tests/model.test.js` lock the gain in.
They count the work on fixed input, with a limit of 5% above the baseline, and the old parsers fail all three:

| Work | Old parsers | Baseline | Limit |
|---|---|---|---|
| Pieces of text that `parseCpu` splits | 1,339 | 213 | 223 |
| Lines that `parseMemory` reads | 60 | 16 | 16 |
| Pieces of text that `parseDisk` splits | 189 | 29 | 30 |

## Slice 6: the closed popup holds its charts and its core cells

After the first open, each sample still updated the charts, the core cells and the rate texts of the closed popup.
`ShownReadings.qml` now holds these 14 readings while the popup is closed, and copies the current values at the next open.
The peaks of the charts and the cores moved there too, so they are no longer calculated before the first open.

A temporary offscreen script changed the same readings 200 times in a row with the popup closed after an open, in eight batches and five runs per version.

| Measure, popup closed after an open | Before | After |
|---|---|---|
| Median CPU time to update all readings of one sample | 0.26 ms | 0.16 ms |
| Updates of charts and texts by one set of the held readings | 19 to 21 (new code with the hold switched off) | 0 |
| Median CPU time of one whole sample | 1.82 ms | 1.48 ms |

All 40 batches of the new version were faster than all 40 batches of the old version.
The whole sample was measured 100 times, 100 ms apart, in five pairs with a load average of 5 to 12.
Those runs overlap, and one of the five pairs was slower after the change, so the first two rows are the firm result.
`qmllint` gave 545 warnings and gives 524.

The checks in `tests/qml-smoke.test.sh` that lock the gain in:

- New values for the held readings must cause 0 updates in the charts and the texts of the closed popup.
- A close must not change what the popup shows, because it is still visible while it fades out.
- An open must show the new values of all held readings at once.

Six deliberate bugs made the test fail: readings that stay live, one chart that stays live, values that reset on close, a reading that is not copied, a copy that never updates, and a chart with the wrong history.
No test was removed.

## Slice 7: the discovery test runs the script once for each fixture

`tests/discovery.test.sh` started `discover-sensors.sh` again for each of its 47 checks, and most checks also started a `grep`.
It now saves the output of the first run of each fixture and compares it in bash.

Old and new ran in turn, ten times each, with a load average of about 15 to 23.

| Measure (median) | Before | After |
|---|---|---|
| Runs of the discovery script | 47 | 24 |
| `tests/discovery.test.sh` | 177 ms | 107 ms |
| CPU time of the test, user and system | 204 ms | 111 ms |
| `make test` | 0.70 s (3 runs) | 0.62 s (10 runs) |

No check was removed: all 47 result lines are the same as before.
A script with 114 single changes, one at a time, failed the old test for 94 of them and fails the new test for the same 94 and one more.
The extra one is an error exit code, which the test did not look at before.

The test locks the gain in: it fails if the script runs more often than there are fixtures.
Without the saved output it reports `47 runs for 24 fixtures` and fails.

## Slice 8: the steps of `make test` run at the same time

`make test` ran its six steps one after the other.
Each step is now a target of its own, and the `Makefile` starts all of them at once.
Make prints the output of each step in one piece when the step ends.

Old and new ran in turn, twelve times each, with a load average of about 13.

| Measure | Before | After |
|---|---|---|
| `make test`, median | 663 ms | 408 ms |
| `make test`, fastest to slowest | 609 to 854 ms | 385 to 477 ms |
| First open in the smoke test | 20 to 32 ms | 20 to 34 ms |
| Load to the applied fan curve in the smoke test | 147 to 217 ms | 152 to 223 ms |

The felt limits of the smoke test still hold with the other steps at its side, and 25 repeat runs passed.
No test was removed.

`tests/makefile.test.js` locks the gain in.
It replaces the tools with small scripts, and each script waits until all six steps have started.
If one step waits for another, the test fails, so it needs no time limit of 5%.
It also makes sure that `make test` fails and shows the output when a step fails, and that the file length report alone cannot fail it.
Three deliberate changes made it fail: no parallel jobs, a smoke test that waits for the unit tests, and a missing step.

## Slice 9: the smoke test does not wait for the end of the theme fade

Timestamps inside the smoke test explained the time that slice 8 left open.
After the daemon state arrived, the test did nothing for about 99 ms, because it waited for the end of the 160 ms theme fade.
The QML cache is not the cause: an empty cache, a filled cache and no cache gave the same time (about 360, 348 and 363 ms).

The widget now loads with a first palette, and the new palette fades in while the test opens the popup and applies the fan curve.
The test goes on when the fade is 25% complete, which is already true when the daemon state arrives.

Old and new ran in turn, 15 times each, with a load average of 13 to 19.

| Measure | Before | After |
|---|---|---|
| Idle time after the daemon state | 98 to 99 ms (3 runs) | 2 to 8 ms (30 runs) |
| `tests/qml-smoke.test.sh`, median | 383 ms | 299 ms |
| `make test`, median | 397 ms | 304 ms |
| `make test`, fastest to slowest | 385 to 611 ms | 289 to 460 ms |

No test was removed.
The old check accepted each fade that ended within 10 s.
The new one checks that the fade starts at the old color, moves on the line to the new color, and is fast enough.

The idle time must stay below 50 ms in the fastest of up to three runs, which locks the gain in.
Seven deliberate bugs made the test fail: no fade on one color or the other, a fade of 1,600 ms, a fade to a wrong color, two colors that ignore the palette, and a color from the wrong source.
30 repeat runs of `make test` passed.

## Slice 10: the discovery test covers disks and skipped hardware

`discover-sensors.sh` always read `/sys/class/block`, so no test covered the disks that it finds.
It now reads `OMARCHY_SYSMON_BLOCK_ROOT` when that is set, like the two variables for sensors and cards.
On the reference system the old and the new script print the same lines.

A temporary script made 185 single changes to `discover-sensors.sh`, one at a time, and ran the test for each.

| Measure | Before | After |
|---|---|---|
| Changes that the discovery test does not catch | 77 of 185 | 37 of 185 |
| Checks | 47 | 56 |
| Runs of the discovery script | 24 | 31 |
| `tests/discovery.test.sh`, median of 25 runs | 111 ms | 131 ms |
| `make test`, median of 25 runs | 329 ms | 320 ms |

The test now also covers these cases:

- Partitions, device mapper, loop, ram, zram, floppy and optical devices give no disk line, and a real disk between them does.
- A sensor chip without a name, or another chip, before the CPU chip does not stop the search.
- An input that cannot be read is skipped, and a fan without limits does not get the limits of the fan before it.
- A card without readings does not stop the search, and the chosen card does not get the temperature of another card.
- A machine without known hardware gives no output and no error.

Of the 37 changes that still pass, 24 replace "can be read" with "exists", which only differs for a file without read permission.
The others were not examined one by one.
The discovery test takes 20 ms more, but the QML smoke test sets the time of `make test`, so the whole command is not slower.
No test was removed.

## Slice 11: the smoke test does not fail because the machine is busy

In slice 10, one of 575 runs of `make test` failed in the QML smoke test, and its message was not saved.
A temporary script ran the smoke test 40 times on two CPUs that it shared with 80 busy loops, to find the causes.

| Failed runs of 40 | Before | After |
|---|---|---|
| A close changed the popup | 4 | 0 |
| First open above 100 ms, or ready above 1,000 ms | 1 | 0 |
| Idle time above 50 ms | 1 | 0 |
| All | 6 | 0 |

- A close takes a sample, and that sample adds a point to the heat chart when the last point is 900 ms old or older.
  The test closes the popup sooner than that on a quiet machine, but not on a slow one.
  With an old last point, the old test also failed on a quiet machine. The test now sets the time of the last point before it closes the popup.
- The main thread waits for a free CPU when other programs use all of them.
  In one starved run the first open took 433 ms, of which 404 ms were this wait.
  The test now reads the wait from `/proc/self/schedstat` and subtracts it from the time of the first open and from the idle time.
  The rest stayed at or below 38 ms in 41 runs.
- The time from load to the applied fan curve also depends on other processes, so a subtraction is not enough there.
  A run above 1,000 ms now fails only if less than 10% of its time was this wait.
  The starved runs above the limit had 15% or more, and a helper that is slow by itself had less than 1%.

The limits did not change: 100 ms, 1,000 ms and 50 ms, in the fastest of up to three runs.
These deliberate bugs made the new test fail: an open with much work and an open that sleeps for 150 ms, both also with 16 busy loops next to the test, a slow `sudo` helper, and scheduler times that do not change.
100 runs of `make test` in a row passed, with a load average of 49 to 92.
The median of `make test` is the same within the noise: 345 ms before and 353 ms after, in 25 pairs.
No test was removed.

## Slice 12: the popup builds the sensor and fan sections only when they are needed

The first open also built the SENSORS section, the FANS section and the fan curve editor on machines that never show them.
Each of them is now built when it is first needed, and stays built after that.

A temporary offscreen script loaded the modules of the Omarchy shell first, as they are in the real shell, and then measured the CPU time of the main thread.
Old and new ran in turn, 40 times each, on the reference system, which has no platform sensors.

| Median | Before | After |
|---|---|---|
| CPU time of the first open | 17.9 ms | 8.6 ms |
| CPU time of the first open, fastest to slowest | 16.1 to 25.0 ms | 7.5 to 10.8 ms |
| Objects in the open popup without platform sensors, without the core cells | 381 | 230 |
| The same with one sensor and one fan | 387 | 323 |
| The same with the curve editor | 387 | 390 |

The old and the new version showed the same items in six states of the popup: 1,222 visible items with the same position, size, opacity, color and text.
The states were no sensors, sensors without the helper, and the modes auto, custom, quiet, and custom without sensors.
`qmllint` gave 524 warnings and gives 517.

`Panel.qml` also had two unused imports, `QtQuick.Controls` and `Quickshell`, which are gone.
They cost no measurable time.

The checks in `tests/qml-smoke.test.sh` that lock the gain in:

- The limits are 5% above 230, 323 and 390 objects. They replace the one limit of 404.
- The time of the first open now includes the build of all three sections, with the same limit of 100 ms.
- Each section must hide and return with its condition, and an unsaved fan curve must survive a change of the mode.

Eight deliberate changes made the test fail: the old popup, sections that are always built, removed when hidden, never built or never hidden, a curve editor that always shows, a sensor section that always shows, and curve values in the wrong order.

The new checks made the smoke test about 20 ms slower.
Its object walk read each child twice, because `data` already holds `children` and `resources`.
The walk now reads only `data` and finds the same number of objects.

| Median of 15 runs | Before | After |
|---|---|---|
| `tests/qml-smoke.test.sh` | 284 ms | 269 ms |
| `make test` | 309 ms | 303 ms |

The runs of `make test` overlap, so its result is "not slower".
30 repeat runs of `make test` passed.
No test was removed.

## Slice 13: the bar builds the icon button only in Icon mode

The widget built two bar buttons at load, one for the text and one for the icon, and showed one of them.
The icon button is now built when the display mode is `Icon` for the first time, and stays built after that.
`BuiltWhenNeeded` moved from `MonitorContent.qml` to its own file, because both files use it now.

A temporary offscreen script loaded the modules of the Omarchy shell first and measured the CPU time of the main thread.
Old and new ran in turn, 25 times each.

| Median | Before | After |
|---|---|---|
| CPU time to load the widget, mode `Both` | 3.45 ms | 2.77 ms |
| CPU time to load one more widget, mode `Both` | 1.72 ms | 1.32 ms |
| CPU time to load the widget, mode `Icon` | 3.38 ms | 3.53 ms |
| CPU time of the first change from `Both` to `Icon` | 0.17 ms | 0.82 ms |
| Objects before the first open, without the core cells | 68 | 47 |
| Objects in the open popup without platform sensors | 230 | 209 |
| The same with one sensor and one fan | 323 | 302 |
| The same with the curve editor | 390 | 369 |

The default mode is `Both`, and each mode except `Icon` has the gain.
The mode `Icon` costs about 0.15 ms more at load, because it still builds both buttons: the bar gives the settings to the widget only after the load.

The old and the new version gave the same items and the same pixels in 20 states: the modes Both, Icon, CPU, Icon and Both, on a horizontal and a vertical bar, with a normal and a critical reading.
`qmllint` gave 517 warnings and gives 514.

The checks in `tests/qml-smoke.test.sh` that lock the gain in:

- The limits are 5% above 47, 209, 302 and 369 objects. The old version fails all four.
- In Icon mode the widget must have the width of the icon button, and the popup must be anchored to it.
  A left click must open the popup. A right click must change the mode and show only the text button, with its own width and anchor.
  These clicks had no test before.

Seven deliberate changes made the test fail: an icon button that is always built, always visible, never built or removed when hidden, one without a click handler, an anchor on the wrong button, and a width from the wrong button.
`make test` is not slower: 304 ms before and 297 ms after, the median of 30 pairs.
No test was removed.

## Slice 14: the popup builds the GPU parts and the core values only when they show

The first open also built the GPU row and the GPU chart on a machine without GPU readings.
It also built a value text in each core cell, which is hidden when the cells are narrow, as with 16 threads.
All three are now `BuiltWhenNeeded`.

A temporary offscreen script loaded the modules of the Omarchy shell first and measured the CPU time of the main thread.
Old and new ran in turn, 100 times each, with a load average of 12 to 23.

| Median CPU time of the first open | Before | After |
|---|---|---|
| 16 threads, no GPU readings | 9.81 ms | 8.95 ms |
| 16 threads, with a GPU | 10.34 ms | 9.91 ms |
| 4 threads, with a GPU | 8.54 ms | 8.88 ms |

The gain is about 9% without a GPU and about 4% with one.
The ranges of the runs overlap. An earlier set of 60 pairs gave 11.60 and 10.33 ms without a GPU, and 11.38 and 11.02 ms with one.
A machine with few threads shows the values and has no gain: its first open has 10 more objects and took about 0.3 ms more.

| Objects in the open popup with 16 core cells | Before | After |
|---|---|---|
| Without a GPU and platform sensors | 255 | 225 |
| With a GPU | 257 | 245 |

The old and the new version gave the same pixels in 11 states: 1, 4, 8, 9, 10, 16 and 32 threads, with GPU load, GPU temperature, both and neither.

The checks in `tests/qml-smoke.test.sh` that lock the gain in:

- The test now opens the popup with 16 core cells and no GPU readings on each machine, and then adds the GPU readings.
- The limits are 5% above 225 objects, 245 with a GPU, 338 with sensors and 405 with the curve editor.
  They now include the 32 objects of the core cells, so they are not comparable with the limits of slice 13.
- The GPU tiles and the GPU chart must each show and hide with their own reading, and the chart must fill its area.
- Narrow core cells must have no values. Wide cells must show one value each, in the center of the cell.

The old version and 13 deliberate changes made the test fail: parts that are always or never built, a chart that shows without a GPU load, a tile that does not hide, values that stay in narrow cells, values at a wrong place or that do not follow the reading, and a chart without a size.
`make test` is not slower: 380 ms before and after, the median of 25 pairs, and all 25 runs of the new version passed.
No test was removed.

## Not worth a change

- `Panel.qml` and `Metrics.qml` both call `sample()` when the panel opens. Quickshell merges the two reloads of one file: `loaded` fires once, and an open takes about 49 read calls with or without the second `sample()`.
- The bar label and the bar readings both call `barSegments()`. One shared call saves about 0.01 ms of a sample of about 1 ms.
- `/proc/uptime` is read also while the popup is closed. The read costs about 0.03 ms of CPU time, which is about 3% of a sample, and without it the popup would show an old uptime for a moment at each open.
- The values that the closed popup still updates (load, temperatures, swap and the tiles) cost about 0.07 ms of a sample of about 1.5 ms, which is about 4%. The load text is the largest part, with 0.03 ms.
- The reads of the seven `/proc` files with their parsers take about 0.37 ms of each sample: 0.12 ms for `/proc/stat` and 0.03 to 0.05 ms for each other file.
- `parseCpu` drops a core when its idle or I/O wait time goes down. This did not occur once on the reference system in four minutes: 2,801 samples of all cores, at intervals of 0.1, 1, 2 and 5 s.

- The rest of the load: `Metrics.qml` takes about 0.74 ms when its types are already loaded. One `FileView` takes 0.03 to 0.06 ms, and one process that starts takes 0.13 ms. Each of them is thus below 5% of the load of 2.77 ms.
- The swap row is built also on a machine without swap. Without it the median of the first open went from 9.20 to 8.99 ms in 25 runs, which is about 2% and within the noise.

## What remains

- No measured saving above 5% remains.
- These parts of the first open are still built but hidden. Each was removed in a copy and measured 90 times in turn, against a median of 8.57 ms:
  - The texts of the three button tooltips: 8.42 ms, about 2%.
  - The swap row: 8.40 ms, about 2%.
  - The GPU entry of the chart legend: 8.71 ms, so no saving.
- The QML smoke test sets the time of `make test`. Most of it is real work: Quickshell takes about 45 ms to start, the widget 60 to 90 ms to load, and the exit about 20 ms.

## Timing limits removed

The limits of 100 ms, 1,000 ms and 50 ms, the median-time test (`make test-speed`) and the retry of the smoke test depended on the load of the machine, and they are gone.
The object-count baselines stay. They count the objects the walk visits, the same on every run, not all the work of the first open.
A fixed wait in the harness is caught by a check of its two polls (10 ms, the main one and the paired-mode one) and watchdog (10 s), and a slower fade by a limit of 200 ms on the configured duration (160 ms now).
An expensive first open that builds the same number of objects is not caught.
The fade colour check accepts 25% progress on a correct colour path, not the final colour.
The 10-second watchdog of the smoke test and the bounded polling in `tests/makefile.test.js` still expire when a run hangs or the machine is busy enough.
`tests/instruction-size.test.sh` guards the bytes of the skills and instruction files: 8,268 bytes (about 2,067 tokens) now, 8,577 before it.
