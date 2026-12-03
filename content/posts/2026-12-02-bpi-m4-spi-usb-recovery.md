---
layout: post
title: "Recover a Banana Pi M4 after a failed SPI update"
date: 2026-12-02
description: "Use UART and Realtek USB rescue to restore SPI, then boot Fedora from SD. What failed, how we recovered the board, and what we fixed."
tags: [linux, fedora, banana-pi, bpi-m4, spi, recovery]
draft: false
---

We recovered a Banana Pi M4 that could no longer start U-Boot after a SPI update.
We used the Realtek USB rescue interface to restore a saved complete SPI image.
The board then started BOPOHA U-Boot and booted Fedora 45 from SD.

This procedure was tested on **RTD1395 with 2 GiB DDR4 RAM and a 16 MiB NOR chip**.
Other RAM variants are not supported by this USB recovery CLI.
This post describes the tested SPI recovery and SD boot procedure.
eMMC recovery is deferred. The host tool can also install or update BOPOHA SPI
with a complete target prepared from saved data from the same board.
It does not need an SD card in the board during USB programming.
The recorded backup-based procedure below used USB CLI 1.0.
Use CLI 1.1.2 or later for the current public-file command flow described next.

The recovery source is public under BSD 3-Clause.
The host RPM is built from Git in the same `vorona/bpi-m4` COPR project.
It includes the CLI and USB access rule. It contains no vendor firmware or private board images.

## Update: USB CLI 1.1.2

Version **1.1.2 or later** can prepare a new SPI image without a board backup.
Use a Fedora 45 computer and a BPI-M4 with 2 GiB DDR4 and 16 MiB NOR SPI.
Use a USB data cable and stable board power. UART is optional. No SD card
is needed in the board during programming. These profiles erase the factory
area. Use a saved-image restore when the original board settings must remain.

Run this package update manually on the host:

```sh
sudo dnf copr enable vorona/bpi-m4
sudo dnf install bpi-m4-spi-recovery
sudo dnf upgrade bpi-m4-spi-recovery
```

Continue as your regular local user:

```sh
bpi-m4-usb-recovery --version
bpi-m4-usb-recovery prepare --output ./spi-update
bpi-m4-usb-recovery flash --stage ./spi-update/bopoha
```

Require version 1.1.2 or later. `prepare` downloads the latest signed firmware
RPM through DNF, checks public vendor inputs, and builds the full image.
`flash` above checks local files only. It performs no board operation.

Enter forced USB rescue:

1. Disconnect board power and USB. Remove the SD card.
2. Set **SW2 to 1**. Hold **UBOOT KEY**.
3. Connect the board USB device port to the computer. Supply board power.
4. Release the key. Keep SW2 at 1 until programming completes.
5. Run `bpi-m4-usb-recovery list`. Require Realtek `0bda:1195`.

Use the current device path from `list`:

```sh
bpi-m4-usb-recovery flash --stage ./spi-update/bopoha \
  --write --key-rescue --device /dev/bus/usb/BBB/DDD
```

`--key-rescue` confirms the physical entry steps. The CLI cannot query the
active boot mode. SW2 at 0 with UBOOT KEY held selects NAND, and the SPI
transfer returned final status 8 in that test. INSTALL KEY started the old
SPI loader. SW2 at 1 with UBOOT KEY held selects forced USB. In this mode,
the host NOR field selects SPI.

Keep board power and USB connected. No UART input is required.
The CLI detects completion from the final USB reply. Wait for
`The ROM returned status 0 for the complete SPI transfer.` and successful
command exit. If the final reply times out, keep power connected. Do not
repeat `flash` or reset USB. Use `bpi-m4-usb-recovery wait-spi --device PATH`
to read a pending reply. This command sends no RAM or flash write command.

After completion, power off. Set SW2 to 0. Insert the matching BOPOHA SD
card, disconnect USB data, and power on. Check Linux login through a display,
network connection, or optional UART. USB readback is not available.
The public-file BOPOHA test completed the USB write with status 0.
After power-on with SW2 at 0 and no SD card, U-Boot reported revision
`d1ff8e73fd12` and 2 GiB RAM. The SPI loader boot check passed. Linux SD
boot was not part of this test.

Use `build --work ./spi-update --profile stock` for the public vendor loader.
Its stage is `./spi-update/stock`. The stock profile has passed host checks;
its board boot is untested. The `stock` and `bopoha` profiles select SPI
loaders. The matching SD system supplies the kernel version.
Use a new work directory for each later update.

The [USB installation guide](https://github.com/BOPOHA/BPI-M4-SPI/blob/main/docs/USB-SPI-INSTALL.md)
contains the current requirements and command flow. The following sections
record the recovery test with CLI 1.0. Its automatic rescue entry and UART
prompt are historical. For a current backup restore, use the
[USB reference](https://github.com/BOPOHA/BPI-M4-SPI/blob/main/docs/USB-SPI-REFERENCE.md).

## What failed

UART stopped in the First Stage Boot Loader (FSBL):

```text
ERROR_INVALID_PARAM
sha256 fail
Bootcode Array FW VerifySHA256Signature fail
ret = 0x00000093
Return from FSBL(ret = 0x00000093)
```

FSBL could not accept the U-Boot image. There was no U-Boot console and no Linux boot.
SD commands such as `fatload` require a working U-Boot console, so they were unavailable.
Writing another Linux SD card could not repair this SPI boot failure.

We found a defect in original-loader restoration in SPI-tools 2.1 and earlier.
A prepared image contained 551,808 raw bytes from the BPI-SINOVOIP
`u-boot-bpi-m4.bin` component. It lacked the SHA256 padding and digest required by FSBL.
A complete-file checksum could pass while this boot record remained invalid.

The raw component needs a SHA256 record before it is placed in SPI.
For this file, the complete record has 551,904 bytes.
The boot header must describe that record, and FSBL must move with the new loader size.
DDR and FSBL data must remain unchanged.

We did not read the failed chip through USB. A saved prepared image reproduced
the defect and matched the loader size in the failure log.
This supports the diagnosis, but it does not prove the exact bytes that were in the failed chip.

## What made recovery possible

After the boot failure, the board entered Realtek USB rescue mode.
Linux detected USB vendor ID `0bda` and product ID `1195`.
The boot ROM could still receive USB commands even though U-Boot could not start.

We also had two matching original SPI backups and a saved complete working image on the computer.
The SD card had been erased, but those copies remained available.
The working image had the same ROM, board parameters, DDR records, FSBL, and factory data as the backups.

We used [xiaoabiao/rtd129x-usb-flasher](https://github.com/xiaoabiao/rtd129x-usb-flasher/tree/f4e194eff29a0c42f04723c284ee41ba5a75cd9b)
as a USB protocol reference. We checked the BPI-M4 DDR setup and SPI transfer procedure
against the RTD1395 vendor files. We then wrote a Go CLI that uses Linux usbfs directly.
The executable uses no external Go packages or shared C libraries.

The restore sends one complete 16 MiB image in 64 chunks of 256 KiB.
The ROM checks each chunk's CRC32. The final chunk can erase and program the complete chip.
The CLI stops after the first chunk so that the operator can confirm SPI selection on UART.

## Files and equipment

You need a 64-bit Linux computer, a USB data cable, a UART adapter,
board power, and a prepared SD card for the installed loader.
Use a 3.3 V TTL UART adapter. Leave its power pin disconnected.
Use the board's correct UART pins and open the terminal at 115200 baud, 8N1.

You also need these files:

| File | Requirement |
| --- | --- |
| Recovery image | A trusted complete 16 MiB SPI image from this board. |
| Original backup | A trusted complete 16 MiB SPI backup from the same board. |
| Expected SHA256 values | Values saved with the trusted files before this recovery attempt. |
| Header key | The 16-byte SPI header-format key from the matching firmware package or saved recovery set. |
| DDR settings | The unchanged `hw_setting_2DDR4_2GB_2400.bin` file for the tested board variant. |

The public firmware RPM contains a loader component, not a complete SPI chip image.
The public [BPI-M4-binaries repo](https://github.com/BOPOHA/BPI-M4-binaries)
also contains no complete SPI image or private board backup.
Neither download replaces the two complete image inputs above.

USB SPI readback is not available in this CLI. It cannot make a new backup from the failed board.
If no trusted complete image remains, the backup-based procedure below cannot
continue. Use the public-file install path above if an erased factory area
is acceptable. It cannot reconstruct private factory settings.

To restore the exact original BPI-SINOVOIP SPI, use your original complete backup
as both the recovery image and the backup input. Use its trusted hash for both arguments.
After that restore, use the matching BPI-SINOVOIP Linux 4.9 or Armbian 5.9 SD setup.
Our test restored the saved complete BOPOHA SPI image and then booted the Fedora SD card.

## 1. Install the recovery CLI

Use Fedora 45 on an x86_64 or aarch64 recovery computer.
Run any `sudo` command yourself in the host terminal.

```bash
sudo dnf copr enable vorona/bpi-m4
sudo dnf install -y bpi-m4-spi-recovery curl screen rpm cpio
sudo dnf upgrade --refresh bpi-m4-spi-recovery
bpi-m4-usb-recovery --version
```

The RPM installs the CLI and `/usr/lib/udev/rules.d/99-bpi-m4-spi-recovery.rules`.
Installation does not send USB commands or program SPI.
Keep the host shell open for the following commands.

For local development, use Go 1.26 or later:

```bash
git clone https://github.com/BOPOHA/BPI-M4-SPI-recovery.git
cd BPI-M4-SPI-recovery
make test
make tools
./bin/bpi-m4-usb-recovery --help
```

For a local build, use `./bin/bpi-m4-usb-recovery` in place of `bpi-m4-usb-recovery` below.
`make build` requests native RPM builds on COPR. It does not build the local CLI.
`make clean` removes only `bin/`. Keep private recovery files outside the source repository.

Create a private work directory and download the tested DDR file:

```bash
set -e
recovery_dir="$(mktemp -d "$HOME/bpi-m4-recovery.XXXXXX")"
curl -fL 'https://raw.githubusercontent.com/BOPOHA/BPI-M4-binaries/6b0a06034712882ef07b4d4d40c75751b08f5f30/vendor/bpi-m4/hw_setting_2DDR4_2GB_2400.bin' \
  -o "$recovery_dir/hw_setting_2DDR4_2GB_2400.bin"
printf '%s  %s\n' \
  dd5ce8f46ca211d387151f17a380008ae7b1854ea6c17ce35b369ed97386f2b1 \
  "$recovery_dir/hw_setting_2DDR4_2GB_2400.bin" | sha256sum --check --strict
```

This file has 3112 bytes and SHA256
`dd5ce8f46ca211d387151f17a380008ae7b1854ea6c17ce35b369ed97386f2b1`.
The CLI checks this fixed identity before USB access.
Its upstream source is the BPI-M4 vendor USB tool archive.
Vendor redistribution terms are recorded separately in the binary repo.

If the header key is not in your saved recovery set, download and extract the
latest published firmware RPM. Download the aarch64 package even on an Intel
or AMD computer. The public header-format key is in that package:

```bash
set -e
mkdir "$recovery_dir/rpms" "$recovery_dir/firmware-root"
dnf --releasever=45 --forcearch=aarch64 --refresh \
  --repo=copr:copr.fedorainfracloud.org:vorona:bpi-m4 \
  download --arch=aarch64 --destdir "$recovery_dir/rpms" bpi-m4-spi
set -- "$recovery_dir/rpms"/bpi-m4-spi-*.aarch64.rpm
[ "$#" -eq 1 ]
rpmkeys --checksig "$1"
sha256sum "$1" > "$recovery_dir/RPM-SHA256SUMS"
rpm2cpio "$1" > "$recovery_dir/firmware.cpio"
(cd "$recovery_dir/firmware-root" &&
  cpio -idm --quiet < "$recovery_dir/firmware.cpio")
(cd "$recovery_dir/firmware-root" &&
  sha256sum --check --strict usr/lib/bpi-m4/spi/SHA256SUMS)
header_key="$recovery_dir/firmware-root/usr/lib/bpi-m4/spi/2GB/header-key.bin"
```

Require the RPM signature and digests to report `OK`. Stop on `NOKEY` or a failed
check. Require every extracted file checksum to report `OK`.
The installation step supplies the COPR signing key.
These commands download and extract files on the computer. They do not install
board firmware or access USB. Keep the RPM and saved hash with your recovery records.
If you use a saved key instead, set `header_key` to that file's absolute path.
The local restore checks below verify that the selected key can decode both images.

## 2. Check the restore plan

Set the paths and expected hashes for your private files. Replace all four values:

```bash
image_file='/absolute/path/to/working-spi.bin'
backup_file='/absolute/path/to/original-spi.bin'
image_sha256='TRUSTED_RECOVERY_IMAGE_SHA256'
backup_sha256='TRUSTED_ORIGINAL_BACKUP_SHA256'
```

Use hashes from your trusted saved records. A hash computed from an unknown or damaged
file does not establish that the file is the correct recovery image.

Check the plan without a board write:

```bash
bpi-m4-usb-recovery restore \
  --image "$image_file" --sha256 "$image_sha256" \
  --backup "$backup_file" --backup-sha256 "$backup_sha256" \
  --header-key "$header_key" \
  --settings "$recovery_dir/hw_setting_2DDR4_2GB_2400.bin" \
  --ram-gib 2
```

Without `--write`, the CLI checks local files only. It does not access USB.
It checks both complete-image hashes, encrypted headers, record bounds,
and U-Boot SHA256 padding and digest. It also compares the retained board data.
ROM, board parameters, DDR, FSBL, and factory data must match the original backup.

Require `Plan only. No USB or board operation.`. Stop if a check fails.
A raw `u-boot-bpi-m4.bin` or `uboot.bin` component is not an input for this full-chip restore.

## 3. USB access and autosuspend

The packaged udev rule grants read and write access to the active local user.
It uses systemd-logind and `uaccess`. It contains no hardcoded user name.
It matches only USB `0bda:1195` and sets `power/control` to `on`.
It replaces queued udev run actions with the `uaccess` builtin. This keeps
local user access and prevents queued TLP actions from suspending the rescue device.
Reconnect the board after RPM installation, as described in the next step.

Our first recovery test used a temporary user-specific rule in `/run/udev/rules.d`.
The packaged rule replaces that manual setup for future sessions.
Do not install the temporary rule with the packaged rule.

An SSH-only host session does not receive a local-seat ACL.
In that case, an administrator must grant read and write access to the current
USB device node with `setfacl`. The device path changes after reconnect.

## 4. Connect the board in SPI rescue mode

1. Disconnect board power and the USB data cable. Wait five seconds.
2. Set **SW2 to 0**, for SPI/Linux boot. Remove the SD card.
3. Connect UART and open a separate UART terminal at 115200 baud, 8N1.
4. Connect the USB data cable and board power. In our test, the failed SPI boot
   entered USB rescue with SW2 at 0 and without holding the BOOT key.

For example, open the UART terminal with:

```bash
screen /dev/ttyUSB0 115200
```

Use the actual UART adapter path. Keep this terminal open during the restore.
Use the other host shell for the CLI.

List rescue devices:

```bash
bpi-m4-usb-recovery list
```

Example with a fictional USB path:

```text
0bda:1195 /dev/bus/usb/001/042
```

Set `usb_device` to the current path from your own output:

```bash
usb_device='/dev/bus/usb/001/042'
```

USB paths change after reconnect. If the rescue device does not appear, stop and check the
cable, power, and rescue state. Keep SW2 at 0 for this tested SPI write procedure.

SW2 at 1 also exposes USB rescue. On 2026-12-02, `list` and `probe` passed in
that mode with the installed `bpi-m4-usb-recovery 1.0-1.git0d2a95d09c5f.fc45`.
The probe found bulk IN `0x81` and OUT `0x02`, each with 512-byte packets.
It sent no Realtek command and wrote no RAM or flash.
This confirms USB access and descriptors. SPI programming at SW2 position 1
remains untested. The USB interface alone does not prove that the ROM selects SPI.
Removing an SD card alone does not force a working loader into USB rescue.
Do not erase a working loader to force rescue.

## 5. Restore SPI

The next command loads DDR settings into RAM, then sends the complete SPI image.
It can erase the full 16 MiB NOR chip. Keep board power and USB connected.

```bash
bpi-m4-usb-recovery restore \
  --image "$image_file" --sha256 "$image_sha256" \
  --backup "$backup_file" --backup-sha256 "$backup_sha256" \
  --header-key "$header_key" \
  --settings "$recovery_dir/hw_setting_2DDR4_2GB_2400.bin" \
  --ram-gib 2 --write --device "$usb_device"
```

A successful DDR command means that RAM setup passed. It does not mean that SPI was programmed.
After the first chunk, the CLI stops before the final erase and program command.
Check UART. On the tested board it showed:

```text
start spi init.
nor flash id [0x00EF4018]
max capacity  : 0x01000000
spi init done.
```

The chip ID identifies the tested Winbond NOR model. The capacity is 16 MiB.
After successful SPI initialization, enter exactly this line in the **CLI terminal**:

```text
start spi init.
```

If UART shows `start emmc init.`, or SPI initialization fails, do not confirm the prompt.
The SPI field in a USB request does not override every ROM boot selection.
This UART stop prevents the procedure from continuing with the wrong selected device.

The remaining chunks are then sent. The final chunk starts the full-chip erase and program step.
UART prints progress dots. Wait for:

```text
............W_S done.
```

The dots alone mean that programming is still in progress.
In our test, the first host timeout occurred while the ROM was still programming.
A host timeout did not stop that operation.

The CLI now allows 15 minutes for the final reply. If it still times out, keep power connected
while UART shows progress. Do not reset USB, reconnect the cable, or repeat the write.
After the restore command exits, read the pending reply with:

```bash
bpi-m4-usb-recovery wait-spi --device "$usb_device"
```

`wait-spi` reads USB bulk IN only. It does not reload DDR or send a flash command.
It waits up to five minutes. If it also times out, keep power connected while programming continues.
Do not run `probe` or a second restore during this state.

Our pending reply returned ROM status `0`. USB SPI readback was not performed.
Status `0` alone does not prove that the chip contains the correct data.
The boot test below must confirm recovery.

## 6. Boot from SD

After UART shows `W_S done.` and the final reply has been handled:

1. Power off the board and disconnect the USB data cable.
2. Insert the prepared SD card for the restored SPI loader.
3. Keep SW2 at 0. Power on without holding BOOT.
4. Watch UART for FSBL, U-Boot, the SD kernel load, and the Linux login prompt.

Our restored boot chain was:

```text
ROM -> retained DDR and FSBL -> BOPOHA U-Boot -> SD kernel and initramfs -> Fedora
```

FSBL accepted the restored U-Boot SHA256 record.
U-Boot 2027.01-rc3 detected 2 GiB of RAM and read the SD extlinux configuration.
Fedora 45 booted kernel `7.3.5-bpi_m4_fc_p10.r14.80bb4eeca964` and reached the login prompt.
The root filesystem was on `/dev/mmcblk0p1`.

On the board, confirm the kernel and root device with:

```bash
uname -r
findmnt -no SOURCE /
```

For this SD boot, the root device must identify the SD root partition.
The board also reported eMMC as read-only. eMMC boot and recovery were not established by this test.

Keep the complete SPI images and their trusted hashes on another device.
Do not erase the only recovery copy when you prepare an SD card.

## What we changed as a result

| Result | Status |
| --- | --- |
| USB DDR setup | Passed on the tested 2 GiB DDR4 board. |
| Complete SPI restore | Completed. UART showed `W_S done.` and the pending reply returned status `0`. |
| SD boot | Passed. Fedora 45 reached the login prompt. |
| USB SPI readback | Not available. |
| eMMC recovery | Deferred. |

[SPI-tools 2.2](https://copr.fedorainfracloud.org/coprs/build/11419362)
now adds the required SHA256 padding and digest during original-loader restoration.
It also checks the U-Boot record before preparation, apply, and rollback.
Tests reject the faulty prepared image even when its complete-file checksum matches.
At the time of recovery, the native COPR package passed all 19 regression tests.
The [original-board upgrade guide]({{< relref "2026-12-01-bpi-m4-upgrade-original-board.md" >}})
now downloads the latest published firmware and tools through COPR metadata,
checks RPM signatures, and checks the extracted file manifests.

The USB recovery code stays separate from the normal Linux MTD updater.
Its repo keeps CLI source, tests, a Makefile, a README, license notices, and RPM packaging.
Vendor inputs are in the separate binary repo. Complete board images remain private.

The recovery code uses **BSD 3-Clause**. MIT protocol-reference notices and Go runtime
notices remain with it. These licenses do not grant rights to the vendor binary files.

The recovery RPM uses native Fedora 45 `x86_64` and `aarch64` builds.
The source worker creates the SRPM from Git with `make_srpm`.
Board packages in the same COPR project exclude `x86_64`.
[COPR build 11419463](https://copr.fedorainfracloud.org/coprs/build/11419463)
passed on both architectures. The native checks covered the static executable,
image validation, transfer handling, and the installed udev rule.
The packaged rule passed a syntax check. The later USB probe also passed
with the installed RPM as the active local user. That checks live USB access;
it does not add a SPI programming test for SW2 position 1.
USB readback and support for other RAM variants need separate work.
