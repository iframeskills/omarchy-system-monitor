# Filesystem capacity

The capacity section lists root, swap and every local on-disk filesystem from `df -P -k -l -T`, without pseudo or network filesystems, and one entry per device.

## Sub-features

- `capacity-list` parsed filesystems from `df`.
- `capacity-dedupe` subvolumes on one device shown once.
- `capacity-remote` in Paired mode, the server's root, swap and local disks under its name, from the `capacity` line that `sample-remote.sh` sends once a minute.

## How to get to it (user POV)

- Open the dashboard and read the capacity section.

## Driving it with sample.sh

Preconditions:

- Doctor passes.

- **Sample.** Run `sample.sh /tmp/vsm-cap`.
- **Proof.** `jq .filesystems /tmp/vsm-cap/model.json` has `/` once, and no `tmpfs` or `overlay` entry, although `/tmp/vsm-cap/df.txt` has them.

- **Remote.** Run `timeout 5 sh sample-remote.sh <host>`: the second line starts with `capacity`, then swap total and free in KiB, then the `df` rows, all separated by tabs.

## Gotchas

- Btrfs subvolumes on some systems share one device; expect one entry for them.
