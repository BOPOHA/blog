---
layout: post
title: "Install, update, or recover Banana Pi M4 SPI through USB"
date: 2026-12-02
description: "The recommended SPI installation method: prepare and program BOPOHA SPI from a Fedora laptop or desktop without booting the board first."
tags: [linux, fedora, banana-pi, bpi-m4, spi, recovery]
draft: false
---

**This is the recommended method to install or update BOPOHA SPI.**
Prepare the image and run all programming commands on a Fedora laptop or
desktop computer. The board does not need to boot U-Boot or Linux first.
Use this method for a first installation, an update, or recovery after a boot failure.

After SPI installation, follow the
[Fedora SD image guide]({{< relref "2026-12-12-bpi-m4-fedora-sd-image.md" >}})
to build a new image, write and verify the card, and start the board.
The [original-board upgrade guide]({{< relref "2026-12-01-bpi-m4-upgrade-original-board.md" >}})
also gives an alternative Linux MTD method for a working board when you
need to retain factory settings.

We recovered a Banana Pi M4 that could no longer start U-Boot after a SPI update.
We used the Realtek USB rescue interface to restore a saved complete SPI image.
The board then started BOPOHA U-Boot and booted Fedora 45 from SD.

The current USB procedure supports **RTD1395 with 2 GiB DDR4 RAM and a
16 MiB NOR chip**. It can install or update BOPOHA SPI without a board backup.
It also supports restoration of a saved complete image from the same board.
No SD card or UART adapter is required during programming.
Other RAM variants and eMMC writes are not supported.

Use the current CLI 1.1.2 procedure below. The later sections record the
original CLI 1.0 recovery and its results. That test used a saved board
image and UART. Its old command procedure is no longer used.

The recovery source is public under BSD 3-Clause.
The host RPM is built from Git in the same `vorona/bpi-m4` COPR project.
It includes the CLI and USB access rule. It contains no vendor firmware or private board images.

## Install or update with USB CLI 1.1.2

Version **1.1.2 or later** can prepare a new SPI image without a board backup.
Use a Fedora 45 computer and a BPI-M4 with 2 GiB DDR4 and 16 MiB NOR SPI.
Use an active local user session, Internet access, and at least 128 MiB of
free space. Use a USB data cable and stable board power. UART is optional.
No SD card is needed in the board during programming. These profiles erase the factory
area. Use a saved-image restore when the original board settings must remain.

For first installation, run these commands manually on the host:

```sh
sudo dnf copr enable vorona/bpi-m4
sudo dnf install bpi-m4-spi-recovery
```

If the CLI is already installed, update it instead:

```sh
sudo dnf upgrade --refresh bpi-m4-spi-recovery
```

The package installs the CLI, download tools, and USB access rule.
Reconnect the board after first installation so that the access rule applies.
An SSH-only host session needs device access granted by the administrator.
Continue as your regular local user:

```sh
bpi-m4-usb-recovery --version
```

Require version 1.1.2 or later. Then prepare the latest image:

```sh
usb_work="$HOME/bpi-m4-spi-$(date +%Y%m%d-%H%M%S)"
bpi-m4-usb-recovery prepare --output "$usb_work"
```

`prepare` downloads the latest signed firmware
RPM through DNF, checks public vendor inputs, and builds the full image.
`prepare` performs no board operation. The write command checks all
files again before it accesses the board.

### Find UBOOT KEY and SW2

![Banana Pi M4 top and underside: UBOOT KEY and SW2 Boot SEL Switch](https://docs.banana-pi.org/picture/banana_pi_bpi-m4_interface.jpg)

Image source: [Banana Pi documentation](https://docs.banana-pi.org/picture/banana_pi_bpi-m4_interface.jpg).
UBOOT KEY is on the top, beside INSTALL KEY. SW2 is on the underside,
beside the microSD slot. The image labels it **Boot SEL Switch**.
The image shows a 1 GB model. This procedure requires the 2 GiB DDR4 model.
Use the board markings to select SW2 position **1 for forced USB rescue**
and **0 for normal boot**.

Enter forced USB rescue:

1. Disconnect board power and USB. Remove the SD card.
2. Set **SW2 to 1**. Hold **UBOOT KEY**.
3. Connect the board USB device port to the computer. Supply board power.
4. Release the key. Keep SW2 at 1 until programming completes.
5. Run `bpi-m4-usb-recovery list`. Require Realtek `0bda:1195`.

Use the current device path from `list`:

```sh
bpi-m4-usb-recovery flash --stage "$usb_work/bopoha" \
  --write --key-rescue --device /dev/bus/usb/BBB/DDD
```

`--key-rescue` confirms the physical entry steps above.

Keep board power and USB connected. No UART input is required.
The CLI detects completion from the final USB reply. Wait for
`The ROM returned status 0 for the complete SPI transfer.` and successful
command exit. The final reply can take up to 15 minutes.

After completion, power off. If you need a Fedora SD card, use
the [Fedora SD image guide]({{< relref "2026-12-12-bpi-m4-fedora-sd-image.md" >}}).
Set SW2 to 0. Insert the matching BOPOHA SD card, disconnect USB data,
and power on without holding a key.
Check Linux login through a display, network connection, or optional UART.
USB readback is not available.
The public-file BOPOHA test completed the USB write with status 0.
After power-on with SW2 at 0 and no SD card, U-Boot reported revision
`d1ff8e73fd12` and 2 GiB RAM. The SPI loader boot check passed. Linux SD
boot was not part of this test.

For a timeout or failed command, use the
[USB reference](https://github.com/BOPOHA/BPI-M4-SPI/blob/main/docs/USB-SPI-REFERENCE.md#timeouts-and-verification).
Keep power connected until you follow those instructions.

Optional: use `build --work "$usb_work" --profile stock` for the public
vendor loader. Its stage is `$usb_work/stock`. The stock profile has passed host checks;
its board boot is untested. The `stock` and `bopoha` profiles select SPI
loaders. The matching SD system supplies the kernel version.
Use a new work directory for each later update.

The [USB installation guide](https://github.com/BOPOHA/BPI-M4-SPI/blob/main/docs/USB-SPI-INSTALL.md)
contains the same requirements and command flow.

## Optional: restore a saved complete image

Use this path when you must retain the saved factory settings or restore
an exact saved image. You need a trusted complete 16 MiB image from this
board and its SHA256 from a saved trusted record. The CLI cannot read SPI
through USB or make a backup from the damaged chip.

Run `prepare` above to get the checked header key and DDR settings.
It builds a public image on the computer but does not write it to the board.
For an exact restore, use your saved image as both restore inputs:

```sh
backup_file='/absolute/path/to/original-spi.bin'
backup_sha256='TRUSTED_SAVED_BACKUP_SHA256'
bpi-m4-usb-recovery restore \
  --image "$backup_file" --sha256 "$backup_sha256" \
  --backup "$backup_file" --backup-sha256 "$backup_sha256" \
  --header-key "$usb_work/bopoha/header-key.bin" \
  --settings "$usb_work/bopoha/settings.bin" --ram-gib 2
```

Replace the file and hash placeholders. A new hash of an unknown file does
not prove its source or condition. Without write options, this command
checks local files only. Require `Plan only. No USB or board operation.`

Then enter USB rescue with SW2 at 1 and UBOOT KEY held during power-on.
Use `list` to get the current device path. Run the same `restore` command
with `--write --key-rescue --device /dev/bus/usb/BBB/DDD` added.
Replace the USB path. This writes RAM and can erase and program all 16 MiB
of SPI. Wait for final USB status 0 and successful exit, as above.
UART is optional. The same timeout instructions apply.

After success, power off, set SW2 to 0, and disconnect USB data.
Boot without holding a key. Use the SD system that matches the saved loader.
An original BPI-SINOVOIP loader needs its original two-stage SD setup.
A BOPOHA loader needs the BOPOHA SD image.
Keep the saved image and its trusted hash on another device.

## Original recovery record

The following sections describe the completed backup-based recovery with
CLI 1.0. They explain the defect and the evidence. Use CLI 1.1.2 and the
procedures above for a new write.

### What failed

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

### What made recovery possible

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
CLI 1.0 stopped after the first chunk for a UART check of SPI selection.
CLI 1.1.2 uses the key rescue procedure and does not request UART input.

### Recovery completion and boot results

The original restore used matching saved complete images, their trusted
hashes, the header-format key, and the unchanged 2 GiB DDR4 settings.
The public firmware RPM contains a loader component. It does not contain
an original complete image from a user's board.
The [public binary repository](https://github.com/BOPOHA/BPI-M4-binaries)
records the public vendor file paths, sources, and SHA256 values.
CLI 1.1.2 combines those checked files into a complete public image.
They cannot reconstruct private factory settings.

In the original recovery, UART showed SPI initialization and 16 MiB
capacity. It then showed programming progress and `W_S done.`
The first host timeout occurred while the ROM was still programming.
A later `wait-spi` command read the pending USB reply with status 0.
USB SPI readback was not performed.

After power-off, we set SW2 to 0, disconnected USB data, and inserted the
matching BOPOHA SD card. The restored boot chain was:

```text
ROM -> retained DDR and FSBL -> BOPOHA U-Boot -> SD kernel and initramfs -> Fedora
```

FSBL accepted the restored U-Boot SHA256 record.
U-Boot 2027.01-rc3 detected 2 GiB RAM and read the SD extlinux configuration.
Fedora 45 booted kernel `7.3.5-bpi_m4_fc_p10.r14.80bb4eeca964`
and reached the login prompt. The root device was `/dev/mmcblk0p1`.
eMMC boot and recovery were not established by this test.

The later public-file test used SW2 at 1 and UBOOT KEY held during power-on.
The complete USB write returned status 0 without UART input.
After power-on with SW2 at 0 and no SD card, BOPOHA U-Boot reported revision
`d1ff8e73fd12` and 2 GiB RAM. This verified the SPI loader boot.
Linux SD boot was not part of that later test.

### What we changed as a result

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
That build was the original CLI 1.0 package.
[CLI 1.1.2](https://github.com/BOPOHA/BPI-M4-SPI-recovery/releases/tag/v1.1.2)
and [COPR build 11427674](https://copr.fedorainfracloud.org/coprs/build/11427674)
supply the current key rescue procedure without a UART prompt.
The native x86_64 and aarch64 builds passed.
The public-file write and SPI loader boot test passed with SW2 at 1
and UBOOT KEY held for USB entry. USB readback and support for other RAM
variants need separate work.
