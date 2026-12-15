---
layout: post
title: "Update the Banana Pi M4 kernel and SPI firmware with COPR RPMs"
date: 2026-12-15
description: "Release Linux 7.3.9 and U-Boot 2027.01-rc4 with COPR RPMs. Upgrade Fedora on the board and verify a SPI update that took 95.074 seconds."
tags: [linux, fedora, banana-pi, bpi-m4, copr, rpm, spi, u-boot]
draft: false
---

We updated the original Banana Pi M4 from Linux **7.3.5** to **7.3.9**.
COPR built the RPMs. On the board, DNF installed the new kernel and the boot
manager selected its complete boot bundle. After reboot, Fedora ran the new
kernel and retained the previous bundle as a manual fallback.

We also built **U-Boot 2027.01-rc4** for SPI. On the board, the complete
`apply` command took **1 minute 35.074 seconds**. It programmed four changed
4 KiB blocks and verified the complete 16 MiB chip. A separate inspection
then confirmed that the chip SHA256 matched the prepared target. After
reboot, SSH worked, Linux ran `7.3.9-28.bpi_m4`, and a new SPI inspection
returned the same target hash. We also confirmed the UART banner and a
successful physical cold boot.

The kernel is on the SD card. U-Boot is in SPI NOR and starts the SD boot path.
Their version numbers are independent. The working SPI firmware already
booted Linux 7.3.9, so that kernel update did not require a SPI update.

This example uses **BPI-M4 / RTD1395, 2 GiB DDR4, Fedora 45 aarch64**, and the
BOPOHA SD layout. For a new card, start with the
[Fedora SD image guide]({{< relref "2026-12-12-bpi-m4-fedora-sd-image.md" >}}).

## Part 1: Release and install a new kernel

### Keep the release change in one repository

[BPI-M4-COPR](https://github.com/BOPOHA/BPI-M4-COPR) owns the kernel recipe,
board patches, boot support, and package checks. A kernel update does not
require changes to the SPI or IMAGE repository when the boot interface stays
compatible. A new SD image can use the published RPMs later. An existing
board can upgrade its installed packages directly.

For the 7.3.9 release, we changed these inputs:

| Input | Change |
| --- | --- |
| `inputs.kernel.lock.json` | Select the Linux 7.3.9 archive and detached signature. Record their SHA256 values. Keep the pinned signing key. |
| `packaging/bpi-m4-kernel.spec` | Change `Version` from `7.3.5` to `7.3.9` and add the changelog entry. |
| `packaging/kernel-update-release` | Increase the numeric revision from `27` to `28`. |
| Regression fixtures and checks | Use verified Linux 7.3.9 MMC files and test the current kernel version. Increase the checks package release. |

The kernel archive input is:

```text
URL: https://cdn.kernel.org/pub/linux/kernel/v7.x/linux-7.3.9.tar.xz
SHA256: 0b4e36affa68dcfe85fee4575e1760060fbf5d47b1794d63f9509c1a5dcc34ae
```

Check the archive signature and hashes before changing the lock file.
The version change preserves our board code and the shared Server and Media
kernel ABI policy. The
[release commit](https://github.com/BOPOHA/BPI-M4-COPR/commit/353cf85c63d47244ee1c047df35735556bd95dd8)
shows the complete change.

### Let COPR build the RPMs

Use Git, Make, `jq`, and an authenticated `copr-cli` on the development
computer. Run the following commands from your `BPI-M4-COPR` checkout.
Configure the project source once with `make configure`. After editing the
release inputs, run these checks as your regular user:

```sh
make test
make test-srpm
git diff --check
```

`make test-srpm` checks the pinned source inputs and prepares a local test
SRPM. It does not compile Linux. Run the applicable Mock compilation checks
from the [build guide](https://github.com/BOPOHA/BPI-M4-COPR/blob/main/docs/BUILD.md)
before requesting a release build.

Commit and push the checked changes to `main`. COPR reads that branch,
prepares its own SRPM, and builds with native ARM64 tools:

```sh
git push origin main
make build PACKAGE=bpi-m4-kernel
make checks
```

COPR prepares the release SRPM from Git. The one kernel build produces `bpi-m4-kernel`, `bpi-m4-kernel-media`, and `bpi-m4-kernel-devel`.
Server and Media share the kernel image and ABI. Each profile has its own
device tree and boot bundle.

Wait for a successful build and check that the RPMs appear in repository
metadata. Then check the development package with an external module:

```sh
make build PACKAGE=bpi-m4-module-checks
```

For this release:

- [Kernel build 11490917](https://copr.fedorainfracloud.org/coprs/build/11490917)
  produced the Server, Media, and development RPMs.
- [Regression build 11490918](https://copr.fedorainfracloud.org/coprs/build/11490918)
  passed the 55-test suite.
- [Module build 11491051](https://copr.fedorainfracloud.org/coprs/build/11491051)
  checked the published development package for ABI `7.3.9-28.bpi_m4`.

The release process is short because the source recipe, build service, and
checks already exist. Linux still requires a full compilation for a new
kernel version.

### Why Fedora kernel-devel does not remove that build

`kernel-devel` provides files and tools for external modules. It matches one
specific kernel ABI. The Fedora development package for the computer's
kernel cannot produce our BPI-M4 kernel, board device trees, or boot bundle.

Our native `bpi-m4-kernel-devel` package does speed up later module work.
For a module-only change, use the package that matches the running kernel:

```sh
dnf install "kernel-devel-uname-r = $(uname -r)" gcc make
```

Run that installation manually in the board root terminal. Then compile
the external module as a regular user from its source directory:

```sh
make -C "/usr/lib/modules/$(uname -r)/build" M="$PWD" modules
```

### Upgrade the board with DNF

The board already has the `vorona/bpi-m4` COPR repository enabled.
Run these commands manually in its root terminal:

```sh
dnf --refresh upgrade bpi-m4-kernel
bpi-m4-bootctl verify
bpi-m4-bootctl list
bpi-m4-mode status
```

This example uses Server. On a Media installation, update the matching
Server and Media packages together. Media requires the exact matching
Server package.

Our transaction installed `bpi-m4-kernel-7.3.9-28.fc45.aarch64`. Its
post-transaction script reported:

```text
bpi-m4-bootctl: add 7.3.9-28.bpi_m4 completed
```

The manager first creates a complete versioned kernel, DTB, and initramfs
bundle. It then updates `/boot/extlinux/extlinux.conf`. Check transaction
and scriptlet results before rebooting. Keep a known working fallback.

For this Server update, reboot and check:

```sh
reboot
```

After reconnecting:

```sh
uname -r
bpi-m4-bootctl verify
bpi-m4-mode status
```

The board returned:

```text
7.3.9-28.bpi_m4
7.3.5-27.bpi_m4
7.3.9-28.bpi_m4
Next boot: server (7.3.9-28.bpi_m4)
Running: server (7.3.9-28.bpi_m4)
```

The first line is `uname -r`. The next two lines identify the verified
bundles. The previous bundle remains available. If a new kernel fails,
select that bundle from the extlinux menu. Automatic rollback after a failed
boot is not implemented.

The board booted and SSH worked after this update. This record covers the
Server boot. It does not establish a Media hardware test.

## Part 2: Release and install U-Boot

### What changed for U-Boot rc4

[BPI-M4-SPI](https://github.com/BOPOHA/BPI-M4-SPI) builds our U-Boot loader.
The RPM contains firmware for both 1 GiB and 2 GiB boards. To use a new
upstream release, COPR must compile that source and package the new binaries.

The [rc4 commit](https://github.com/BOPOHA/BPI-M4-SPI/commit/9fb8a746cfd5cb73efa6c5a355b32f1e4d60ac43)
changes three files:

- `packaging/bpi-m4-spi.spec`: select upstream commit
  `ddb50d58ee013903c11cb9a8f066cfe0b845b842`, pin the archive SHA256, change
  the RPM version to `2027.01~rc4`, increase the release to `16`, and check
  the rc4 banner in the compiled firmware.
- `README.md`: record the new U-Boot version.
- `docs/PROVENANCE.md`: record the upstream tag and commit.

The source archive SHA256 is:

```text
edaee8b1fba1f7e5c7b580f3227eb65a7b3880b4a86bd566d0670d53e05d94a0
```

Our board code, RAM settings, two patches, packing tools, and SD boot
interface stayed unchanged. Both patches applied with zero fuzz.

The [upstream rc3-to-rc4 comparison](https://github.com/u-boot/u-boot/compare/ee1b3477e3af6af1ae9b8f98bc84d2cc6f32a3a6...ddb50d58ee013903c11cb9a8f066cfe0b845b842)
contains 64 commits. These include DMA device-tree handling, DNS response
checks, I2C error handling, and changes for other boards. Many features are
disabled in our configuration. Networking and `DM_DMA` are two examples.
We did not identify a BPI-M4 fault that requires this release. It follows
the newer upstream version and is optional for the working board.

After the source checks and commit, the release commands in `BPI-M4-SPI` are:

```sh
git push origin main
make build
```

[COPR build 11498216](https://copr.fedorainfracloud.org/coprs/build/11498216)
passed and published
`bpi-m4-spi-2027.01~rc4-16.git9fb8a746cfd5.fc45.aarch64`.
Both RAM variants passed the firmware checks, including ELF entry, CPU
mailbox, loader size, boot settings, and installed compatibility metadata.
GitHub CI also passed. The existing `bpi-m4-spi-devel` package supplied the
unchanged packing tools and data.

### What `$out/u-boot.bin` means

`$out` is a build-directory variable in the RPM SPEC. In the 2 GiB build,
it points to `build-2` inside the prepared U-Boot source tree. The equivalent
1 GiB directory is `build-1`. COPR compiles the firmware in these directories
during the RPM `%build` step.

These files have different roles:

| File | Role |
| --- | --- |
| `$out/u-boot` | Compiled ELF executable. The build checks its architecture and entry address. |
| `$out/u-boot.bin` | Raw U-Boot binary produced by `make`. |
| `/usr/lib/bpi-m4/spi/2GB/uboot.bin` | Packed 2 GiB loader installed by the firmware RPM. |
| `update/stage/TARGET.BIN` | Complete 16 MiB SPI image prepared on the board. |

The build passes the raw binary to `loader-pack`. That tool appends the
RTD1395 SHA256 padding and digest and writes the packed `uboot.bin`.
The RPM ships this packed loader. The board updater combines it with
retained board components to make `TARGET.BIN`.

SHA256 depends only on bytes. Installing the same published RPM gives every
board the same packed loader bytes for the selected RAM variant. The 1 GiB
and 2 GiB loaders have different RAM settings, so their hashes can differ.

A new compilation is not guaranteed to produce the same hash in every build
environment. Source, patches, configuration, compiler, binutils, build
timestamp, and the embedded Git revision can affect the output. Our recipe
pins the upstream source and uses `SOURCE_DATE_EPOCH` for the timestamp. It
sets `LC_ALL=C` and the build user and host variables. It embeds the SPI
repository revision in the banner. These settings reduce variation, but we
have not tested two independent builds for byte-identical output.

Changing a shell variable or a runtime U-Boot setting does not alter an
installed loader file. Changing an input used during compilation can alter
the binary. A complete `TARGET.BIN` also includes retained board data, so its
hash can differ between boards even when the packed loader is identical.

For this published RPM, the 2 GiB packed loader SHA256 is:

```text
39eea6bacbf8d3abf1b5dbaa5c6f975e17c893fa4c3e9a45f2244905e66bbeb3
```

After installing the firmware RPM, check that file on the board with:

```sh
sha256sum /usr/lib/bpi-m4/spi/2GB/uboot.bin
```

This checks the packed loader. For SPI verification, compare the complete
chip hash with the board's own `TARGET.BIN` hash, as shown below.

### Install firmware and check the NOR device

Run the following commands manually in the board root terminal.
Keep the same shell for preparation and apply.

For an existing installation:

```sh
dnf upgrade --refresh bpi-m4-spi bpi-m4-spi-tools
```

If either package is absent, install both with
`dnf install bpi-m4-spi bpi-m4-spi-tools`. Then check the installed versions
and the NOR device:

```sh
rpm -q bpi-m4-spi bpi-m4-spi-tools
bpi-m4-spi --version
free -h
cat /proc/mtd
readlink -f /sys/class/mtd/mtd0
cat /sys/class/mtd/mtd0/{type,size,erasesize,writesize}
```

Package installation places firmware and the updater on disk. It does not
program SPI. Use tools 2.2 or later. Our board had tools
`2.2-2.git956d9ec471ad.fc45` and reported:

```text
mtd0: 01000000 00001000 "bpi-m4-boot-nor"
/sys/devices/platform/soc@0/9801a800.flash-controller/mtd/mtd0
nor
16777216
4096
1
```

This identifies the whole-chip NOR on the boot controller at `0x9801a800`:
16 MiB capacity, 4 KiB erase blocks, and writesize 1. Confirm the physical
RAM size. This board has 2 GiB. Use `/dev/mtd0` only after checking its
identity. Do not select an MTD partition or `/dev/mtdblock0`.

### Prepare the image and save the backup

Use persistent SD storage with at least 128 MiB free:

```sh
df -h /var/tmp
spi_mtd=/dev/mtd0
spi_ram=2
spi_work="$(mktemp -d /var/tmp/bpi-m4-spi.XXXXXX)"
printf 'Work directory: %s\n' "$spi_work"
bpi-m4-spi inspect "$spi_mtd"
bpi-m4-spi prepare "$spi_ram" "${spi_work:?}/update" "$spi_mtd"
```

The updater reads the complete chip twice and requires matching reads.
It checks the header, RAM data, FSBL, loader record, and NOR geometry.
It then combines the new loader with the retained board components.
It saves the complete original and target images in a private stage.
Preparation performs no erase or write.

Our preparation succeeded with this selected output:

```text
NOR: /dev/mtd0 (bpi-m4-boot-nor), 16777216 bytes, erase 4096 bytes
Changed erase span (offset bytes): 196608 315392
new full-chip backup
Preparation performed no erase/write or reboot.
```

The span fields are the start offset and byte count: 192 KiB and 308 KiB.
They describe a span covering 77 erase blocks. Apply skips unchanged blocks
within that span.

Check the stage before programming:

```sh
cat "$spi_work/update/discovery.txt"
cat "$spi_work/update/stage/SPAN"
(
  cd "$spi_work/update/stage" &&
  sha256sum --check --strict SHA256SUMS
)
```

Our stage checks returned:

```text
ORIGINAL.BIN: OK
TARGET.BIN: OK
SPAN: OK
RAM: OK
```

Require every checksum to pass. Keep the private stage and recovery files.
Our tool found no original vendor writer. We retained the existing qualified
UART recovery set. Keep the applicable
[UART recovery procedure](https://github.com/BOPOHA/BPI-M4-SPI/blob/main/docs/RECOVERY.md)
or [USB recovery guide]({{< relref "2026-12-02-bpi-m4-spi-usb-recovery.md" >}})
available before a write.

### Optional: copy the backup to another device

The local stage contains the checked full-chip backup. Our test used this
local backup. To keep an additional copy, save the complete `update`
directory on another device.

The archive method below requires `tar` on the board and computer. A minimal
Fedora image can omit it. With `tar` available, create a private archive in
the board user's home directory:

```sh
tar -C "${spi_work:?}" -czf /home/fedora/bpi-m4-spi-rc4-backup.tar.gz update &&
  chown fedora:fedora /home/fedora/bpi-m4-spi-rc4-backup.tar.gz &&
  chmod 600 /home/fedora/bpi-m4-spi-rc4-backup.tar.gz &&
  sha256sum /home/fedora/bpi-m4-spi-rc4-backup.tar.gz
```

Run the next block as your regular user on the computer. Replace
`bpi-m4.example` with the board's SSH address. The example hostname is fictional.

```sh
umask 077
spi_backup="$HOME/bpi-m4-spi-backup-$(date +%Y%m%d-%H%M%S)"
mkdir "$spi_backup"
scp fedora@bpi-m4.example:/home/fedora/bpi-m4-spi-rc4-backup.tar.gz "$spi_backup/"
cd "$spi_backup"
sha256sum bpi-m4-spi-rc4-backup.tar.gz
tar -xzf bpi-m4-spi-rc4-backup.tar.gz
(
  cd update/stage &&
  sha256sum --check --strict SHA256SUMS
)
```

Require the archive SHA256 to match the board value and all stage checksums
to pass. Keep these board images private. The original image is the exact
pre-update recovery input for this board.

### Apply and verify: 1 minute 35 seconds

The rc4 write and verification passed on this board. To repeat the procedure,
continue after the stage checks pass. If you made an additional copy, verify
it first. Keep stable power and the local stage and recovery files available.

In the same board root terminal, time the complete update command:

```sh
time bpi-m4-spi apply "${spi_work:?}/update/stage" "$spi_mtd"
```

The tool checks the stage and reads SPI twice again. If the chip differs
from the saved original, it stops before writing. It erases changed blocks,
programs the target bytes, checks each readback, and verifies the complete
16 MiB chip. It retains the original boot components and factory data.

Our selected output was:

```text
Applying validated erase span: 196608 315392
Programming target; keep power on until full verification finishes.
Erase/program block 0x69000 (4096 bytes)
Erase/program block 0x70000 (4096 bytes)
Erase/program block 0x7b000 (4096 bytes)
Erase/program block 0x7c000 (4096 bytes)
Complete 16777216-byte target verified. No reboot performed.

real    1m35.074s
user    0m0.312s
sys     1m34.693s
```

**The elapsed time was 95.074 seconds for the complete `apply` command.**
This includes stage validation, fresh chip reads, changed-block programming,
and full-chip verification. It excludes preparation, the separate inspection
below, reboot, and the COPR build. `user` and `sys` report CPU time in user
space and the kernel. They are not separate flashing durations.

The validated span covered 77 erase blocks, but only four blocks changed.
The tool therefore erased and programmed **16 KiB**, then verified all
**16 MiB**. This is one measurement for this board and update. A later update
can change more blocks and take a different amount of time.

Require successful exit and the complete-target verification message before
continuing.

Then compare the prepared target SHA256 with a fresh chip inspection:

```sh
sha256sum "${spi_work:?}/update/stage/TARGET.BIN"
bpi-m4-spi inspect "$spi_mtd"
```

Our target file and fresh chip inspection both reported:

```text
d0d381c06c7ff197c32489e2660b426a208302ad13a9a5195612626ed2cb6b68
```

This confirms the complete programmed image for this test. The hash includes
retained board data. Another board can have a different complete-image hash.
Compare its chip with its own prepared target.

Require the two SHA256 values to match. Do not write the packaged
`uboot.bin` directly to MTD. It is one component of the complete SPI image.
Keep power connected until programming and verification finish.

### Boot after the SPI update

After the matching readback, we issued `reboot`. The SSH connection closed.
We then reconnected and ran these checks on the board:

```sh
bpi-m4-spi inspect /dev/mtd0
uname -r
bpi-m4-bootctl verify
bpi-m4-mode status
```

SPI inspection returned the same complete-image SHA256 as the target and
the pre-reboot readback. The kernel and boot manager returned:

```text
7.3.9-28.bpi_m4
7.3.5-27.bpi_m4
7.3.9-28.bpi_m4
Next boot: server (7.3.9-28.bpi_m4)
Running: server (7.3.9-28.bpi_m4)
```

The first line is the running kernel. The next two lines are the verified
boot bundles. The board booted Fedora in Server mode with the checked rc4
image in SPI. The previous kernel remained available as a manual fallback.

We then confirmed the UART banner and a successful physical cold boot.
The 95.074-second update time excludes reboot, the cold boot, and the checks
after them.

### Verify the UART banner and cold boot

The UART banner check and cold boot passed for this update. To repeat the
physical cold boot test after successful verification, shut down Linux:

```sh
poweroff
```

Disconnect and reconnect board power after shutdown. Keep the matching
BOPOHA SD card inserted and SW2 in normal boot position 0. With UART, check
the banner for `U-Boot 2027.01-rc4`, revision `9fb8a746cfd5`, and 2 GiB RAM.
After Fedora starts, check `uname -r`, `bpi-m4-bootctl verify`, and
`bpi-m4-mode status` again. Retain the backup and previous kernel until the
new boot has passed.

### Recovery

If the write fails, the updater attempts to restore the pre-update image.
Exit 2 means that restoration was verified. Exit 3 means that restoration
failed and recovery is required. Keep the saved stage and follow the
[SPI installation guide](https://github.com/BOPOHA/BPI-M4-SPI/blob/main/docs/SPI-INSTALL.md#errors-and-first-boot).

To prepare an exact restoration from a saved stage while Linux still works:

```sh
bpi-m4-spi rollback "${spi_work:?}/update/stage" "$spi_work/rollback" "$spi_mtd"
```

That command prepares a restoration stage. Apply it manually only when you
intend to restore the saved original image.
